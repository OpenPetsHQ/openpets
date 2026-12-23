import React from "react";
import { IconEye, IconPlayerPause, IconPlayerPlay } from "@tabler/icons-react";

import type { CatalogMotionPreviewClip } from "@open-pets/pet-format/catalog-validation";
import type { PetAnimationEntry } from "../../../pets/pet-animation-catalog-types.js";
import { PetPreviewCard, safePetImage } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import { petAnimationLabel, petAnimationWhen } from "./pet-animation-labels.js";
import type { ExploreClassicAnimation } from "./pet-browser-helpers.js";
import type { PetDetailPet, PetDetailTranslate } from "./pet-detail-types.js";
import { PetAnimationPreview } from "./PetAnimationPreview.js";
import type { PetActivitiesState } from "./use-pet-activities.js";

/** Main stage panel showing the selected animation or catalog preview clip. */
export function PreviewPanel({
  petName,
  pet,
  usable,
  entry,
  exploreClassic,
  exploreMotion,
  spritesheet,
  loading,
  playing,
  pausedByUser,
  onTogglePlaying,
  activities,
  t,
}: {
  readonly petName: string;
  readonly pet: PetDetailPet;
  readonly usable: boolean;
  readonly entry: PetAnimationEntry | null;
  readonly exploreClassic: ExploreClassicAnimation;
  readonly exploreMotion: CatalogMotionPreviewClip | null;
  readonly spritesheet?: string;
  readonly loading: boolean;
  readonly playing: boolean;
  readonly pausedByUser: boolean;
  readonly onTogglePlaying: () => void;
  readonly activities: PetActivitiesState;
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
    (usable && entry?.preview && entry.preview.format !== "classic-sprite")
    || isExploreClassic
    || (catalogMotionClip && catalogMotionThumb),
  );
  const catalogPreviewSrc = catalogMotionClip
    ? (pausedByUser && catalogMotionThumb ? catalogMotionThumb : catalogMotionClip)
    : (pet.spritesheet || pet.preview);

  return (
    <div className="cc-panel">
      <div className="cc-panel-head">
        {canTogglePlay ? (
          <button
            type="button"
            className="cc-panel-icon cc-panel-icon-btn"
            aria-pressed={pausedByUser}
            aria-label={pausedByUser ? t("pets.anim.trick.play") : t("session.pause")}
            title={pausedByUser ? t("pets.anim.trick.play") : t("session.pause")}
            onClick={onTogglePlaying}
          >
            {pausedByUser ? <IconPlayerPlay /> : <IconPlayerPause />}
          </button>
        ) : (
          <span className="cc-panel-icon"><IconEye /></span>
        )}
        <h2 title={whenHint} className="cc-stage-heading">
          {usable && playing && !pausedByUser && <span className="cc-stage-live-dot" aria-hidden="true" />}
          <span>{heading}</span>
        </h2>
        <span className="cc-spacer" />
        {usable && trickId && <TrickPlayButton activityId={trickId} activities={activities} />}
      </div>

      <div className="cc-stage">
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
        ) : loading ? (
          <span className="cc-muted">{t("cc.pet.preview.loading")}</span>
        ) : (
          <PetPreviewCard
            src={catalogPreviewSrc}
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
      </div>

      <div className="cc-panel-foot">
        {usable && trickId ? (
          <TrickAutoToggle activityId={trickId} activities={activities} />
        ) : (
          <span className="cc-muted">
            {whenHint ?? (catalogMotionClip ? t("cc.pet.about.previewClip") : pet.description)}
          </span>
        )}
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
  const canTogglePlay = entry.preview.format !== "classic-sprite";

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
        {canTogglePlay && (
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
        )}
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

/** Footer auto-play toggle for the currently previewed trick. */
function TrickAutoToggle({ activityId, activities }: {
  readonly activityId: string;
  readonly activities: PetActivitiesState;
}) {
  const { t } = useI18n();
  const snapshot = activities.snapshot;
  const activity = snapshot?.activities.find((candidate) => candidate.id === activityId);
  if (!snapshot || !activity) {
    return <span className="cc-muted">{t("cc.pet.trick.autoHint")}</span>;
  }

  const busy = activities.pendingId !== null;

  return (
    <>
      <span className="cc-muted" title={t("cc.pet.trick.autoHint")}>
        {t("cc.pet.trick.autoHint")}
      </span>
      <span className="cc-spacer" />
      <label className="cc-switch-label" title={t("cc.pet.trick.autoHint")}>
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
    </>
  );
}
