/**
 * Pure formatting, insights resolution, sorting, and progress helpers for the
 * Control Center Get Pets browser and uninstalled pet detail view.
 */

import type { CatalogPetRarity } from "@open-pets/pet-format/catalog-validation";
import { rarityRank } from "@open-pets/pet-format/motion-unlocks";
import type { ClassicSpriteState } from "../../../pets/pet-animation-catalog-types.js";
import { emptyPetInsights, type CatalogInsightsSnapshot, type CatalogPetInsights } from "../../../pets/pet-insights-snapshot.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import { bayesianPawRatingScore } from "../../../pets/pet-rating-contract.js";

const openPetsAuthorName = "OpenPets";
/** The OpenPets account on Studio; its username is reserved, unlike the name an account shows. */
const openPetsCreatorId = "openpets";

export type GetPetsFormatTab = "all" | "3d" | "pixel" | "motion" | "classic";
export type GetPetsFilter = "all" | "favorites" | "community" | "featured" | "originals";
export type GetPetsSort = "hot" | "newest" | "rated" | "downloads" | "loved" | "rarity";

export type ExploreAnimationGroup = "idle" | "movement" | "reactions" | "busy";
export interface ExploreClassicAnimation {
  readonly id: ClassicSpriteState;
  readonly state: ClassicSpriteState;
  readonly group: ExploreAnimationGroup;
  readonly labelKey: string;
  readonly whenKey: string;
}

/** Every Classic sheet's nine animations, as the gallery and Studio show them. Installed pets take their names from here. */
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

/** The facts that tell who made a pet. */
interface CreditedPet {
  readonly stats?: CatalogPetInsights | null;
  readonly author?: string;
  readonly original?: boolean;
  readonly builtIn?: boolean;
}

/** Who to credit for a pet, or null when neither the stats nor the catalog say. */
export function petAuthorName(pet: CreditedPet): string | null {
  const credited = pet.stats?.creator?.name ?? pet.author;
  if (credited) return credited;
  return pet.original || pet.builtIn ? openPetsAuthorName : null;
}

/** Whether OpenPets itself made the pet, rather than someone who took its name. */
export function isMadeByOpenPets(pet: CreditedPet): boolean {
  const creator = pet.stats?.creator;
  if (creator) return creator.id === openPetsCreatorId;
  return Boolean(pet.original || pet.builtIn) && petAuthorName(pet) === openPetsAuthorName;
}

/** Where a pet's credit leads: its maker's Community profile, or the page with all their gallery pets. */
export type PetCreatorLink =
  | { readonly kind: "profile"; readonly username: string }
  | { readonly kind: "maker"; readonly name: string };

/** Only OpenPets and people who share pets in Community are known to have a profile. */
export function petCreatorLink(pet: CreditedPet & { readonly communityId?: string }): PetCreatorLink | null {
  if (isMadeByOpenPets(pet)) return { kind: "profile", username: openPetsCreatorId };
  if (pet.communityId && pet.stats?.creator) return { kind: "profile", username: pet.stats.creator.id };
  const name = petAuthorName(pet);
  return name ? { kind: "maker", name } : null;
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
  return insights.items[slug] ?? insights.items[pet.id] ?? emptyPetInsights;
}

/**
 * Public hearts with the user's own one in them. It counts from the first click, and also
 * while Studio has not received it, so a hearted pet never says zero.
 */
export function countOwnHeart(
  stats: CatalogPetInsights | null,
  own: { readonly delta: number; readonly favorited: boolean },
): CatalogPetInsights | null {
  if (!stats) {
    return own.delta > 0 ? { ...emptyPetInsights, hearts: own.delta } : null;
  }
  const leastHearts = own.favorited ? 1 : 0;
  const hearts = Math.max(leastHearts, stats.hearts + own.delta);
  return { ...stats, hearts };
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

/** The gallery facts a pet is sorted by. */
export interface SortableGalleryPet {
  readonly stats?: CatalogPetInsights | null;
  readonly createdAt?: string;
  readonly rarity?: CatalogPetRarity;
  /** Place in the official catalog, which is published newest first. */
  readonly catalogRank?: number;
}

/** What a pet is worth in a given order; higher comes first. */
export function gallerySortScore(pet: SortableGalleryPet, sort: GetPetsSort): number {
  const stats = pet.stats ?? null;
  if (sort === "hot") return stats?.hot ?? 0;
  if (sort === "rarity") return rarityRank(pet.rarity);
  if (sort === "rated") return ratedScore(stats);
  if (sort === "downloads") return downloadsScore(stats);
  if (sort === "loved") return lovedScore(stats);
  const parsed = Date.parse(pet.createdAt ?? "");
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Stable sort over gallery pets. Ties fall back to the official catalog's own
 * order, then to the given one, so pets the catalog publishes without a date
 * still come newest first.
 */
export function sortCatalogPets<T extends SortableGalleryPet>(
  pets: readonly T[],
  sort: GetPetsSort,
): readonly T[] {
  const indexed = pets.map((pet, index) => ({
    pet,
    index,
    score: gallerySortScore(pet, sort),
    rank: pet.catalogRank ?? Number.MAX_SAFE_INTEGER,
  }));
  indexed.sort((left, right) => (
    right.score - left.score
    || left.rank - right.rank
    || left.index - right.index
  ));
  return indexed.map((entry) => entry.pet);
}

/** The id a pet's favorite and rating are kept under; a Studio pet keeps it when it gets its own id on install. */
export function petOpinionId(pet: { readonly id: string; readonly communityId?: string }): string {
  return pet.communityId ?? pet.id;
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
