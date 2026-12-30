import { randomUUID } from "node:crypto";
import type { MotionContextReaction, MotionEventReaction } from "@open-pets/pet-format/motion";
import { isCompanionActionId, type CompanionActionId, type CompanionActionStatus, type CompanionState } from "@open-pets/plugin-sdk/companion";
import { resolveCompanionAppearance, type ResolvedCompanionAppearance } from "@open-pets/pet-format/companion";
import type { PetPackage } from "@open-pets/pet-format/package";
import type { PetActivityAnimation } from "@open-pets/pet-format/activities";
import type { MotionActivityBodyState, MotionAppearance, MotionBodyDescriptor, PetBodyInput, PetBodyResult, PetBodySnapshot, PetFeelings, PetHeartsReason } from "./pet-body-contract.js";

export function createMotionAppearance(current: MotionAppearance | null, assets: MotionBodyDescriptor, outfitId: string, reason: MotionAppearance["reason"], retry: boolean, allocateId: () => string): MotionAppearance {
  if (!retry && current?.assets.snapshotId === assets.snapshotId && current.outfitId === outfitId) return current;
  return { assets, outfitId, reason, presentationId: allocateId() };
}

export function petBodyContext(reaction: MotionContextReaction | MotionEventReaction | "idle" | null): MotionContextReaction | "idle" | null {
  switch (reaction) {
    case "idle": case "thinking": case "working": case "editing": case "running": case "testing": case "waiting":
      return reaction;
    default:
      return null;
  }
}

/** A live pet document can accept new content regardless of its previous artwork. */
export function updateLoadedPetDocument(ready: boolean, currentSequence: number | undefined, sequence: number, url: string, update: () => void): boolean {
  if (!ready || currentSequence !== sequence || !(url.startsWith("data:text/html") || url.startsWith("file://"))) return false;
  update();
  return true;
}

export function isCurrentPetContentCommit(pending: { readonly token: string; readonly sequence: number; readonly presentationId: string | null; readonly outfitId: string | null }, currentSequence: number | undefined, payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  if (!("token" in payload) || !("presentationId" in payload) || !("outfitId" in payload)) return false;
  return pending.sequence === currentSequence && pending.token === payload.token
    && pending.presentationId === payload.presentationId && pending.outfitId === payload.outfitId;
}

/** Visibility is host-owned: an offscreen layer-shell document can be visible. */
export function createPetBodyVisibility(systemSuspended: boolean, publish: (suspended: boolean, details: { logicalVisible: boolean; systemSuspended: boolean; source: string }) => void) {
  let visible = false;
  const reconcile = (source: string) => {
    const suspended = !visible || systemSuspended;
    publish(suspended, { logicalVisible: visible, systemSuspended, source });
  };
  reconcile("initial");
  const setVisible = (next: boolean, source: string) => {
    if (visible === next) return;
    visible = next;
    reconcile(source);
  };
  return {
    isAvailable() { return visible && !systemSuspended; },
    setVisible(next: boolean, source = "host") { setVisible(next, source); },
    show(show: () => void) { show(); setVisible(true, "host-show"); },
    hide(hide: () => void) { hide(); setVisible(false, "host-hide"); },
    syncNative(read: () => { visible: boolean; minimized: boolean }, source: string) {
      const native = read();
      setVisible(native.visible && !native.minimized, source);
    },
    setSystemSuspended(next: boolean) {
      if (systemSuspended === next) return;
      systemSuspended = next;
      reconcile(next ? "system-suspend" : "system-resume");
    },
  };
}

/** Release plugin artwork ownership before delivering the replacement intent. */
export function replacePluginSpriteWithReaction(clearSprite: () => void, react: () => void): void {
  clearSprite();
  react();
}

/** Validate renderer-local OS motion preference against the active document. */
export function readPetMotionPreference(
  payload: unknown,
  authorized: boolean,
  isCurrentEpoch: (epoch: unknown) => boolean,
): boolean | null {
  if (!authorized || typeof payload !== "object" || payload === null) return null;
  if (!("epoch" in payload) || typeof payload.epoch !== "string" || !isCurrentEpoch(payload.epoch)) return null;
  if (!("reducedMotion" in payload) || typeof payload.reducedMotion !== "boolean") return null;
  return payload.reducedMotion;
}

/** Window-local semantic intent, independent of transient presentation timers. */
export function createPetBodyState(
  publish: (snapshot: PetBodySnapshot) => void,
  appearanceResult: (appearance: MotionAppearance, outcome: "started" | "deferred" | "failed") => void,
  publishActivityBody?: (state: MotionActivityBodyState | null) => void,
) {
  let input: PetBodyInput = { epoch: randomUUID(), revision: 0, context: "idle", paused: false, suspended: false };
  let artwork: "unknown" | "classic" | "motion" = "unknown";
  let motion: MotionAppearance | null = null;
  let presented: MotionAppearance | null = null;
  let classic: { package: PetPackage; outfitId: string; key: string; revision: string } | null = null;
  let appearancePending = false;
  let prepared: MotionAppearance | null = null;
  let eventAttempt: { intentId: string; presentationId: string; playbackId: number } | null = null;
  let finite: {
    id: string;
    epoch: string;
    snapshotId: string;
    presentationId: string;
    outfitId: string;
    playbackId?: number;
    onTerminal: (status: Extract<CompanionActionStatus, "completed" | "cancelled" | "failed" | "unsupported">) => void;
  } | null = null;
  let invalidatingFinite = false;
  let fetchAttempt: {
    id: string;
    epoch: string;
    appearance: MotionAppearance;
    playbackId?: number;
    onResult: (outcome: "started" | "completed" | "cancelled" | "failed") => void;
  } | null = null;
  let playbackId = 0;
  let feelingsEnabled = false;
  let needsYou = false;
  /** Hearts belong to one moment; a hidden or reloaded pet must not replay them. */
  const currentFeelings = (hearts?: PetFeelings["hearts"]): PetFeelings | undefined => {
    if (!feelingsEnabled) return undefined;
    return hearts ? { needsYou, hearts } : { needsYou };
  };
  const send = () => publish({ input, motion });
  const notifyActivityBody = () => {
    if (!motion && !presented) {
      publishActivityBody?.(null);
      return;
    }
    publishActivityBody?.({ input, committed: presented, appearancePending });
  };
  const update = (patch: Partial<PetBodyInput>) => {
    input = { ...input, ...patch, revision: input.revision + 1 };
    send();
    notifyActivityBody();
  };
  const finishFinite = (status: Extract<CompanionActionStatus, "completed" | "cancelled" | "failed" | "unsupported">, publish = true) => {
    const previous = finite;
    if (!previous) return;
    finite = null;
    try {
      if (input.semanticAction?.id === previous.id) {
        if (publish) update({ semanticAction: undefined });
        else input = { ...input, semanticAction: undefined };
      }
    } finally {
      if (!publish) invalidatingFinite = true;
      try {
        previous.onTerminal(status);
      } finally {
        if (!publish) invalidatingFinite = false;
      }
    }
  };
  const finishFetch = (outcome: "completed" | "cancelled" | "failed", publish = true) => {
    const previous = fetchAttempt;
    if (!previous) return;
    fetchAttempt = null;
    // The pet holds its last pose until the next stage starts or the game lets go of it.
    const holdsPose = outcome === "completed" && input.fetchAction?.stage !== "release";
    if (input.fetchAction?.id === previous.id && !holdsPose) {
      if (publish) update({ fetchAction: undefined });
      else input = { ...input, fetchAction: undefined };
    }
    previous.onResult(outcome);
  };
  return {
    committedMotionAppearance() {
      return !appearancePending && !input.suspended ? presented : null;
    },
    startFetchAction(
      request: Pick<NonNullable<PetBodyInput["fetchAction"]>, "id" | "stage" | "passes">,
      revision: string,
      onResult: (outcome: "started" | "completed" | "cancelled" | "failed") => void,
    ) {
      if (!presented || appearancePending || input.suspended || input.paused || presented.presentationId !== revision) {
        onResult("cancelled");
        return;
      }
      finishFinite("cancelled");
      finishFetch("cancelled");
      fetchAttempt = { id: request.id, epoch: input.epoch, appearance: presented, onResult };
      update({ fetchAction: {
        ...request,
        snapshotId: presented.assets.snapshotId,
        presentationId: revision,
        outfitId: presented.outfitId,
      } });
    },
    cancelFetchAction(id: string) {
      if (fetchAttempt?.id === id) {
        finishFetch("cancelled");
      } else if (input.fetchAction?.id === id) {
        update({ fetchAction: undefined });
      }
    },
    startFiniteAction(
      id: string,
      actionId: CompanionActionId,
      revision: string,
      onTerminal: (status: Extract<CompanionActionStatus, "completed" | "cancelled" | "failed" | "unsupported">) => void,
      prepareClassic?: (animation: PetActivityAnimation) => Promise<{ imageUrl: string; scale: number }>,
    ) {
      if (!isCompanionActionId(actionId) || !id) {
        onTerminal("unsupported");
        return;
      }
      if (!presented && classic) {
        if (invalidatingFinite || classic.revision !== revision || input.suspended || input.paused || finite) {
          onTerminal("cancelled");
          return;
        }
        const representation = resolveCompanionAppearance({
          package: classic.package, outfitId: classic.outfitId, companionId: "", appearanceRevision: revision,
        }).actions[actionId];
        if (!representation || representation.format !== "classic" || representation.kind !== "activity" || !prepareClassic) {
          onTerminal("unsupported");
          return;
        }
        const animation = representation.activity;
        const operation = {
          id, epoch: input.epoch, snapshotId: revision, presentationId: revision,
          outfitId: classic.outfitId, onTerminal,
        };
        finite = operation;
        void prepareClassic(animation).then(({ imageUrl, scale }) => {
          if (finite !== operation) return;
          update({ semanticAction: {
            format: "classic", id, actionId, snapshotId: revision, presentationId: revision,
            outfitId: operation.outfitId, imageUrl, scale, frameCount: animation.frameCount, fps: animation.fps,
          } });
        }).catch(() => {
          if (finite === operation) finishFinite("failed");
        });
        return;
      }
      if (invalidatingFinite || !presented || presented.presentationId !== revision || input.suspended || input.paused || appearancePending || finite) {
        onTerminal("cancelled");
        return;
      }
      const representation = resolveCompanionAppearance({
        package: { format: "motion", metadata: presented.assets.metadata },
        outfitId: presented.outfitId, companionId: "", appearanceRevision: revision,
      }).actions[actionId];
      if (!representation || representation.format !== "motion") {
        onTerminal("unsupported");
        return;
      }
      finite = {
        id, epoch: input.epoch, snapshotId: presented.assets.snapshotId,
        presentationId: presented.presentationId, outfitId: presented.outfitId, onTerminal,
      };
      try {
        update({ semanticAction: {
          format: "motion", id, actionId, snapshotId: presented.assets.snapshotId,
          presentationId: presented.presentationId, outfitId: presented.outfitId,
        } });
      } catch (error) {
        finishFinite("failed", false);
        throw error;
      }
    },
    cancelFiniteAction(id: string) {
      if (finite?.id === id) finishFinite("cancelled");
    },
    cancelAllFiniteActions() {
      finishFinite("cancelled", false);
    },
    committedAppearance(companionId: string): ResolvedCompanionAppearance | null {
      if (presented) {
        return resolveCompanionAppearance({
          package: { format: "motion", metadata: presented.assets.metadata },
          outfitId: presented.outfitId,
          companionId,
          appearanceRevision: presented.presentationId,
        });
      }
      if (!classic) return null;
      return resolveCompanionAppearance({
        package: classic.package,
        outfitId: classic.outfitId,
        companionId,
        appearanceRevision: classic.revision,
      });
    },
    commitClassicAppearance(petPackage: PetPackage, outfitId: string, key: string) {
      if (petPackage.format !== "classic") throw new Error("Expected Classic package");
      const revision = !presented && classic?.key === key ? classic.revision : randomUUID();
      if (classic?.revision !== revision || presented) finishFinite("cancelled", false);
      classic = { package: petPackage, outfitId, key, revision };
      presented = null;
      if (input.classicRevision !== revision) update({ classicRevision: revision });
    },
    setSemanticState(state: CompanionState | null) {
      if ((input.semanticState ?? null) !== state) update({ semanticState: state });
    },
    semanticState() {
      return input.semanticState ?? null;
    },
    setFeelingsEnabled(enabled: boolean) {
      if (feelingsEnabled === enabled) return;
      feelingsEnabled = enabled;
      update({ feelings: currentFeelings() });
    },
    setNeedsYou(next: boolean) {
      if (needsYou === next) return;
      needsYou = next;
      if (feelingsEnabled) update({ feelings: currentFeelings(input.feelings?.hearts) });
    },
    showHearts(reason: PetHeartsReason) {
      if (!feelingsEnabled || input.suspended || input.paused) return;
      update({ feelings: currentFeelings({ id: randomUUID(), reason }) });
    },
    isCurrentEpoch(epoch: unknown): boolean {
      return typeof epoch === "string" && epoch === input.epoch;
    },
    ready() {
      send();
      notifyActivityBody();
    },
    documentLost() {
      finishFetch("cancelled", false);
      finishFinite("cancelled", false);
      input = {
        ...input,
        epoch: randomUUID(),
        revision: 0,
        event: undefined,
        classicRevision: undefined,
        feelings: currentFeelings(),
      };
      artwork = motion ? "motion" : "unknown";
      presented = null;
      classic = null;
      appearancePending = motion !== null;
      eventAttempt = null;
      playbackId = 0;
      notifyActivityBody();
    },
    prepareMotionAppearance(assets: MotionBodyDescriptor, outfitId: string, reason: MotionAppearance["reason"], retry: boolean, manualCommand = false) {
      const promoteScheduled = manualCommand && reason === "manual" && motion?.reason === "scheduled";
      prepared = createMotionAppearance(motion, assets, outfitId, reason, retry || promoteScheduled, randomUUID);
      return prepared;
    },
    publishMotionAppearance(candidate: MotionAppearance) {
      if (candidate !== prepared) return false;
      prepared = null;
      artwork = "motion";
      if (motion === candidate) return true;
      finishFetch("cancelled", false);
      finishFinite("cancelled", false);
      motion = candidate;
      appearancePending = candidate !== presented;
      playbackId = 0;
      update({});
      return true;
    },
    clearMotion() {
      finishFetch("cancelled", false);
      if (motion || presented) finishFinite("cancelled", false);
      artwork = "classic";
      prepared = null;
      presented = null;
      appearancePending = false;
      eventAttempt = null;
      if (!motion && !input.event) return;
      motion = null;
      playbackId = 0;
      update({ event: undefined });
    },
    setPaused(paused: boolean) {
      if (input.paused !== paused) update({ paused });
    },
    setSuspended(suspended: boolean) {
      if (input.suspended === suspended) return;
      if (suspended) {
        finishFetch("cancelled", false);
        finishFinite("cancelled", false);
        playbackId = 0;
        input = {
          ...input,
          epoch: randomUUID(),
          revision: 0,
          event: undefined,
          feelings: currentFeelings(),
          suspended: true,
        };
        eventAttempt = null;
        send();
        notifyActivityBody();
      } else {
        update({ suspended: false });
      }
    },
    react(reaction: MotionContextReaction | MotionEventReaction | "idle") {
      if (reaction === "idle" || reaction === "thinking" || reaction === "working" || reaction === "editing" || reaction === "running" || reaction === "testing" || reaction === "waiting") {
        update({ context: reaction });
      } else if (!input.suspended && artwork !== "classic") {
        eventAttempt = null;
        update({ event: { id: randomUUID(), reaction } });
      }
    },
    result(value: unknown) {
      if (!value || typeof value !== "object") return;
      const result = value as Partial<PetBodyResult>;
      if (result.epoch !== input.epoch || !Number.isSafeInteger(result.playbackId) || (result.playbackId ?? 0) <= 0) return;
      const matches = (appearance: MotionAppearance | null) => appearance !== null && result.snapshotId === appearance.assets.snapshotId && result.presentationId === appearance.presentationId && result.outfitId === appearance.outfitId;
      const id = result.playbackId as number;
      if (fetchAttempt && result.intentId === fetchAttempt.id && result.epoch === fetchAttempt.epoch
        && result.snapshotId === fetchAttempt.appearance.assets.snapshotId
        && result.presentationId === fetchAttempt.appearance.presentationId
        && result.outfitId === fetchAttempt.appearance.outfitId) {
        if (result.outcome === "started" && fetchAttempt.playbackId === undefined) {
          fetchAttempt.playbackId = id;
          fetchAttempt.onResult("started");
        } else if ((result.outcome === "completed" || result.outcome === "cancelled" || result.outcome === "failed")
          && (result.outcome !== "completed" || fetchAttempt.playbackId !== undefined)
          && (fetchAttempt.playbackId === undefined || fetchAttempt.playbackId === id)) {
          finishFetch(result.outcome);
        }
        return;
      }
      if (finite && result.intentId === finite.id
        && result.epoch === finite.epoch
        && result.snapshotId === finite.snapshotId
        && result.presentationId === finite.presentationId
        && result.outfitId === finite.outfitId) {
        if (result.outcome === "started") {
          if (finite.playbackId === undefined) finite.playbackId = id;
        } else if ((result.outcome === "completed" || result.outcome === "cancelled" || result.outcome === "failed")
          && (result.outcome !== "completed" || finite.playbackId !== undefined)
          && (finite.playbackId === undefined || finite.playbackId === id)) {
          finishFinite(result.outcome);
        }
        return;
      }
      const requested = matches(motion);
      const wasPresented = matches(presented);
      if (!requested && !wasPresented) return;
      if (result.outcome === "started") {
        if (!requested || !motion) {
          if (wasPresented && presented && result.intentId && result.intentId === input.event?.id) {
            eventAttempt = { intentId: result.intentId, presentationId: presented.presentationId, playbackId: id };
          }
          return;
        }
        if (id < playbackId) return;
        playbackId = id;
        const bodyChanged = presented !== motion || appearancePending;
        presented = motion;
        appearancePending = false;
        if (result.intentId && result.intentId === input.event?.id) {
          eventAttempt = { intentId: result.intentId, presentationId: motion.presentationId, playbackId: id };
        }
        appearanceResult(motion, "started");
        if (bodyChanged) notifyActivityBody();
        return;
      }
      if (result.outcome === "deferred") {
        if (requested && motion) appearanceResult(motion, result.outcome);
        return;
      }
      if (result.outcome !== "completed" && result.outcome !== "cancelled" && result.outcome !== "failed") return;
      if (result.outcome === "failed" && requested && motion && presented !== motion) {
        appearancePending = false;
        appearanceResult(motion, "failed");
        notifyActivityBody();
      }
      if (result.intentId && result.intentId === input.event?.id) {
        if (eventAttempt?.intentId === result.intentId && (eventAttempt.presentationId !== result.presentationId || eventAttempt.playbackId !== id)) return;
        eventAttempt = null;
        update({ event: undefined });
      }
    },
  };
}
