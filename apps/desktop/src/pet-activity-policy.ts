import type { PetActivityIdentity } from "@open-pets/pet-format/activities";

export const activityIdleDelayMs = 60_000;
export const activityCooldownMs = 300_000;
export const idleVariationMinDelayMs = 45_000;
export const idleVariationMaxDelayMs = 110_000;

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

export function nextActivityOpportunityMs(random: () => number): number {
  return activityIdleDelayMs + 60_000 + Math.floor(Math.max(0, Math.min(1, random())) * 120_000);
}

export function nextIdleVariationMs(random: () => number): number {
  const clamped = Math.max(0, Math.min(1, random()));
  return idleVariationMinDelayMs + Math.floor(clamped * (idleVariationMaxDelayMs - idleVariationMinDelayMs));
}

export function selectIdlePetActivity<T extends PetActivityIdentity>(
  activities: readonly T[],
  enabledIds: readonly string[],
  lastPlayedAt: ReadonlyMap<string, number>,
  lastActivityId: string | null,
  now: number,
  random: () => number,
): T | null {
  const enabled = activities.filter((activity) => enabledIds.includes(activity.id));
  const candidates = enabled.filter((activity) => {
    const previous = lastPlayedAt.get(activity.id);
    return (previous === undefined || now - previous >= activityCooldownMs)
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
