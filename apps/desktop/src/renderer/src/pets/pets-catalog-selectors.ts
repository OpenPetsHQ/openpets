import type {
  ControlCenterCatalogState,
  ControlCenterCatalogUiPet,
  ControlCenterInstalledPet,
  ControlCenterPetsStateSnapshot,
} from "../../../ipc/control-center-ipc-contract.js";
import defaultThumbUrl from "../../../../assets/built-in-pet/thumbnail.webp";
import {
  isExpiredUnclaimedDrop,
  motionPetUnlockKey,
  type MotionUnlockState,
} from "@open-pets/pet-format/motion-unlocks";
import type { CatalogInsightsSnapshot, CatalogPetInsights } from "../../../pets/pet-catalog-insights.js";
import type { PersistedPetRating } from "../../../pets/pet-rating-contract.js";
import type { CompanionRecord, CompanionSnapshot } from "../../../state/companion-state.js";
import type { MotionUnlocksUiSnapshot } from "../../../studio/motion-unlocks-service.js";
import type { SearchPetEntry } from "../catalog-search-state.js";
import { installedPetSpritesheetUrl, safePetImage } from "../components/PetSprite.js";
import type { ComposerPetOption } from "../feed/MomentComposerDialog.js";
import { getCatalogPetSpriteLayout, type PetSpriteLayout } from "../pet-preview-state.js";
import { defaultOutfitId } from "./wardrobe-state.js";
import { type CompanionCardPet } from "./CompanionsPage.js";
import type { GetPetsFilter, GetPetsSort } from "./GetPetsPage.js";
import {
  downloadsScore,
  lookupCatalogPetInsights,
  lovedScore,
  popularityScore,
  ratedScore,
  sortCatalogPets,
} from "./pet-browser-helpers.js";

export type InstalledPet = ControlCenterInstalledPet;
export type PetEntry = Omit<ControlCenterCatalogUiPet, "description" | "zip"> & {
  description?: string;
  zip?: string;
  searchText?: string;
  thumbnail?: string;
  capabilities?: { outfits: boolean; activities: boolean; gaze: boolean };
  unlockState?: MotionUnlockState;
  spriteLayout?: PetSpriteLayout;
  stats?: CatalogPetInsights | null;
  favorited?: boolean;
  userRating?: PersistedPetRating | null;
  catalogPage?: number;
  sourceKind?: "installed" | "catalog" | "codex";
  installed?: boolean;
  builtIn?: boolean;
  protected?: boolean;
  broken?: boolean;
  brokenReason?: string;
  installedZip?: string;
};
export type StateSnapshot = ControlCenterPetsStateSnapshot;
export type CatalogState = Omit<ControlCenterCatalogState, "pets" | "motionPets"> & {
  pets: readonly PetEntry[];
  motionPets?: readonly PetEntry[];
};

export function buildAllPetsList(options: {
  readonly state: StateSnapshot | null;
  readonly catalog: CatalogState | null;
  readonly catalogPages: Record<number, readonly PetEntry[]>;
  readonly catalogInsights: CatalogInsightsSnapshot | null;
  readonly favoriteSet: ReadonlySet<string>;
  readonly petRatings?: Readonly<Record<string, PersistedPetRating>>;
  readonly localHeartDeltas: Readonly<Record<string, number>>;
  readonly motionUnlocks: MotionUnlocksUiSnapshot | null;
}): PetEntry[] {
  const {
    state,
    catalog,
    catalogPages,
    catalogInsights,
    favoriteSet,
    petRatings = {},
    localHeartDeltas,
    motionUnlocks,
  } = options;

  const installed = new Map((state?.pets.installed ?? []).map((p) => [p.id, p]));
  const catalogMap = new Map<string, PetEntry>();
  for (const p of catalog?.motionPets ?? []) catalogMap.set(p.id, p);
  for (const pagePets of Object.values(catalogPages)) {
    for (const p of pagePets) catalogMap.set(p.id, p);
  }

  const withLocalHeartDelta = (petId: string, baseStats: CatalogPetInsights | null): CatalogPetInsights | null => {
    const delta = localHeartDeltas[petId] ?? 0;
    if (!baseStats) {
      return delta > 0 ? { downloads: 0, views: 0, hearts: delta, creator: null } : null;
    }
    if (delta === 0) return baseStats;
    return { ...baseStats, hearts: Math.max(0, baseStats.hearts + delta) };
  };

  const rows: PetEntry[] = (state?.pets.installed ?? []).map((p) => {
    const catalogPet = catalogMap.get(p.id);
    const localSpritesheet = p.id && !catalogPet ? installedPetSpritesheetUrl(p.id) : undefined;
    const spritesheet = safePetImage(catalogPet?.spritesheet) || safePetImage(localSpritesheet);
    const preview = safePetImage(catalogPet?.preview)
      || safePetImage(catalogPet?.thumbnail)
      || safePetImage(p.source && "preview" in p.source ? (p.source as { preview?: string }).preview : undefined)
      || safePetImage(localSpritesheet)
      || defaultThumbUrl;
    const format = p.format ?? catalogPet?.format;
    const zip = catalogPet?.zip ?? (p.source && "zip" in p.source ? p.source.zip : undefined);
    const baseStats = catalogPet ? lookupCatalogPetInsights({ id: p.id, zip, preview, spritesheet }, catalogInsights) : null;
    const isCatalogBacked = p.builtIn || (p.source && p.source.kind !== "codex" && p.source.kind !== "team");
    return {
      ...p,
      spritesheet,
      preview,
      previewClip: safePetImage(catalogPet?.previewClip),
      previewClips: catalogPet?.previewClips,
      zip,
      zipBytes: catalogPet?.zipBytes,
      wardrobeZipBytes: catalogPet?.wardrobeZipBytes,
      createdAt: catalogPet?.createdAt,
      spriteLayout: catalogPet?.spriteLayout ?? getCatalogPetSpriteLayout(catalogPet?.spriteVersionNumber) ?? p.spriteLayout,
      category: catalogPet?.category,
      original: catalogPet?.original,
      featured: catalogPet?.featured,
      format,
      rarity: isCatalogBacked ? (catalogPet?.rarity ?? p.rarity) : undefined,
      edition: isCatalogBacked ? (catalogPet?.edition ?? p.edition) : undefined,
      unlock: catalogPet?.unlock,
      outfits: catalogPet?.outfits,
      unlockState: format === "motion" && isCatalogBacked ? motionUnlocks?.targets[motionPetUnlockKey(p.id)] : undefined,
      previewFormat: p.previewFormat ?? catalogPet?.previewFormat,
      previewWidth: p.previewWidth ?? catalogPet?.previewWidth,
      previewHeight: p.previewHeight ?? catalogPet?.previewHeight,
      capabilities: p.capabilities ?? catalogPet?.capabilities,
      motionCapabilities: catalogPet?.motionCapabilities,
      stats: withLocalHeartDelta(p.id, baseStats),
      favorited: favoriteSet.has(p.id),
      userRating: petRatings[p.id] ?? null,
      spriteVersionNumber: catalogPet?.spriteVersionNumber ?? (p.spriteLayout?.version === 2 ? 2 : undefined),
      wardrobeZip: catalogPet?.wardrobeZip,
      installedZip: p.source && "zip" in p.source ? p.source.zip : undefined,
      sourceKind: "installed" as const,
      installed: true,
    };
  });

  for (const p of catalogMap.values()) {
    if (installed.has(p.id)) continue;
    const preview = safePetImage(p.preview) || safePetImage(p.thumbnail) || defaultThumbUrl;
    const spritesheet = safePetImage(p.spritesheet);
    const baseStats = lookupCatalogPetInsights({ id: p.id, zip: p.zip, preview, spritesheet }, catalogInsights);
    rows.push({
      ...p,
      preview,
      previewClip: safePetImage(p.previewClip),
      previewClips: p.previewClips,
      spritesheet,
      spriteLayout: getCatalogPetSpriteLayout(p.spriteVersionNumber),
      unlockState: p.format === "motion" ? motionUnlocks?.targets[motionPetUnlockKey(p.id)] : undefined,
      stats: withLocalHeartDelta(p.id, baseStats),
      favorited: favoriteSet.has(p.id),
      userRating: petRatings[p.id] ?? null,
      sourceKind: "catalog",
      installed: false,
    });
  }

  return rows;
}

export function buildGalleryPets(options: {
  readonly allPets: readonly PetEntry[];
  readonly filter: GetPetsFilter;
  readonly query: string;
  readonly sort: GetPetsSort;
  readonly favoriteIds: readonly string[];
}) {
  const { allPets, filter, query, sort, favoriteIds } = options;
  const q = query.trim().toLowerCase();
  const matchesSearch = (pet: PetEntry): boolean => {
    if (!q) return true;
    const creatorName = pet.stats?.creator?.name ?? "";
    return `${pet.displayName} ${pet.description ?? ""} ${pet.searchText ?? ""} ${pet.id} ${creatorName}`
      .toLowerCase()
      .includes(q);
  };

  const visibleMotionPets = allPets.filter((pet) => {
    if (pet.format !== "motion" || pet.builtIn) return false;
    if (!pet.installed && isExpiredUnclaimedDrop(pet.unlockState)) return false;
    return true;
  });
  const motionPetIds = new Set(
    allPets.filter((pet) => pet.format === "motion").map((pet) => pet.id),
  );
  const motionFavoritesCount = visibleMotionPets.filter((pet) => pet.favorited).length;
  const classicFavoritesCount = favoriteIds.filter((id) => !motionPetIds.has(id)).length;

  const motionCandidates = visibleMotionPets.filter((pet) => {
    if (filter === "favorites" && !pet.favorited) return false;
    return matchesSearch(pet);
  });
  const classicCandidates = allPets.filter((pet) => {
    if (pet.format === "motion") return false;
    if (filter === "favorites" && !pet.favorited) return false;
    if (filter === "originals" && !pet.original && !pet.builtIn) return false;
    if (filter === "featured" && (!pet.featured || pet.original)) return false;
    return matchesSearch(pet);
  });

  return {
    motion: sortCatalogPets(motionCandidates, sort, (pet) => pet.stats ?? null, (pet) => pet.createdAt, (pet) => pet.rarity),
    classic: sortCatalogPets(classicCandidates, sort, (pet) => pet.stats ?? null, (pet) => pet.createdAt, (pet) => pet.rarity),
    totalMotionCount: visibleMotionPets.length,
    favoritesCount: motionFavoritesCount + classicFavoritesCount,
    motionFavoritesCount,
    classicFavoritesCount,
  };
}

/** The same state with one pet's current outfit replaced; unchanged state keeps its identity. */
export function withPetOutfit(state: StateSnapshot | null, petId: string, outfitId: string): StateSnapshot | null {
  const pet = state?.pets.installed.find((candidate) => candidate.id === petId);
  if (!state || !pet || pet.outfitId === outfitId) return state;
  return {
    ...state,
    pets: {
      ...state.pets,
      installed: state.pets.installed.map((candidate) => (candidate === pet ? { ...pet, outfitId } : candidate)),
    },
  };
}

export function buildMyPetsList(options: {
  readonly state: StateSnapshot | null;
  readonly allPets: readonly PetEntry[];
  readonly favoriteSet: ReadonlySet<string>;
  readonly companionForPet: (petId: string) => CompanionRecord | null;
}): CompanionCardPet[] {
  const { state, allPets, favoriteSet, companionForPet } = options;
  return (state?.pets.installed ?? []).map((installed) => {
    const entry = allPets.find((pet) => pet.id === installed.id && pet.installed);
    const outfitId = installed.outfitId ?? defaultOutfitId;
    // Catalog art only shows the default outfit, so any other one comes from the installed pet.
    const artwork = outfitId === defaultOutfitId
      ? { preview: entry?.preview, previewClip: entry?.previewClip, spritesheet: entry?.spritesheet }
      : { spritesheet: installedPetSpritesheetUrl(installed.id, outfitId) };
    return {
      id: installed.id,
      artworkName: installed.displayName,
      ...artwork,
      outfitId,
      spriteLayout: entry?.spriteLayout,
      format: entry?.format ?? installed.format,
      rarity: entry?.rarity ?? installed.rarity,
      edition: entry?.edition ?? installed.edition,
      previewFormat: entry?.previewFormat,
      previewWidth: entry?.previewWidth,
      previewHeight: entry?.previewHeight,
      broken: installed.broken,
      canRemove: !installed.builtIn && !installed.protected,
      favorited: favoriteSet.has(installed.id),
      companion: companionForPet(installed.id),
    };
  });
}

export function buildComposerPetOptions(options: {
  readonly state: StateSnapshot | null;
  readonly catalogSearch: readonly SearchPetEntry[] | null | undefined;
  readonly catalog: CatalogState | null;
  readonly catalogPages: Record<number, readonly PetEntry[]>;
}): ComposerPetOption[] {
  const { state, catalogSearch, catalog, catalogPages } = options;
  const knownCatalogPetIds = new Set<string>();
  for (const p of catalogSearch ?? []) knownCatalogPetIds.add(p.id);
  for (const p of catalog?.motionPets ?? []) knownCatalogPetIds.add(p.id);
  for (const pagePets of Object.values(catalogPages)) {
    for (const p of pagePets) knownCatalogPetIds.add(p.id);
  }
  const isCatalogInstalledPet = (pet: InstalledPet): boolean => {
    if (pet.broken) return false;
    if (pet.source) {
      return pet.source.kind === undefined || pet.source.kind === "catalog";
    }
    return knownCatalogPetIds.has(pet.id);
  };
  return (state?.pets.installed ?? [])
    .filter(isCatalogInstalledPet)
    .map((pet) => ({
      id: pet.id,
      displayName: pet.displayName,
      source: "catalog" as const,
    }));
}

export function collectRemotePagesToHydrate(options: {
  readonly state: StateSnapshot | null;
  readonly catalogSearch: readonly SearchPetEntry[];
  readonly catalogPages: Record<number, readonly PetEntry[]>;
  readonly catalogInsights: CatalogInsightsSnapshot | null;
  readonly favoriteSet: ReadonlySet<string>;
  readonly filter: GetPetsFilter;
  readonly query: string;
  readonly sort: GetPetsSort;
}): { readonly pages: Set<number>; readonly capped: boolean } {
  const {
    state,
    catalogSearch,
    catalogPages,
    catalogInsights,
    favoriteSet,
    filter,
    query,
    sort,
  } = options;

  const q = query.trim().toLowerCase();
  const needsRankingPages = sort === "rated" || sort === "downloads" || sort === "popular" || sort === "loved" || sort === "newest";
  const needsRemotePages = !!q || filter === "favorites" || filter === "featured" || filter === "originals" || needsRankingPages;
  const pages = new Set<number>();
  let capped = false;

  if (state?.pets.installed) {
    for (const p of state.pets.installed) {
      const searchPet = catalogSearch.find((sp) => sp.id === p.id);
      if (searchPet && typeof searchPet.catalogPage === "number" && !catalogPages[searchPet.catalogPage]) {
        pages.add(searchPet.catalogPage);
      }
    }
  }

  if (needsRemotePages) {
    const creatorMatchingSlugs = q && catalogInsights?.available
      ? Object.entries(catalogInsights.items)
          .filter(([, stats]) => Boolean(stats.creator?.name.toLowerCase().includes(q)))
          .map(([slug]) => slug.toLowerCase())
      : [];
    const searchIds = new Set(catalogSearch.map((pet) => pet.id.toLowerCase()));
    const hasUnmatchedCreatorSlug = creatorMatchingSlugs.some((slug) => !searchIds.has(slug));
    const slugMatchesPetId = (petId: string): boolean => {
      const lowerId = petId.toLowerCase();
      return creatorMatchingSlugs.some((slug) => (
        slug === lowerId
        || slug.startsWith(`${lowerId}-`)
        || slug.endsWith(`-${lowerId}`)
        || slug.includes(`-${lowerId}-`)
      ));
    };

    const candidates = catalogSearch.filter((pet) => {
      if (filter === "favorites" && !favoriteSet.has(pet.id)) return false;
      if (filter === "originals" && !pet.original) return false;
      if (filter === "featured" && (!pet.featured || pet.original)) return false;
      if (q) {
        const creatorName = catalogInsights?.items[pet.id]?.creator?.name ?? "";
        const directMatch = `${pet.displayName} ${pet.searchText ?? ""} ${pet.id} ${creatorName}`.toLowerCase().includes(q);
        if (!directMatch && !slugMatchesPetId(pet.id)) return false;
      }
      return typeof pet.catalogPage === "number";
    });

    if ((sort === "rated" || sort === "downloads" || sort === "popular" || sort === "loved") && catalogInsights?.available) {
      candidates.sort((left, right) => {
        const scoreFor = (id: string): number => {
          const stats = catalogInsights.items[id] ?? null;
          if (sort === "rated") return ratedScore(stats);
          if (sort === "downloads") return downloadsScore(stats);
          return sort === "popular" ? popularityScore(stats) : lovedScore(stats);
        };
        return scoreFor(right.id) - scoreFor(left.id);
      });
    }

    const maxPagesToHydrate = needsRankingPages && !q ? 6 : 12;
    const neededCandidatePages = new Set<number>();
    for (const pet of candidates) {
      if (typeof pet.catalogPage === "number") {
        neededCandidatePages.add(pet.catalogPage);
      }
    }
    const loadedCandidatePages = [...neededCandidatePages].filter((page) => Boolean(catalogPages[page])).length;
    if (needsRankingPages && !q && neededCandidatePages.size > maxPagesToHydrate && loadedCandidatePages < neededCandidatePages.size) {
      capped = true;
    }

    for (const pet of candidates) {
      if (pages.size >= maxPagesToHydrate) break;
      if (typeof pet.catalogPage === "number" && !catalogPages[pet.catalogPage]) {
        pages.add(pet.catalogPage);
      }
    }
    if (hasUnmatchedCreatorSlug && pages.size < maxPagesToHydrate) {
      for (const pet of catalogSearch) {
        if (pages.size >= maxPagesToHydrate) break;
        if (typeof pet.catalogPage === "number" && !catalogPages[pet.catalogPage]) {
          pages.add(pet.catalogPage);
        }
      }
    }
  }

  return { pages, capped };
}

export type { CompanionSnapshot };
