import type { PetArtworkView } from "./pet-head-anchor.js";
import {
  hasCompanionBindings,
  motionReactionEventVariants,
  resolveMotionActivityAnimation,
  type MotionBindings,
  type MotionVariant,
} from "@open-pets/pet-format/motion";
import type { MotionAppearance } from "./pet-motion-player.js";
import {
  asTimerHandle,
  chooseMotionVariant,
  isValidClassicStripSpec,
  recordSeenAction,
  resolveClipIdForPhase,
  resolveContextKey,
  resolveContextPlaybackTarget,
  resolveFetchAnimationTarget,
  resolveSemanticMotionAnimation,
  samePlaybackTarget,
  type ActiveClassicActivityItem,
  type ActiveClassicSemanticItem,
  type ActivePlaybackItem,
  type ActivityRequest,
  type BodyOutcome,
  type PendingAppearanceCandidate,
  type PetBodyCoordinator,
  type PetBodyCoordinatorOptions,
  type PetBodyStateSnapshot,
  type PlaybackTarget,
} from "./pet-body-coordinator-types.js";

export type {
  ActivityRequest,
  ActivityResultPayload,
  BodyOutcome,
  BodyPlaybackResult,
  BodyVisibilityState,
  ExternalActivityCommand,
  FetchActionInput,
  MotionActivityTarget,
  PetBodyCoordinator,
  PetBodyCoordinatorOptions,
  PetBodyStateSnapshot,
  SemanticActionInput,
} from "./pet-body-coordinator-types.js";

const slowestBreath = 0.85;
const fastestBreath = 1.1;

/** A pose held for minutes plays calmly, whatever the user's Motion speed is. */
const heldPosePace = 0.8;
/** Short clips repeat until the pose has been on screen this long. */
const heldPoseMinMs = 3_000;
const heldPoseRest = { minMs: 8_000, maxMs: 16_000 };
/** Someone who is concentrating wants a quieter pet than someone watching an agent work. */
const focusingPoseRest = { minMs: 20_000, maxMs: 45_000 };
/** Sleep and speech are continuous, and idle is already quiet. */
const continuousStates: ReadonlySet<string> = new Set([
  "idle",
  "semantic:idle",
  "semantic:resting",
  "semantic:speaking",
]);

/** Arbitrates semantic body playback and the single pending appearance. */
export function createPetBodyCoordinator<TTimer = unknown>(
  options: PetBodyCoordinatorOptions<TTimer>,
): PetBodyCoordinator {
  const {
    player,
    now,
    random,
    onResult,
    onVisibility,
    onActivityResult,
    playExternalActivity,
    stopExternalActivity,
    getBindings,
  } = options;
  const armTimer: (callback: () => void, delayMs: number) => TTimer = options.setTimeout
    ?? ((callback, delayMs) => asTimerHandle<TTimer>(globalThis.setTimeout(callback, delayMs)));
  const cancelTimer: (timer: TTimer) => void = options.clearTimeout
    ?? ((timer) => globalThis.clearTimeout(timer as unknown as ReturnType<typeof globalThis.setTimeout>));

  let snapshot: PetBodyStateSnapshot | null = null;
  let committed: MotionAppearance | null = null;
  let candidate: PendingAppearanceCandidate | null = null;
  let active: ActivePlaybackItem | null = null;
  let releaseAwaiting: ActivePlaybackItem | null = null;
  let transition: PlaybackTarget | null = null;
  let transitionTimer: TTimer | null = null;
  let appearanceTimer: TTimer | null = null;
  let drag: "left" | "right" | null = null;
  let movement: "left" | "right" | null = null;
  let flipped = false;
  let plugin = false;
  let activity: (ActivePlaybackItem & { readonly request: Extract<ActivityRequest, { readonly format: "motion" }> }) | ActiveClassicActivityItem | null = null;
  let classicSemantic: ActiveClassicSemanticItem | null = null;
  let latestActivityGeneration = 0;
  let pendingVariation: { readonly presentationId: string; readonly animation: string } | null = null;
  let reducedMotion = false;
  let disposed = false;
  let playbackId = 0;
  let semanticContext: string | null = null;
  /**
   * While set, a held state breathes quietly. The first breath that ends after
   * `until` brings the pose back; strolls and quick actions do not.
   */
  let poseRest: { readonly key: string; readonly presentationId: string; readonly until: number } | null = null;

  const contextAnimations = new Map<string, string>();
  const lastIdleVariation = new Map<string, string>();
  const seenEvents = new Set<string>();
  const seenSemanticActions = new Set<string>();
  const failedPresentations = new Set<string>();

  function send(
    appearance: MotionAppearance | null,
    id: number,
    outcome: BodyOutcome,
    intentId?: string,
    epoch: string | undefined = snapshot?.input.epoch,
  ): void {
    if (!appearance || !epoch) return;
    onResult({
      epoch,
      snapshotId: appearance.assets.snapshotId,
      presentationId: appearance.presentationId,
      outfitId: appearance.outfitId,
      playbackId: id,
      ...(intentId ? { intentId } : {}),
      outcome,
    });
  }

  function cancelTransition(): void {
    if (transitionTimer !== null) {
      cancelTimer(transitionTimer);
      transitionTimer = null;
    }
    transition = null;
  }

  function cancelActive(): void {
    cancelTransition();
    if (!active) return;
    const previous = active;
    active = null;
    player.stop();
    if (previous.kind !== "activity" && !previous.finished) {
      send(previous.appearance, previous.id, "cancelled", previous.intentId, previous.epoch);
    }
  }

  function cancelReleaseAwaiting(): void {
    if (!releaseAwaiting) return;
    const item = releaseAwaiting;
    releaseAwaiting = null;
    send(item.appearance, item.id, "cancelled", item.intentId, item.epoch);
  }

  function activityResult(request: ActivityRequest, outcome: BodyOutcome): void {
    onActivityResult?.({
      format: request.format,
      generation: request.generation,
      activityId: request.activityId,
      ...(request.format === "motion" ? { target: request.target } : {}),
      outcome,
    });
  }

  function finishClassicSemantic(
    item: ActiveClassicSemanticItem,
    outcome: BodyOutcome,
    restore = true,
  ): void {
    if (classicSemantic !== item) return;
    classicSemantic = null;
    stopExternalActivity?.(item.request.id);
    onResult({
      epoch: item.epoch,
      snapshotId: item.request.snapshotId,
      presentationId: item.request.presentationId,
      outfitId: item.request.outfitId,
      playbackId: item.id,
      intentId: item.request.id,
      outcome,
    });
    if (restore && !disposed) reconcile(true);
  }

  function finishActivity(
    item: NonNullable<typeof activity>,
    outcome: BodyOutcome,
    restore = true,
  ): void {
    if (activity !== item) return;
    activity = null;
    if (item.request.format === "classic") {
      stopExternalActivity?.(item.request.generation);
    } else if (active === item) {
      active = null;
      player.stop();
    }
    activityResult(item.request, outcome);
    if (restore && !disposed) reconcile(true);
  }

  function choose(variants: readonly MotionVariant[] | undefined, avoid?: string): string | null {
    return chooseMotionVariant(variants, random, avoid);
  }

  function bindings(appearance: MotionAppearance): MotionBindings {
    return getBindings(appearance.assets.metadata, appearance.outfitId);
  }

  function contextTarget(appearance: MotionAppearance): PlaybackTarget | null {
    const target = resolveContextPlaybackTarget({
      snapshot,
      appearance,
      mapping: bindings(appearance),
      contextAnimations,
      random,
    });
    const breathing = target && isPoseResting(target) ? restAnimationFor(target) : null;
    return target && breathing ? { ...target, animation: breathing } : target;
  }

  function isPoseResting(target: PlaybackTarget): boolean {
    return poseRest !== null
      && target.kind === "context"
      && !reducedMotion
      && poseRest.key === target.key
      && poseRest.presentationId === target.appearance.presentationId;
  }

  function desired(appearance: MotionAppearance | null): PlaybackTarget | null {
    if (!appearance || !snapshot || snapshot.input.suspended || ((plugin || activity?.request.format === "classic") && !drag)) {
      return null;
    }
    if (drag) {
      const held = hasCompanionBindings(appearance.assets.metadata.version ?? 1) ? bindings(appearance).held : undefined;
      if (held) {
        // Declared "held" artwork is direction-agnostic, so swinging the pet
        // left and right keeps one continuous loop.
        return { kind: "drag", key: "held", animation: held, appearance, epoch: snapshot.input.epoch };
      }
      const direction = flipped ? (drag === "left" ? "right" : "left") : drag;
      return { kind: "drag", key: drag, animation: bindings(appearance).movement[direction], appearance, epoch: snapshot.input.epoch };
    }
    if ((active?.kind === "event" || active?.kind === "semantic" || active?.kind === "fetch") && active.appearance.presentationId === appearance.presentationId) {
      return active;
    }
    if (isTurningBack(active) && active?.appearance.presentationId === appearance.presentationId) return active;
    if (movement) {
      const direction = flipped ? (movement === "left" ? "right" : "left") : movement;
      return { kind: "movement", key: movement, animation: bindings(appearance).movement[direction], appearance, epoch: snapshot.input.epoch };
    }
    if (active?.isIdleVariation && snapshot.input.context === "idle" && snapshot.input.semanticState == null && active.appearance.presentationId === appearance.presentationId) {
      return active;
    }
    return contextTarget(appearance);
  }

  /** The window has stopped by now, but the pet still finishes turning to the user. */
  function isTurningBack(item: ActivePlaybackItem | null): boolean {
    return item?.kind === "movement" && item.walkPassesLeft !== undefined && item.phase === "outro";
  }

  function same(a: PlaybackTarget | null, b: PlaybackTarget | null): boolean {
    return samePlaybackTarget(a, b);
  }

  /**
   * Breathing and sleeping keep their natural pace whatever the user's Motion
   * speed is, and no two breaths are exactly alike. Held poses play calmly.
   */
  function ambientPace(item: ActivePlaybackItem, phase: "intro" | "body" | "outro"): number | undefined {
    if (item.kind !== "context" || phase !== "body") return undefined;
    const { idle, states } = bindings(item.appearance);
    const breathing = [...idle, ...(states?.resting ?? [])];
    if (breathing.some((variant) => variant.animation === item.animation)) {
      return slowestBreath + random() * (fastestBreath - slowestBreath);
    }
    return restAnimationFor(item) ? heldPosePace : undefined;
  }

  /** The breathing loop a held pose settles into, or null when the pose should simply keep playing. */
  function restAnimationFor(item: PlaybackTarget): string | null {
    if (item.kind !== "context") return null;
    if (item.key === undefined || continuousStates.has(item.key)) return null;
    const breathing = bindings(item.appearance).idle[0]?.animation;
    if (!breathing || breathing === item.animation) return null;
    return item.appearance.assets.metadata.animations[breathing]?.play === "loop" ? breathing : null;
  }

  /** Lets a held pose go back to quiet breathing, so a long state never repeats one clip nonstop. */
  function startRest(item: ActivePlaybackItem): void {
    if (item.key === undefined) return;
    const { minMs, maxMs } = item.key === "semantic:focusing" ? focusingPoseRest : heldPoseRest;
    poseRest = {
      key: item.key,
      presentationId: item.appearance.presentationId,
      until: now() + minMs + random() * (maxMs - minMs),
    };
    // Forget the chosen variant, so the pose can come back as a different one.
    contextAnimations.delete(item.appearance.presentationId);
    start(contextTarget(item.appearance), true);
  }

  function playPhase(
    item: ActivePlaybackItem,
    phase: "intro" | "body" | "outro",
    repeatLoop = false,
  ): void {
    if (active !== item || disposed) return;
    const animation = item.appearance.assets.metadata.animations[item.animation];
    if (!animation) return;
    item.phase = phase;
    const clipId = resolveClipIdForPhase(animation, phase);
    if (!clipId) {
      phaseEnded(item, phase);
      return;
    }
    void player.play(item.appearance, clipId, {
      still: item.still,
      repeatLoop,
      pace: ambientPace(item, phase),
      onStarted() {
        if (active !== item || item.phase !== phase || item.started) return;
        item.started = true;
        if (releaseAwaiting && item.kind !== "fetch") {
          const completed = releaseAwaiting;
          releaseAwaiting = null;
          send(completed.appearance, completed.id, "completed", completed.intentId, completed.epoch);
        }
        if (item.kind === "activity" && item.request) {
          activityResult(item.request, "started");
          return;
        }
        let appearanceCommitted = false;
        if (candidate?.appearance.presentationId === item.appearance.presentationId) {
          if (committed && committed.presentationId !== item.appearance.presentationId) {
            contextAnimations.delete(committed.presentationId);
            lastIdleVariation.delete(committed.presentationId);
          }
          committed = candidate.appearance;
          clearCandidateTimer();
          candidate = null;
          appearanceCommitted = true;
        }
        send(item.appearance, item.id, "started", item.intentId, item.epoch);
        if (appearanceCommitted) reconcile();
      },
      onEnd() {
        phaseEnded(item, phase);
      },
      onFailed() {
        if (active !== item || item.phase !== phase) return;
        if (releaseAwaiting) {
          const failed = releaseAwaiting;
          releaseAwaiting = null;
          send(failed.appearance, failed.id, "failed", failed.intentId, failed.epoch);
        }
        if (item.kind === "activity" && activity === item) {
          finishActivity(activity, "failed");
          return;
        }
        active = null;
        cancelTransition();
        if (candidate?.appearance.presentationId === item.appearance.presentationId) {
          failedPresentations.add(item.appearance.presentationId);
          contextAnimations.delete(item.appearance.presentationId);
          lastIdleVariation.delete(item.appearance.presentationId);
          if (failedPresentations.size > 1024) {
            const first = failedPresentations.values().next().value;
            if (first !== undefined) failedPresentations.delete(first);
          }
          clearCandidateTimer();
          candidate = null;
        }
        send(item.appearance, item.id, "failed", item.intentId, item.epoch);
        if (committed && committed.presentationId !== item.appearance.presentationId) reconcile(true);
        else if (item.kind === "event" || item.kind === "semantic" || item.kind === "fetch" || phase === "outro") reconcile(true);
      },
    });
  }

  function start(target: PlaybackTarget | null, immediate = false, walkPasses?: number): void {
    cancelActive();
    if (!target || disposed) return;
    if (!target.appearance.assets.metadata.animations[target.animation]) return;
    const item: ActivePlaybackItem = {
      ...target,
      still: reducedMotion,
      id: ++playbackId,
      startedAt: now(),
      started: false,
      phase: null,
      walkPassesLeft: walkPasses,
    };
    active = item;
    playPhase(item, immediate || reducedMotion ? "body" : "intro");
  }

  function clearCandidateTimer(): void {
    if (appearanceTimer !== null) {
      cancelTimer(appearanceTimer);
      appearanceTimer = null;
    }
    if (candidate?.eligibleSince !== null && candidate?.eligibleSince !== undefined) {
      candidate.remaining = Math.max(0, candidate.remaining - (now() - candidate.eligibleSince));
      candidate.eligibleSince = null;
    }
  }

  function deferred(reason: string): void {
    if (!candidate || candidate.deferredReason === reason) return;
    candidate.deferredReason = reason;
    send(candidate.appearance, ++playbackId, "deferred");
  }

  function candidateBlocked(): string | null {
    if (!snapshot || snapshot.input.suspended) return "suspended";
    if (drag) return "drag";
    if (plugin) return "plugin";
    if (activity) return "activity";
    if (snapshot.input.paused && candidate?.appearance.reason === "scheduled") return "paused";
    return null;
  }

  function beginCandidate(): void {
    if (!candidate || candidateBlocked()) return;
    clearCandidateTimer();
    const appearance = candidate.appearance;
    candidate.deferredReason = null;
    const target = contextTarget(appearance);
    start(target, true);
  }

  function updateCandidate(): void {
    if (!candidate || !snapshot) return;
    const blocked = candidateBlocked();
    if (blocked) {
      clearCandidateTimer();
      if (active?.appearance.presentationId === candidate.appearance.presentationId) cancelActive();
      deferred(blocked);
      return;
    }
    if (active?.appearance.presentationId === candidate.appearance.presentationId) return;
    if (!committed || candidate.appearance.reason !== "scheduled") {
      beginCandidate();
      return;
    }
    if (candidate.remaining <= 0) {
      beginCandidate();
      return;
    }
    if (candidate.eligibleSince === null) {
      candidate.eligibleSince = now();
      appearanceTimer = armTimer(() => {
        clearCandidateTimer();
        beginCandidate();
      }, candidate.remaining);
    }
    deferred("boundary");
  }

  /** Turn, whole strides, turn back: a walk always ends standing, never mid-step. */
  function continueWalk(item: ActivePlaybackItem, phase: "intro" | "body", passesLeft: number, outro?: string): void {
    const remainingPasses = phase === "body" ? passesLeft - 1 : passesLeft;
    item.walkPassesLeft = remainingPasses;
    if (remainingPasses > 0) {
      playPhase(item, "body", phase === "body");
    } else if (outro) {
      playPhase(item, "outro");
    } else if (item.kind === "movement") {
      finishStroll();
    } else {
      finishFetchStage(item);
    }
  }

  function finishStroll(): void {
    movement = null;
    active = null;
    reconcile();
  }

  /** Keeps the last frame up: the next stage continues from exactly this pose. */
  function finishFetchStage(item: ActivePlaybackItem): void {
    item.finished = true;
    send(item.appearance, item.id, "completed", item.intentId, item.epoch);
  }

  function phaseEnded(item: ActivePlaybackItem, phase: "intro" | "body" | "outro"): void {
    if (active !== item || item.phase !== phase || disposed) return;
    const animation = item.appearance.assets.metadata.animations[item.animation];
    if (!animation) return;
    if (item.walkPassesLeft !== undefined && phase !== "outro") {
      continueWalk(item, phase, item.walkPassesLeft, animation.outro);
      return;
    }
    if (phase === "intro") {
      playPhase(item, "body");
      return;
    }
    if (item.kind === "movement" && item.walkPassesLeft !== undefined) {
      finishStroll();
      return;
    }
    if (phase === "outro" && item.settling && !transition && !candidate) {
      startRest(item);
      return;
    }
    if (phase === "outro" || (phase === "body" && (animation.play === "once" || item.isIdleVariation) && !animation.outro)) {
      if (item.kind === "activity" && activity === item) {
        finishActivity(activity, "completed");
        return;
      }
      if (item.kind === "fetch" && item.key !== "release") {
        finishFetchStage(item);
        return;
      }
      if (item.kind === "fetch") releaseAwaiting = item;
      else if (item.kind === "event" || item.kind === "semantic") {
        send(item.appearance, item.id, "completed", item.intentId, item.epoch);
      }
      if ((animation.play === "once" || item.isIdleVariation) && item.kind === "context" && item.key === "idle") {
        contextAnimations.delete(item.appearance.presentationId);
      }
      active = null;
      if (candidate && !candidateBlocked()) {
        beginCandidate();
      } else {
        const target = transition ?? desired(committed);
        cancelTransition();
        start(target);
      }
      return;
    }
    if (phase === "body" && (animation.play === "once" || item.isIdleVariation)) {
      playPhase(item, "outro");
      return;
    }
    if (candidate && !candidateBlocked()) {
      beginCandidate();
      return;
    }
    if (transition) {
      const outro = animation.outro;
      const duration = outro ? player.clipDurationMs(item.appearance, outro) : Infinity;
      if (outro && now() + duration <= (transition.deadline ?? Infinity)) playPhase(item, "outro");
      else start(transition);
      return;
    }
    if (
      item.kind === "context"
      && item.key === "idle"
      && !item.isIdleVariation
      && pendingVariation
      && pendingVariation.presentationId === item.appearance.presentationId
    ) {
      const choice = pendingVariation.animation;
      pendingVariation = null;
      lastIdleVariation.set(item.appearance.presentationId, choice);
      start({ ...item, animation: choice, isIdleVariation: true });
      return;
    }
    if (poseRest && isPoseResting(item) && now() >= poseRest.until) {
      poseRest = null;
      start(contextTarget(item.appearance));
      return;
    }
    if (restAnimationFor(item) && now() - item.startedAt >= heldPoseMinMs) {
      if (animation.outro) {
        item.settling = true;
        playPhase(item, "outro");
      } else {
        startRest(item);
      }
      return;
    }
    playPhase(item, "body", true);
  }

  function reconcile(immediate = false): void {
    if (disposed) return;
    onVisibility?.({
      drag: Boolean(drag),
      plugin,
      activity: classicSemantic ? "classic" : activity?.request.format ?? null,
      motion: Boolean(snapshot?.motion),
      suspended: Boolean(snapshot?.input.suspended),
    });
    if (!snapshot?.motion || snapshot.input.suspended) {
      clearCandidateTimer();
      if (!activity || activity.request.format !== "classic") cancelActive();
      if (candidate) deferred("suspended");
      return;
    }
    player.setPaused(snapshot.input.paused);
    if (snapshot.input.paused && active && !candidate && !reducedMotion) return;
    if (activity?.request.format === "motion") return;
    if ((plugin || activity?.request.format === "classic") && !drag) {
      cancelActive();
      updateCandidate();
      return;
    }
    updateCandidate();
    if (active && candidate && active.appearance.presentationId === candidate.appearance.presentationId) return;
    const desiredTarget = desired(committed);
    const target = desiredTarget && { ...desiredTarget, still: reducedMotion };
    if (!target) return;
    if (same(active, target)) {
      cancelTransition();
      return;
    }
    if (snapshot.input.paused && active && !reducedMotion) return;
    if (reducedMotion || target.kind === "drag") {
      start(target, true);
      return;
    }
    if (
      !candidate
      && active?.kind === "context"
      && active.key === "semantic:resting"
      && active.appearance.presentationId === target.appearance.presentationId
      && target.kind === "context"
      && (target.key === "idle" || target.key === "semantic:idle")
    ) {
      // Waking is the normal return from sleep. Other intents can still
      // replace it immediately, including direct gestures and new actions.
      if (active.phase === "outro") return;
      const animation = active.appearance.assets.metadata.animations[active.animation];
      const restingVariants = bindings(active.appearance).states?.resting;
      if (
        active.phase === "body"
        && active.started
        && animation?.outro
        && restingVariants?.some((variant) => variant.animation === active?.animation)
      ) {
        cancelTransition();
        playPhase(active, "outro");
        return;
      }
    }
    if (!immediate && active && player.remaining() <= 150) {
      if (transition) {
        transition = { ...target, deadline: transition.deadline };
      } else {
        transition = { ...target, deadline: now() + 150 };
        transitionTimer = armTimer(() => {
          if (transition) start(transition);
        }, 150);
      }
      return;
    }
    start(target, immediate);
  }

  function isClassicActivityTarget(request: {
    readonly imageUrl?: unknown;
    readonly frameCount?: unknown;
    readonly fps?: unknown;
    readonly scale?: unknown;
  }): boolean {
    return !snapshot?.motion && isValidClassicStripSpec(request);
  }

  function isMotionActivityTarget(request: Extract<ActivityRequest, { readonly format: "motion" }>): boolean {
    if (!committed || !snapshot?.motion || !request.target) return false;
    const { target } = request;
    if (
      target.epoch !== snapshot.input.epoch
      || target.snapshotId !== committed.assets.snapshotId
      || target.presentationId !== committed.presentationId
      || target.outfitId !== committed.outfitId
    ) {
      return false;
    }
    const metadata = committed.assets.metadata;
    const activityDefinition = metadata.activities?.find((entry) => entry.id === request.activityId);
    if (!activityDefinition) return false;
    const representation = resolveMotionActivityAnimation(activityDefinition, committed.outfitId);
    return representation?.animation === request.animation && metadata.animations[request.animation]?.play === "once";
  }

  function update(next: PetBodyStateSnapshot | null | undefined): boolean {
    if (disposed || !next?.input) return false;
    if (snapshot && snapshot.input.epoch === next.input.epoch && next.input.revision <= snapshot.input.revision) return false;
    const epochChanged = snapshot?.input.epoch !== next.input.epoch;
    if (epochChanged) {
      cancelReleaseAwaiting();
      seenEvents.clear();
      seenSemanticActions.clear();
      semanticContext = null;
      poseRest = null;
      contextAnimations.clear();
      lastIdleVariation.clear();
      pendingVariation = null;
      if (activity) finishActivity(activity, "cancelled", false);
      if (classicSemantic) finishClassicSemantic(classicSemantic, "cancelled", false);
      cancelActive();
    }
    const previousContext = snapshot?.input.context;
    snapshot = next;
    const newAppearance = Boolean(next.motion)
      && next.motion !== null
      && next.motion.presentationId !== committed?.presentationId
      && next.motion.presentationId !== candidate?.appearance.presentationId
      && !failedPresentations.has(next.motion.presentationId);
    const newEvent = next.input.event && !seenEvents.has(next.input.event.id);
    const busyContext = next.input.context !== "idle" && previousContext !== next.input.context;
    if (newAppearance || newEvent || busyContext || next.input.paused || next.input.suspended || epochChanged) {
      pendingVariation = null;
      if (activity) finishActivity(activity, "cancelled", false);
    }
    if (activity?.request.origin === "automatic" && (next.input.semanticState != null || next.input.semanticAction)) {
      finishActivity(activity, "cancelled", false);
    }
    if (active?.kind === "semantic" && (newAppearance || next.input.paused || next.input.suspended || next.input.semanticAction?.id !== active.intentId)) {
      cancelActive();
    }
    if (active?.kind === "fetch" && (newAppearance || next.input.paused || next.input.suspended || next.input.fetchAction?.id !== active.intentId)) {
      cancelActive();
    }
    if (releaseAwaiting && (newAppearance || next.input.paused || next.input.suspended || next.input.fetchAction?.id !== releaseAwaiting.intentId)) {
      cancelReleaseAwaiting();
    }
    if (
      classicSemantic
      && (next.motion || next.input.paused || next.input.suspended
        || next.input.classicRevision !== classicSemantic.request.presentationId
        || next.input.semanticAction?.id !== classicSemantic.request.id)
    ) {
      finishClassicSemantic(classicSemantic, "cancelled", false);
    }
    const contextKey = resolveContextKey(next.input, (next.motion ?? committed)?.assets.metadata.version ?? 1);
    if (semanticContext !== contextKey) {
      semanticContext = contextKey;
      poseRest = null;
      contextAnimations.clear();
    }
    if (!next.motion) {
      clearCandidateTimer();
      candidate = null;
      committed = null;
      cancelActive();
      player.clear();
      const action = next.input.semanticAction;
      if (action?.format === "classic" && !seenSemanticActions.has(action.id)) {
        recordSeenAction(seenSemanticActions, action.id);
        const item: ActiveClassicSemanticItem = { request: action, epoch: next.input.epoch, id: ++playbackId };
        classicSemantic = item;
        const valid = action.snapshotId === next.input.classicRevision
          && action.presentationId === next.input.classicRevision
          && !next.input.paused
          && !next.input.suspended
          && !reducedMotion
          && !drag
          && !movement
          && !plugin
          && !activity
          && isClassicActivityTarget(action);
        if (!valid || !playExternalActivity) {
          finishClassicSemantic(item, "cancelled", false);
        } else {
          onVisibility?.({ drag: false, plugin: false, activity: "classic", motion: false, suspended: false });
          playExternalActivity({ ...action, generation: action.id }, (outcome) => {
            if (classicSemantic !== item) return;
            if (outcome === "started") {
              onResult({
                epoch: item.epoch,
                snapshotId: action.snapshotId,
                presentationId: action.presentationId,
                outfitId: action.outfitId,
                playbackId: item.id,
                intentId: action.id,
                outcome,
              });
            } else if (outcome === "completed" || outcome === "failed" || outcome === "cancelled") {
              finishClassicSemantic(item, outcome);
            }
          });
        }
      }
      onVisibility?.({
        drag: Boolean(drag),
        plugin,
        activity: classicSemantic ? "classic" : activity?.request.format ?? null,
        motion: false,
        suspended: next.input.suspended,
      });
      return true;
    }

    if (newAppearance) {
      clearCandidateTimer();
      if (active && candidate && active.appearance.presentationId === candidate.appearance.presentationId) cancelActive();
      candidate = { appearance: next.motion, remaining: 5000, eligibleSince: null, deferredReason: null };
    }

    const fetchAction = next.input.fetchAction;
    if (fetchAction && !seenSemanticActions.has(fetchAction.id)) {
      recordSeenAction(seenSemanticActions, fetchAction.id);
      const matches = committed
        && fetchAction.snapshotId === committed.assets.snapshotId
        && fetchAction.presentationId === committed.presentationId
        && fetchAction.outfitId === committed.outfitId;
      const resolvedFetch = matches && committed
        ? resolveFetchAnimationTarget(fetchAction, committed, bindings(committed), flipped)
        : null;
      if (
        committed
        && resolvedFetch
        && !drag
        && !next.input.paused
        && !next.input.suspended
        && !reducedMotion
        && !candidate
      ) {
        if (activity) finishActivity(activity, "cancelled", false);
        pendingVariation = null;
        const isWalk = committed.assets.metadata.animations[resolvedFetch.animation]?.play === "loop";
        start({
          kind: "fetch",
          key: resolvedFetch.stage,
          intentId: fetchAction.id,
          animation: resolvedFetch.animation,
          appearance: committed,
          epoch: next.input.epoch,
        }, false, isWalk ? fetchAction.passes ?? 1 : undefined);
      } else {
        onResult({
          epoch: next.input.epoch,
          snapshotId: fetchAction.snapshotId,
          presentationId: fetchAction.presentationId,
          outfitId: fetchAction.outfitId,
          playbackId: ++playbackId,
          intentId: fetchAction.id,
          outcome: "cancelled",
        });
      }
    }

    const action = next.input.semanticAction;
    if (action?.format === "motion" && !seenSemanticActions.has(action.id)) {
      recordSeenAction(seenSemanticActions, action.id);
      const animation = committed
        ? resolveSemanticMotionAnimation(action, committed, random)
        : null;
      if (
        committed
        && animation
        && !next.input.paused
        && !next.input.suspended
        && !reducedMotion
        && !drag
        && !movement
        && !plugin
        && !activity
        && !candidate
        && active?.kind !== "event"
      ) {
        pendingVariation = null;
        start({ kind: "semantic", key: action.actionId, intentId: action.id, animation, appearance: committed, epoch: next.input.epoch });
      } else {
        onResult({
          epoch: next.input.epoch,
          snapshotId: action.snapshotId,
          presentationId: action.presentationId,
          outfitId: action.outfitId,
          playbackId: ++playbackId,
          intentId: action.id,
          outcome: "cancelled",
        });
      }
    }

    const event = next.input.event;
    if (event && !seenEvents.has(event.id)) {
      recordSeenAction(seenEvents, event.id);
      const appearance = committed ?? candidate?.appearance ?? null;
      const variants = appearance
        ? motionReactionEventVariants(appearance.assets.metadata.version ?? 1, bindings(appearance), event.reaction)
        : undefined;
      const candidateAllowsEvent = !candidate || !committed || candidate.appearance.reason === "scheduled";
      const chosenAnimation = variants?.length ? choose(variants) : null;
      if (
        appearance
        && !reducedMotion
        && !next.input.paused
        && !next.input.suspended
        && !drag
        && !plugin
        && active?.kind !== "fetch"
        && !(active?.kind === "event" && active.key === event.reaction)
        && chosenAnimation
        && candidateAllowsEvent
      ) {
        start({ kind: "event", key: event.reaction, intentId: event.id, animation: chosenAnimation, appearance, epoch: next.input.epoch });
      } else if (appearance) {
        send(appearance, ++playbackId, "cancelled", event.id);
      }
    }

    reconcile(epochChanged);
    return true;
  }

  function setDragDirection(value: unknown): void {
    const next = value === "run-left" ? "left" : value === "run-right" ? "right" : null;
    if (next === drag) return;
    drag = next;
    if (next) {
      cancelReleaseAwaiting();
      pendingVariation = null;
      if (activity) finishActivity(activity, "cancelled", false);
      if (classicSemantic) finishClassicSemantic(classicSemantic, "cancelled", false);
    }
    reconcile(true);
  }

  function setMotionState(value: unknown, strollPasses?: unknown): void {
    const next = value === "run-left" ? "left" : value === "run-right" ? "right" : null;
    if (next === movement) return;
    movement = next;
    if (next) {
      pendingVariation = null;
      if (activity) finishActivity(activity, "cancelled", false);
      if (classicSemantic) finishClassicSemantic(classicSemantic, "cancelled", false);
      if (typeof strollPasses === "number" && startStroll(strollPasses)) return;
    }
    if (isTurningBack(active)) {
      if (!next) return;
      cancelActive();
    }
    reconcile(true);
  }

  /** False when something more important is on screen, or nothing may play right now. */
  function startStroll(passes: number): boolean {
    if (reducedMotion || candidate || snapshot?.input.paused) return false;
    const target = desired(committed);
    if (target?.kind !== "movement") return false;
    cancelTransition();
    start(target, false, passes);
    return true;
  }

  function setFlipped(value: unknown): void {
    const next = Boolean(value);
    if (next === flipped) return;
    flipped = next;
    reconcile(true);
  }

  function setPlugin(value: unknown): void {
    plugin = Boolean(value);
    if (plugin) {
      cancelReleaseAwaiting();
      pendingVariation = null;
      if (activity) finishActivity(activity, "cancelled", false);
      if (classicSemantic) finishClassicSemantic(classicSemantic, "cancelled", false);
    }
    reconcile(true);
  }

  function canAdmitActivity(origin: "automatic" | "user"): boolean {
    const input = snapshot?.input;
    const semantic = input?.semanticState != null || Boolean(input?.semanticAction);
    return Boolean(
      input
      && (origin === "user" || (!semantic && !classicSemantic && active?.kind !== "semantic" && !activity))
      && (!snapshot?.motion || input.context === "idle" || origin === "user")
      && (origin === "user" || (!input.fetchAction && active?.kind !== "fetch"))
      && !input.paused
      && !input.suspended
      && !reducedMotion
      && !drag
      && !movement
      && !plugin
      && active?.kind !== "event"
      && !candidate,
    );
  }

  function startActivity(request: ActivityRequest | null | undefined): boolean {
    if (
      !request
      || request.kind !== "play"
      || (request.origin !== "automatic" && request.origin !== "user")
      || !Number.isSafeInteger(request.generation)
      || request.generation <= 0
      || request.generation <= latestActivityGeneration
    ) {
      return false;
    }
    latestActivityGeneration = request.generation;
    if (request.origin === "user") cancelReleaseAwaiting();
    pendingVariation = null;
    const targetValid = request.format === "classic"
      ? isClassicActivityTarget(request)
      : request.format === "motion" && isMotionActivityTarget(request);
    if (!canAdmitActivity(request.origin) || !targetValid || typeof request.activityId !== "string" || !request.activityId || !snapshot) {
      activityResult(request, "cancelled");
      reconcile(true);
      return false;
    }
    if (classicSemantic) finishClassicSemantic(classicSemantic, "cancelled", false);
    if (activity) finishActivity(activity, "cancelled", false);
    cancelActive();
    if (request.format === "classic") {
      const item: ActiveClassicActivityItem = {
        kind: "activity",
        request,
        started: false,
        appearance: committed,
        epoch: snapshot.input.epoch,
        animation: request.animation,
        id: ++playbackId,
      };
      activity = item;
      onVisibility?.({ drag: false, plugin, activity: "classic", motion: false, suspended: false });
      playExternalActivity?.(request, (outcome) => {
        if (activity !== item) return;
        if (outcome === "started") {
          if (!item.started) {
            item.started = true;
            activityResult(request, outcome);
          }
        } else if (outcome === "completed" || outcome === "cancelled" || outcome === "failed") {
          finishActivity(item, outcome);
        }
      });
    } else {
      if (!committed) {
        activityResult(request, "cancelled");
        reconcile(true);
        return false;
      }
      const item: ActivePlaybackItem & { readonly request: Extract<ActivityRequest, { readonly format: "motion" }> } = {
        kind: "activity",
        request,
        startedAt: now(),
        started: false,
        phase: null,
        appearance: committed,
        epoch: snapshot.input.epoch,
        animation: request.animation,
        id: ++playbackId,
      };
      activity = item;
      active = item;
      onVisibility?.({ drag: false, plugin, activity: "motion", motion: true, suspended: false });
      playPhase(item, "intro");
    }
    return true;
  }

  function cancelActivity(generation: number): void {
    if (!Number.isSafeInteger(generation) || generation <= 0) return;
    latestActivityGeneration = Math.max(latestActivityGeneration, generation);
    if (activity?.request.generation === generation) finishActivity(activity, "cancelled");
  }

  function offerVariation(): boolean {
    if (
      reducedMotion
      || pendingVariation
      || activity
      || candidate
      || !committed
      || !snapshot
      || snapshot.input.semanticState != null
      || snapshot.input.context !== "idle"
      || snapshot.input.paused
      || snapshot.input.suspended
      || drag
      || movement
      || plugin
      || active?.kind !== "context"
      || active.key !== "idle"
      || active.isIdleVariation
    ) {
      return false;
    }
    const variants = bindings(committed).idle;
    if (variants.length < 2) return false;
    const alternateVariants = variants.slice(1);
    const lastChoice = lastIdleVariation.get(committed.presentationId);
    const choice = choose(alternateVariants, alternateVariants.length > 1 ? lastChoice : undefined);
    if (!choice) return false;
    pendingVariation = { presentationId: committed.presentationId, animation: choice };
    return true;
  }

  function refresh(): void {
    player.mount();
    reconcile();
  }

  function setReducedMotion(value: unknown): void {
    const next = Boolean(value);
    if (next === reducedMotion || disposed) return;
    reducedMotion = next;
    pendingVariation = null;
    if (next) {
      cancelReleaseAwaiting();
      if (activity) finishActivity(activity, "cancelled", false);
      if (classicSemantic) finishClassicSemantic(classicSemantic, "cancelled", false);
      cancelActive();
      reconcile(true);
    } else if (!snapshot?.input.paused) {
      cancelActive();
      reconcile(true);
    }
  }

  function dispose(): void {
    if (disposed) return;
    cancelReleaseAwaiting();
    if (activity) finishActivity(activity, "cancelled", false);
    if (classicSemantic) finishClassicSemantic(classicSemantic, "cancelled", false);
    clearCandidateTimer();
    cancelActive();
    candidate = null;
    disposed = true;
    player.dispose();
  }

  function isMotionCovered(): boolean {
    return Boolean(plugin || classicSemantic || activity?.request.format === "classic") && !drag;
  }

  function hitTest(x: number, y: number): boolean | null {
    return isMotionCovered() ? null : player.hitTest(x, y);
  }

  function readArtwork(): PetArtworkView | null {
    return isMotionCovered() ? null : player.readArtwork();
  }

  return {
    update,
    setDragDirection,
    setMotionState,
    setFlipped,
    setPlugin,
    setReducedMotion,
    startActivity,
    cancelActivity,
    offerVariation,
    refresh,
    dispose,
    hitTest,
    readArtwork,
  };
}
