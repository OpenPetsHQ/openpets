import type { OpenPetsReaction } from "./reactions.js";
import { codexV2SpriteLayout } from "./sprite-layout.js";

export type PetMotionState = "idle" | "run-left" | "run-right";
export type UniversalSpriteState = "idle" | "running-right" | "running-left" | "waving" | "jumping" | "failed" | "waiting" | "running" | "review";
export type UserSelectableAnimationState = Exclude<UniversalSpriteState, "running-left" | "running-right">;
export type ReactionAnimationOverrides = Partial<Record<OpenPetsReaction, UserSelectableAnimationState>>;

export const waitingAnimationDurationOptions = [
  { value: 1010, label: "Normal" },
  { value: 2200, label: "Relaxed" },
] as const;
export type WaitingAnimationDurationMs = typeof waitingAnimationDurationOptions[number]["value"];
export const defaultWaitingAnimationDurationMs: WaitingAnimationDurationMs = waitingAnimationDurationOptions[0].value;

export function normalizeWaitingAnimationDurationMs(value: unknown): WaitingAnimationDurationMs {
  return waitingAnimationDurationOptions.find((option) => option.value === value)?.value ?? defaultWaitingAnimationDurationMs;
}



export interface SpriteStateDefinition {
  readonly row: number;
  readonly frames: number;
  readonly durationMs: number;
  readonly iterations?: number | "infinite";
}

export const motionToSpriteState = {
  idle: "idle",
  "run-right": "running-right",
  "run-left": "running-left",
} as const satisfies Record<PetMotionState, UniversalSpriteState>;

/**
 * Directional sprite rows are authored in unflipped space. When a pet is
 * mirrored with scaleX(-1), a directional row plays visually reversed, so a
 * flipped pet must use the opposite row to keep its on-screen direction
 * (e.g. dragging left should still show a left-facing run).
 */
export function mirrorDirectionalSpriteState(state: UniversalSpriteState): UniversalSpriteState {
  if (state === "running-left") return "running-right";
  if (state === "running-right") return "running-left";
  return state;
}

export const defaultReactionToSpriteState = {
  idle: "idle",
  thinking: "review",
  working: "running",
  editing: "running",
  running: "running",
  testing: "waiting",
  waiting: "waiting",
  waving: "waving",
  success: "jumping",
  error: "failed",
  celebrating: "jumping",
} as const satisfies Record<OpenPetsReaction, UserSelectableAnimationState>;

export const defaultPetSprite = {
  fileName: "default-pet-spritesheet.webp",
  ...codexV2SpriteLayout,
  states: {
    idle: { row: 0, frames: 6, durationMs: 5500, iterations: "infinite" },
    "running-right": { row: 1, frames: 8, durationMs: 1060 },
    "running-left": { row: 2, frames: 8, durationMs: 1060 },
    waving: { row: 3, frames: 4, durationMs: 700, iterations: 2 },
    jumping: { row: 4, frames: 5, durationMs: 840, iterations: 2 },
    failed: { row: 5, frames: 8, durationMs: 1220, iterations: 2 },
    waiting: { row: 6, frames: 6, durationMs: defaultWaitingAnimationDurationMs },
    running: { row: 7, frames: 6, durationMs: 820 },
    review: { row: 8, frames: 6, durationMs: 1030 },
  } satisfies Record<UniversalSpriteState, SpriteStateDefinition>,
} as const;

export function getConfiguredSpriteStates(waitingAnimationDurationMs: WaitingAnimationDurationMs = defaultWaitingAnimationDurationMs): Record<UniversalSpriteState, SpriteStateDefinition> {
  return {
    ...defaultPetSprite.states,
    waiting: {
      ...defaultPetSprite.states.waiting,
      durationMs: waitingAnimationDurationMs,
    },
  };
}

export function getConfiguredSpriteCacheKey(waitingAnimationDurationMs: WaitingAnimationDurationMs): string {
  return `waiting-animation-duration:${waitingAnimationDurationMs}`;
}

export function resolveReactionSpriteState(reaction: OpenPetsReaction | undefined, overrides: ReactionAnimationOverrides | undefined): UserSelectableAnimationState {
  if (!reaction) return "idle";
  return overrides?.[reaction] ?? defaultReactionToSpriteState[reaction] ?? "idle";
}

export function isLoopingSpriteState(state: UniversalSpriteState, states: Record<UniversalSpriteState, SpriteStateDefinition> = defaultPetSprite.states): boolean {
  const row = states[state];
  const iterations = row && "iterations" in row ? row.iterations : "infinite";
  return typeof iterations !== "number";
}

/**
 * Render decision for the visible sprite.
 *
 * The transient display (bubble) expires after a few seconds while a busy
 * status badge (thinking/working/editing/running/testing/waiting) survives
 * much longer. When the display reaction is gone, a badge that resolves to a
 * looping animation keeps the pet visibly animated; a badge that resolves to
 * a finite one-shot (success/error/waving/celebrating, or a user override to
 * one) falls back to idle so terminal reactions stay bounded.
 */
export function resolveEffectiveSpriteState(
  displayReaction: OpenPetsReaction | undefined,
  badgeReaction: OpenPetsReaction | undefined,
  overrides?: ReactionAnimationOverrides,
  states: Record<UniversalSpriteState, SpriteStateDefinition> = defaultPetSprite.states,
): UserSelectableAnimationState {
  if (displayReaction) {
    return resolveReactionSpriteState(displayReaction, overrides);
  }
  if (!badgeReaction || badgeReaction === "idle") {
    return "idle";
  }
  const badgeState = resolveReactionSpriteState(badgeReaction, overrides);
  if (badgeState === "idle" || !isLoopingSpriteState(badgeState, states)) {
    return "idle";
  }
  return badgeState;
}
