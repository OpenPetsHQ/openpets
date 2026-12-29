export { defaultWaitingAnimationDurationMs, normalizeWaitingAnimationDurationMs, waitingAnimationDurationOptions, type WaitingAnimationDurationMs } from "@open-pets/pet-format/animation";

export interface OnboardingPreferenceLike {
  readonly onboardingCompleted?: unknown;
}

export const petScaleOptions = [
  { label: "XS", value: 0.35 },
  { label: "Small", value: 0.5 },
  { label: "Medium", value: 0.75 },
  { label: "Large", value: 1 },
  { label: "Huge", value: 1.25 },
] as const;
export type PetScaleValue = typeof petScaleOptions[number]["value"];
export const defaultPetScale: PetScaleValue = 0.75;
/** The retired 1.5 "Huge" maps to the largest current size instead of resetting to default. */
const retiredLargestPetScale = 1.5;

// Scale for the pinned plugin bubble (the HUD under the pet). Deliberately a
// separate preference from petScale: pet size is aesthetic, HUD size is about
// readability.
export const hudScaleOptions = [
  { label: "XS", value: 0.85 },
  { label: "Small", value: 1.1 },
  { label: "Medium", value: 1.4 },
  { label: "Large", value: 1.7 },
  { label: "Huge", value: 2 },
] as const;
export type HudScaleValue = typeof hudScaleOptions[number]["value"];
export const defaultHudScale: HudScaleValue = 1.1;

// Scale for transient speech bubbles (pet.say, reaction messages). Separate
// from hudScale: this is about reading speech, not the pinned plugin HUD.
export const bubbleScaleOptions = [
  { label: "Small", value: 0.85 },
  { label: "Normal", value: 1 },
  { label: "Large", value: 1.2 },
  { label: "Huge", value: 1.4 },
] as const;
export type BubbleScaleValue = typeof bubbleScaleOptions[number]["value"];
export const defaultBubbleScale: BubbleScaleValue = 1;

export function normalizeBubbleScale(value: unknown): BubbleScaleValue {
  return bubbleScaleOptions.find((option) => option.value === value)?.value ?? defaultBubbleScale;
}

// Text size inside speech bubbles. Unlike bubbleScale it leaves the frame,
// icons and tail alone; the bubble grows to hold the larger text.
export const bubbleTextScaleOptions = [
  { label: "Small", value: 0.9 },
  { label: "Normal", value: 1 },
  { label: "Large", value: 1.15 },
  { label: "Extra large", value: 1.3 },
] as const;
export type BubbleTextScaleValue = typeof bubbleTextScaleOptions[number]["value"];
export const defaultBubbleTextScale: BubbleTextScaleValue = 1;

export function normalizeBubbleTextScale(value: unknown): BubbleTextScaleValue {
  return bubbleTextScaleOptions.find((option) => option.value === value)?.value ?? defaultBubbleTextScale;
}

// Multiplier for how long a transient speech bubble stays visible.
export const bubbleDurationScaleOptions = [
  { label: "Short", value: 0.6 },
  { label: "Normal", value: 1 },
  { label: "Long", value: 1.75 },
  { label: "Very long", value: 2.5 },
] as const;
export type BubbleDurationScaleValue = typeof bubbleDurationScaleOptions[number]["value"];
export const defaultBubbleDurationScale: BubbleDurationScaleValue = 1;

export function normalizeBubbleDurationScale(value: unknown): BubbleDurationScaleValue {
  return bubbleDurationScaleOptions.find((option) => option.value === value)?.value ?? defaultBubbleDurationScale;
}

// Multiplier on Motion pet clip timing, applied on top of each clip's authored
// playbackRate. Breathing and sleeping ignore it. Only faster speeds are offered: activity completion deadlines
// are derived from authored durations, so slowing clips down could miss them.
export const motionPlaybackSpeedOptions = [
  { label: "1×", value: 1 },
  { label: "1.25×", value: 1.25 },
  { label: "1.5×", value: 1.5 },
  { label: "1.75×", value: 1.75 },
  { label: "2×", value: 2 },
] as const;
export type MotionPlaybackSpeedValue = typeof motionPlaybackSpeedOptions[number]["value"];
export const defaultMotionPlaybackSpeed: MotionPlaybackSpeedValue = 1;

export function normalizeMotionPlaybackSpeed(value: unknown): MotionPlaybackSpeedValue {
  return motionPlaybackSpeedOptions.find((option) => option.value === value)?.value ?? defaultMotionPlaybackSpeed;
}

// How often an idle pet changes pose or does a trick by itself. The waits behind
// each choice live in pets/pet-activity-policy.ts.
export const petLivelinessOptions = ["calm", "normal", "lively"] as const;
export type PetLiveliness = typeof petLivelinessOptions[number];
export const defaultPetLiveliness: PetLiveliness = "normal";

export function normalizePetLiveliness(value: unknown): PetLiveliness {
  return petLivelinessOptions.find((option) => option === value) ?? defaultPetLiveliness;
}

// Color scheme for transient speech bubbles. "system" follows the desktop's
// dark mode setting.
export const bubbleThemeOptions = ["light", "dark", "system"] as const;
export type BubbleTheme = typeof bubbleThemeOptions[number];
export const defaultBubbleTheme: BubbleTheme = "light";

export function normalizeBubbleTheme(value: unknown): BubbleTheme {
  return bubbleThemeOptions.find((option) => option === value) ?? defaultBubbleTheme;
}

export function getHudScaleForPetScale(petScale: PetScaleValue): HudScaleValue {
  switch (petScale) {
    case 0.35:
    case 0.5:
      return 0.85;
    case 0.75:
      return 1.1;
    case 1:
      return 1.4;
    case 1.25:
      return 1.7;
    default:
      return normalizeHudScale(petScale);
  }
}

// On-pet assistant buttons (chat launcher + talk button): which corner of the
// pet they sit in and how large they render. Labels live in the locale catalog
// (`settings.assistant.buttons.*`).
export type PetButtonsPosition = "right" | "left";
export const defaultPetButtonsPosition: PetButtonsPosition = "right";
export function normalizePetButtonsPosition(value: unknown): PetButtonsPosition {
  return value === "left" || value === "right" ? value : defaultPetButtonsPosition;
}

export type PetButtonsSize = "small" | "medium" | "large";
export const defaultPetButtonsSize: PetButtonsSize = "medium";
export function normalizePetButtonsSize(value: unknown): PetButtonsSize {
  return value === "small" || value === "medium" || value === "large" ? value : defaultPetButtonsSize;
}

/** Whether idle V2 pets follow the global cursor by default. */
export const defaultIdleCursorGazeEnabled = true;

/** Cartoon effects: sleeping Zs, hearts, and the "needs you" sign. */
export const defaultPetFeelingsEnabled = true;

export const appUpdateChannelOptions = ["stable", "beta"] as const;
export type AppUpdateChannel = typeof appUpdateChannelOptions[number];
export const defaultAppUpdateChannel: AppUpdateChannel = "stable";
export const defaultAutoUpdateApp = true;
export const defaultAutoUpdatePlugins = true;
export const defaultAutoUpdatePets = true;

export function normalizeAppUpdateChannel(value: unknown): AppUpdateChannel {
  return value === "stable" || value === "beta" ? value : defaultAppUpdateChannel;
}

export function normalizeIdleCursorGazeEnabled(value: unknown, defaultValue = defaultIdleCursorGazeEnabled): boolean {
  return typeof value === "boolean" ? value : defaultValue;
}

export const appearanceThemeOptions = ["system", "light", "dark"] as const;
export type AppearanceTheme = typeof appearanceThemeOptions[number];
export const defaultAppearanceTheme: AppearanceTheme = "system";

export function normalizeAppearanceTheme(value: unknown): AppearanceTheme {
  return appearanceThemeOptions.find((option) => option === value) ?? defaultAppearanceTheme;
}

export function normalizePetScale(value: unknown): PetScaleValue {
  if (value === retiredLargestPetScale) return 1.25;
  return petScaleOptions.find((option) => option.value === value)?.value ?? defaultPetScale;
}

export function normalizeHudScale(value: unknown): HudScaleValue {
  return hudScaleOptions.find((option) => option.value === value)?.value ?? defaultHudScale;
}

export function normalizeOnboardingCompleted(value: OnboardingPreferenceLike): boolean {
  return typeof value.onboardingCompleted === "boolean" ? value.onboardingCompleted : false;
}

export function markOnboardingCompleted<T extends { readonly preferences: Record<string, unknown> }>(state: T): T {
  return {
    ...state,
    preferences: {
      ...state.preferences,
      onboardingCompleted: true,
    },
  };
}

/**
 * Derive a stable string key for a display from its geometry.
 * Format: `"${x},${y},${width}x${height}"`.
 * Display IDs can change across reboots on some platforms, so we key on
 * physical bounds instead.
 */
export function deriveDisplayKey(bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }): string {
  return `${bounds.x},${bounds.y},${bounds.width}x${bounds.height}`;
}

export function shouldShowDefaultPetForExternalEvent(_visible: boolean, _openOnLaunch: boolean, paused: boolean): boolean {
  // Agent activity is an explicit display trigger; open-on-launch only controls startup.
  return !paused;
}

/**
 * Normalize the petConfinementEnabled preference value.
 * Default is true (confinement on). Non-boolean values fall back to the default.
 */
export function normalizePetConfinementEnabled(value: unknown, defaultValue = true): boolean {
  return typeof value === "boolean" ? value : defaultValue;
}

/**
 * Normalize the petCrossDisplayEnabled preference value.
 * Default is false (cross-display roaming off). Non-boolean values fall back to the default.
 */
export function normalizePetCrossDisplayEnabled(value: unknown, defaultValue = false): boolean {
  return typeof value === "boolean" ? value : defaultValue;
}

/**
 * Normalize the petGravityEnabled preference value.
 * Default is false (gravity off). Non-boolean values fall back to the default.
 */
export function normalizePetGravityEnabled(value: unknown, defaultValue = false): boolean {
  return typeof value === "boolean" ? value : defaultValue;
}

export const defaultPetBounciness = 0.5;
export const defaultPetFloorFriction = 0.3;

/**
 * Normalize a 0–1 pet physics preference (bounciness, floor friction).
 * Non-finite or non-number values fall back to the default; out-of-range values are clamped.
 */
export function normalizePetPhysicsFraction(value: unknown, defaultValue: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return defaultValue;
  return Math.min(Math.max(value, 0), 1);
}

const safePetIdPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;

function isSafeFlipPetId(petId: string): boolean {
  return safePetIdPattern.test(petId);
}

/**
 * Normalize per-pet horizontal flip preferences.
 * Only `true` values for valid pet IDs are retained; false is the default and is omitted.
 */
export function normalizePetHorizontalFlip(value: unknown): Readonly<Record<string, boolean>> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const normalized: Record<string, boolean> = {};
  for (const [key, rawVal] of Object.entries(value)) {
    if (!isSafeFlipPetId(key) || rawVal !== true) continue;
    normalized[key] = true;
  }
  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

/**
 * Toggle one pet's horizontal flip without affecting other pets.
 * Returns the next persisted map, or undefined when no pets remain flipped.
 */
export function togglePetHorizontalFlipMap(current: unknown, petId: string): Readonly<Record<string, boolean>> | undefined {
  if (!isSafeFlipPetId(petId)) {
    throw new Error(`Invalid pet id for horizontal flip: ${petId}`);
  }
  const next: Record<string, boolean> = { ...(normalizePetHorizontalFlip(current) ?? {}) };
  if (next[petId]) delete next[petId];
  else next[petId] = true;
  return normalizePetHorizontalFlip(next);
}
