/** Public numbers about pets as Studio publishes them, shared by the main process and Control Center. */

import type { PetRatingDistribution, PetRatingSummary, PetRatingTagCount } from "./pet-rating-contract.js";

export interface CatalogPetCreator {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  /** The avatar of a Studio creator; catalog creators have none. */
  readonly avatarUrl?: string | null;
}

export interface CatalogPetInsights {
  readonly downloads: number;
  readonly views: number;
  readonly hearts: number;
  /** How much people have been into the pet lately. */
  readonly hot?: number;
  readonly ratingAverage?: number | null;
  readonly ratingCount?: number;
  readonly ratingDistribution?: PetRatingDistribution;
  readonly topTags?: readonly PetRatingTagCount[];
  readonly creator: CatalogPetCreator | null;
}

export interface CatalogInsightsSnapshot {
  readonly available: boolean;
  readonly items: Readonly<Record<string, CatalogPetInsights>>;
  /** Pets shared in the Studio Community, by project id. */
  readonly communityItems?: Readonly<Record<string, CatalogPetInsights>>;
}

/** Which pet a public number belongs to: a catalog slug or a Studio project id. */
export interface PetInsightsTarget {
  readonly source: "catalog" | "studio";
  readonly petId: string;
}

const insightsPetIdPattern = /^[a-zA-Z0-9_-]{1,128}$/;

export function parsePetInsightsTarget(value: unknown): PetInsightsTarget | undefined {
  if (typeof value !== "object" || value === null || !("source" in value) || !("petId" in value)) return undefined;
  const { source, petId } = value;
  if (source !== "catalog" && source !== "studio") return undefined;
  if (typeof petId !== "string" || !insightsPetIdPattern.test(petId)) return undefined;
  return { source, petId };
}

const noInsights: CatalogPetInsights = { downloads: 0, views: 0, hearts: 0, creator: null };

/** The snapshot after someone rated a pet, so the new average shows without another download. */
export function withPetRatingSummary(
  snapshot: CatalogInsightsSnapshot,
  target: PetInsightsTarget,
  summary: PetRatingSummary,
): CatalogInsightsSnapshot {
  const key = target.source === "studio" ? "communityItems" : "items";
  const pets = snapshot[key] ?? {};
  return {
    ...snapshot,
    [key]: {
      ...pets,
      [target.petId]: {
        ...(pets[target.petId] ?? noInsights),
        ratingAverage: summary.average,
        ratingCount: summary.count,
        ratingDistribution: summary.distribution,
        topTags: summary.topTags,
      },
    },
  };
}
