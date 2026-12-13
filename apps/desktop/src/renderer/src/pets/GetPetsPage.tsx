import React from "react";
import {
  IconArrowsSort,
  IconBrush,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconDownload,
  IconExternalLink,
  IconFileZip,
  IconHeart,
  IconHeartFilled,
  IconKeyframes,
  IconLayoutGrid,
  IconPaw,
  IconSearch,
  IconShirt,
  IconSparkles,
  IconStar,
} from "@tabler/icons-react";

import type { CatalogMotionCapabilities } from "@open-pets/pet-format/catalog-validation";
import type { CatalogPetInsights } from "../../../pet-catalog-insights.js";
import type { PetInstallProgress } from "../../../pet-installation.js";
import { PetPreviewCard, safePetImage } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import { IllustratedEmpty, PageHeader, PageTabs, Select, type PageTab } from "../shell/page-kit.js";
import {
  formatCompactCount,
  formatPackageSize,
  getInstallProgressForPet,
  shouldShowPackageSize,
  type GetPetsFilter,
  type GetPetsFormatTab,
  type GetPetsSort,
} from "./pet-browser-helpers.js";

export type { GetPetsFilter, GetPetsFormatTab, GetPetsSort };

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
  readonly stats?: CatalogPetInsights | null;
  readonly favorited?: boolean;
  readonly createdAt?: string;
  readonly installed?: boolean;
  readonly builtIn?: boolean;
  readonly requiresOpenPetsVersion?: string;
  readonly sourceKind?: "installed" | "catalog" | "codex";
};

export type GetPetsCounts = {
  readonly total: number | null;
  readonly motion: number;
  readonly favorites: number;
  readonly featured: number | null;
  readonly originals: number | null;
};

/**
 * Get pets: v5 catalog browser separating high-res Motion pets from Classic
 * pixel companions, with public downloads/hearts stats, sorting, package sizes,
 * and live download progress.
 */
export function GetPetsPage({
  motionPets,
  classicPets,
  loading,
  counts,
  formatTab,
  filter,
  sort,
  insightsAvailable,
  query,
  page,
  pageCount,
  busy,
  installProgress,
  onFormatTabChange,
  onFilterChange,
  onSortChange,
  onQueryChange,
  onPageChange,
  onOpen,
  onInstall,
  onToggleFavorite,
  onOpenMyPets,
  onOpenStudio,
  onImportFile,
  onOpenWebsiteGallery,
  onRequestPet,
}: {
  readonly motionPets: readonly GetPetsCardPet[];
  readonly classicPets: readonly GetPetsCardPet[];
  readonly loading: boolean;
  readonly counts: GetPetsCounts;
  readonly formatTab: GetPetsFormatTab;
  readonly filter: GetPetsFilter;
  readonly sort: GetPetsSort;
  readonly insightsAvailable: boolean;
  readonly query: string;
  readonly page: number;
  readonly pageCount: number;
  readonly busy: boolean;
  readonly installProgress: PetInstallProgress | null;
  readonly onFormatTabChange: (tab: GetPetsFormatTab) => void;
  readonly onFilterChange: (filter: GetPetsFilter) => void;
  readonly onSortChange: (sort: GetPetsSort) => void;
  readonly onQueryChange: (query: string) => void;
  readonly onPageChange: (page: number) => void;
  readonly onOpen: (petId: string) => void;
  readonly onInstall: (petId: string) => void;
  readonly onToggleFavorite: (petId: string, favorited: boolean) => void;
  readonly onOpenMyPets: () => void;
  readonly onOpenStudio: () => void;
  readonly onImportFile: () => void;
  readonly onOpenWebsiteGallery: () => void;
  readonly onRequestPet?: () => void;
}) {
  const { t } = useI18n();
  const searching = query.trim().length > 0;
  const showMotionSection = formatTab === "motion" || (formatTab === "all" && motionPets.length > 0);
  const showClassicSection = formatTab !== "motion";
  const showPager = showClassicSection
    && pageCount > 1
    && !searching
    && filter === "all"
    && sort === "recommended";

  const formatTabs: ReadonlyArray<PageTab<GetPetsFormatTab>> = [
    {
      id: "all",
      label: t("cc.getPets.tab.all"),
      count: counts.total !== null ? counts.total + counts.motion : undefined,
      icon: <IconPaw />,
    },
    {
      id: "motion",
      label: t("cc.getPets.tab.motion"),
      count: counts.motion > 0 ? counts.motion : undefined,
      icon: <IconKeyframes />,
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
  }> = showClassicSection
    ? [
        { id: "all", label: t("pets.filter.all"), count: counts.total },
        {
          id: "favorites",
          label: t("cc.getPets.filter.favorites"),
          count: counts.favorites,
          icon: filter === "favorites" ? <IconHeartFilled /> : <IconHeart />,
        },
        { id: "featured", label: t("pets.filter.featured"), count: counts.featured, icon: <IconStar /> },
        { id: "originals", label: t("pets.filter.originals"), count: counts.originals, icon: <IconSparkles /> },
      ]
    : [
        { id: "all", label: t("pets.filter.all"), count: counts.motion > 0 ? counts.motion : null },
        {
          id: "favorites",
          label: t("cc.getPets.filter.favorites"),
          count: counts.favorites,
          icon: filter === "favorites" ? <IconHeartFilled /> : <IconHeart />,
        },
      ];

  const sortOptions: ReadonlyArray<{ readonly value: GetPetsSort; readonly label: string }> = [
    { value: "recommended", label: t("cc.getPets.sort.recommended") },
    ...(insightsAvailable || sort === "downloads"
      ? [{ value: "downloads" as const, label: t("cc.getPets.sort.downloads") }]
      : []),
    ...(insightsAvailable || sort === "loved"
      ? [{ value: "loved" as const, label: t("cc.getPets.sort.loved") }]
      : []),
    ...(insightsAvailable || sort === "popular"
      ? [{ value: "popular" as const, label: t("cc.getPets.sort.popular") }]
      : []),
    { value: "newest", label: t("cc.getPets.sort.newest") },
  ];

  return (
    <div className="cc-page">
      <PageHeader
        title={t("cc.getPets.title")}
        description={t("cc.getPets.description")}
        art="getpets"
        actions={(
          <>
            <Button variant="primary" size="compact" icon={<IconSparkles />} onClick={onOpenStudio}>
              {t("pets.studio.action")}
            </Button>
            <Button variant="secondary" size="compact" icon={<IconFileZip />} disabled={busy} onClick={onImportFile}>
              {t("cc.getPets.import.action")}
            </Button>
          </>
        )}
      />

      <div className="cc-browser-bar">
        <PageTabs
          label={t("cc.getPets.tab.label")}
          tabs={formatTabs}
          value={formatTab}
          onChange={onFormatTabChange}
        />
        <span className="cc-spacer" />
        <button type="button" className="cc-link-button" onClick={onOpenWebsiteGallery}>
          {t("cc.getPets.gallery.website")}
          <IconExternalLink aria-hidden="true" />
        </button>
      </div>

      <div className="cc-gallery-toolbar">
        <div className="cc-gallery-search-row">
          <label className="cc-search">
            <IconSearch aria-hidden="true" />
            <input
              type="search"
              value={query}
              placeholder={t("cc.getPets.search.placeholder")}
              aria-label={t("cc.getPets.search.label")}
              onChange={(event) => onQueryChange(event.target.value)}
            />
          </label>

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

        <div className="cc-chip-row" role="radiogroup" aria-label={t("cc.getPets.filter.label")}>
          {filters.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={filter === item.id}
              className={`cc-chip ${filter === item.id ? "active" : ""}`}
              onClick={() => onFilterChange(item.id)}
            >
              {item.icon}
              {item.label}
              {item.count !== null && <span className="cc-chip-count">{item.count.toLocaleString()}</span>}
            </button>
          ))}
        </div>
      </div>

      {showMotionSection && (
        <section className="cc-group" aria-labelledby="motion-gallery-title">
          <div className="cc-group-head">
            <h2 className="cc-group-title" id="motion-gallery-title">
              <IconKeyframes className="cc-title-icon motion" aria-hidden="true" />
              {t("cc.getPets.motion.title")}
              {motionPets.length > 0 && <span className="cc-count">{motionPets.length}</span>}
            </h2>
            <span className="cc-muted cc-group-subtitle">{t("cc.getPets.motion.subtitle")}</span>
          </div>

          {loading ? (
            <div className="cc-gallery-grid" aria-busy="true">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="cc-card cc-gallery-skeleton" />
              ))}
            </div>
          ) : motionPets.length === 0 ? (
            <IllustratedEmpty
              art={searching ? "empty-search" : "getpets"}
              title={searching
                ? t("cc.getPets.empty.searchTitle", { query: query.trim() })
                : filter === "favorites"
                  ? t("cc.getPets.empty.favoritesTitle")
                  : t("cc.getPets.motion.emptyTitle")}
              body={searching
                ? t("cc.getPets.empty.body")
                : filter === "favorites"
                  ? t("cc.getPets.empty.favoritesBody")
                  : t("cc.getPets.motion.emptyBody")}
              actions={(
                <Button
                  variant="secondary"
                  size="compact"
                  icon={searching ? <IconBrush /> : <IconPaw />}
                  onClick={searching ? onOpenStudio : filter === "favorites" ? () => onFilterChange("all") : onOpenMyPets}
                >
                  {searching
                    ? t("pets.studio.action")
                    : filter === "favorites"
                      ? t("pets.filter.all")
                      : t("cc.getPets.motion.openMyPets")}
                </Button>
              )}
            />
          ) : (
            <div className="cc-gallery-grid">
              {motionPets.map((pet) => (
                <GalleryCard
                  key={`motion-${pet.id}`}
                  pet={pet}
                  busy={busy}
                  installProgress={installProgress}
                  onOpen={() => onOpen(pet.id)}
                  onInstall={() => onInstall(pet.id)}
                  onToggleFavorite={() => onToggleFavorite(pet.id, !pet.favorited)}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {showClassicSection && (
        <section className="cc-group" aria-labelledby="gallery-title">
          {formatTab === "all" && motionPets.length > 0 && (
            <div className="cc-group-head">
              <h2 className="cc-group-title" id="gallery-title">
                <IconLayoutGrid className="cc-title-icon" aria-hidden="true" />
                {t("cc.getPets.classic.title")}
                {counts.total !== null && <span className="cc-count">{counts.total.toLocaleString()}</span>}
              </h2>
            </div>
          )}

          {loading ? (
            <div className="cc-gallery-grid" aria-busy="true">
              {Array.from({ length: 8 }, (_, index) => (
                <div key={index} className="cc-card cc-gallery-skeleton" />
              ))}
            </div>
          ) : classicPets.length === 0 ? (
            <IllustratedEmpty
              art="empty-search"
              title={searching
                ? t("cc.getPets.empty.searchTitle", { query: query.trim() })
                : filter === "favorites"
                  ? t("cc.getPets.empty.favoritesTitle")
                  : t("cc.getPets.empty.title")}
              body={filter === "favorites" && !searching
                ? t("cc.getPets.empty.favoritesBody")
                : t("cc.getPets.empty.body")}
              actions={(
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
                  <Button
                    variant="secondary"
                    size="compact"
                    icon={filter === "favorites" && !searching ? <IconPaw /> : <IconBrush />}
                    onClick={filter === "favorites" && !searching ? () => onFilterChange("all") : onOpenStudio}
                  >
                    {filter === "favorites" && !searching ? t("pets.filter.all") : t("pets.studio.action")}
                  </Button>
                  {onRequestPet && (
                    <Button variant="primary" size="compact" icon={<IconPaw />} onClick={onRequestPet}>
                      {t("cc.feedback.cta.requestPet")}
                    </Button>
                  )}
                </div>
              )}
            />
          ) : (
            <div className="cc-gallery-grid">
              {classicPets.map((pet) => (
                <GalleryCard
                  key={`${pet.sourceKind ?? "catalog"}-${pet.id}`}
                  pet={pet}
                  busy={busy}
                  installProgress={installProgress}
                  onOpen={() => onOpen(pet.id)}
                  onInstall={() => onInstall(pet.id)}
                  onToggleFavorite={() => onToggleFavorite(pet.id, !pet.favorited)}
                />
              ))}
            </div>
          )}

          {showPager && (
            <div className="cc-pager">
              <Button
                variant="secondary"
                size="compact"
                icon={<IconChevronLeft />}
                disabled={busy || page <= 0}
                onClick={() => onPageChange(page - 1)}
              >
                {t("pets.pager.prev")}
              </Button>
              <span className="cc-muted">{t("cc.getPets.pager.page", { page: page + 1, pageCount })}</span>
              <Button
                variant="secondary"
                size="compact"
                icon={<IconChevronRight />}
                iconPosition="right"
                disabled={busy || page >= pageCount - 1}
                onClick={() => onPageChange(page + 1)}
              >
                {t("pets.pager.next")}
              </Button>
            </div>
          )}
        </section>
      )}

      {onRequestPet && (
        <div className="fb-inline-cta">
          <span>
            <strong>{t("cc.feedback.cta.petBannerTitle")}</strong>{" "}
            {t("cc.feedback.cta.petBannerBody")}
          </span>
          <Button variant="secondary" size="compact" icon={<IconChevronRight />} iconPosition="right" onClick={onRequestPet}>
            {t("cc.feedback.cta.requestPet")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Uniform gallery card for both Motion and Classic pets on the Get pets index. */
function GalleryCard({
  pet,
  busy,
  installProgress,
  onOpen,
  onInstall,
  onToggleFavorite,
}: {
  readonly pet: GetPetsCardPet;
  readonly busy: boolean;
  readonly installProgress: PetInstallProgress | null;
  readonly onOpen: () => void;
  readonly onInstall: () => void;
  readonly onToggleFavorite: () => void;
}) {
  const { t } = useI18n();
  const isMotion = pet.format === "motion";
  const progress = getInstallProgressForPet(installProgress, pet.id);
  const sizeLabel = shouldShowPackageSize(pet) ? formatPackageSize(pet.zipBytes) : null;
  const canInstall = !pet.installed && pet.sourceKind === "catalog" && !pet.requiresOpenPetsVersion;
  const hasWardrobe = isMotion
    ? Boolean(pet.motionCapabilities?.outfitsCount && pet.motionCapabilities.outfitsCount > 1)
    : Boolean(pet.wardrobeZip);
  const previewSrc = isMotion
    ? safePetImage(pet.preview) || safePetImage(pet.previewClip)
    : pet.spritesheet || pet.preview;

  return (
    <article className="cc-card cc-gallery-card">
      <button
        type="button"
        className="cc-card-open"
        aria-label={t("pets.aria.view", { name: pet.displayName })}
        onClick={onOpen}
      >
        <span className={`cc-card-art ${isMotion ? "is-motion" : ""}`}>
          {hasWardrobe && (
            <span className="cc-card-corner-badge" title={t("cc.getPets.card.wardrobe")}>
              <IconShirt aria-hidden="true" />
            </span>
          )}
          <PetPreviewCard
            src={previewSrc}
            label={pet.displayName}
            spriteLayout={isMotion ? undefined : pet.spriteLayout}
            previewFormat={isMotion ? "image" : pet.previewFormat}
            previewWidth={pet.previewWidth}
            previewHeight={pet.previewHeight}
            playing={false}
            size="thumb"
          />
        </span>
        <span className="cc-card-name">{pet.displayName}</span>
        {pet.stats?.creator && (
          <span className="cc-card-creator">{pet.stats.creator.name}</span>
        )}
        <CardStatsRow stats={pet.stats} sizeLabel={sizeLabel} />
      </button>

      <CardInstallFooter
        pet={pet}
        canInstall={canInstall}
        busy={busy}
        progress={progress}
        onInstall={onInstall}
        onToggleFavorite={onToggleFavorite}
      />
    </article>
  );
}

/** Downloads and package-size strip shown on gallery cards; hearts live in the interactive footer button. */
function CardStatsRow({
  stats,
  sizeLabel,
}: {
  readonly stats?: CatalogPetInsights | null;
  readonly sizeLabel: string | null;
}) {
  const { t } = useI18n();
  const hasDownloads = Boolean(stats && stats.downloads > 0);
  if (!hasDownloads && !sizeLabel) {
    return null;
  }

  return (
    <span className="cc-card-stats">
      {hasDownloads && stats && (
        <span className="cc-card-stat" title={t("cc.getPets.stats.downloads", { count: stats.downloads.toLocaleString() })}>
          <IconDownload aria-hidden="true" />
          {formatCompactCount(stats.downloads)}
        </span>
      )}
      {sizeLabel && (
        <span className="cc-card-stat">
          {sizeLabel}
        </span>
      )}
    </span>
  );
}

function CardInstallFooter({
  pet,
  canInstall,
  busy,
  progress,
  onInstall,
  onToggleFavorite,
}: {
  readonly pet: GetPetsCardPet;
  readonly canInstall: boolean;
  readonly busy: boolean;
  readonly progress: ReturnType<typeof getInstallProgressForPet>;
  readonly onInstall: () => void;
  readonly onToggleFavorite: () => void;
}) {
  const { t } = useI18n();
  const heartCount = pet.stats?.hearts;
  const favorited = Boolean(pet.favorited);

  if (progress.active) {
    let label = t("cc.getPets.install.downloading");
    if (progress.phase === "verifying") {
      label = t("cc.getPets.install.verifying");
    } else if (progress.phase === "extracting") {
      label = t("cc.getPets.install.extracting");
    } else if (progress.percent !== undefined) {
      label = t("cc.getPets.install.downloadingProgress", { percent: progress.percent });
    }

    return (
      <div className="cc-card-foot cc-card-foot-progress">
        <span className="cc-progress-label">{label}</span>
        <div className="cc-progress-track" aria-hidden="true">
          <div
            className={`cc-progress-fill ${progress.percent === undefined ? "is-indeterminate" : ""}`}
            style={progress.percent !== undefined ? { width: `${progress.percent}%` } : undefined}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="cc-card-foot">
      <button
        type="button"
        className={`cc-heart-btn ${favorited ? "is-hearted" : ""}`}
        aria-pressed={favorited}
        aria-label={t(favorited ? "cc.getPets.heart.remove" : "cc.getPets.heart.add", { name: pet.displayName })}
        title={t(favorited ? "cc.getPets.heart.remove" : "cc.getPets.heart.add", { name: pet.displayName })}
        onClick={onToggleFavorite}
      >
        {favorited ? <IconHeartFilled aria-hidden="true" /> : <IconHeart aria-hidden="true" />}
        {typeof heartCount === "number" && (heartCount > 0 || favorited) && (
          <span>{formatCompactCount(heartCount)}</span>
        )}
      </button>
      <span className="cc-spacer" />
      {pet.installed ? (
        <span className="cc-foot-note">
          <IconCheck />
          {t("cc.getPets.card.added")}
        </span>
      ) : pet.requiresOpenPetsVersion ? (
        <span className="cc-foot-note">
          {t("pets.badge.needsUpdate", { version: pet.requiresOpenPetsVersion })}
        </span>
      ) : canInstall ? (
        <Button
          variant="secondary"
          size="compact"
          icon={<IconDownload />}
          disabled={busy}
          ariaLabel={t("pets.aria.install", { name: pet.displayName })}
          onClick={onInstall}
        >
          {t("cc.getPets.card.add")}
        </Button>
      ) : null}
    </div>
  );
}
