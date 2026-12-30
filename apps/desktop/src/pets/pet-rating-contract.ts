/**
 * Shared pure contract for OpenPets paw ratings (1-5 paws).
 * Mirrors the Bayesian weights in `web/studio/studio/accounts/insights.py`.
 */

const bayesianPriorMean = 4.2;
const bayesianPriorWeight = 3;

export type PetRatingDistribution = readonly [number, number, number, number, number];

export interface PetRatingSummary {
  readonly average: number | null;
  readonly count: number;
  readonly distribution: PetRatingDistribution;
}

export interface PersistedPetRating {
  readonly paws: number;
  readonly updatedAt: number;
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
