import React, { useEffect, useMemo, useRef } from "react";
import {
  IconArrowsSort,
  IconBrush,
  IconChevronDown,
  IconExternalLink,
  IconFileZip,
  IconFilterOff,
  IconHeart,
  IconHeartFilled,
  IconCirclePlay,
  IconLayoutGrid,
  IconPaw,
  IconRefresh,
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
  PageHeader,
  PageNotice,
  PageTabs,
  SearchInput,
  Select,
  type PageTab,
} from "../shell/page-kit.js";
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
  readonly userRating?: PersistedPetRating | null;
  readonly createdAt?: string;
  readonly catalogRank?: number;
  readonly capabilities?: { readonly outfits: boolean };
  readonly installed?: boolean;
  readonly builtIn?: boolean;
  readonly requiresOpenPetsVersion?: string;
  readonly sourceKind?: "installed" | "catalog" | "community";
};

export type GetPetsCounts = {
  readonly total: number | null;
  readonly motion: number;
  readonly favorites: number;
  readonly motionFavorites: number;
  readonly classicFavorites: number;
  /** Pets shared by Studio creators; null until Studio answers. */
  readonly community: number | null;
  readonly featured: number | null;
  readonly originals: number | null;
};

/**
 * Get pets: v5 catalog browser unifying animated Motion pets and Classic
 * pixel companions into one scannable 2-row toolbar and fluid grid.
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
  readonly onOpenMyPets: () => void;
  readonly onOpenStudio: () => void;
  readonly onImportFile: () => void;
  readonly onOpenWebsiteGallery: () => void;
  readonly onRequestPet?: () => void;
  readonly onOpenCreators: () => void;
}) {
  const { t } = useI18n();
  const reducedMotion = usePrefersReducedMotion();
  const chipRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const searching = query.trim().length > 0;
  const hasActiveFilters = searching || filter !== "all";
  const allTotal = counts.total !== null ? counts.total + counts.motion : null;
  const showMotionTab = formatTab === "motion";
  const showAllTab = formatTab === "all";
  const showClassicTab = formatTab === "classic";

  const formatTabs: ReadonlyArray<PageTab<GetPetsFormatTab>> = [
    {
      id: "all",
      label: t("cc.getPets.tab.all"),
      count: allTotal ?? undefined,
      icon: <IconPaw />,
    },
    {
      id: "motion",
      label: t("cc.getPets.tab.motion"),
      count: counts.motion > 0 ? counts.motion : undefined,
      icon: <IconCirclePlay />,
    },
    {
      id: "classic",
      label: t("cc.getPets.tab.classic"),
      count: counts.total ?? undefined,
      icon: <IconLayoutGrid />,
    },
  ];

  const filters: ReadonlyArray<{
    readonly id: GetPetsFilter;
    readonly label: string;
    readonly count: number | null;
    readonly icon?: React.ReactNode;
  }> = showMotionTab
    ? [
        { id: "all", label: t("pets.filter.all"), count: counts.motion > 0 ? counts.motion : null },
        {
          id: "favorites",
          label: t("cc.getPets.filter.favorites"),
          count: counts.motionFavorites,
          icon: filter === "favorites" ? <IconHeartFilled /> : <IconHeart />,
        },
      ]
    : [
        {
          id: "all",
          label: t("pets.filter.all"),
          count: showAllTab ? allTotal : counts.total,
        },
        {
          id: "favorites",
          label: t("cc.getPets.filter.favorites"),
          count: showAllTab ? counts.favorites : counts.classicFavorites,
          icon: filter === "favorites" ? <IconHeartFilled /> : <IconHeart />,
        },
        {
          id: "community",
          label: t("cc.getPets.filter.community"),
          count: counts.community,
          icon: <IconUsers />,
        },
        { id: "featured", label: t("pets.filter.featured"), count: counts.featured, icon: <IconStar /> },
        { id: "originals", label: t("pets.filter.originals"), count: counts.originals, icon: <IconSparkles /> },
      ];

  const activeFilter: GetPetsFilter = filters.some((item) => item.id === filter) ? filter : "all";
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
    const includeMotion = activeFilter === "all" || activeFilter === "favorites";
    const eligibleMotion = includeMotion ? motionPets : [];
    if (sort === "hot" && counts.motion <= MOTION_PIN_THRESHOLD) {
      return [...eligibleMotion, ...classicPets];
    }
    return sortCatalogPets([...eligibleMotion, ...classicPets], sort);
  }, [showAllTab, activeFilter, motionPets, classicPets, sort, counts.motion]);

  const matchingPets = showMotionTab
    ? motionPets
    : showAllTab
      ? unifiedAllPets
      : classicPets;
  const displayedPets = matchingPets.slice(0, limit);

  const handleFilterKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % filters.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + filters.length) % filters.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = filters.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = filters[nextIndex];
    if (target) {
      onFilterChange(target.id);
      chipRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div className="cc-page">
      <PageHeader
        title={t("cc.getPets.title")}
        description={t("cc.getPets.description")}
        art="getpets"
        actions={(
          <Button variant="secondary" size="compact" icon={<IconFileZip />} disabled={busy} onClick={onImportFile}>
            {t("cc.getPets.import.action")}
          </Button>
        )}
      />

      <div className="cc-gallery-toolbar">
        <div className="cc-gallery-primary-row">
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
            {sortOptions.length > 1 && (
              <div className="cc-sort-control">
                <Select<GetPetsSort>
                  label={t("cc.getPets.sort.label")}
                  icon={<IconArrowsSort />}
                  value={sort}
                  options={sortOptions}
                  onChange={onSortChange}
                />
              </div>
            )}
          </div>
        </div>

        <div className="cc-gallery-filter-row">
          <div className="cc-chip-row" role="radiogroup" aria-label={t("cc.getPets.filter.label")}>
            {filters.map((item, index) => {
              const selected = activeFilter === item.id;
              return (
                <button
                  key={item.id}
                  ref={(node) => {
                    chipRefs.current[index] = node;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  className={`cc-chip ${selected ? "active" : ""}`}
                  onClick={() => onFilterChange(item.id)}
                  onKeyDown={(event) => handleFilterKeyDown(event, index)}
                >
                  {item.icon}
                  {item.label}
                  {item.count !== null && <span className="cc-chip-count">{item.count.toLocaleString()}</span>}
                </button>
              );
            })}
          </div>

          <button type="button" className="cc-link-button" onClick={onOpenWebsiteGallery}>
            {t("cc.getPets.gallery.website")}
            <IconExternalLink aria-hidden="true" />
          </button>
        </div>
      </div>

      {catalogError && (
        <PageNotice tone="warning">
          <span>{catalogError || t("cc.getPets.error.loadFailed")}</span>
          {onRetryCatalog && (
            <>
              <span className="cc-spacer" />
              <Button variant="secondary" size="compact" icon={<IconRefresh />} onClick={onRetryCatalog}>
                {t("common.retry")}
              </Button>
            </>
          )}
        </PageNotice>
      )}

      {(hydratingRemotePages || remotePagesCapped) && !loading && (
        <p className="cc-gallery-scope-note" role="status">
          {hydratingRemotePages ? t("cc.getPets.hydrating") : t("cc.getPets.rankingScopeNote")}
        </p>
      )}

      <section className="cc-group" aria-labelledby={showMotionTab ? "motion-gallery-title" : undefined}>
        {showMotionTab && (
          <div className="cc-group-head">
            <h2 className="cc-group-title" id="motion-gallery-title">
              <IconCirclePlay className="cc-title-icon motion" aria-hidden="true" />
              {t("cc.getPets.motion.title")}
              {motionPets.length > 0 && <span className="cc-count">{motionPets.length}</span>}
            </h2>
            <span className="cc-muted cc-group-subtitle">{t("cc.getPets.motion.subtitle")}</span>
          </div>
        )}

        {loading ? (
          <PetCardSkeletons count={showMotionTab ? 4 : 10} className="cc-gallery-grid" label={t("cc.getPets.title")} />
        ) : displayedPets.length === 0 ? (
          loadError ? (
            <IllustratedEmpty
              art="empty-offline"
              title={t("cc.getPets.error.loadFailed")}
              body={loadError}
              actions={onRetryCatalog ? (
                <div className="cc-actions">
                  <Button variant="primary" size="compact" icon={<IconRefresh />} onClick={onRetryCatalog}>
                    {t("common.retry")}
                  </Button>
                </div>
              ) : undefined}
            />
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
