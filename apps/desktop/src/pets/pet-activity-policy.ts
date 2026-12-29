import type { PetActivityIdentity } from "@open-pets/pet-format/activities";
import type { PetLiveliness } from "../state/app-state-core.js";

export interface WaitRange {
  readonly minMs: number;
  readonly maxMs: number;
}

export interface IdlePacing {
  /** Quiet time between tricks the pet does by itself. */
  readonly trickWait: WaitRange;
  /** Quiet time between quiet idle variations. */
  readonly variationWait: WaitRange;
  /** How long one trick rests before the pet may repeat it by itself. */
  readonly trickCooldownMs: number;
}

export const idlePacing: Readonly<Record<PetLiveliness, IdlePacing>> = {
  calm: {
    trickWait: { minMs: 120_000, maxMs: 240_000 },
    variationWait: { minMs: 45_000, maxMs: 110_000 },
    trickCooldownMs: 300_000,
  },
  normal: {
    trickWait: { minMs: 60_000, maxMs: 120_000 },
    variationWait: { minMs: 15_000, maxMs: 30_000 },
    trickCooldownMs: 180_000,
  },
  lively: {
    trickWait: { minMs: 30_000, maxMs: 60_000 },
    variationWait: { minMs: 8_000, maxMs: 16_000 },
    trickCooldownMs: 90_000,
  },
};

/** A pet that was just dragged, spoke, or walked settles this long before it acts by itself. */
export const trickSettleMs = 10_000;
export const variationSettleMs = 4_000;

/**
 * Pets without a saved preference run all declared tricks automatically; once
 * the user changes any toggle, the saved list (including `[]`) is authoritative.
 */
export function resolveEnabledPetActivityIds(
  activities: readonly PetActivityIdentity[],
  savedIds: readonly string[] | undefined,
): readonly string[] {
  if (savedIds === undefined) {
    return activities.map((activity) => activity.id);
  }
  const installedIds = new Set(activities.map((activity) => activity.id));
  return savedIds.filter((id) => installedIds.has(id));
}

/** A full package replacement may remove ids that still exist in saved preferences. */
export function updateEnabledPetActivityIds(
  activities: readonly PetActivityIdentity[],
  savedIds: readonly string[] | undefined,
  activityId: string,
  enabled: boolean,
): readonly string[] {
  const installedIds = new Set(activities.map((activity) => activity.id));
  if (!installedIds.has(activityId)) throw new Error("Unknown pet activity.");
  const currentIds = resolveEnabledPetActivityIds(activities, savedIds);
  return enabled
    ? [...new Set([...currentIds, activityId])]
    : currentIds.filter((id) => id !== activityId);
}

export function drawWaitMs(range: WaitRange, random: () => number): number {
  const clamped = Math.max(0, Math.min(1, random()));
  return range.minMs + Math.floor(clamped * (range.maxMs - range.minMs));
}

export function selectIdlePetActivity<T extends PetActivityIdentity>(
  activities: readonly T[],
  enabledIds: readonly string[],
  lastPlayedAt: ReadonlyMap<string, number>,
  lastActivityId: string | null,
  cooldownMs: number,
  now: number,
  random: () => number,
): T | null {
  const enabled = activities.filter((activity) => enabledIds.includes(activity.id));
  const candidates = enabled.filter((activity) => {
    const previous = lastPlayedAt.get(activity.id);
    return (previous === undefined || now - previous >= cooldownMs)
      && (enabled.length === 1 || activity.id !== lastActivityId);
  });
  if (candidates.length === 0) return null;
  const index = Math.min(candidates.length - 1, Math.floor(Math.max(0, random()) * candidates.length));
  return candidates[index] ?? null;
}

/** Preserve explicit empty lists so turning all tricks off survives reload. */
export function normalizePetActivityPreferences(value: unknown): Readonly<Record<string, readonly string[]>> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const entries: Array<[string, string[]]> = [];
  for (const [petId, ids] of Object.entries(value)) {
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(petId) || !Array.isArray(ids)) continue;
    const normalized = [...new Set(ids.filter((id): id is string => typeof id === "string" && /^[a-z0-9][a-z0-9_-]{0,31}$/.test(id)))].slice(0, 16);
    entries.push([petId, normalized]);
  }
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}
