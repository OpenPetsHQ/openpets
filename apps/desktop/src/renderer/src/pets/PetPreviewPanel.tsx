import React from "react";
import { IconPlayerPlay } from "@tabler/icons-react";

import type { CatalogMotionPreviewClip } from "@open-pets/pet-format/catalog-validation";
import type { PetAnimationEntry } from "../../../pets/pet-animation-catalog-types.js";
import { classicPetStill, PetPreviewCard, safePetImage } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { petAnimationLabel, petAnimationWhen } from "./pet-animation-labels.js";
import type { ExploreClassicAnimation } from "./pet-browser-helpers.js";
import type { PetDetailPet, PetDetailTranslate } from "./pet-detail-types.js";
import { PetAnimationPreview } from "./PetAnimationPreview.js";
import { PetStage } from "./PetStage.js";
import { plainScene, type PreviewScene } from "./preview-scene.js";
import { ScenePicker, type CustomSceneControls } from "./ScenePicker.js";
import type { PetActivitiesState } from "./use-pet-activities.js";

/**
 * Main stage: the selected animation or catalog preview clip fills the panel
 * with its controls on top. Installed pets stand in their chosen scene.
 */
export function PreviewPanel({
  petName,
  pet,
  usable,
  entry,
  exploreClassic,
  exploreMotion,
  spritesheet,
  stillSrc,
  playing,
  pausedByUser,
  onTogglePlaying,
  onStep,
  activities,
  scene,
  customScenes,
  onChooseScene,
  t,
}: {
  readonly petName: string;
  readonly pet: PetDetailPet;
  readonly usable: boolean;
  readonly entry: PetAnimationEntry | null;
  readonly exploreClassic: ExploreClassicAnimation;
  readonly exploreMotion: CatalogMotionPreviewClip | null;
  readonly spritesheet?: string;
  /** An installed pet's own picture, shown until its animations are ready. */
  readonly stillSrc?: string;
  readonly playing: boolean;
  readonly pausedByUser: boolean;
  readonly onTogglePlaying: () => void;
  /** Show the previous (-1) or next (1) animation; null when there is only one. */
  readonly onStep: ((direction: -1 | 1) => void) | null;
  readonly activities: PetActivitiesState;
  readonly scene: PreviewScene;
  readonly customScenes: CustomSceneControls;
  readonly onChooseScene: (sceneId: string) => void;
  readonly t: PetDetailTranslate;
}) {
  const isExploreClassic = !usable && pet.format !== "motion" && Boolean(pet.spritesheet);
  const catalogMotionClip = !usable && pet.format === "motion"
    ? safePetImage(exploreMotion?.url ?? pet.previewClip)
    : undefined;
  const catalogMotionThumb = !usable && pet.format === "motion" ? safePetImage(pet.preview) : undefined;

  const label = entry
    ? petAnimationLabel(entry, t)
    : isExploreClassic
      ? t(exploreClassic.labelKey)
      : exploreMotion
        ? exploreMotion.label
        : petName;
  const heading = entry || isExploreClassic || exploreMotion ? label : t("cc.pet.preview.title");
  const whenHint = entry
    ? petAnimationWhen(entry.subject, t)
    : isExploreClassic
      ? t(exploreClassic.whenKey)
      : catalogMotionClip
        ? t("cc.pet.about.previewClip")
        : undefined;
  const trickId = entry?.subject.kind === "trick" ? entry.subject.activityId : null;
  const canTogglePlay = Boolean(
    (usable && entry?.preview)
    || isExploreClassic
    || (catalogMotionClip && catalogMotionThumb),
  );
  const catalogPreviewSrc = catalogMotionClip
    ? (pausedByUser && catalogMotionThumb ? catalogMotionThumb : catalogMotionClip)
    : (pet.spritesheet || pet.preview);
  const stageScene = usable ? scene : plainScene;
  const stageNote = whenHint ?? pet.description;

  return (
    <PetStage
      heading={heading}
      headingHint={whenHint}
      note={usable && trickId ? undefined : stageNote}
      isLive={usable && playing && !pausedByUser}
      isMotion={pet.format === "motion"}
      isOwnPet={Boolean(stillSrc)}
      sceneUrl={stageScene.imageUrl}
      player={{ paused: pausedByUser, onToggle: canTogglePlay ? onTogglePlaying : null, onStep }}
      topActions={usable && trickId && (
        <>
          <TrickAutoToggle activityId={trickId} activities={activities} />
          <TrickPlayButton activityId={trickId} activities={activities} />
        </>
      )}
      bottomActions={usable && (
        <ScenePicker scene={scene} petName={petName} customScenes={customScenes} onChoose={onChooseScene} t={t} />
      )}
    >
      {usable && entry?.preview ? (
        <PetAnimationPreview
          key={entry.id}
          preview={entry.preview}
          label={label}
          spritesheet={spritesheet}
          spriteLayout={pet.spriteLayout}
          size="stage"
          playing={playing}
        />
      ) : (
        <PetPreviewCard
          src={stillSrc ?? catalogPreviewSrc}
          stillSrc={stillSrc || pet.format === "motion" ? undefined : classicPetStill(pet)}
          label={label}
          spriteLayout={pet.spriteLayout}
          previewFormat={pet.format === "motion" ? "image" : pet.previewFormat}
          previewWidth={pet.previewWidth}
          previewHeight={pet.previewHeight}
          state={isExploreClassic ? exploreClassic.state : "idle"}
          playing={playing}
          size="detail"
        />
      )}
    </PetStage>
  );
}

/** One-click desktop playback button for a pet's trick. */
function TrickPlayButton({ activityId, activities }: {
  readonly activityId: string;
  readonly activities: PetActivitiesState;
}) {
  const { t } = useI18n();
  const snapshot = activities.snapshot;
  const activity = snapshot?.activities.find((candidate) => candidate.id === activityId);
  if (!snapshot || !activity) return null;

  const busy = activities.pendingId !== null;
  const playing = snapshot.playingActivityId === activityId || activities.pendingId === activityId;
  let blockedReason: string | null = null;
  if (snapshot.windowId === null) {
    blockedReason = t("cc.pet.trick.notOnDesktop");
  } else {
    blockedReason = snapshot.availabilityReason ?? activity.availabilityReason ?? null;
  }

  return (
    <Button
      variant="primary"
      size="compact"
      icon={<IconPlayerPlay />}
      disabled={busy || blockedReason !== null}
      title={blockedReason ?? t("cc.pet.trick.playHint")}
      onClick={() => activities.play(activityId)}
    >
      {playing ? t("cc.pet.trick.playing") : t("cc.pet.trick.play")}
    </Button>
  );
}

/** Stage auto-play toggle for the currently previewed trick. */
function TrickAutoToggle({ activityId, activities }: {
  readonly activityId: string;
  readonly activities: PetActivitiesState;
}) {
  const { t } = useI18n();
  const snapshot = activities.snapshot;
  const activity = snapshot?.activities.find((candidate) => candidate.id === activityId);
  if (!snapshot || !activity) {
    return <span className="cc-stage-pill cc-stage-note">{t("cc.pet.trick.autoHint")}</span>;
  }

  const busy = activities.pendingId !== null;

  return (
    <label className="cc-stage-pill cc-switch-label" title={t("cc.pet.trick.autoHint")}>
      <span>{t("cc.pet.trick.autoShort")}</span>
      <button
        type="button"
        className="cc-switch"
        role="switch"
        aria-checked={activity.enabled}
        disabled={busy}
        onClick={() => activities.toggle(activityId, activity.enabled)}
      />
    </label>
  );
}
