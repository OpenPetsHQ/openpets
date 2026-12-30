import React, { useId, useState } from "react";
import { IconAlertTriangle } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { PawMark } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import { catalogV2SpriteLayout } from "../pet-preview-state.js";
import { ClassicAnimationGrid, type ClassicAnimationTile } from "../pets/PetAnimationsTab.js";
import { PageNotice } from "../shell/page-kit.js";
import { AnimationPanel } from "./AnimationPanel.js";
import { hasPicks, picksForVersion, type AnimationVersion } from "./animation-versions.js";
import { FixFrameDialog } from "./FixFrameDialog.js";
import { RedoAnimationDialog } from "./RedoAnimationDialog.js";
import { studioAnimationInfo } from "./studio-labels.js";
import {
  eyesJobId,
  isStudioProjectWorking,
  listStudioAnimations,
  type StudioAnimation,
} from "./studio-project-state.js";
import type { StudioProjectAction } from "./use-project-actions.js";

interface AnimationWorkspaceProps {
  readonly api: ControlCenterApi;
  readonly project: StudioProjectSummary;
  readonly busyId: string | null;
  /** A tab above already names the animations and counts them. */
  readonly underTab?: boolean;
  readonly onRun: (action: StudioProjectAction) => void;
  readonly onProjectUpdated: (project: StudioProjectSummary) => void;
}

/**
 * A pet that has its look: every animation on one side, and beside them the
 * picked one with all that can be done about it.
 */
export function AnimationWorkspace({ api, project, busyId, underTab = false, onRun, onProjectUpdated }: AnimationWorkspaceProps) {
  const { t } = useI18n();
  const titleId = useId();
  const [pickedJobId, setPickedJobId] = useState<string | null>(null);
  const [redoTarget, setRedoTarget] = useState<StudioAnimation | null>(null);
  const [fixTarget, setFixTarget] = useState<StudioAnimation | null>(null);
  const [switchingTo, setSwitchingTo] = useState<string | null>(null);

  const animations = listStudioAnimations(project.rows);
  // Without a choice, the first one that needs the user is the one to show, then one there is something to see of.
  const selected = animations.find((animation) => animation.jobId === pickedJobId)
    ?? animations.find((animation) => animation.status === "failed" && !animation.follows)
    ?? animations.find((animation) => animation.status === "done")
    ?? animations[0]
    ?? null;

  const isWorking = isStudioProjectWorking(project);
  const showsHead = isWorking || !underTab;

  const redoCostOf = (animation: StudioAnimation | null) => (
    animation?.jobId === eyesJobId ? project.costs.eyes : project.costs.regenerate
  );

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
    if (animation.warning) return t("cc.studio.detail.flagged");
    return null;
  };

  const redo = (note: string) => {
    if (!redoTarget) return;
    const { jobId } = redoTarget;
    setRedoTarget(null);
    onRun({
      id: `redo-${jobId}`,
      price: { amount: redoCostOf(redoTarget), resumeLabel: t("cc.studio.redo.submit") },
      send: () => api.redoStudioProjectAnimation(project.id, jobId, note),
      landed: (latest) => listStudioAnimations(latest.rows).some(
        (animation) => animation.jobId === jobId && animation.status === "working",
      ),
    });
  };

  /** Free, and nothing is lost: every version stays. */
  const switchVersion = (jobId: string, version: AnimationVersion) => {
    const picks = picksForVersion(version);
    setSwitchingTo(version.key);
    onRun({
      id: `version-${jobId}`,
      send: () => api.pickStudioAnimationFrames(project.id, picks),
      landed: (latest) => hasPicks(latest.rows, picks),
    });
  };

  const tiles = animations.map((animation): ClassicAnimationTile => {
    const info = studioAnimationInfo(animation.jobId);
    const note = noteOn(animation);
    const isPlayable = animation.status === "done" && project.atlasUrl !== null;
    return {
      id: animation.jobId,
      state: info?.state ?? "idle",
      label: nameOf(animation.jobId),
      hint: note ?? (info ? t(info.whenKey) : undefined),
      placeholder: isPlayable ? undefined : <TilePlaceholder failed={animation.status === "failed"} note={note} />,
      badge: isPlayable && note && (
        <span className="cc-anim-badge cc-studio-warn"><IconAlertTriangle aria-hidden="true" /></span>
      ),
    };
  });

  return (
    <>
      {project.status === "needs_attention" && (
        <PageNotice tone="warning" title={t("cc.studio.detail.needsAttentionTitle")}>
          {animations.some((animation) => animation.status === "failed")
            ? t("cc.studio.detail.needsAttentionBody")
            : t("cc.studio.detail.checkFailedBody")}
        </PageNotice>
      )}

      {selected && (
        <section
          className="cc-studio-workspace"
          aria-labelledby={showsHead ? titleId : undefined}
          aria-label={showsHead ? undefined : t("cc.studio.detail.animations")}
        >
          {isWorking && <WorkingHead titleId={titleId} animations={animations} />}
          {!isWorking && !underTab && (
            <div className="cc-group-head">
              <h2 className="cc-group-title" id={titleId}>
                {t("cc.studio.detail.animations")}
                <span className="cc-count">{tiles.length}</span>
              </h2>
              <span className="cc-muted cc-group-subtitle">{t("cc.studio.fix.pick")}</span>
            </div>
          )}
          <ClassicAnimationGrid
            tiles={tiles}
            spritesheet={project.atlasUrl ?? undefined}
            spriteLayout={catalogV2SpriteLayout}
            selectedId={selected.jobId}
            onSelect={setPickedJobId}
          />

          <AnimationPanel
            project={project}
            animation={selected}
            nameOf={nameOf}
            note={noteOn(selected)}
            redoCost={redoCostOf(selected)}
            busy={busyId !== null}
            switchingTo={busyId === `version-${selected.jobId}` ? switchingTo : null}
            onUseVersion={(version) => switchVersion(selected.jobId, version)}
            onRedo={() => setRedoTarget(selected)}
            onFixFrame={() => setFixTarget(selected)}
            onOpenAnimation={setPickedJobId}
          />
        </section>
      )}

      <RedoAnimationDialog
        animationName={redoTarget ? nameOf(redoTarget.jobId) : null}
        keepsEarlier={redoTarget?.status === "done"}
        cost={redoCostOf(redoTarget)}
        onClose={() => setRedoTarget(null)}
        onRedo={redo}
      />

      {fixTarget && (
        <FixFrameDialog
          api={api}
          project={project}
          animation={fixTarget}
          animationName={nameOf(fixTarget.jobId)}
          redoCost={redoCostOf(fixTarget)}
          onRedo={() => {
            setRedoTarget(fixTarget);
            setFixTarget(null);
          }}
          onClose={() => setFixTarget(null)}
          onSaved={(updated) => {
            setFixTarget(null);
            onProjectUpdated(updated);
          }}
        />
      )}
    </>
  );
}

function TilePlaceholder({ failed, note }: { readonly failed: boolean; readonly note: string | null }) {
  if (!failed) {
    return <span className="cc-studio-tile-wait"><PawMark /></span>;
  }
  return (
    <span className="cc-studio-tile-failed">
      <IconAlertTriangle size={20} aria-hidden="true" />
      <small>{note}</small>
    </span>
  );
}

/** While animations are drawn, the heading of the list says how far they are. */
function WorkingHead({ titleId, animations }: {
  readonly titleId: string;
  readonly animations: readonly StudioAnimation[];
}) {
  const { t } = useI18n();
  const total = animations.length;
  const done = animations.filter((animation) => animation.status === "done").length;
  return (
    <div className="cc-group-head cc-studio-working">
      <h2 className="cc-group-title" id={titleId}>{t("cc.studio.detail.animatingTitle", { done, total })}</h2>
      <progress className="cc-studio-progress" value={done} max={total} aria-labelledby={titleId} />
      <span className="cc-muted cc-group-subtitle">{t("cc.studio.detail.leave")}</span>
    </div>
  );
}
