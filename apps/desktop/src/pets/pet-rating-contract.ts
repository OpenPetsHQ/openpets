/**
 * Shared pure contract for OpenPets paw ratings (1-5 paws) and curated vibe tags.
 * Mirrors `web/studio/studio/accounts/insights.py` (`PET_RATING_TAGS`, Bayesian weights).
 */

export const petRatingTagIds = [
  "smooth_motion",
  "cozy_vibe",
  "expressive",
  "great_outfits",
  "funny_tricks",
  "coding_buddy",
] as const;

export type PetRatingTagId = (typeof petRatingTagIds)[number];

export const maxPetRatingTags = 3;
export const minVisibleCardRatingCount = 3;

const petRatingTagSet: ReadonlySet<string> = new Set(petRatingTagIds);
const bayesianPriorMean = 4.2;
const bayesianPriorWeight = 3;

export type PetRatingDistribution = readonly [number, number, number, number, number];

export interface PetRatingTagCount {
  readonly id: PetRatingTagId;
  readonly count: number;
}

export interface PetRatingSummary {
  readonly average: number | null;
  readonly count: number;
  readonly distribution: PetRatingDistribution;
  readonly topTags: readonly PetRatingTagCount[];
}

export interface PersistedPetRating {
  readonly paws: number;
  readonly tags: readonly PetRatingTagId[];
  readonly updatedAt: number;
}

export function isPetRatingTagId(value: unknown): value is PetRatingTagId {
  return typeof value === "string" && petRatingTagSet.has(value);
}

/** Deduplicate and clamp a list of vibe tag IDs to the canonical allowlist (max 3). */
export function normalizePetRatingTags(value: unknown): readonly PetRatingTagId[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<PetRatingTagId>();
  const normalized: PetRatingTagId[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!isPetRatingTagId(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
    if (normalized.length >= maxPetRatingTags) break;
  }
  return normalized;
}

/**
 * Bayesian-smoothed paw score so a single 5-paw vote cannot outrank a pet with
 * many strong ratings. Returns 0 when unrated so unrated pets sort after rated ones.
 */
export function bayesianPawRatingScore(
  average: number | null | undefined,
  count: number | undefined,
): number {
  if (typeof average !== "number" || !Number.isFinite(average) || typeof count !== "number" || count <= 0) {
    return 0;
  }
  return (
    (count / (count + bayesianPriorWeight)) * average
    + (bayesianPriorWeight / (count + bayesianPriorWeight)) * bayesianPriorMean
  );
}
