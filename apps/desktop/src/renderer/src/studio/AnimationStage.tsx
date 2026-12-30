import React, { useState } from "react";
import {
  IconAlertTriangle,
  IconEye,
  IconLink,
  IconLoader2,
  IconPalette,
  IconRefresh,
  IconWorld,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { SpriteFrame } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { catalogV2SpriteLayout } from "../pet-preview-state.js";
import { ClassicAnimationsSection, type ClassicAnimationTile } from "../pets/PetAnimationsTab.js";
import { PetStage } from "../pets/PetStage.js";
import { RedoAnimationDialog } from "./RedoAnimationDialog.js";
import { studioArtUrl } from "./studio-art.js";
import { studioAnimationInfo, studioStyleLabelKeys } from "./studio-labels.js";
import {
  eyesJobId,
  isStudioProjectWorking,
  listStudioAnimations,
  type StudioAnimation,
} from "./studio-project-state.js";
import type { StudioProjectAction } from "./use-project-actions.js";

interface AnimationStageProps {
  readonly api: ControlCenterApi;
  readonly project: StudioProjectSummary;
  readonly busyId: string | null;
  readonly onRun: (action: StudioProjectAction) => void;
  readonly onCopyLink: () => void;
}

/**
 * A pet that has its look, laid out like any other pet page: the stage, what
 * the pet is, and its animations to try. Only redoing one is Studio's own.
 */
export function AnimationStage({ api, project, busyId, onRun, onCopyLink }: AnimationStageProps) {
  const { t } = useI18n();
  const [pickedJobId, setPickedJobId] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [redoTarget, setRedoTarget] = useState<StudioAnimation | null>(null);

  const animations = listStudioAnimations(project.rows);
  const playable = project.atlasUrl ? animations.filter((animation) => animation.status === "done") : [];
  const playing = playable.find((animation) => animation.jobId === pickedJobId) ?? playable[0] ?? null;
  const playingInfo = playing ? studioAnimationInfo(playing.jobId) : null;
  const approvedLook = project.candidates.find((look) => look.index === project.approvedCandidate)?.previewUrl;
  const redoCost = redoTarget?.jobId === eyesJobId ? project.costs.eyes : project.costs.regenerate;

  const nameOf = (jobId: string): string => {
    const info = studioAnimationInfo(jobId);
    return info ? t(info.labelKey) : jobId;
  };

  const noteOn = (animation: StudioAnimation): string | null => {
    if (animation.status === "failed") {
      return animation.follows
        ? t("cc.studio.detail.follows", { name: nameOf(animation.follows) })
        : t("cc.studio.detail.animFailed");
    }
    if (animation.keptEarlier) return t("cc.studio.detail.keptEarlier");
    if (animation.flagged) return t("cc.studio.detail.flagged");
    return null;
  };

  const play = (jobId: string) => {
    setPickedJobId(jobId);
    setPaused(false);
  };

  const step = (direction: -1 | 1) => {
    const index = playable.findIndex((animation) => animation.jobId === playing?.jobId);
    const next = playable[(index + direction + playable.length) % playable.length];
    if (next) play(next.jobId);
  };

  /** A finished animation plays; one that failed asks for its redo. */
  const selectTile = (jobId: string) => {
    const animation = animations.find((candidate) => candidate.jobId === jobId);
    if (animation?.status === "failed") {
      setRedoTarget(animation);
      return;
    }
    play(jobId);
  };

  const redo = (note: string) => {
    if (!redoTarget) return;
    const { jobId } = redoTarget;
    setRedoTarget(null);
    onRun({
      id: `redo-${jobId}`,
      price: { amount: redoCost, resumeLabel: t("cc.studio.redo.submit") },
      send: () => api.redoStudioProjectAnimation(project.id, jobId, note),
      landed: (latest) => listStudioAnimations(latest.rows).some(
        (animation) => animation.jobId === jobId && animation.status === "working",
      ),
    });
  };

  const tiles = animations.map((animation): ClassicAnimationTile => {
    const info = studioAnimationInfo(animation.jobId);
    const note = noteOn(animation);
    const isDone = animation.status === "done" && project.atlasUrl !== null;
    const canRedo = animation.status === "failed" && !animation.follows;
    return {
      id: animation.jobId,
      group: info?.group ?? "idle",
      state: info?.state ?? "idle",
      label: nameOf(animation.jobId),
      hint: note ?? (info ? t(info.whenKey) : undefined),
      placeholder: isDone ? undefined : <TilePlaceholder animation={animation} note={note} />,
      badge: isDone && note && (
        <span className="cc-anim-badge cc-studio-warn"><IconAlertTriangle aria-hidden="true" /></span>
      ),
      disabled: isDone ? false : !canRedo || busyId !== null,
    };
  });

  return (
    <>
      <section className="cc-showcase">
        <div className="cc-showcase-slot">
          <PetStage
            heading={playing ? nameOf(playing.jobId) : project.name}
            note={(playing && noteOn(playing)) ?? (playingInfo ? t(playingInfo.whenKey) : undefined)}
            player={playing ? {
              paused,
              onToggle: () => setPaused(!paused),
              onStep: playable.length > 1 ? step : null,
            } : undefined}
            topActions={playing && (
              <button
                type="button"
                className="cc-stage-pill cc-stage-pill-btn"
                title={t("cc.studio.redo.title", { name: nameOf(playing.jobId) })}
                disabled={busyId !== null}
                onClick={() => setRedoTarget(playing)}
              >
                <IconRefresh aria-hidden="true" />
                {t("cc.studio.redo.submit")}
              </button>
            )}
          >
            {playing && project.atlasUrl ? (
              <SpriteFrame
                src={project.atlasUrl}
                label={nameOf(playing.jobId)}
                spriteLayout={catalogV2SpriteLayout}
                state={playingInfo?.state ?? "idle"}
                playing={!paused}
              />
            ) : (
              <img
                className="cc-studio-stage-look"
                src={approvedLook ?? studioArtUrl("egg-hatching.webp")}
                alt={project.name}
              />
            )}
          </PetStage>
        </div>
        <AboutStudioPet
          api={api}
          project={project}
          animations={animations}
          busyId={busyId}
          onRun={onRun}
          onCopyLink={onCopyLink}
        />
      </section>

      {tiles.length > 0 && (
        <ClassicAnimationsSection
          title={t("cc.studio.detail.animations")}
          tiles={tiles}
          spritesheet={project.atlasUrl ?? undefined}
          spriteLayout={catalogV2SpriteLayout}
          selectedId={playing?.jobId ?? null}
          onSelect={selectTile}
          t={t}
        />
      )}

      <RedoAnimationDialog
        animationName={redoTarget ? nameOf(redoTarget.jobId) : null}
        keepsEarlier={redoTarget?.status === "done"}
        cost={redoCost}
        onClose={() => setRedoTarget(null)}
        onRedo={redo}
      />
    </>
  );
}

function TilePlaceholder({ animation, note }: {
  readonly animation: StudioAnimation;
  readonly note: string | null;
}) {
  const { t } = useI18n();
  if (animation.status !== "failed") {
    return <IconLoader2 size={22} className="cc-studio-tile-wait cc-spin" aria-hidden="true" />;
  }
  return (
    <span className="cc-studio-tile-failed">
      <IconAlertTriangle size={20} aria-hidden="true" />
      <small>{note}</small>
      {!animation.follows && <strong>{t("cc.studio.redo.submit")}</strong>}
    </span>
  );
}

/** The panel beside the stage: how far the pet is, what it is, and who can see it. */
function AboutStudioPet({ api, project, animations, busyId, onRun, onCopyLink }: AnimationStageProps & {
  readonly animations: readonly StudioAnimation[];
}) {
  const { t } = useI18n();
  const isPublic = project.sharing.public;
  const styleKey = project.style && project.style !== "auto" ? studioStyleLabelKeys[project.style] : null;
  const hasEyes = animations.some((animation) => animation.jobId === eyesJobId && animation.status === "done");

  const toggleSharing = () => onRun({
    id: "share",
    send: () => api.setStudioProjectSharing(project.id, !isPublic),
    landed: (latest) => latest.sharing.public !== isPublic,
  });

  return (
    <div className="cc-panel cc-about-panel">
      <div className="cc-panel-head">
        <h2>{t("cc.pet.about.title")}</h2>
      </div>
      <div className="cc-about-body">
        <PetProgress project={project} animations={animations} />
        <p className="cc-body">{project.description || t("cc.pet.about.empty")}</p>
        {(styleKey || hasEyes) && (
          <div className="cc-about-section">
            <span className="cc-about-label">{t("cc.pet.about.features")}</span>
            <div className="cc-cap-row">
              {styleKey && <span className="cc-cap-pill"><IconPalette />{t(styleKey)}</span>}
              {hasEyes && <span className="cc-cap-pill"><IconEye />{t("cc.pet.about.cursorGaze")}</span>}
            </div>
          </div>
        )}
      </div>

      {project.status === "ready" && (
        <div className="cc-studio-share">
          <IconWorld size={18} aria-hidden="true" />
          <span>
            {project.sharing.hidden
              ? t("cc.studio.detail.hidden")
              : isPublic
                ? t("cc.studio.detail.sharedNotice")
                : t("cc.studio.detail.unsharedNotice")}
          </span>
          {isPublic && !project.sharing.hidden && (
            <button
              type="button"
              className="cc-icon-button"
              aria-label={t("cc.feed.copyShareLink")}
              title={t("cc.feed.copyShareLink")}
              onClick={onCopyLink}
            >
              <IconLink size={16} />
            </button>
          )}
          <Button variant="secondary" size="compact" disabled={busyId !== null} onClick={toggleSharing}>
            {isPublic ? t("cc.studio.detail.unshare") : t("cc.studio.detail.share")}
          </Button>
        </div>
      )}
    </div>
  );
}

function PetProgress({ project, animations }: {
  readonly project: StudioProjectSummary;
  readonly animations: readonly StudioAnimation[];
}) {
  const { t } = useI18n();

  if (isStudioProjectWorking(project)) {
    const total = Math.max(1, animations.length);
    const done = animations.filter((animation) => animation.status === "done").length;
    return (
      <div className="cc-studio-progress-note">
        <strong>{t("cc.studio.detail.animatingTitle", { done, total })}</strong>
        <progress className="cc-studio-progress" value={done} max={total} />
        <p className="cc-studio-muted">{t("cc.studio.detail.leave")}</p>
      </div>
    );
  }
  if (project.status === "needs_attention") {
    const hasFailed = animations.some((animation) => animation.status === "failed");
    return (
      <div className="cc-studio-progress-note is-warning">
        <strong>{t("cc.studio.detail.needsAttentionTitle")}</strong>
        <p>{hasFailed ? t("cc.studio.detail.needsAttentionBody") : t("cc.studio.detail.checkFailedBody")}</p>
      </div>
    );
  }
  return null;
}
