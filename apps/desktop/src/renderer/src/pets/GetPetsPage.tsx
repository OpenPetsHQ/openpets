import React, { useEffect, useMemo } from "react";
import {
  IconArrowsSort,
  IconBrush,
  IconChevronDown,
  IconCube,
  IconExternalLink,
  IconFileZip,
  IconFilter,
  IconFilterOff,
  IconGhost2,
  IconHeart,
  IconCirclePlay,
  IconLayoutGrid,
  IconPaw,
  IconSparkles,
  IconStar,
  IconUsers,
} from "@tabler/icons-react";

import type {
  CatalogMotionCapabilities,
  CatalogPetRarity,
} from "@open-pets/pet-format/catalog-validation";
import type { MotionUnlockState } from "@open-pets/pet-format/motion-unlocks";
import type { CatalogPetInsights } from "../../../pets/pet-insights-snapshot.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import type { PersistedPetRating } from "../../../pets/pet-rating-contract.js";
import { PetCardSkeletons } from "../components/ui/Loading.js";
import { Button } from "../components/ui/Button.js";
import { LinkTile, LinkTiles } from "../components/ui/LinkTile.js";
import { useI18n } from "../i18n";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import {
  IllustratedEmpty,
  LoadFailed,
  PageHeader,
  type PageTab,
  PageTabs,
  SearchInput,
  Select,
} from "../shell/page-kit.js";
import { useErrorToast } from "../shell/toasts.js";
import { GalleryCard } from "./GetPetsGalleryCard.js";
import { usePrefersReducedMotion } from "./use-pet-animations.js";
import {
  sortCatalogPets,
  type GetPetsFilter,
  type GetPetsFormatTab,
  type GetPetsSort,
} from "./pet-browser-helpers.js";

export type { GetPetsFilter, GetPetsFormatTab, GetPetsSort };

const MOTION_PIN_THRESHOLD = 10;

/** One pet as the Get pets gallery shows it: catalog data, public stats, and install state. */
export type GetPetsCardPet = {
  readonly id: string;
  readonly displayName: string;
  readonly description?: string;
  readonly preview?: string;
  readonly previewClip?: string;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly format?: "classic" | "motion";
  readonly previewFormat?: "image" | "atlas";
  readonly is3d?: boolean;
  readonly isPixel?: boolean;
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly zipBytes?: number;
  readonly wardrobeZip?: string;
  readonly motionCapabilities?: CatalogMotionCapabilities;
  readonly rarity?: CatalogPetRarity;
  readonly edition?: string;
  readonly unlockState?: MotionUnlockState;
  readonly original?: boolean;
  readonly author?: string;
  readonly stats?: CatalogPetInsights | null;
  readonly favorited?: boolean;
  /** Picked by the team. */
  readonly featured?: boolean;
  readonly userRating?: PersistedPetRating | null;
  readonly createdAt?: string;
  readonly catalogRank?: number;
  readonly capabilities?: { readonly outfits: boolean };
  readonly installed?: boolean;
  readonly builtIn?: boolean;
  readonly requiresOpenPetsVersion?: string;
  readonly sourceKind?: "installed" | "catalog" | "community";
};

interface GetPetsFilterOption {
  readonly value: GetPetsFilter;
  readonly label: string;
  readonly icon: React.ReactNode;
}

export type GetPetsCounts = {
  /** Classic pets; null until the catalog answers. */
  readonly total: number | null;
  readonly featured: number;
  /** Motion pets, 3D ones included. */
  readonly motion: number;
  readonly motionFeatured: number;
  readonly live3d: { readonly total: number; readonly featured: number };
  readonly pixel: { readonly total: number; readonly featured: number };
};

/**
 * Get pets: v5 catalog browser unifying animated Motion pets and Classic
 * pixel companions into one scannable 2-row toolbar and fluid grid. 3D pets are Motion packages
 * with a tab of their own.
 */
export function GetPetsPage({
  motionPets,
  classicPets,
  loading,
  catalogError = null,
  communityFailed = false,
  hydratingRemotePages = false,
  remotePagesCapped = false,
  counts,
  formatTab,
  filter,
  sort,
  insightsAvailable,
  query,
  limit,
  busy,
  installingPetId = null,
  installProgress,
  onFormatTabChange,
  onFilterChange,
  onSortChange,
  onQueryChange,
  onResetFilters,
  onRetryCatalog,
  onLoadMore,
  onOpen,
  onInstall,
  onClaim,
  claimingTargetKey,
  onToggleFavorite,
  onToggleFeatured,
  onOpenMyPets,
  onOpenStudio,
  onImportFile,
  onOpenWebsiteGallery,
  onRequestPet,
  onOpenCreators,
}: {
  readonly motionPets: readonly GetPetsCardPet[];
  readonly classicPets: readonly GetPetsCardPet[];
  readonly loading: boolean;
  readonly catalogError?: string | null;
  /** Studio could not be reached, so its pets are missing. */
  readonly communityFailed?: boolean;
  readonly hydratingRemotePages?: boolean;
  readonly remotePagesCapped?: boolean;
  readonly counts: GetPetsCounts;
  readonly formatTab: GetPetsFormatTab;
  readonly filter: GetPetsFilter;
  readonly sort: GetPetsSort;
  readonly insightsAvailable: boolean;
  readonly query: string;
  /** How many pets to show before "Load more". */
  readonly limit: number;
  readonly busy: boolean;
  readonly installingPetId?: string | null;
  readonly installProgress: PetInstallProgress | null;
  readonly onFormatTabChange: (tab: GetPetsFormatTab) => void;
  readonly onFilterChange: (filter: GetPetsFilter) => void;
  readonly onSortChange: (sort: GetPetsSort) => void;
  readonly onQueryChange: (query: string) => void;
  readonly onResetFilters: () => void;
  readonly onRetryCatalog?: () => void;
  readonly onLoadMore: () => void;
  readonly onOpen: (petId: string) => void;
  readonly onInstall: (petId: string) => void;
  readonly onClaim?: (targetKey: string) => void;
  readonly claimingTargetKey?: string | null;
  readonly onToggleFavorite: (petId: string, favorited: boolean) => void;
  /** Only the team gets this one. */
  readonly onToggleFeatured?: (petId: string, featured: boolean) => void;
  readonly onOpenMyPets: () => void;
  readonly onOpenStudio: () => void;
  readonly onImportFile: () => void;
  readonly onOpenWebsiteGallery: () => void;
  readonly onRequestPet?: () => void;
  readonly onOpenCreators: () => void;
}) {
  const { t } = useI18n();
  const reducedMotion = usePrefersReducedMotion();
  const searching = query.trim().length > 0;
  const hasActiveFilters = searching || filter !== "all";
  const allTotal = counts.total !== null ? counts.total + counts.motion : null;
  const showMotionTab = formatTab === "motion";
  const showAllTab = formatTab === "all";
  const showClassicTab = formatTab === "classic";
  const motionTabCounts = {
    total: counts.motion - counts.live3d.total - counts.pixel.total,
    featured: counts.motionFeatured - counts.live3d.featured - counts.pixel.featured,
  };
  /** Only the moving kinds have counts of their own. */
  const ownKindCounts = { all: null, "3d": counts.live3d, pixel: counts.pixel, motion: motionTabCounts, classic: null }[formatTab];
  const formatTabs: ReadonlyArray<PageTab<GetPetsFormatTab>> = [
    {
      id: "all",
      label: t("cc.getPets.tab.all"),
      count: allTotal ?? undefined,
      icon: <IconPaw />,
    },
    {
      id: "3d",
      label: t("cc.getPets.tab.3d"),
      count: counts.live3d.total > 0 ? counts.live3d.total : undefined,
      icon: <IconCube />,
    },
    {
      id: "pixel",
      label: t("cc.getPets.tab.pixel"),
      count: counts.pixel.total > 0 ? counts.pixel.total : undefined,
      icon: <IconGhost2 />,
    },
    {
      id: "motion",
      label: t("cc.getPets.tab.motion"),
      count: motionTabCounts.total > 0 ? motionTabCounts.total : undefined,
      icon: <IconCirclePlay />,
    },
    {
      id: "classic",
      label: t("cc.getPets.tab.classic"),
      count: counts.total ?? undefined,
      icon: <IconLayoutGrid />,
    },
  ];

  let featuredCount = counts.featured;
  if (ownKindCounts) {
    featuredCount = ownKindCounts.featured;
  } else if (showAllTab) {
    featuredCount = counts.featured + counts.motionFeatured;
  }

  const filters: GetPetsFilterOption[] = [
    { value: "all", label: t("pets.filter.all"), icon: <IconFilter /> },
    { value: "favorites", label: t("cc.getPets.filter.favorites"), icon: <IconHeart /> },
  ];
  // Motion, 3D and Pixel pets all come from the OpenPets catalog, so these two only sort Classic ones.
  const hasClassicPets = ownKindCounts === null;
  if (hasClassicPets) {
    filters.push({ value: "community", label: t("cc.getPets.filter.community"), icon: <IconUsers /> });
  }
  // Nothing to filter by until the team has picked some.
  if (featuredCount > 0 || filter === "featured") {
    filters.push({ value: "featured", label: t("pets.filter.featured"), icon: <IconStar /> });
  }
  if (hasClassicPets) {
    filters.push({ value: "originals", label: t("pets.filter.originals"), icon: <IconSparkles /> });
  }

  const shownFilter = filters.find((item) => item.value === filter) ?? filters[0];
  const activeFilter = shownFilter?.value ?? "all";
  const loadError = catalogError
    ?? (activeFilter === "community" && communityFailed ? t("cc.getPets.empty.communityOffline") : null);

  useEffect(() => {
    if (showClassicTab && sort === "rarity") {
      onSortChange("hot");
    }
  }, [showClassicTab, sort, onSortChange]);

  const hasMotionRarities = motionPets.some((pet) => pet.rarity && pet.rarity !== "common");
  const sortOptions: ReadonlyArray<{ readonly value: GetPetsSort; readonly label: string }> = [
    { value: "hot", label: t("cc.getPets.sort.hot") },
    { value: "newest", label: t("cc.getPets.sort.newest") },
    ...(insightsAvailable || sort === "rated"
      ? [{ value: "rated" as const, label: t("cc.getPets.sort.rated") }]
      : []),
    ...(insightsAvailable || sort === "downloads"
      ? [{ value: "downloads" as const, label: t("cc.getPets.sort.downloads") }]
      : []),
    ...(insightsAvailable || sort === "loved"
      ? [{ value: "loved" as const, label: t("cc.getPets.sort.loved") }]
      : []),
    ...(!showClassicTab && (hasMotionRarities || sort === "rarity")
      ? [{ value: "rarity" as const, label: t("cc.getPets.sort.rarity") }]
      : []),
  ];

  // On `All`, Hot shows the few Motion pets first while there are at most 10 of them;
  // other orders and larger Motion libraries sort all formats together.
  const unifiedAllPets = useMemo<readonly GetPetsCardPet[]>(() => {
    if (!showAllTab) return [];
    const includeMotion = activeFilter === "all" || activeFilter === "favorites" || activeFilter === "featured";
    const eligibleMotion = includeMotion ? motionPets : [];
    if (sort === "hot" && counts.motion <= MOTION_PIN_THRESHOLD) {
      return [...eligibleMotion, ...classicPets];
    }
    return sortCatalogPets([...eligibleMotion, ...classicPets], sort);
  }, [showAllTab, activeFilter, motionPets, classicPets, sort, counts.motion]);

  const petsByTab: Readonly<Record<GetPetsFormatTab, readonly GetPetsCardPet[]>> = {
    all: unifiedAllPets,
    "3d": motionPets.filter((pet) => pet.is3d),
    pixel: motionPets.filter((pet) => pet.isPixel),
    motion: motionPets.filter((pet) => !pet.is3d && !pet.isPixel),
    classic: classicPets,
  };
  const matchingPets = petsByTab[formatTab];
  const displayedPets = matchingPets.slice(0, limit);

  // An empty gallery explains the failure itself.
  useErrorToast(displayedPets.length > 0 ? catalogError : null, {
    action: onRetryCatalog && { label: t("common.retry"), onClick: onRetryCatalog },
  });

  return (
    <div className="cc-page">
      <PageHeader
        title={t("cc.getPets.title")}
        description={t("cc.getPets.description")}
        art="getpets"
        actions={(
          <>
            <Button variant="secondary" size="compact" icon={<IconFileZip />} disabled={busy} onClick={onImportFile}>
              {t("cc.getPets.import.action")}
            </Button>
            <button type="button" className="cc-link-button" onClick={onOpenWebsiteGallery}>
              {t("cc.getPets.gallery.website")}
              <IconExternalLink aria-hidden="true" />
            </button>
          </>
        )}
      />

      <div className="cc-gallery-toolbar">
        <PageTabs
          label={t("cc.getPets.tab.label")}
          tabs={formatTabs}
          value={formatTab}
          onChange={onFormatTabChange}
        />
        <div className="cc-gallery-search-row">
          <SearchInput
            value={query}
            onChange={onQueryChange}
            placeholder={t("cc.getPets.search.placeholder")}
            ariaLabel={t("cc.getPets.search.label")}
          />
          <div className="cc-sort-control">
            <Select<GetPetsFilter>
              label={t("cc.getPets.filter.label")}
              icon={shownFilter?.icon}
              value={activeFilter}
              options={filters}
              onChange={onFilterChange}
            />
          </div>
          <div className="cc-sort-control">
            <Select<GetPetsSort>
              label={t("cc.getPets.sort.label")}
              icon={<IconArrowsSort />}
              value={sort}
              options={sortOptions}
              onChange={onSortChange}
            />
          </div>
        </div>
      </div>

      {(hydratingRemotePages || remotePagesCapped) && !loading && (
        <p className="cc-gallery-scope-note" role="status">
          {hydratingRemotePages ? t("cc.getPets.hydrating") : t("cc.getPets.rankingScopeNote")}
        </p>
      )}

      <section className="cc-group" aria-label={t(`cc.getPets.tab.${formatTab}`)}>
        {loading ? (
          <PetCardSkeletons count={ownKindCounts ? 4 : 10} className="cc-gallery-grid" label={t("cc.getPets.title")} />
        ) : displayedPets.length === 0 ? (
          loadError ? (
            <LoadFailed title={t("cc.getPets.error.loadFailed")} message={loadError} onRetry={onRetryCatalog} />
          ) : (
            <IllustratedEmpty
              art={searching ? "empty-search" : activeFilter === "favorites" ? "empty-favorites" : "getpets"}
              title={searching
                ? t("cc.getPets.empty.searchTitle", { query: query.trim() })
                : activeFilter === "favorites"
                  ? t("cc.getPets.empty.favoritesTitle")
                  : showMotionTab
                    ? t("cc.getPets.motion.emptyTitle")
                    : t("cc.getPets.empty.title")}
              body={activeFilter === "favorites" && !searching
                ? t("cc.getPets.empty.favoritesBody")
                : showMotionTab && !searching
                  ? t("cc.getPets.motion.emptyBody")
                  : t("cc.getPets.empty.body")}
              actions={(
                <div className="cc-actions">
                  {hasActiveFilters ? (
                    <Button variant="secondary" size="compact" icon={<IconFilterOff />} onClick={onResetFilters}>
                      {t("cc.getPets.filter.clear")}
                    </Button>
                  ) : showMotionTab ? (
                    <Button variant="secondary" size="compact" icon={<IconPaw />} onClick={onOpenMyPets}>
                      {t("cc.getPets.motion.openMyPets")}
                    </Button>
                  ) : null}
                  {(!showMotionTab || searching) && (
                    <Button variant="secondary" size="compact" icon={<IconBrush />} onClick={onOpenStudio}>
                      {t("pets.studio.action")}
                    </Button>
                  )}
                  {onRequestPet && !showMotionTab && (
                    <Button variant="primary" size="compact" icon={<IconPaw />} onClick={onRequestPet}>
                      {t("cc.feedback.cta.requestPet")}
                    </Button>
                  )}
                </div>
              )}
            />
          )
        ) : (
          <div className="cc-gallery-grid">
            {displayedPets.map((pet) => (
              <GalleryCard
                key={`${pet.format === "motion" ? "motion" : pet.sourceKind ?? "catalog"}-${pet.id}`}
                pet={pet}
                busy={busy}
                reducedMotion={reducedMotion}
                isInstalling={installingPetId === pet.id}
                installProgress={installProgress}
                ratingsLoaded={insightsAvailable}
                claimingTargetKey={claimingTargetKey ?? null}
                onOpen={() => onOpen(pet.id)}
                onInstall={() => onInstall(pet.id)}
                onClaim={pet.format === "motion" ? onClaim : undefined}
                onToggleFavorite={() => onToggleFavorite(pet.id, !pet.favorited)}
                onToggleFeatured={onToggleFeatured && (() => onToggleFeatured(pet.id, !pet.featured))}
              />
            ))}
          </div>
        )}

        {!loading && matchingPets.length > limit && (
          <div className="cc-pager">
            <Button variant="secondary" icon={<IconChevronDown />} onClick={onLoadMore}>
              {t("cc.getPets.loadMore")}
            </Button>
          </div>
        )}
      </section>

      <LinkTiles>
        {onRequestPet && (
          <LinkTile
            art="illustrations/empty-vote.webp"
            tone="lilac"
            title={t("cc.feedback.cta.petBannerTitle")}
            body={t("cc.feedback.cta.petBannerBody")}
            action={t("cc.feedback.cta.requestPet")}
            onClick={onRequestPet}
          />
        )}
        <LinkTile
          art="creators/brands.webp"
          tone="peach"
          title={t("cc.creators.entry.title")}
          body={t("cc.creators.entry.body")}
          action={t("cc.creators.entry.action")}
          onClick={onOpenCreators}
        />
      </LinkTiles>
    </div>
  );
}
