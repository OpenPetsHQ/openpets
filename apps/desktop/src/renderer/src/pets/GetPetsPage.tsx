import React from "react";
import { IconBrush, IconCheck, IconChevronLeft, IconChevronRight, IconDownload, IconExternalLink, IconFileZip, IconSearch, IconSparkles, IconStar, IconWaveform } from "@tabler/icons-react";

import { PetPreviewCard } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import { IllustratedEmpty, PageHeader } from "../shell/page-kit.js";

export type GetPetsFilter = "all" | "featured" | "originals";

/** One pet as the Get pets gallery shows it: catalog data plus whether it is installed. */
export type GetPetsCardPet = {
  readonly id: string;
  readonly displayName: string;
  readonly description?: string;
  readonly preview?: string;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly format?: "classic" | "motion";
  readonly previewFormat?: "image" | "atlas";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly installed?: boolean;
  readonly builtIn?: boolean;
  readonly requiresOpenPetsVersion?: string;
  readonly sourceKind?: "installed" | "catalog" | "codex";
};

export type GetPetsCounts = {
  readonly total: number | null;
  readonly featured: number | null;
  readonly originals: number | null;
};

/**
 * Get pets: every way to get a new companion. Pet Studio and pet files sit on
 * top as two short cards; the catalog gallery below is the main browsing area.
 * Motion pets get their own row once the catalog has any.
 */
export function GetPetsPage({
  pets,
  loading,
  counts,
  filter,
  query,
  page,
  pageCount,
  busy,
  onFilterChange,
  onQueryChange,
  onPageChange,
  onOpen,
  onInstall,
  onOpenStudio,
  onImportFile,
  onOpenWebsiteGallery,
}: {
  readonly pets: readonly GetPetsCardPet[];
  readonly loading: boolean;
  readonly counts: GetPetsCounts;
  readonly filter: GetPetsFilter;
  readonly query: string;
  readonly page: number;
  readonly pageCount: number;
  readonly busy: boolean;
  readonly onFilterChange: (filter: GetPetsFilter) => void;
  readonly onQueryChange: (query: string) => void;
  readonly onPageChange: (page: number) => void;
  readonly onOpen: (petId: string) => void;
  readonly onInstall: (petId: string) => void;
  readonly onOpenStudio: () => void;
  readonly onImportFile: () => void;
  readonly onOpenWebsiteGallery: () => void;
}) {
  const { t } = useI18n();
  const motionPets = pets.filter((pet) => pet.format === "motion" && !pet.builtIn);
  const classicPets = pets.filter((pet) => pet.format !== "motion");
  const searching = query.trim().length > 0;
  const showPager = pageCount > 1 && !searching && filter === "all";

  const filters: ReadonlyArray<{ readonly id: GetPetsFilter; readonly label: string; readonly count: number | null; readonly icon?: React.ReactNode }> = [
    { id: "all", label: t("pets.filter.all"), count: counts.total },
    { id: "featured", label: t("pets.filter.featured"), count: counts.featured, icon: <IconStar /> },
    { id: "originals", label: t("pets.filter.originals"), count: counts.originals, icon: <IconSparkles /> },
  ];

  const renderCard = (pet: GetPetsCardPet) => (
    <GalleryCard
      key={`${pet.sourceKind ?? "catalog"}-${pet.id}`}
      pet={pet}
      busy={busy}
      onOpen={() => onOpen(pet.id)}
      onInstall={() => onInstall(pet.id)}
    />
  );

  return (
    <div className="cc-page">
      <PageHeader
        title={t("cc.getPets.title")}
        description={t("cc.getPets.description")}
        art="getpets"
      />

      <div className="cc-way-grid">
        <WayCard
          art="studio/studio-hero.webp"
          icon={<IconBrush />}
          title={t("pets.studio.title")}
          body={t("pets.studio.body")}
          action={(
            <Button variant="primary" size="compact" icon={<IconSparkles />} onClick={onOpenStudio}>
              {t("pets.studio.action")}
            </Button>
          )}
        />
        <WayCard
          art="illustrations/import.webp"
          icon={<IconFileZip />}
          title={t("cc.getPets.import.title")}
          body={t("cc.getPets.import.body")}
          action={(
            <Button variant="secondary" size="compact" icon={<IconFileZip />} disabled={busy} onClick={onImportFile}>
              {t("cc.getPets.import.action")}
            </Button>
          )}
        />
      </div>

      {motionPets.length > 0 && (
        <section className="cc-group">
          <div className="cc-group-head">
            <h2 className="cc-group-title">
              <IconWaveform className="cc-title-icon motion" aria-hidden="true" />
              {t("cc.getPets.motion.title")}
              <span className="cc-count">{motionPets.length}</span>
            </h2>
          </div>
          <div className="cc-gallery-grid">{motionPets.map(renderCard)}</div>
        </section>
      )}

      <section className="cc-group" aria-labelledby="gallery-title">
        <div className="cc-group-head">
          <h2 className="cc-group-title" id="gallery-title">{t("cc.getPets.gallery.title")}</h2>
          <span className="cc-spacer" />
          <button type="button" className="cc-link-button" onClick={onOpenWebsiteGallery}>
            {t("cc.getPets.gallery.website")}
            <IconExternalLink aria-hidden="true" />
          </button>
        </div>

        <div className="cc-gallery-toolbar">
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

        {loading ? (
          <div className="cc-gallery-grid" aria-busy="true">
            {Array.from({ length: 8 }, (_, index) => <div key={index} className="cc-card cc-gallery-skeleton" />)}
          </div>
        ) : classicPets.length === 0 ? (
          <IllustratedEmpty
            art="empty-search"
            title={searching ? t("cc.getPets.empty.searchTitle", { query: query.trim() }) : t("cc.getPets.empty.title")}
            body={t("cc.getPets.empty.body")}
            actions={(
              <Button variant="secondary" size="compact" icon={<IconBrush />} onClick={onOpenStudio}>
                {t("pets.studio.action")}
              </Button>
            )}
          />
        ) : (
          <div className="cc-gallery-grid">{classicPets.map(renderCard)}</div>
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
    </div>
  );
}

function WayCard({ art, icon, title, body, action }: {
  readonly art: string;
  readonly icon: React.ReactNode;
  readonly title: string;
  readonly body: string;
  readonly action: React.ReactNode;
}) {
  return (
    <article className="cc-way-card">
      <div className="cc-way-copy">
        <span className="cc-panel-icon" aria-hidden="true">{icon}</span>
        <strong>{title}</strong>
        <p>{body}</p>
        <div>{action}</div>
      </div>
      <img className="cc-way-art" src={art} alt="" draggable={false} />
    </article>
  );
}

/** A gallery pet: the whole card opens the pet; Install is a separate quick action. */
function GalleryCard({ pet, busy, onOpen, onInstall }: {
  readonly pet: GetPetsCardPet;
  readonly busy: boolean;
  readonly onOpen: () => void;
  readonly onInstall: () => void;
}) {
  const { t } = useI18n();
  const canInstall = !pet.installed && pet.sourceKind === "catalog" && !pet.requiresOpenPetsVersion;

  return (
    <article className="cc-card cc-gallery-card">
      <button type="button" className="cc-card-open" aria-label={t("pets.aria.view", { name: pet.displayName })} onClick={onOpen}>
        <span className="cc-card-art">
          <PetPreviewCard
            src={pet.spritesheet || pet.preview}
            label={pet.displayName}
            spriteLayout={pet.spriteLayout}
            previewFormat={pet.previewFormat}
            previewWidth={pet.previewWidth}
            previewHeight={pet.previewHeight}
            size="thumb"
          />
        </span>
        <span className="cc-card-name">{pet.displayName}</span>
      </button>
      <div className="cc-card-foot">
        {pet.installed ? (
          <span className="cc-foot-note"><IconCheck />{t("cc.getPets.card.added")}</span>
        ) : pet.requiresOpenPetsVersion ? (
          <span className="cc-foot-note">{t("pets.badge.needsUpdate", { version: pet.requiresOpenPetsVersion })}</span>
        ) : null}
        <span className="cc-spacer" />
        {canInstall && (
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
        )}
      </div>
    </article>
  );
}
