import React, { useId, useState } from "react";
import { IconAlertTriangle, IconPlus, IconSparkles } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import {
  STUDIO_CLIP_LIMITS,
  type StudioAddableClip,
  type StudioClipTake,
  type StudioClipTrick,
  type StudioProjectClip,
} from "../../../studio/studio-clips-contract.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { useI18n } from "../i18n.js";
import { usePrefersReducedMotion } from "../pets/use-pet-animations.js";
import { PageNotice } from "../shell/page-kit.js";
import { AnimationTilePlaceholder, AnimationsWorkingHead } from "./AnimationProgress.js";
import { ClipPanel } from "./ClipPanel.js";
import { ClipPicture } from "./ClipPicture.js";
import { CreditCost } from "./CreditCost.js";
import { FixRow } from "./FixRow.js";
import { NewTrickDialog } from "./NewTrickDialog.js";
import { RedoAnimationDialog } from "./RedoAnimationDialog.js";
import { clipName, clipWhen } from "./studio-labels.js";
import { clipInUse, clipState, studioAnimationProgress } from "./studio-project-state.js";
import type { StudioProjectAction } from "./use-project-actions.js";

/**
 * A Motion or Pixel pet that has its look: every animation on one side with what
 * else it can learn, and beside them the picked one.
 */
export function ClipWorkspace({ api, project, busyId, onRun }: {
  readonly api: ControlCenterApi;
  readonly project: StudioProjectSummary;
  readonly busyId: string | null;
  readonly onRun: (action: StudioProjectAction) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const reducedMotion = usePrefersReducedMotion();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [redoTarget, setRedoTarget] = useState<StudioProjectClip | null>(null);
  const [removeTarget, setRemoveTarget] = useState<StudioProjectClip | null>(null);
  const [addTarget, setAddTarget] = useState<StudioAddableClip | null>(null);
  const [isTrickOpen, setTrickOpen] = useState(false);
  const [switchingTo, setSwitchingTo] = useState<number | null>(null);

  const { clips } = project;
  // Without a choice, the first one that needs the user is the one to show, then one there is something to see of.
  const selected = clips.find((clip) => clip.id === pickedId)
    ?? clips.find((clip) => clipState(clip) === "failed")
    ?? clips.find((clip) => clipState(clip) === "done")
    ?? clips[0]
    ?? null;
  const progress = studioAnimationProgress(project);
  const isWorking = progress.done + progress.failed < progress.total;
  const isBusy = busyId !== null;

  const noteOn = (clip: StudioProjectClip): string | null => {
    if (clipState(clip) === "failed") return t("cc.studio.detail.animFailed");
    if (clipState(clip) === "working") return null;
    if (clip.error) return t("cc.studio.detail.keptEarlier");
    return clipInUse(clip)?.isFlagged ? t("cc.studio.detail.flagged") : null;
  };

  const redo = (note: string) => {
    if (!redoTarget) return;
    const { id } = redoTarget;
    setRedoTarget(null);
    onRun({
      id: `redo-${id}`,
      price: { amount: project.costs.regenerate, resumeLabel: t("cc.studio.redo.submit") },
      send: () => api.redoStudioClip(project.id, id, note),
      landed: (latest) => latest.clips.some((clip) => clip.id === id && clipState(clip) === "working"),
    });
  };

  /** Free, and nothing is lost: every version stays. */
  const switchTake = (clip: StudioProjectClip, take: StudioClipTake) => {
    setSwitchingTo(take.id);
    onRun({
      id: `version-${clip.id}`,
      send: () => api.useStudioClipTake(project.id, clip.id, take.id),
      landed: (latest) => latest.clips.some((item) => item.id === clip.id && item.takeId === take.id),
    });
  };

  const add = () => {
    if (!addTarget) return;
    const { id } = addTarget;
    setAddTarget(null);
    onRun({
      id: `add-${id}`,
      price: { amount: project.costs.clip, resumeLabel: t("cc.studio.clip.add") },
      send: () => api.addStudioClip(project.id, { clipId: id }),
      landed: (latest) => !latest.addableClips.some((clip) => clip.id === id),
      onDone: (updated) => setPickedId(newestClipId(project, updated)),
    });
  };

  const teach = (trick: StudioClipTrick) => {
    setTrickOpen(false);
    onRun({
      id: "add-trick",
      price: { amount: project.costs.clip, resumeLabel: t("cc.studio.trick.submit") },
      send: () => api.addStudioClip(project.id, trick),
      landed: (latest) => latest.clips.length > clips.length,
      onDone: (updated) => setPickedId(newestClipId(project, updated)),
    });
  };

  const remove = () => {
    if (!removeTarget) return;
    const { id } = removeTarget;
    setRemoveTarget(null);
    onRun({
      id: `remove-${id}`,
      send: () => api.removeStudioClip(project.id, id),
      landed: (latest) => !latest.clips.some((clip) => clip.id === id),
      onDone: () => setPickedId(null),
    });
  };

  const canLearnTrick = clips.filter((clip) => clip.trick).length < STUDIO_CLIP_LIMITS.maxTricks;
  // The animations a pet comes with are made first.
  const canLearnMore = project.status !== "generating" && (canLearnTrick || project.addableClips.length > 0);

  return (
    <>
      {progress.failed > 0 && (
        <PageNotice tone="warning" title={t("cc.studio.detail.needsAttentionTitle")}>
          {t("cc.studio.detail.needsAttentionBody")}
        </PageNotice>
      )}

      {selected && (
        <section className="cc-studio-workspace" aria-labelledby={titleId}>
          {isWorking ? (
            <AnimationsWorkingHead titleId={titleId} done={progress.done} total={progress.total} />
          ) : (
            <div className="cc-group-head">
              <h2 className="cc-group-title" id={titleId}>
                {t("cc.studio.detail.animations")}
                <span className="cc-count">{clips.length}</span>
              </h2>
              <span className="cc-muted cc-group-subtitle">{t("cc.studio.fix.pick")}</span>
            </div>
          )}

          <div className="cc-clip-side">
            <div className="cc-anim-grid">
              {clips.map((clip) => (
                <ClipTile
                  key={clip.id}
                  clip={clip}
                  note={noteOn(clip)}
                  selected={clip.id === selected.id}
                  reducedMotion={reducedMotion}
                  onSelect={() => setPickedId(clip.id)}
                />
              ))}
            </div>

            {canLearnMore && (
              <section className="cc-fix-section">
                <h3>{t("cc.studio.clip.moreTitle", { name: project.name })}</h3>
                {canLearnTrick && (
                  <FixRow
                    icon={<IconSparkles />}
                    title={t("cc.studio.trick.own")}
                    hint={t("cc.studio.trick.ownHint")}
                    cost={<CreditCost amount={project.costs.clip} />}
                    disabled={isBusy}
                    onClick={() => setTrickOpen(true)}
                  />
                )}
                {project.addableClips.map((clip) => (
                  <FixRow
                    key={clip.id}
                    icon={<IconPlus />}
                    title={clipName(clip, t)}
                    hint={clipWhen(clip, t)}
                    cost={<CreditCost amount={project.costs.clip} />}
                    disabled={isBusy}
                    onClick={() => setAddTarget(clip)}
                  />
                ))}
              </section>
            )}
          </div>

          <ClipPanel
            project={project}
            clip={selected}
            note={noteOn(selected)}
            busy={isBusy}
            switchingTo={busyId === `version-${selected.id}` ? switchingTo : null}
            reducedMotion={reducedMotion}
            onUseTake={(take) => switchTake(selected, take)}
            onRedo={() => setRedoTarget(selected)}
            onRemove={() => setRemoveTarget(selected)}
          />
        </section>
      )}

      <RedoAnimationDialog
        animationName={redoTarget ? clipName(redoTarget, t) : null}
        keepsEarlier={redoTarget !== null && clipState(redoTarget) === "done"}
        cost={project.costs.regenerate}
        onClose={() => setRedoTarget(null)}
        onRedo={redo}
      />
      <NewTrickDialog
        isOpen={isTrickOpen}
        petName={project.name}
        cost={project.costs.clip}
        onClose={() => setTrickOpen(false)}
        onTeach={teach}
      />
      <ConfirmDialog
        isOpen={addTarget !== null}
        title={t("cc.studio.clip.addTitle", { name: addTarget ? clipName(addTarget, t) : "" })}
        message={t("cc.studio.clip.addBody", { cost: project.costs.clip })}
        confirmLabel={t("cc.studio.clip.add")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        danger={false}
        onClose={() => setAddTarget(null)}
        onConfirm={add}
      />
      <ConfirmDialog
        isOpen={removeTarget !== null}
        title={t("cc.studio.clip.removeTitle", { name: removeTarget ? clipName(removeTarget, t) : "" })}
        message={t("cc.studio.clip.removeBody")}
        confirmLabel={t("cc.studio.clip.remove")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        onClose={() => setRemoveTarget(null)}
        onConfirm={remove}
      />
    </>
  );
}

function newestClipId(before: StudioProjectSummary, after: StudioProjectSummary): string | null {
  const known = new Set(before.clips.map((clip) => clip.id));
  return after.clips.find((clip) => !known.has(clip.id))?.id ?? null;
}

/** One animation to pick. It plays while pointed at, like the tiles of every other pet. */
function ClipTile({ clip, note, selected, reducedMotion, onSelect }: {
  readonly clip: StudioProjectClip;
  readonly note: string | null;
  readonly selected: boolean;
  readonly reducedMotion: boolean;
  readonly onSelect: () => void;
}) {
  const { t } = useI18n();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const name = clipName(clip, t);
  const take = clipState(clip) === "done" ? clipInUse(clip) : null;

  return (
    <button
      type="button"
      className={`cc-anim-tile ${selected ? "active" : ""}`}
      aria-pressed={selected}
      title={note ?? clip.trick?.description ?? clipWhen(clip, t)}
      onClick={onSelect}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <span className="cc-anim-art">
        {take
          ? <ClipPicture take={take} label={name} playing={(hovered || focused) && !reducedMotion} />
          : <AnimationTilePlaceholder failed={clipState(clip) === "failed"} note={note} />}
        {take && note && (
          <span className="cc-anim-badge cc-studio-warn"><IconAlertTriangle aria-hidden="true" /></span>
        )}
      </span>
      <span className="cc-anim-name">{name}</span>
    </button>
  );
}
