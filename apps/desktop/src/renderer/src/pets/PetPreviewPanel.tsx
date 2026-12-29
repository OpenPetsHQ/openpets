import React from "react";
import { IconPlayerPause, IconPlayerPlay } from "@tabler/icons-react";

import type { CatalogMotionPreviewClip } from "@open-pets/pet-format/catalog-validation";
import type { PetAnimationEntry } from "../../../pets/pet-animation-catalog-types.js";
import { classicPetStill, PetPreviewCard, safePetImage } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import { petAnimationLabel, petAnimationWhen } from "./pet-animation-labels.js";
import type { ExploreClassicAnimation } from "./pet-browser-helpers.js";
import type { PetDetailPet, PetDetailTranslate } from "./pet-detail-types.js";
import { PetAnimationPreview } from "./PetAnimationPreview.js";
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
    <div className="cc-panel cc-preview-panel">
      <div className={`cc-stage ${stageScene.imageUrl ? "has-scene" : ""} ${stillSrc ? "is-own-pet" : ""}`}>
        {stageScene.imageUrl && (
          <img className="cc-stage-scene" src={stageScene.imageUrl} alt="" draggable={false} />
        )}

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

        <div className="cc-stage-bar is-top">
          <h2 title={whenHint} className="cc-stage-pill cc-stage-heading">
            {usable && playing && !pausedByUser && <span className="cc-stage-live-dot" aria-hidden="true" />}
            <span>{heading}</span>
          </h2>
          {!(usable && trickId) && stageNote && (
            <span className="cc-stage-pill cc-stage-note" title={stageNote}>{stageNote}</span>
          )}
          <span className="cc-spacer" />
          {usable && trickId && (
            <>
              <TrickAutoToggle activityId={trickId} activities={activities} />
              <TrickPlayButton activityId={trickId} activities={activities} />
            </>
          )}
        </div>

        <div className="cc-stage-bar is-bottom">
          {canTogglePlay && (
            <button
              type="button"
              className="cc-stage-pill cc-stage-pill-btn is-round"
              aria-pressed={pausedByUser}
              aria-label={pausedByUser ? t("pets.anim.trick.play") : t("session.pause")}
              title={pausedByUser ? t("pets.anim.trick.play") : t("session.pause")}
              onClick={onTogglePlaying}
            >
              {pausedByUser ? <IconPlayerPlay /> : <IconPlayerPause />}
            </button>
          )}
          <span className="cc-spacer" />
          {usable && <ScenePicker scene={scene} petName={petName} customScenes={customScenes} onChoose={onChooseScene} t={t} />}
        </div>
      </div>
    </div>
  );
}

/**
 * Compact live preview pinned beside the sticky tabs once the main stage
 * scrolls out of view during animation browsing.
 */
export function StickyPreviewBar({
  entry,
  spritesheet,
  spriteLayout,
  playing,
  onTogglePlaying,
  onScrollToStage,
  activities,
  t,
}: {
  readonly entry: PetAnimationEntry;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly playing: boolean;
  readonly onTogglePlaying: () => void;
  readonly onScrollToStage: () => void;
  readonly activities: PetActivitiesState;
  readonly t: PetDetailTranslate;
}) {
  if (!entry.preview) return null;
  const label = petAnimationLabel(entry, t);
  const whenHint = petAnimationWhen(entry.subject, t);
  const trickId = entry.subject.kind === "trick" ? entry.subject.activityId : null;

  return (
    <div className="cc-mini-preview">
      <button
        type="button"
        className="cc-mini-preview-jump"
        title={t("cc.pet.preview.jumpToStage")}
        onClick={onScrollToStage}
      >
        <span className="cc-mini-preview-art">
          <PetAnimationPreview
            key={entry.id}
            preview={entry.preview}
            label={label}
            spritesheet={spritesheet}
            spriteLayout={spriteLayout}
            size="tile"
            playing={playing}
          />
        </span>
        <span className="cc-mini-preview-meta">
          <strong>{label}</strong>
          {whenHint && <small>{whenHint}</small>}
        </span>
      </button>
      <div className="cc-mini-preview-actions">
        <button
          type="button"
          className="cc-panel-icon cc-panel-icon-btn"
          aria-pressed={!playing}
          aria-label={playing ? t("session.pause") : t("pets.anim.trick.play")}
          title={playing ? t("session.pause") : t("pets.anim.trick.play")}
          onClick={onTogglePlaying}
        >
          {playing ? <IconPlayerPause /> : <IconPlayerPlay />}
        </button>
        {trickId && <TrickPlayButton activityId={trickId} activities={activities} />}
      </div>
    </div>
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
