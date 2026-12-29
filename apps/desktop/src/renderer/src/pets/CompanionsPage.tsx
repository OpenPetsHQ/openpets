import React, { useEffect, useMemo, useState } from "react";

import type { CatalogPetRarity } from "@open-pets/pet-format/catalog-validation";
import type { PetAnimationCatalog, PetAnimationPreview as PetAnimationPreviewModel } from "../../../pets/pet-animation-catalog-types.js";
import type { CompanionRecord } from "../../../state/companion-state.js";
import { logPetsEvent, PetPreviewCard } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { PetCardSkeletons } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import { IllustratedEmpty, PageHeader } from "../shell/page-kit.js";
import {
  MotionPreviewPlaybackContext,
  PetAnimationPreview,
  type MotionPreviewPlayback,
} from "./PetAnimationPreview.js";
import { RarityBadge, rarityCardClass } from "./motion-rarity.js";
import { plainScene, resolvePreviewScene } from "./preview-scene.js";
import { ScenePicker, type CustomSceneControls } from "./ScenePicker.js";
import { usePrefersReducedMotion } from "./use-pet-animations.js";
import { IconBrush, IconCrown, IconDeviceDesktop, IconEyeOff, IconFileZip, IconHeart, IconHeartFilled, IconCirclePlay, IconLayoutGrid, IconPlus, IconRefresh, IconShoppingBag, IconTrash, IconX } from "@tabler/icons-react";

/** Optional host bridge enabling smooth hover playback for installed Motion pets. */
export interface CompanionMotionPlaybackApi {
  readonly speed: number;
  readonly getPetAnimations: (petId: string, outfitId: string) => Promise<PetAnimationCatalog>;
  readonly getPetAnimationClip: (petId: string, clipId: string) => Promise<Uint8Array>;
}

/** One installed pet and its companion identity, as the Companions page shows it. */
export type CompanionCardPet = {
  readonly id: string;
  readonly artworkName: string;
  /** The outfit the pet is set to wear now. */
  readonly outfitId: string;
  readonly preview?: string;
  readonly previewClip?: string;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly format?: "classic" | "motion";
  readonly rarity?: CatalogPetRarity;
  readonly edition?: string;
  readonly previewFormat?: "image" | "atlas";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly broken?: boolean;
  readonly canRemove?: boolean;
  readonly favorited?: boolean;
  readonly companion: CompanionRecord | null;
};

/**
 * The Companions page: a picker of the user's pets, primary first and the
 * ones on the desktop before hidden ones. Opening a card shows that pet's
 * page; details are never edited here.
 */
export function CompanionsPage({ pets, status, onRetry, primaryCompanionId, busy, motionPlaybackApi, onOpen, onToggleVisible, onToggleFavorite, customScenes, onChooseScene, onRemove, onGetPets, onOpenStudio, onImportFile }: {
  readonly pets: readonly CompanionCardPet[];
  /** `pets` is only meaningful once ready; before that an empty list does not mean "no pets". */
  readonly status: "loading" | "ready" | "failed";
  readonly onRetry: () => void;
  readonly primaryCompanionId: string | null;
  readonly busy: boolean;
  readonly motionPlaybackApi?: CompanionMotionPlaybackApi;
  readonly onOpen: (petId: string) => void;
  readonly onToggleVisible: (petId: string) => void;
  readonly onToggleFavorite?: (petId: string, favorited: boolean) => void;
  readonly customScenes: CustomSceneControls;
  readonly onChooseScene: (petId: string, sceneId: string) => void;
  readonly onRemove: (petId: string) => void;
  readonly onGetPets: () => void;
  readonly onOpenStudio: () => void;
  readonly onImportFile: () => void;
}) {
  const { t } = useI18n();
  const reducedMotion = usePrefersReducedMotion();
  const [adding, setAdding] = useState(false);
  const motionPlayback = useMemo<MotionPreviewPlayback>(
    () => ({
      speed: motionPlaybackApi?.speed ?? 1,
      loadClip: motionPlaybackApi?.getPetAnimationClip ?? null,
    }),
    [motionPlaybackApi?.speed, motionPlaybackApi?.getPetAnimationClip],
  );
  const isPrimary = (pet: CompanionCardPet): boolean => pet.companion !== null && pet.companion.id === primaryCompanionId;
  const rank = (pet: CompanionCardPet): number => {
    if (isPrimary(pet)) return 0;
    if (pet.format === "motion") return 1;
    return 2;
  };
  const ordered = [...pets].sort((left, right) => rank(left) - rank(right));
  const onDesktop = ordered.filter((pet) => pet.companion?.visible);
  const hidden = ordered.filter((pet) => !pet.companion?.visible);
  const primaryPet = ordered.find((pet) => isPrimary(pet) && pet.companion !== null && !pet.broken)
    ?? ordered.find((pet) => pet.companion !== null && !pet.broken)
    ?? null;
  const primaryPetName = primaryPet ? (primaryPet.companion?.displayName ?? primaryPet.artworkName) : null;

  const renderCard = (pet: CompanionCardPet) => (
    <CompanionCard
      key={pet.id}
      pet={pet}
      primary={isPrimary(pet)}
      busy={busy}
      reducedMotion={reducedMotion}
      getPetAnimations={motionPlaybackApi?.getPetAnimations}
      onOpen={() => onOpen(pet.id)}
      customScenes={customScenes}
      onChooseScene={(sceneId) => onChooseScene(pet.id, sceneId)}
      onToggleVisible={() => onToggleVisible(pet.id)}
      onToggleFavorite={onToggleFavorite ? () => onToggleFavorite(pet.id, !pet.favorited) : undefined}
      onRemove={() => onRemove(pet.id)}
    />
  );

  let description: React.ReactNode;
  if (status === "loading") {
    description = <span className="cc-skeleton cc-skeleton-line cc-hero-description-loading" />;
  } else if (status === "ready") {
    description = pets.length === 0
      ? t("cc.companions.descriptionEmpty")
      : pets.length === 1
        ? t("cc.companions.descriptionOne", { desktop: onDesktop.length })
        : t("cc.companions.description", { pets: pets.length, desktop: onDesktop.length });
  }

  return (
    <MotionPreviewPlaybackContext.Provider value={motionPlayback}>
      <div className="cc-page">
      <PageHeader
        title={t("cc.companions.title")}
        description={description}
        art="companions"
        actions={(
          <Button variant="primary" size="compact" icon={<IconPlus />} onClick={() => setAdding(true)}>
            {t("cc.companions.add")}
          </Button>
        )}
      />

      {status === "loading" ? (
        <section className="cc-group">
          <h2 className="cc-group-title">{t("cc.companions.onDesktop")}</h2>
          <PetCardSkeletons count={3} className="cc-card-grid" label={t("cc.companions.title")} />
        </section>
      ) : status === "failed" ? (
        <IllustratedEmpty
          art="empty-offline"
          title={t("cc.companions.loadFailed")}
          actions={(
            <Button variant="primary" size="compact" icon={<IconRefresh />} onClick={onRetry}>
              {t("common.retry")}
            </Button>
          )}
        />
      ) : pets.length === 0 ? (
        <IllustratedEmpty
          art="empty-companions"
          title={t("cc.companions.emptyTitle")}
          body={t("cc.companions.emptyBody")}
        />
      ) : (
        <>
          {onDesktop.length > 0 ? (
            <section className="cc-group">
              <h2 className="cc-group-title">
                {t("cc.companions.onDesktop")} <span className="cc-count">{onDesktop.length}</span>
              </h2>
              <div className="cc-card-grid">
                {onDesktop.map(renderCard)}
                {pets.length <= 2 && (
                  <button
                    type="button"
                    className="cc-card-ghost"
                    disabled={busy}
                    onClick={() => setAdding(true)}
                  >
                    <span className="cc-card-ghost-icon" aria-hidden="true">
                      <IconPlus size={20} />
                    </span>
                    <strong>{t("cc.companions.add")}</strong>
                    <span>{t("cc.addCompanion.get.body")}</span>
                  </button>
                )}
              </div>
            </section>
          ) : (
            <div className="cc-notice is-info" role="status">
              <IconEyeOff />
              <span>{t("cc.companions.allHidden")}</span>
              {primaryPet && primaryPetName && (
                <>
                  <span className="cc-spacer" />
                  <Button
                    variant="secondary"
                    size="compact"
                    disabled={busy}
                    onClick={() => onToggleVisible(primaryPet.id)}
                  >
                    {t("cc.companions.showPrimary", { name: primaryPetName })}
                  </Button>
                </>
              )}
            </div>
          )}
          {hidden.length > 0 && (
            <section className="cc-group">
              <h2 className="cc-group-title">
                {t("cc.companions.hidden")} <span className="cc-count">{hidden.length}</span>
              </h2>
              <div className="cc-card-grid">{hidden.map(renderCard)}</div>
            </section>
          )}
        </>
      )}

      <AddCompanionDialog
        isOpen={adding}
        onClose={() => setAdding(false)}
        onGetPets={() => {
          setAdding(false);
          onGetPets();
        }}
        onOpenStudio={() => {
          setAdding(false);
          onOpenStudio();
        }}
        onImportFile={() => {
          setAdding(false);
          onImportFile();
        }}
      />
      </div>
    </MotionPreviewPlaybackContext.Provider>
  );
}

function CompanionCard({ pet, primary, busy, reducedMotion = false, getPetAnimations, onOpen, onToggleVisible, onToggleFavorite, customScenes, onChooseScene, onRemove }: {
  readonly pet: CompanionCardPet;
  readonly primary: boolean;
  readonly busy: boolean;
  readonly reducedMotion?: boolean;
  readonly getPetAnimations?: (petId: string, outfitId: string) => Promise<PetAnimationCatalog>;
  readonly onOpen: () => void;
  readonly onToggleVisible: () => void;
  readonly onToggleFavorite?: () => void;
  readonly customScenes: CustomSceneControls;
  readonly onChooseScene: (sceneId: string) => void;
  readonly onRemove: () => void;
}) {
  const { t } = useI18n();
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [idleMotionPreview, setIdleMotionPreview] = useState<PetAnimationPreviewModel | null>(null);
  const companion = pet.companion;
  const name = companion?.displayName ?? pet.artworkName;
  const visible = companion?.visible ?? false;
  const usable = companion !== null && !pet.broken;
  const canRemoveOnCard = Boolean(pet.broken && pet.canRemove);
  const showFooter = usable || canRemoveOnCard;
  const isMotion = pet.format === "motion";
  const formatClass = isMotion ? "is-motion" : "is-classic";
  const scene = usable
    ? resolvePreviewScene({
        savedSceneId: companion.previewScene,
        customSceneIds: customScenes.ids,
        petId: pet.id,
        isMotion,
      })
    : plainScene;
  const animating = (hovered || focused) && !reducedMotion && !pet.broken;

  useEffect(() => {
    setIdleMotionPreview(null);
  }, [pet.id, pet.outfitId]);

  useEffect(() => {
    if (!animating || !isMotion || !getPetAnimations || idleMotionPreview) return;
    let cancelled = false;
    void getPetAnimations(pet.id, pet.outfitId)
      .then((catalog) => {
        if (cancelled) return;
        const idleEntry = catalog.entries.find((entry) => entry.group === "idle" && entry.preview?.format === "motion")
          ?? catalog.entries.find((entry) => entry.preview?.format === "motion");
        if (idleEntry?.preview) {
          setIdleMotionPreview(idleEntry.preview);
        }
      })
      .catch((err: unknown) => {
        logPetsEvent("card-animation-failed", { petId: pet.id, error: String((err as Error)?.message ?? err) });
      });
    return () => {
      cancelled = true;
    };
  }, [animating, isMotion, getPetAnimations, idleMotionPreview, pet.id, pet.outfitId]);

  const rarityClass = isMotion ? rarityCardClass(pet.rarity) : "";
  const cardClassName = [
    "cc-card",
    formatClass,
    primary ? "primary" : "",
    visible ? "" : "is-hidden",
    rarityClass,
  ].filter(Boolean).join(" ");

  return (
    <article
      className={cardClassName}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {onToggleFavorite && (
        <button
          type="button"
          className={`cc-heart-btn cc-heart-icon-only cc-card-corner-heart ${pet.favorited ? "is-hearted" : ""}`}
          aria-pressed={Boolean(pet.favorited)}
          aria-label={t(pet.favorited ? "cc.getPets.heart.remove" : "cc.getPets.heart.add", { name })}
          title={t(pet.favorited ? "cc.getPets.heart.remove" : "cc.getPets.heart.add", { name })}
          onClick={onToggleFavorite}
        >
          {pet.favorited ? <IconHeartFilled aria-hidden="true" /> : <IconHeart aria-hidden="true" />}
        </button>
      )}
      <button
        type="button"
        className="cc-card-open"
        aria-label={t("cc.companions.open", { name })}
        onClick={onOpen}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        <span className={`cc-card-art ${formatClass} ${scene.imageUrl ? "has-scene" : ""}`}>
          {scene.imageUrl && (
            <img className="cc-card-scene" src={scene.imageUrl} alt="" draggable={false} />
          )}
          {animating && isMotion && idleMotionPreview ? (
            <PetAnimationPreview
              preview={idleMotionPreview}
              label={name}
              size="stage"
              playing={true}
            />
          ) : (
            <PetPreviewCard
              src={pet.spritesheet || pet.preview}
              animatedSrc={isMotion ? pet.previewClip : undefined}
              label={name}
              spriteLayout={pet.spriteLayout}
              previewFormat={isMotion ? "image" : pet.previewFormat}
              previewWidth={pet.previewWidth}
              previewHeight={pet.previewHeight}
              playing={animating}
              size="detail"
            />
          )}
        </span>
        <span className="cc-card-name">{name}</span>
        <span className="cc-badges">
          {primary && <span className="cc-badge cc-badge-accent"><IconCrown />{t("pets.badge.primary")}</span>}
          <span className={`cc-pet-meta-item ${isMotion ? "is-motion" : ""}`}>
            {isMotion ? <IconCirclePlay /> : <IconLayoutGrid />}
            {isMotion ? t("pets.badge.motion") : t("pets.badge.classic")}
          </span>
          {isMotion && <RarityBadge rarity={pet.rarity} compact />}
          {pet.broken && <span className="cc-badge cc-badge-danger">{t("pets.badge.broken")}</span>}
        </span>
      </button>
      {usable && <ScenePicker scene={scene} petName={name} compact customScenes={customScenes} onChoose={onChooseScene} t={t} />}
      {showFooter && (
        <div className="cc-card-foot">
          {confirmingRemove ? (
            <>
              <Button
                variant="danger"
                size="compact"
                disabled={busy}
                onClick={() => {
                  setConfirmingRemove(false);
                  onRemove();
                }}
              >
                {t("cc.pet.behavior.remove")}
              </Button>
              <span className="cc-spacer" />
              <Button variant="secondary" size="compact" disabled={busy} onClick={() => setConfirmingRemove(false)}>
                {t("common.cancel")}
              </Button>
            </>
          ) : (
            <>
              {usable && (
                <span className="cc-foot-note">
                  {visible ? <IconDeviceDesktop /> : <IconEyeOff />}
                  <span>{visible ? t("cc.pet.onDesktop") : t("cc.companions.hidden")}</span>
                </span>
              )}
              <span className="cc-spacer" />
              {canRemoveOnCard && (
                <button
                  type="button"
                  className="cc-card-remove-btn"
                  aria-label={t("cc.pet.behavior.removeName", { name })}
                  title={t("cc.pet.behavior.removeName", { name })}
                  disabled={busy}
                  onClick={() => setConfirmingRemove(true)}
                >
                  <IconTrash />
                </button>
              )}
              {usable && (
                <button
                  type="button"
                  className="cc-switch"
                  role="switch"
                  aria-checked={visible}
                  aria-label={visible ? t("cc.companions.hide", { name }) : t("cc.companions.show", { name })}
                  disabled={busy}
                  onClick={onToggleVisible}
                />
              )}
            </>
          )}
        </div>
      )}
    </article>
  );
}

/** Every way to get a new pet, in one place. Each choice ends back on Companions. */
function AddCompanionDialog({ isOpen, onClose, onGetPets, onOpenStudio, onImportFile }: {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onGetPets: () => void;
  readonly onOpenStudio: () => void;
  readonly onImportFile: () => void;
}) {
  const { t } = useI18n();
  const choices = [
    { id: "get", title: t("cc.getPets.title"), body: t("cc.addCompanion.get.body"), action: t("cc.addCompanion.get.action"), onClick: onGetPets, icon: <IconShoppingBag /> },
    { id: "studio", title: t("pets.studio.eyebrow"), body: t("cc.addCompanion.studio.body"), action: t("cc.addCompanion.studio.action"), onClick: onOpenStudio, icon: <IconBrush /> },
    { id: "import", title: t("cc.getPets.import.action"), body: t("cc.getPets.import.body"), action: t("cc.addCompanion.import.action"), onClick: onImportFile, icon: <IconFileZip /> },
  ];

  return (
    <AccessibleDialog isOpen={isOpen} onClose={onClose} titleId="add-companion-title" className="cc-dialog">
      <div className="cc-dialog-head">
        <h2 id="add-companion-title">{t("cc.addCompanion.title")}</h2>
        <span className="cc-spacer" />
        <button type="button" className="cc-icon-button" aria-label={t("common.close")} onClick={onClose}>
          <IconX />
        </button>
      </div>
      <div className="cc-list">
        {choices.map((choice) => (
          <div key={choice.id} className="cc-row">
            <span className="cc-row-icon" aria-hidden="true">{choice.icon}</span>
            <span className="cc-row-text">
              <strong>{choice.title}</strong>
              <small>{choice.body}</small>
            </span>
            <Button variant="secondary" size="compact" onClick={choice.onClick}>{choice.action}</Button>
          </div>
        ))}
      </div>
    </AccessibleDialog>
  );
}
