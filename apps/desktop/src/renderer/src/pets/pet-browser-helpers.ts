/**
 * Pure formatting, insights resolution, sorting, and progress helpers for the
 * Control Center Get Pets browser and uninstalled pet detail view.
 */

import type { CatalogPetRarity } from "@open-pets/pet-format/catalog-validation";
import { rarityRank } from "@open-pets/pet-format/motion-unlocks";
import type { CatalogInsightsSnapshot, CatalogPetInsights } from "../../../pets/pet-catalog-insights.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import { bayesianPawRatingScore } from "../../../pets/pet-rating-contract.js";

export const openPetsAuthorName = "OpenPets";

export type GetPetsFormatTab = "all" | "motion" | "classic";
export type GetPetsFilter = "all" | "favorites" | "featured" | "originals";
export type GetPetsSort = "recommended" | "rarity" | "rated" | "downloads" | "loved" | "popular" | "newest";

export type ExploreAnimationGroup = "idle" | "movement" | "reactions" | "busy";
export type ExploreSpriteState =
  | "idle"
  | "walk-right"
  | "walk-left"
  | "wave"
  | "happy"
  | "failed"
  | "waiting"
  | "running"
  | "thinking";

export interface ExploreClassicAnimation {
  readonly id: ExploreSpriteState;
  readonly state: ExploreSpriteState;
  readonly group: ExploreAnimationGroup;
  readonly labelKey: string;
  readonly whenKey: string;
}

/** All 9 standard Classic sprite-atlas animations for previewing uninstalled catalog pets. */
export const catalogClassicExploreAnimations: readonly ExploreClassicAnimation[] = [
  { id: "idle", state: "idle", group: "idle", labelKey: "cc.pet.explore.anim.idle", whenKey: "cc.pet.explore.when.idle" },
  { id: "walk-right", state: "walk-right", group: "movement", labelKey: "cc.pet.explore.anim.walkRight", whenKey: "cc.pet.explore.when.walkRight" },
  { id: "walk-left", state: "walk-left", group: "movement", labelKey: "cc.pet.explore.anim.walkLeft", whenKey: "cc.pet.explore.when.walkLeft" },
  { id: "running", state: "running", group: "movement", labelKey: "cc.pet.explore.anim.running", whenKey: "cc.pet.explore.when.running" },
  { id: "wave", state: "wave", group: "reactions", labelKey: "cc.pet.explore.anim.wave", whenKey: "cc.pet.explore.when.wave" },
  { id: "happy", state: "happy", group: "reactions", labelKey: "cc.pet.explore.anim.happy", whenKey: "cc.pet.explore.when.happy" },
  { id: "failed", state: "failed", group: "reactions", labelKey: "cc.pet.explore.anim.failed", whenKey: "cc.pet.explore.when.failed" },
  { id: "waiting", state: "waiting", group: "busy", labelKey: "cc.pet.explore.anim.waiting", whenKey: "cc.pet.explore.when.waiting" },
  { id: "thinking", state: "thinking", group: "busy", labelKey: "cc.pet.explore.anim.thinking", whenKey: "cc.pet.explore.when.thinking" },
];

const visibleClassicSizeThresholdBytes = 5 * 1024 * 1024;

/** Resolve the catalog insights slug from a catalog pet's ZIP or preview URL. */
export function resolveCatalogSlug(pet: {
  readonly id: string;
  readonly zip?: string;
  readonly preview?: string;
  readonly spritesheet?: string;
}): string {
  for (const candidate of [pet.zip, pet.preview, pet.spritesheet]) {
    if (!candidate) continue;
    try {
      const parsed = new URL(candidate);
      const match = /^\/pets\/([a-zA-Z0-9_-]+)\//.exec(parsed.pathname);
      if (match?.[1] && match[1] !== "motion" && match[1] !== "catalog.v3") {
        return match[1];
      }
    } catch {
      // Ignore non-URL strings (e.g. bundled data URLs or internal protocols).
    }
  }
  return pet.id;
}

/** Who to credit for a pet, or null when neither the stats nor the catalog say. */
export function petAuthorName(pet: {
  readonly stats?: CatalogPetInsights | null;
  readonly author?: string;
  readonly original?: boolean;
  readonly builtIn?: boolean;
}): string | null {
  const credited = pet.stats?.creator?.name ?? pet.author;
  if (credited) return credited;
  return pet.original || pet.builtIn ? openPetsAuthorName : null;
}

/** Look up public stats (downloads, views, hearts, creator) for a catalog pet. */
export function lookupCatalogPetInsights(
  pet: {
    readonly id: string;
    readonly zip?: string;
    readonly preview?: string;
    readonly spritesheet?: string;
  },
  insights: CatalogInsightsSnapshot | null,
): CatalogPetInsights | null {
  if (!insights || !insights.available) {
    return null;
  }
  const slug = resolveCatalogSlug(pet);
  return insights.items[slug] ?? insights.items[pet.id] ?? null;
}

/** Compact count formatter for cards (`84`, `1.2k`, `14k`, `1.2M`). */
export function formatCompactCount(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "0";
  const rounded = Math.floor(value);
  if (rounded < 1_000) return String(rounded);
  if (rounded < 10_000) {
    return `${(rounded / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  if (rounded < 1_000_000) {
    return `${Math.round(rounded / 1_000)}k`;
  }
  return `${(rounded / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}

/** Human-readable package size (`134 MB`, `8.4 MB`, `820 KB`). */
export function formatPackageSize(bytes: number | undefined): string | null {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  const mb = bytes / (1024 * 1024);
  if (mb >= 10) {
    return `${Math.round(mb)} MB`;
  }
  if (mb >= 1) {
    return `${mb.toFixed(1).replace(/\.0$/, "")} MB`;
  }
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${kb} KB`;
}

/** Show package size for all Motion pets and any Classic pack 5 MB or larger. */
export function shouldShowPackageSize(pet: {
  readonly format?: "classic" | "motion";
  readonly zipBytes?: number;
}): boolean {
  if (typeof pet.zipBytes !== "number" || pet.zipBytes <= 0) {
    return false;
  }
  return pet.format === "motion" || pet.zipBytes >= visibleClassicSizeThresholdBytes;
}

/** Popularity score aligned with the openpets.dev web gallery ranking. */
export function popularityScore(stats: CatalogPetInsights | null): number {
  if (!stats) return 0;
  const ratingBoost = (stats.ratingCount ?? 0) * ((stats.ratingAverage ?? 0) >= 4 ? 2 : 0.5);
  return stats.downloads + stats.views * 0.1 + stats.hearts * 3 + ratingBoost;
}

/** Bayesian paw-rating score so a single 5-paw vote cannot beat many high ratings. */
export function ratedScore(stats: CatalogPetInsights | null): number {
  if (!stats) return 0;
  return bayesianPawRatingScore(stats.ratingAverage, stats.ratingCount);
}

/** Hearts-first score aligned with the openpets.dev web gallery ranking. */
export function lovedScore(stats: CatalogPetInsights | null): number {
  if (!stats) return 0;
  return stats.hearts * 1000 + stats.downloads;
}

/** Downloads-first score with hearts as tie-breaker. */
export function downloadsScore(stats: CatalogPetInsights | null): number {
  if (!stats) return 0;
  return stats.downloads * 1000 + stats.hearts;
}

/** Stable sort over catalog pets preserving original curated order on ties. */
export function sortCatalogPets<T>(
  pets: readonly T[],
  sort: GetPetsSort,
  getStats: (pet: T) => CatalogPetInsights | null,
  getCreatedAt: (pet: T) => string | undefined,
  getRarity?: (pet: T) => CatalogPetRarity | undefined,
): readonly T[] {
  if (sort === "recommended") {
    return pets;
  }
  const indexed = pets.map((pet, index) => ({ pet, index }));
  indexed.sort((left, right) => {
    const score = (item: T): number => {
      if (sort === "rarity") return rarityRank(getRarity?.(item));
      if (sort === "rated") return ratedScore(getStats(item));
      if (sort === "downloads") return downloadsScore(getStats(item));
      if (sort === "popular") return popularityScore(getStats(item));
      if (sort === "loved") return lovedScore(getStats(item));
      const parsed = Date.parse(getCreatedAt(item) ?? "");
      return Number.isNaN(parsed) ? 0 : parsed;
    };
    const delta = score(right.pet) - score(left.pet);
    return delta !== 0 ? delta : left.index - right.index;
  });
  return indexed.map((entry) => entry.pet);
}

export interface InstallProgressView {
  readonly active: boolean;
  readonly phase?: PetInstallProgress["phase"];
  readonly percent?: number;
  readonly receivedLabel?: string;
  readonly totalLabel?: string;
}

/** Derive displayable install progress for a specific pet card or detail CTA. */
export function getInstallProgressForPet(
  progress: PetInstallProgress | null,
  petId: string,
): InstallProgressView {
  if (!progress || progress.petId !== petId) {
    return { active: false };
  }
  const received = progress.receivedBytes;
  const total = progress.totalBytes;
  let percent: number | undefined;
  if (progress.phase === "downloading" && typeof received === "number" && typeof total === "number" && total > 0) {
    percent = Math.min(99, Math.max(1, Math.round((received / total) * 100)));
  }
  return {
    active: true,
    phase: progress.phase,
    percent,
    receivedLabel: formatPackageSize(received) ?? undefined,
    totalLabel: formatPackageSize(total) ?? undefined,
  };
}
