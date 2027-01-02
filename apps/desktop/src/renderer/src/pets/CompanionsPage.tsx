import React, { useMemo, useState } from "react";

import type { CatalogPetRarity } from "@open-pets/pet-format/catalog-validation";
import type { PetAnimationCatalog } from "../../../pets/pet-animation-catalog-types.js";
import type { CompanionRecord } from "../../../state/companion-state.js";
import { PetPreviewCard } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { PetCardSkeletons } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import { IllustratedEmpty, LoadFailed, PageHeader } from "../shell/page-kit.js";
import { CreatePetCard } from "../studio/CreatePetCard.js";
import {
  MotionPreviewPlaybackContext,
  PetAnimationPreview,
  type MotionPreviewPlayback,
} from "./PetAnimationPreview.js";
import { AddPetDialog } from "./AddPetDialog.js";
import { RarityBadge, rarityCardClass } from "./motion-rarity.js";
import { plainScene, resolvePreviewScene } from "./preview-scene.js";
import { ScenePicker, type CustomSceneControls } from "./ScenePicker.js";
import { useIdleMotionPreview, usePrefersReducedMotion } from "./use-pet-animations.js";
import { IconCrown, IconDeviceDesktop, IconEye, IconEyeOff, IconPlus, IconTrash } from "@tabler/icons-react";
import { PetFormatBadge } from "./PetFormatBadge.js";
import { LivePetModelPreview } from "./PetModelPreview.js";
import type { PetModelApi } from "./use-pet-model.js";
import { petTone } from "./pet-tone.js";

/** Optional host bridge enabling smooth hover playback for installed Motion pets. */
export interface CompanionMotionPlaybackApi {
  readonly speed: number;
  readonly getPetAnimations: (petId: string, outfitId: string) => Promise<PetAnimationCatalog>;
  readonly getPetAnimationClip: (petId: string, clipId: string) => Promise<Uint8Array>;
  /** Where 3D pets get their model. */
  readonly models: PetModelApi;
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
  readonly is3d?: boolean;
  readonly isPixel?: boolean;
  readonly changedAt?: number;
  readonly rarity?: CatalogPetRarity;
  readonly edition?: string;
  readonly previewFormat?: "image" | "atlas";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly broken?: boolean;
  readonly canRemove?: boolean;
  readonly companion: CompanionRecord | null;
};

/**
 * The Companions page: one grid of the user's pets, primary first and the ones
 * on the desktop before hidden ones, which are faded. Opening a card shows that
 * pet's page; details are never edited here.
 */
export function CompanionsPage({ pets, status, loadError, onRetry, primaryCompanionId, busy, motionPlaybackApi, onOpen, onToggleVisible, customScenes, onChooseScene, onRemove, onGetPets, onOpenStudio, onRemix, onImportFile }: {
  readonly pets: readonly CompanionCardPet[];
  /** `pets` is only meaningful once ready; before that an empty list does not mean "no pets". */
  readonly status: "loading" | "ready" | "failed";
  readonly loadError?: string;
  readonly onRetry: () => void;
  readonly primaryCompanionId: string | null;
  readonly busy: boolean;
  readonly motionPlaybackApi?: CompanionMotionPlaybackApi;
  readonly onOpen: (petId: string) => void;
  readonly onToggleVisible: (petId: string) => void;
  readonly customScenes: CustomSceneControls;
  readonly onChooseScene: (petId: string, sceneId: string) => void;
  readonly onRemove: (petId: string) => void;
  readonly onGetPets: () => void;
  readonly onOpenStudio: () => void;
  /** Leads to pets that can be remixed. */
  readonly onRemix: () => void;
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
  const wasHidden = useHiddenWhenFirstShown(pets);
  const ordered = [...pets].sort((left, right) => (
    Number(wasHidden(left)) - Number(wasHidden(right)) || rank(left) - rank(right)
  ));
  const onDesktop = ordered.filter((pet) => pet.companion?.visible);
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
      motionPlaybackApi={motionPlaybackApi}
      onOpen={() => onOpen(pet.id)}
      customScenes={customScenes}
      onChooseScene={(sceneId) => onChooseScene(pet.id, sceneId)}
      onToggleVisible={() => onToggleVisible(pet.id)}
      onRemove={() => onRemove(pet.id)}
    />
  );

  const allHidden = pets.length > 0 && onDesktop.length === 0;
  let description: React.ReactNode;
  if (status === "loading") {
    description = <span className="cc-skeleton cc-skeleton-line cc-hero-description-loading" />;
  } else if (status === "ready") {
    if (pets.length === 0) {
      description = t("cc.companions.descriptionEmpty");
    } else if (allHidden) {
      description = t("cc.companions.allHidden");
    } else if (pets.length === 1) {
      description = t("cc.companions.descriptionOne", { desktop: onDesktop.length });
    } else {
      description = t("cc.companions.description", { pets: pets.length, desktop: onDesktop.length });
    }
  }

  return (
    <MotionPreviewPlaybackContext.Provider value={motionPlayback}>
      <div className="cc-page">
      <PageHeader
        title={t("cc.companions.title")}
        description={description}
        art="companions"
        actions={(
          <>
            {allHidden && primaryPet && primaryPetName && (
              <Button
                variant="secondary"
                size="compact"
                icon={<IconEye />}
                disabled={busy}
                onClick={() => onToggleVisible(primaryPet.id)}
              >
                {t("cc.companions.showPrimary", { name: primaryPetName })}
              </Button>
            )}
            <Button variant="primary" size="compact" icon={<IconPlus />} onClick={() => setAdding(true)}>
              {t("cc.companions.add")}
            </Button>
          </>
        )}
      />

      {status === "loading" ? (
        <PetCardSkeletons count={3} className="cc-card-grid" label={t("cc.companions.title")} />
      ) : status === "failed" ? (
        <LoadFailed title={t("cc.companions.loadFailed")} message={loadError} onRetry={onRetry} />
      ) : pets.length === 0 ? (
        <IllustratedEmpty
          art="empty-companions"
          title={t("cc.companions.emptyTitle")}
          body={t("cc.companions.emptyBody")}
        />
      ) : (
        <div className="cc-card-grid">
          {ordered.map(renderCard)}
          <CreatePetCard onCreate={onOpenStudio} onRemix={onRemix} />
        </div>
      )}

      <AddPetDialog
        isOpen={adding}
        onClose={() => setAdding(false)}
        onGetPets={onGetPets}
        onOpenStudio={onOpenStudio}
        onImportFile={onImportFile}
      />
      </div>
    </MotionPreviewPlaybackContext.Provider>
  );
}

/**
 * Whether a pet was hidden when this page first showed it. Sorting by that, not
 * by the live value, keeps a card in place when its desktop switch is flipped.
 */
function useHiddenWhenFirstShown(pets: readonly CompanionCardPet[]): (pet: CompanionCardPet) => boolean {
  const [hiddenById] = useState(() => new Map<string, boolean>());
  for (const pet of pets) {
    if (!hiddenById.has(pet.id)) hiddenById.set(pet.id, !pet.companion?.visible);
  }
  return (pet) => hiddenById.get(pet.id) ?? false;
}

function CompanionCard({ pet, primary, busy, reducedMotion = false, motionPlaybackApi, onOpen, onToggleVisible, customScenes, onChooseScene, onRemove }: {
  readonly pet: CompanionCardPet;
  readonly primary: boolean;
  readonly busy: boolean;
  readonly reducedMotion?: boolean;
  readonly motionPlaybackApi?: CompanionMotionPlaybackApi;
  readonly onOpen: () => void;
  readonly onToggleVisible: () => void;
  readonly customScenes: CustomSceneControls;
  readonly onChooseScene: (sceneId: string) => void;
  readonly onRemove: () => void;
}) {
  const { t } = useI18n();
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  /** The 3D model covers the picture, which stays in place underneath so it never has to load again. */
  const [modelLive, setModelLive] = useState(false);
  const companion = pet.companion;
  const name = companion?.displayName ?? pet.artworkName;
  const visible = companion?.visible ?? false;
  const usable = companion !== null && !pet.broken;
  const canRemove = Boolean(pet.canRemove);
  const showFooter = usable || canRemove;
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

  const idleMotionPreview = useIdleMotionPreview({
    petId: pet.id,
    outfitId: pet.outfitId,
    wanted: animating && isMotion,
    getPetAnimations: motionPlaybackApi?.getPetAnimations,
  });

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
      data-pet-tone={petTone(pet)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        className="cc-card-open"
        aria-label={t("cc.companions.open", { name })}
        onClick={onOpen}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        <span className={`cc-card-art ${formatClass} ${pet.is3d ? "is-3d" : ""} ${modelLive ? "is-live" : ""} ${scene.imageUrl ? "has-scene" : "cc-pet-backdrop"}`}>
          {scene.imageUrl && (
            <img className="cc-card-scene" src={scene.imageUrl} alt="" draggable={false} />
          )}
          <PetFormatBadge isMotion={isMotion} is3d={pet.is3d} isPixel={pet.isPixel} />
          {animating && pet.is3d && motionPlaybackApi && idleMotionPreview?.format === "motion" && (
            <LivePetModelPreview
              petId={pet.id}
              changedAt={pet.changedAt}
              preview={idleMotionPreview}
              label={name}
              speed={motionPlaybackApi.speed}
              api={motionPlaybackApi.models}
              onLiveChange={setModelLive}
            />
          )}
          {animating && isMotion && !pet.is3d && idleMotionPreview ? (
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
              playing={animating && !pet.is3d}
              size="detail"
            />
          )}
        </span>
        <span className="cc-card-title">
          <span className="cc-card-name" title={name}>{name}</span>
          {primary && (
            <span
              className="cc-card-crown"
              role="img"
              aria-label={t("pets.badge.primary")}
              title={t("pets.badge.primary")}
            >
              <IconCrown />
            </span>
          )}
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
              {canRemove && (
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
              <span className="cc-spacer" />
              {usable && (
                <span
                  className="cc-card-visibility"
                  aria-hidden="true"
                  title={visible ? t("cc.pet.onDesktop") : t("cc.companions.hidden")}
                >
                  {visible ? <IconDeviceDesktop /> : <IconEyeOff />}
                </span>
              )}
              {usable && (
                <button
                  type="button"
                  className="cc-switch"
                  role="switch"
                  aria-checked={visible}
                  aria-label={visible ? t("cc.companions.hide", { name }) : t("cc.companions.show", { name })}
                  title={visible ? t("cc.companions.hide", { name }) : t("cc.companions.show", { name })}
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
