import { useMemo } from "react";
import { IconArrowRight, IconMessageCircle, IconMicrophone } from "@tabler/icons-react";

import type { CompanionRecord } from "../../../state/companion-state.js";
import { classicPetStill, PetPreviewCard } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n";
import type { CompanionCardPet, CompanionMotionPlaybackApi } from "../pets/CompanionsPage.js";
import {
  MotionPreviewPlaybackContext,
  PetAnimationPreview,
  type MotionPreviewPlayback,
} from "../pets/PetAnimationPreview.js";
import { LivePetModelPreview } from "../pets/PetModelPreview.js";
import { petTone } from "../pets/pet-tone.js";
import { resolvePreviewScene } from "../pets/preview-scene.js";
import { useIdleMotionPreview, usePrefersReducedMotion } from "../pets/use-pet-animations.js";
import type { SettingsPreferences } from "../settings/settings-types.js";
import { illustrationUrl, Select } from "../shell/page-kit.js";

/** How the chat and talk buttons sit on the desktop pet. */
export type PetButtonsLook = Pick<
  SettingsPreferences,
  "showChatButton" | "showTalkButton" | "petButtonsPosition" | "petButtonsSize"
>;

/**
 * The primary pet as it stands on the desktop, wearing its chat and talk
 * buttons, so a change to them is visible where it is made.
 */
export function AssistantPetStage({
  pet,
  primary,
  companions,
  buttons,
  customSceneIds,
  motionPlaybackApi,
  busy,
  onSelectPrimary,
  onOpenPet,
  onOpenMyPets,
}: {
  readonly pet: CompanionCardPet | null;
  readonly primary: CompanionRecord | null;
  readonly companions: readonly CompanionRecord[];
  readonly buttons: PetButtonsLook | null;
  readonly customSceneIds: readonly string[];
  readonly motionPlaybackApi?: CompanionMotionPlaybackApi;
  readonly busy: boolean;
  readonly onSelectPrimary: (companionId: string) => void;
  readonly onOpenPet?: (petId: string) => void;
  readonly onOpenMyPets?: () => void;
}) {
  const { t } = useI18n();
  const isMotion = pet?.format === "motion";
  const scene = pet
    ? resolvePreviewScene({
        savedSceneId: primary?.previewScene,
        customSceneIds,
        petId: pet.id,
        isMotion,
      })
    : null;
  const stageClass = [
    "cc-stage",
    scene?.imageUrl ? "has-scene" : "cc-pet-backdrop",
    isMotion ? "is-motion" : "is-classic",
    "is-own-pet",
    pet?.is3d ? "is-3d" : "",
  ].join(" ");

  return (
    <section
      className="cc-panel cc-assistant-pet"
      data-pet-tone={pet ? petTone(pet) : "sky"}
      aria-label={t("cc.assistant.primaryPetLabel")}
    >
      <div className={stageClass}>
        {scene?.imageUrl && <img className="cc-stage-scene" src={scene.imageUrl} alt="" draggable={false} />}
        {pet && primary && (
          <StagePet pet={pet} name={primary.displayName} motionPlaybackApi={motionPlaybackApi} />
        )}
        {!primary && (
          <img className="cc-assistant-no-pet" src={illustrationUrl("empty-companions")} alt="" draggable={false} />
        )}
        {pet && buttons && <StageButtons buttons={buttons} />}
      </div>

      <div className="cc-assistant-pet-foot">
        {primary ? (
          <>
            <div className="cc-assistant-pet-row">
              <span className="cc-assistant-pet-label">{t("cc.assistant.primaryPetLabel")}</span>
              {onOpenPet && (
                <button type="button" className="cc-link-button" onClick={() => onOpenPet(primary.petId)}>
                  {t("cc.assistant.customizePet")}
                  <IconArrowRight size={13} aria-hidden="true" />
                </button>
              )}
            </div>
            {companions.length > 1 ? (
              <Select
                label={t("cc.assistant.primaryPetLabel")}
                options={companions.map((companion) => ({
                  value: companion.id,
                  label: companion.displayName,
                }))}
                value={primary.id}
                disabled={busy}
                onChange={onSelectPrimary}
              />
            ) : (
              <strong>{primary.displayName}</strong>
            )}
          </>
        ) : (
          <div className="cc-assistant-pet-row">
            <span className="cc-muted">{t("cc.assistant.noPetSelected")}</span>
            {onOpenMyPets && (
              <Button variant="secondary" size="compact" onClick={onOpenMyPets}>
                {t("cc.assistant.chooseInMyPets")}
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function StagePet({ pet, name, motionPlaybackApi }: {
  readonly pet: CompanionCardPet;
  readonly name: string;
  readonly motionPlaybackApi?: CompanionMotionPlaybackApi;
}) {
  const playing = !usePrefersReducedMotion();
  const isMotion = pet.format === "motion";
  const idlePreview = useIdleMotionPreview({
    petId: pet.id,
    outfitId: pet.outfitId,
    wanted: isMotion && !pet.broken,
    getPetAnimations: motionPlaybackApi?.getPetAnimations,
  });
  const playback = useMemo<MotionPreviewPlayback>(
    () => ({
      speed: motionPlaybackApi?.speed ?? 1,
      loadClip: motionPlaybackApi?.getPetAnimationClip ?? null,
    }),
    [motionPlaybackApi?.speed, motionPlaybackApi?.getPetAnimationClip],
  );

  if (playing && pet.is3d && motionPlaybackApi && idlePreview?.format === "motion") {
    return (
      <LivePetModelPreview
        petId={pet.id}
        changedAt={pet.changedAt}
        preview={idlePreview}
        label={name}
        speed={motionPlaybackApi.speed}
        api={motionPlaybackApi.models}
      />
    );
  }
  if (idlePreview) {
    return (
      <MotionPreviewPlaybackContext.Provider value={playback}>
        <PetAnimationPreview preview={idlePreview} label={name} size="stage" playing={playing} />
      </MotionPreviewPlaybackContext.Provider>
    );
  }
  return (
    <PetPreviewCard
      src={isMotion ? pet.preview : pet.spritesheet ?? pet.preview}
      stillSrc={isMotion ? undefined : classicPetStill(pet)}
      label={name}
      spriteLayout={pet.spriteLayout}
      previewFormat={isMotion ? "image" : pet.previewFormat}
      previewWidth={pet.previewWidth}
      previewHeight={pet.previewHeight}
      playing={playing}
      size="detail"
    />
  );
}

/** A picture of the buttons only; the real ones live in the pet window (assets/pet-window.css). */
function StageButtons({ buttons }: { readonly buttons: PetButtonsLook }) {
  return (
    <span
      className={`cc-assistant-pet-buttons is-${buttons.petButtonsPosition} is-${buttons.petButtonsSize}`}
      aria-hidden="true"
    >
      {buttons.showChatButton && <span className="is-chat"><IconMessageCircle stroke={2.2} /></span>}
      {buttons.showTalkButton && <span className="is-talk"><IconMicrophone stroke={2.2} /></span>}
    </span>
  );
}
