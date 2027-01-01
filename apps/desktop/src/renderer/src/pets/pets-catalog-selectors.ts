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
import type { CatalogInsightsSnapshot, CatalogPetInsights } from "../../../pets/pet-insights-snapshot.js";
import type { PersistedPetRating } from "../../../pets/pet-rating-contract.js";
import type { CompanionRecord, CompanionSnapshot } from "../../../state/companion-state.js";
import type { MotionUnlocksUiSnapshot } from "../../../studio/motion-unlocks-service.js";
import type { FeaturedPetTarget, FeedCommunityPet } from "../../../studio/studio-contract.js";
import type { SearchPetEntry } from "../catalog-search-state.js";
import { safePetImage } from "../components/PetSprite.js";
import type { ComposerPetOption } from "../feed/composer-pet-option.js";
import {
  getCatalogPetSpriteLayout,
  installedPetArtwork,
  installedPetSpritesheetUrl,
  type PetSpriteLayout,
} from "../pet-preview-state.js";
import { communityPetArtwork, communityPetDetails } from "./community-pets.js";
import { defaultOutfitId } from "./wardrobe-state.js";
import { type CompanionCardPet } from "./CompanionsPage.js";
import type { GetPetsFilter, GetPetsSort } from "./GetPetsPage.js";
import {
  countOwnHeart,
  lookupCatalogPetInsights,
  gallerySortScore,
  petAuthorName,
  petCreatorLink,
  petOpinionId,
  sortCatalogPets,
} from "./pet-browser-helpers.js";

export type InstalledPet = ControlCenterInstalledPet;
export type PetEntry = Omit<ControlCenterCatalogUiPet, "description" | "zip"> & {
  description?: string;
  zip?: string;
  searchText?: string;
  thumbnail?: string;
  capabilities?: { outfits: boolean; activities: boolean; gaze: boolean };
  is3d?: boolean;
  changedAt?: number;
  unlockState?: MotionUnlockState;
  spriteLayout?: PetSpriteLayout;
  stats?: CatalogPetInsights | null;
  favorited?: boolean;
  userRating?: PersistedPetRating | null;
  /** The catalog page an official pet is on, and its place in the whole catalog. */
  catalogPage?: number;
  catalogRank?: number;
  /** The Studio project of a pet made in Studio, shared or the user's own. */
  communityId?: string;
  sourceKind?: "installed" | "catalog" | "community";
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
  readonly communityPets: readonly FeedCommunityPet[];
  /** Official pets the team features. The catalog's own flag only decides what is listed. */
  readonly featuredGalleryIds?: ReadonlySet<string>;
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
    communityPets,
    featuredGalleryIds = new Set<string>(),
    catalogInsights,
    favoriteSet,
    petRatings = {},
    localHeartDeltas,
    motionUnlocks,
  } = options;

  const installed = new Map((state?.pets.installed ?? []).map((p) => [p.id, p]));
  const catalogMap = new Map<string, PetEntry>();
  for (const p of catalog?.motionPets ?? []) catalogMap.set(p.id, p);
  // Numeric keys iterate in ascending order, so ranks follow the published catalog.
  let catalogRank = 0;
  for (const [page, pagePets] of Object.entries(catalogPages)) {
    for (const p of pagePets) {
      catalogMap.set(p.id, { ...p, catalogPage: Number(page), catalogRank });
      catalogRank += 1;
    }
  }
  const communityById = new Map(communityPets.map((pet) => [pet.id, pet]));
  const installedProjectIds = new Set<string>();

  /** Ratings come from the insights summary; everything else is fresher on Studio's own card. */
  const communityStats = (projectId: string, cardStats: CatalogPetInsights): CatalogPetInsights => ({
    ...catalogInsights?.communityItems?.[projectId],
    ...cardStats,
  });

  const withOwnHeart = (petId: string, stats: CatalogPetInsights | null): CatalogPetInsights | null => (
    countOwnHeart(stats, { delta: localHeartDeltas[petId] ?? 0, favorited: favoriteSet.has(petId) })
  );

  const ownedPetEntry = (p: InstalledPet): PetEntry => {
    const communityId = p.source?.kind === "studio" ? p.source.projectId : undefined;
    if (communityId) installedProjectIds.add(communityId);
    const sharedPet = communityId ? communityById.get(communityId) : undefined;
    const sharedDetails = sharedPet ? communityPetDetails(sharedPet) : undefined;
    // A Studio pet can share its id with the official pet it was imported from.
    const catalogPet = communityId ? undefined : catalogMap.get(p.id);
    const opinionId = petOpinionId({ id: p.id, communityId });
    const localSpritesheet = p.id && !catalogPet ? installedPetSpritesheetUrl(p.id) : undefined;
    const spritesheet = safePetImage(catalogPet?.spritesheet) || safePetImage(localSpritesheet);
    const preview = safePetImage(catalogPet?.preview)
      || safePetImage(catalogPet?.thumbnail)
      || safePetImage(p.source && "preview" in p.source ? (p.source as { preview?: string }).preview : undefined)
      || safePetImage(localSpritesheet)
      || defaultThumbUrl;
    const format = p.format ?? catalogPet?.format;
    const zip = catalogPet?.zip ?? (p.source && "zip" in p.source ? p.source.zip : undefined);
    const baseStats = catalogPet || p.builtIn
      ? lookupCatalogPetInsights({ id: p.id, zip, preview, spritesheet }, catalogInsights)
      : sharedDetails ? communityStats(sharedDetails.communityId, sharedDetails.stats) : null;
    const isCatalogBacked = p.builtIn || (p.source && (p.source.kind === undefined || p.source.kind === "catalog"));
    return {
      ...p,
      spritesheet,
      preview,
      previewClip: safePetImage(catalogPet?.previewClip),
      previewClips: catalogPet?.previewClips,
      zip,
      zipBytes: catalogPet?.zipBytes,
      wardrobeZipBytes: catalogPet?.wardrobeZipBytes,
      createdAt: catalogPet?.createdAt ?? sharedDetails?.createdAt,
      catalogPage: catalogPet?.catalogPage,
      catalogRank: catalogPet?.catalogRank,
      communityId,
      spriteLayout: catalogPet?.spriteLayout ?? getCatalogPetSpriteLayout(catalogPet?.spriteVersionNumber) ?? p.spriteLayout,
      category: catalogPet?.category,
      original: catalogPet?.original,
      featured: communityId ? sharedDetails?.featured : featuredGalleryIds.has(p.id),
      author: catalogPet?.author,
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
      motionCapabilities: catalogPet?.motionCapabilities ?? p.motionCapabilities,
      stats: withOwnHeart(opinionId, baseStats),
      favorited: favoriteSet.has(opinionId),
      userRating: petRatings[opinionId] ?? null,
      spriteVersionNumber: catalogPet?.spriteVersionNumber ?? (p.spriteLayout?.version === 2 ? 2 : undefined),
      wardrobeZip: catalogPet?.wardrobeZip,
      installedZip: p.source && "zip" in p.source ? p.source.zip : undefined,
      sourceKind: "installed" as const,
      installed: true,
    };
  };

  const rows: PetEntry[] = (state?.pets.installed ?? []).map(ownedPetEntry);
  const removedBuiltIn = state?.pets.removedBuiltIn;
  if (removedBuiltIn) {
    rows.push({ ...ownedPetEntry(removedBuiltIn), sourceKind: "catalog", installed: false });
  }

  for (const p of catalogMap.values()) {
    if (installed.has(p.id)) continue;
    const preview = safePetImage(p.preview) || safePetImage(p.thumbnail) || defaultThumbUrl;
    const spritesheet = safePetImage(p.spritesheet);
    const baseStats = lookupCatalogPetInsights({ id: p.id, zip: p.zip, preview, spritesheet }, catalogInsights);
    rows.push({
      ...p,
      featured: featuredGalleryIds.has(p.id),
      preview,
      previewClip: safePetImage(p.previewClip),
      previewClips: p.previewClips,
      spritesheet,
      spriteLayout: getCatalogPetSpriteLayout(p.spriteVersionNumber),
      unlockState: p.format === "motion" ? motionUnlocks?.targets[motionPetUnlockKey(p.id)] : undefined,
      stats: withOwnHeart(p.id, baseStats),
      favorited: favoriteSet.has(p.id),
      userRating: petRatings[p.id] ?? null,
      sourceKind: "catalog",
      installed: false,
    });
  }

  for (const pet of communityPets) {
    if (installedProjectIds.has(pet.id)) continue;
    const details = communityPetDetails(pet);
    const artwork = communityPetArtwork(pet);
    rows.push({
      id: pet.id,
      displayName: pet.name,
      description: pet.description,
      format: "classic",
      ...details,
      ...artwork,
      preview: artwork.preview ?? defaultThumbUrl,
      stats: withOwnHeart(pet.id, communityStats(pet.id, details.stats)),
      favorited: favoriteSet.has(pet.id),
      userRating: petRatings[pet.id] ?? null,
      sourceKind: "community",
      installed: false,
    });
  }

  return rows;
}

/** How Studio knows a pet the team can feature; null for one that only exists on this computer. */
export function featuredPetTarget(
  pet: Pick<PetEntry, "id" | "communityId" | "createdAt" | "sourceKind" | "zip" | "builtIn">,
): FeaturedPetTarget | null {
  if (pet.communityId) {
    // Without a date it is the user's own pet that is still private.
    return pet.createdAt ? { source: "community", id: pet.communityId } : null;
  }
  const isOfficial = pet.sourceKind === "catalog" || pet.builtIn || pet.zip !== undefined;
  return isOfficial ? { source: "gallery", id: pet.id } : null;
}

/** Whether anyone publishes the pet. One that only exists on this computer belongs in My pets. */
function isPublished(pet: PetEntry): boolean {
  return pet.catalogPage !== undefined || (pet.communityId !== undefined && pet.createdAt !== undefined);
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
    const creatorName = petAuthorName(pet) ?? "";
    return `${pet.displayName} ${pet.description ?? ""} ${pet.searchText ?? ""} ${pet.id} ${creatorName}`
      .toLowerCase()
      .includes(q);
  };

  const visibleMotionPets = allPets.filter((pet) => {
    if (pet.format !== "motion") return false;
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
    if (filter === "featured" && !pet.featured) return false;
    return matchesSearch(pet);
  });
  const classicCandidates = allPets.filter((pet) => {
    if (pet.format === "motion") return false;
    if (filter === "all" && !q && !isPublished(pet)) return false;
    if (filter === "favorites" && !pet.favorited) return false;
    if (filter === "community" && !pet.communityId) return false;
    if (filter === "originals" && !pet.original && !pet.builtIn) return false;
    if (filter === "featured" && !pet.featured) return false;
    return matchesSearch(pet);
  });

  return {
    motion: sortCatalogPets(motionCandidates, sort),
    classic: sortCatalogPets(classicCandidates, sort),
    totalMotionCount: visibleMotionPets.length,
    communityCount: allPets.filter((pet) => pet.communityId).length,
    featuredCount: allPets.filter((pet) => pet.format !== "motion" && pet.featured).length,
    motionFeaturedCount: visibleMotionPets.filter((pet) => pet.featured).length,
    favoritesCount: motionFavoritesCount + classicFavoritesCount,
    motionFavoritesCount,
    classicFavoritesCount,
  };
}

/** Every pet by a maker without a Community profile, best loved first. */
export function buildMakerPets(allPets: readonly PetEntry[], makerName: string): readonly PetEntry[] {
  const made = allPets.filter((pet) => {
    if (!pet.installed && isExpiredUnclaimedDrop(pet.unlockState)) return false;
    const link = petCreatorLink(pet);
    return link?.kind === "maker" && link.name === makerName;
  });
  return sortCatalogPets(made, "loved");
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

/** Every pet can go, except a team's and the last one that works. */
export function canRemovePet(
  pet: { readonly id: string; readonly protected?: boolean },
  installedPets: readonly InstalledPet[],
): boolean {
  if (pet.protected) return false;
  return installedPets.some((other) => other.id !== pet.id && !other.broken);
}

export function buildMyPetsList(options: {
  readonly state: StateSnapshot | null;
  readonly allPets: readonly PetEntry[];
  readonly companionForPet: (petId: string) => CompanionRecord | null;
}): CompanionCardPet[] {
  const { state, allPets, companionForPet } = options;
  const installedPets = state?.pets.installed ?? [];
  return installedPets.map((installed) => {
    const entry = allPets.find((pet) => pet.id === installed.id && pet.installed);
    const outfitId = installed.outfitId ?? defaultOutfitId;
    return {
      id: installed.id,
      artworkName: installed.displayName,
      ...installedPetArtwork(installed, entry),
      outfitId,
      spriteLayout: entry?.spriteLayout,
      format: entry?.format ?? installed.format,
      is3d: installed.is3d,
      changedAt: installed.changedAt,
      rarity: entry?.rarity ?? installed.rarity,
      edition: entry?.edition ?? installed.edition,
      previewFormat: entry?.previewFormat,
      previewWidth: entry?.previewWidth,
      previewHeight: entry?.previewHeight,
      broken: installed.broken,
      canRemove: canRemovePet(installed, installedPets),
      companion: companionForPet(installed.id),
    };
  });
}

export function buildComposerPetOptions(options: {
  readonly state: StateSnapshot | null;
  readonly catalogSearch: readonly SearchPetEntry[] | null | undefined;
  readonly catalog: CatalogState | null;
  readonly catalogPages: Record<number, readonly PetEntry[]>;
  readonly communityPets: readonly FeedCommunityPet[];
}): ComposerPetOption[] {
  const { state, catalogSearch, catalog, catalogPages, communityPets } = options;
  const sharedProjectIds = new Set(communityPets.map((pet) => pet.id));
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
  const pictureOf = (pet: InstalledPet): ComposerPetOption["picture"] => ({
    src: installedPetSpritesheetUrl(pet.id, pet.outfitId),
    spriteLayout: pet.spriteLayout,
    previewFormat: pet.format === "motion" ? "image" : pet.previewFormat,
    previewWidth: pet.previewWidth,
    previewHeight: pet.previewHeight,
  });
  const composerOption = (pet: InstalledPet): ComposerPetOption | null => {
    if (pet.source?.kind === "studio") {
      // Posts can only show Studio pets everyone can see, so not the user's private ones.
      const { projectId } = pet.source;
      if (pet.broken || !sharedProjectIds.has(projectId)) return null;
      return { id: projectId, displayName: pet.displayName, source: "community", picture: pictureOf(pet) };
    }
    return isCatalogInstalledPet(pet)
      ? { id: pet.id, displayName: pet.displayName, source: "catalog", picture: pictureOf(pet) }
      : null;
  };
  return (state?.pets.installed ?? [])
    .map(composerOption)
    .filter((option): option is ComposerPetOption => option !== null);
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
  // Every order ranks the whole catalog, whose pages follow only its own newest-first order.
  const needsRemotePages = filter !== "community";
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
        const creatorName = petAuthorName({ ...pet, stats: catalogInsights?.items[pet.id] }) ?? "";
        const directMatch = `${pet.displayName} ${pet.searchText ?? ""} ${pet.id} ${creatorName}`.toLowerCase().includes(q);
        if (!directMatch && !slugMatchesPetId(pet.id)) return false;
      }
      return typeof pet.catalogPage === "number";
    });

    if (sort !== "newest" && catalogInsights?.available) {
      const scoreFor = (pet: SearchPetEntry): number => (
        gallerySortScore({ stats: catalogInsights.items[pet.id] ?? null }, sort)
      );
      candidates.sort((left, right) => scoreFor(right) - scoreFor(left));
    }

    const maxPagesToHydrate = q ? 12 : 6;
    const neededCandidatePages = new Set<number>();
    for (const pet of candidates) {
      if (typeof pet.catalogPage === "number") {
        neededCandidatePages.add(pet.catalogPage);
      }
    }
    const loadedCandidatePages = [...neededCandidatePages].filter((page) => Boolean(catalogPages[page])).length;
    if (!q && neededCandidatePages.size > maxPagesToHydrate && loadedCandidatePages < neededCandidatePages.size) {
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
