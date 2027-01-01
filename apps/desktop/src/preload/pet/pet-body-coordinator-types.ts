import {
  hasCompanionBindings,
  motionReactionContextVariants,
  type MotionAnimation,
  type MotionBindings,
  type MotionContextReaction,
  type MotionEventReaction,
  type MotionPetMetadata,
  type MotionVariant,
  type MotionVersion,
} from "@open-pets/pet-format/motion";
import { resolveCompanionAppearance } from "@open-pets/pet-format/companion";
import type { MotionAppearance, MotionPetBodyMetadata, PetMotionPlayer } from "./pet-motion-player.js";
import type { NativePetActivityOutcome } from "./pet-activity-player.js";
import type { PetArtworkView } from "./pet-head-anchor.js";
import type { PetFeelings } from "../../pets/pet-body-contract.js";

export type BodyOutcome = "started" | "completed" | "cancelled" | "failed" | "deferred";

export interface BodyPlaybackResult {
  readonly epoch: string;
  readonly snapshotId: string;
  readonly presentationId: string;
  readonly outfitId: string;
  readonly playbackId: number;
  readonly intentId?: string;
  readonly outcome: BodyOutcome;
}

export interface BodyVisibilityState {
  readonly drag: boolean;
  readonly plugin: boolean;
  readonly activity: "classic" | "motion" | null;
  readonly motion: boolean;
  readonly suspended: boolean;
}

export interface FetchActionInput {
  readonly id: string;
  readonly stage: "pickup" | "release" | "chaseLeft" | "chaseRight" | "carryLeft" | "carryRight";
  /** Whole loops a walk plays between its intro and outro. */
  readonly passes?: number;
  readonly snapshotId: string;
  readonly presentationId: string;
  readonly outfitId: string;
}

export interface SemanticActionInput {
  readonly id: string;
  readonly format: "classic" | "motion";
  readonly snapshotId: string;
  readonly presentationId: string;
  readonly outfitId: string;
  readonly actionId: string;
  readonly animation?: string;
  readonly imageUrl?: string;
  readonly frameCount?: number;
  readonly fps?: number;
  readonly scale?: number;
}

export interface PetBodyStateSnapshot {
  readonly input: {
    readonly epoch: string;
    readonly revision: number;
    readonly context: MotionContextReaction | "idle";
    readonly paused: boolean;
    readonly suspended: boolean;
    readonly feelings?: PetFeelings;
    readonly semanticState?: string | null;
    readonly semanticAction?: SemanticActionInput | null;
    readonly fetchAction?: FetchActionInput | null;
    readonly classicRevision?: string;
    readonly event?: { readonly id: string; readonly reaction: MotionEventReaction } | null;
  };
  readonly motion: MotionAppearance | null;
}

export interface MotionActivityTarget {
  readonly epoch: string;
  readonly snapshotId: string;
  readonly presentationId: string;
  readonly outfitId: string;
}

export type ActivityRequest =
  | {
      readonly kind: "play";
      readonly origin: "automatic" | "user";
      readonly format: "classic";
      readonly generation: number;
      readonly activityId: string;
      readonly animation?: string;
      readonly imageUrl: string;
      readonly frameCount: number;
      readonly fps: number;
      readonly scale: number;
    }
  | {
      readonly kind: "play";
      readonly origin: "automatic" | "user";
      readonly format: "motion";
      readonly generation: number;
      readonly activityId: string;
      readonly animation: string;
      readonly target: MotionActivityTarget;
    };

export interface ActivityResultPayload {
  readonly format: "classic" | "motion";
  readonly generation: number;
  readonly activityId: string;
  readonly target?: MotionActivityTarget;
  readonly outcome: BodyOutcome;
}

export interface ExternalActivityCommand {
  readonly generation: string | number;
  readonly imageUrl?: string;
  readonly frameCount?: number;
  readonly fps?: number;
  readonly scale?: number;
}

export interface PetBodyCoordinatorOptions<TTimer = unknown> {
  readonly player: PetMotionPlayer;
  readonly now: () => number;
  readonly random: () => number;
  readonly setTimeout?: (callback: () => void, delayMs: number) => TTimer;
  readonly clearTimeout?: (timer: TTimer) => void;
  readonly onResult: (result: BodyPlaybackResult) => void;
  readonly onVisibility?: (state: BodyVisibilityState) => void;
  readonly onActivityResult?: (result: ActivityResultPayload) => void;
  readonly playExternalActivity?: (
    command: ExternalActivityCommand,
    onOutcome: (outcome: NativePetActivityOutcome) => void,
  ) => void;
  readonly stopExternalActivity?: (generation: string | number) => void;
  readonly getBindings: (metadata: MotionPetBodyMetadata, outfitId: string) => MotionBindings;
}

export interface PetBodyCoordinator {
  update(next: PetBodyStateSnapshot | null | undefined): boolean;
  setDragDirection(value: unknown): void;
  /** With `strollPasses` the walk turns, takes that many strides and turns back by itself. */
  setMotionState(value: unknown, strollPasses?: unknown): void;
  setFlipped(value: unknown): void;
  setPlugin(value: unknown): void;
  setReducedMotion(value: unknown): void;
  startActivity(request: ActivityRequest | null | undefined): boolean;
  cancelActivity(generation: number): void;
  offerVariation(): boolean;
  refresh(): void;
  dispose(): void;
  hitTest(x: number, y: number): boolean | null;
  /** The Motion frame on screen, or null while other artwork covers it. */
  readArtwork(): PetArtworkView | null;
}

export interface PlaybackTarget {
  readonly kind: "context" | "drag" | "movement" | "event" | "semantic" | "fetch" | "activity";
  readonly key?: string;
  readonly animation: string;
  readonly appearance: MotionAppearance;
  readonly epoch: string;
  readonly intentId?: string;
  readonly isIdleVariation?: boolean;
  readonly still?: boolean;
  readonly deadline?: number;
  readonly request?: Extract<ActivityRequest, { readonly format: "motion" }>;
}

export interface ActivePlaybackItem extends PlaybackTarget {
  readonly id: number;
  readonly startedAt: number;
  started: boolean;
  /** The pose has been shown long enough, and its outro leads into a quiet rest. */
  settling?: boolean;
  /** Loops a fetch walk or a stroll still has to play before it slows down. */
  walkPassesLeft?: number;
  /** A finished fetch stage holds its last frame until the game moves on. */
  finished?: boolean;
  phase: "intro" | "body" | "outro" | null;
}

export interface PendingAppearanceCandidate {
  readonly appearance: MotionAppearance;
  remaining: number;
  eligibleSince: number | null;
  deferredReason: string | null;
}

export interface ActiveClassicSemanticItem {
  readonly request: SemanticActionInput;
  readonly epoch: string;
  readonly id: number;
}

export interface ActiveClassicActivityItem {
  readonly kind: "activity";
  readonly request: Extract<ActivityRequest, { readonly format: "classic" }>;
  started: boolean;
  readonly appearance: MotionAppearance | null;
  readonly epoch: string;
  readonly animation: string | undefined;
  readonly id: number;
}

export function asTimerHandle<TTimer>(handle: ReturnType<typeof globalThis.setTimeout>): TTimer {
  return handle as unknown as TTimer;
}

export function chooseMotionVariant(
  variants: readonly MotionVariant[] | undefined,
  random: () => number,
  avoid?: string,
): string | null {
  if (!variants?.length) return null;
  const eligible = variants.length > 1
    ? variants.filter((variant) => variant.animation !== avoid)
    : variants;
  const total = eligible.reduce((sum, variant) => sum + (variant.weight ?? 1), 0);
  let point = random() * total;
  for (const variant of eligible) {
    point -= variant.weight ?? 1;
    if (point < 0) return variant.animation;
  }
  return eligible[eligible.length - 1]?.animation ?? null;
}

export function samePlaybackTarget(a: PlaybackTarget | null, b: PlaybackTarget | null): boolean {
  return Boolean(
    a && b
    && a.kind === b.kind
    && a.key === b.key
    && a.animation === b.animation
    && a.appearance.presentationId === b.appearance.presentationId
    && a.epoch === b.epoch
    && a.still === b.still,
  );
}

export function resolveClipIdForPhase(
  animation: MotionAnimation,
  phase: "intro" | "body" | "outro",
): string | undefined {
  if (phase === "intro") return animation.intro;
  if (phase === "outro") return animation.outro;
  return animation.play === "loop" ? animation.loop : animation.clip;
}

export function recordSeenAction(seen: Set<string>, id: string): void {
  seen.add(id);
  if (seen.size > 1024) {
    const oldest = seen.values().next().value;
    if (oldest !== undefined) seen.delete(oldest);
  }
}

export function isValidClassicStripSpec(request: {
  readonly imageUrl?: unknown;
  readonly frameCount?: unknown;
  readonly fps?: unknown;
  readonly scale?: unknown;
}): boolean {
  return (
    typeof request.imageUrl === "string"
    && request.imageUrl.startsWith("data:image/webp;base64,")
    && typeof request.frameCount === "number"
    && Number.isInteger(request.frameCount)
    && request.frameCount >= 4 && request.frameCount <= 32
    && typeof request.fps === "number"
    && Number.isInteger(request.fps)
    && request.fps >= 1 && request.fps <= 12
    && typeof request.scale === "number" && Number.isFinite(request.scale) && request.scale > 0
  );
}

const oppositeFetchStages: Readonly<Partial<Record<FetchActionInput["stage"], FetchActionInput["stage"]>>> = {
  chaseLeft: "chaseRight",
  chaseRight: "chaseLeft",
  carryLeft: "carryRight",
  carryRight: "carryLeft",
};

export function resolveFetchAnimationTarget(
  fetchAction: FetchActionInput,
  committed: MotionAppearance,
  mapping: MotionBindings,
  flipped: boolean,
): { readonly stage: FetchActionInput["stage"]; readonly animation: string } | null {
  const fetch = mapping.fetch;
  if (!fetch) return null;
  const stage = flipped ? (oppositeFetchStages[fetchAction.stage] ?? fetchAction.stage) : fetchAction.stage;
  const animation = stage === "chaseLeft"
    ? mapping.movement.left
    : stage === "chaseRight"
      ? mapping.movement.right
      : fetch[stage];
  const expected = stage === "pickup" || stage === "release" ? "once" : "loop";
  if (!animation || committed.assets.metadata.animations[animation]?.play !== expected) {
    return null;
  }
  return { stage, animation };
}

export function resolveSemanticMotionAnimation(
  action: SemanticActionInput,
  committed: MotionAppearance,
  random: () => number,
): string | null {
  if (
    action.snapshotId !== committed.assets.snapshotId
    || action.presentationId !== committed.presentationId
    || action.outfitId !== committed.outfitId
  ) {
    return null;
  }
  const resolved = resolveCompanionAppearance({
    package: { format: "motion", metadata: committed.assets.metadata as unknown as MotionPetMetadata },
    outfitId: committed.outfitId,
    companionId: "",
    appearanceRevision: committed.presentationId,
  });
  const actionLookup = (
    resolved.actions as Readonly<Record<string, { readonly format: "motion"; readonly variants: readonly MotionVariant[] } | undefined>>
  )[action.actionId];
  const animation = actionLookup?.format === "motion"
    ? chooseMotionVariant(actionLookup.variants, random)
    : null;
  if (!animation || committed.assets.metadata.animations[animation]?.play !== "once") {
    return null;
  }
  return animation;
}

/**
 * Names what the pet is holding. A pet with moods has one pose for all work and
 * one for all waiting, so an agent going from thinking to editing keeps its
 * pose instead of starting the same clip over.
 */
export function resolveContextKey(
  input: Pick<PetBodyStateSnapshot["input"], "context" | "semanticState">,
  version: MotionVersion,
): string {
  if (input.semanticState != null) return `semantic:${input.semanticState}`;
  if (input.context === "idle" || !hasCompanionBindings(version)) return input.context;
  return input.context === "waiting" ? "semantic:listening" : "semantic:processing";
}

export function resolveContextPlaybackTarget(options: {
  readonly snapshot: PetBodyStateSnapshot | null;
  readonly appearance: MotionAppearance;
  readonly mapping: MotionBindings;
  readonly contextAnimations: Map<string, string>;
  readonly random: () => number;
}): PlaybackTarget | null {
  const { snapshot, appearance, mapping, contextAnimations, random } = options;
  if (!snapshot) return null;
  const context = snapshot.input.context;
  const semantic = snapshot.input.semanticState ?? null;
  const identity = appearance.presentationId;
  const version = appearance.assets.metadata.version ?? 1;
  const statesMap = mapping.states as Readonly<Record<string, readonly MotionVariant[] | undefined>> | undefined;
  const variants = semantic !== null
    ? (hasCompanionBindings(version) ? statesMap?.[semantic] : null) ?? mapping.idle
    : motionReactionContextVariants(version, mapping, context);
  if (!contextAnimations.has(identity)) {
    const picked = context === "idle"
      ? (variants[0]?.animation ?? null)
      : chooseMotionVariant(variants, random);
    if (picked) contextAnimations.set(identity, picked);
  }
  const animation = contextAnimations.get(identity);
  if (!animation) return null;
  return {
    kind: "context",
    key: resolveContextKey(snapshot.input, version),
    animation,
    appearance,
    epoch: snapshot.input.epoch,
  };
}
