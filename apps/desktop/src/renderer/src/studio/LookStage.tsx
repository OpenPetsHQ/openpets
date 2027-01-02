import React, { useEffect, useId, useState } from "react";
import { IconCheck, IconChevronDown, IconMoodSad, IconRefresh } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import {
  STUDIO_PROJECT_LIMITS,
  type StudioProjectCandidate,
  type StudioProjectSummary,
} from "../../../studio/studio-billing-contract.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PetStage } from "../pets/PetStage.js";
import { CreditCost } from "./CreditCost.js";
import { LookCountPicker } from "./LookCountPicker.js";
import { StylePicker, stylesFor } from "./StylePicker.js";
import { studioArtUrl } from "./studio-art.js";
import { isJobRunning } from "./studio-project-state.js";
import type { StudioProjectAction } from "./use-project-actions.js";

interface LookStageProps {
  readonly api: ControlCenterApi;
  readonly project: StudioProjectSummary;
  readonly busyId: string | null;
  readonly onRun: (action: StudioProjectAction) => void;
}

/** Step one of a pet: compare looks, draw more if needed, and send one to be animated. */
export function LookStage({ api, project, busyId, onRun }: LookStageProps) {
  const { t } = useI18n();
  const [pickedIndex, setPickedIndex] = useState<number | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const finished = project.candidates.filter((look) => look.status === "done" && look.previewUrl);
  const picked = finished.find((look) => look.index === pickedIndex) ?? finished[0] ?? null;
  const isDrawing = project.candidates.some((look) => isJobRunning(look.status));
  const hasFailedOnly = project.candidates.length > 0 && !isDrawing && finished.length === 0;
  const isFirstDrawing = isDrawing && finished.length === 0;
  let title = t("cc.studio.detail.looksTitle");
  if (isFirstDrawing) title = t("cc.studio.status.creating");
  if (hasFailedOnly) title = t("cc.studio.status.failed");

  const retry = (look: StudioProjectCandidate) => onRun({
    id: `retry-${look.index}`,
    price: { amount: project.costs.retryLook, resumeLabel: t("cc.studio.detail.retryLook") },
    send: () => api.retryStudioProjectLook(project.id, look.index),
    landed: (latest) => latest.candidates.some((item) => item.id === look.id && item.status !== "failed"),
  });

  const animate = () => {
    if (!picked) return;
    setConfirmOpen(false);
    onRun({
      id: "animate",
      price: { amount: project.costs.animate, resumeLabel: t("cc.studio.detail.useLook") },
      send: () => api.approveStudioProjectLook(project.id, picked.index),
      landed: (latest) => latest.approvedCandidate !== null,
    });
  };

  const heading = picked
    ? t("cc.studio.detail.candidateAlt", { name: project.name, index: picked.index + 1 })
    : title;

  return (
    <>
      <section className="cc-showcase">
        <div className="cc-showcase-slot">
          <PetStage heading={heading}>
            {picked?.previewUrl ? (
              <img className="cc-studio-stage-look" src={picked.previewUrl} alt={heading} />
            ) : (
              <div className="cc-studio-stage-wait">
                <img
                  src={studioArtUrl(hasFailedOnly ? "egg-bed.webp" : "egg-hatching.webp")}
                  alt=""
                  className={hasFailedOnly ? undefined : "is-hatching"}
                  draggable={false}
                />
                <p>{hasFailedOnly ? t("cc.studio.detail.failedEmpty") : t("cc.studio.detail.leave")}</p>
              </div>
            )}
          </PetStage>
        </div>

        <div className="cc-panel cc-about-panel">
          <div className="cc-panel-head">
            <h2>{title}</h2>
          </div>
          <div className="cc-studio-looks" role="group" aria-label={title}>
            {project.candidates.map((look) => (
              <LookTile
                key={look.id}
                look={look}
                petName={project.name}
                retryCost={project.costs.retryLook}
                selected={picked?.index === look.index}
                busy={busyId !== null}
                onPick={() => setPickedIndex(look.index)}
                onRetry={() => retry(look)}
              />
            ))}
          </div>
          {picked && (
            <div className="cc-studio-use-look">
              <Button fullWidth disabled={busyId !== null} onClick={() => setConfirmOpen(true)}>
                {busyId === "animate" ? t("cc.studio.detail.approving") : (
                  <span className="cc-studio-priced">
                    {t("cc.studio.detail.useLook")}
                    <CreditCost amount={project.costs.animate} />
                  </span>
                )}
              </Button>
            </div>
          )}
        </div>
      </section>

      {!isFirstDrawing && (
        <MoreLooks
          api={api}
          project={project}
          busyId={busyId}
          startsOpen={hasFailedOnly}
          isDrawing={isDrawing}
          onRun={onRun}
        />
      )}

      <ConfirmDialog
        isOpen={confirmOpen}
        title={t("cc.studio.detail.useLookTitle")}
        message={t("cc.studio.detail.useLookBody", { cost: project.costs.animate })}
        confirmLabel={t("cc.studio.detail.useLook")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        danger={false}
        onClose={() => setConfirmOpen(false)}
        onConfirm={animate}
      />
    </>
  );
}

function LookTile({ look, petName, retryCost, selected, busy, onPick, onRetry }: {
  readonly look: StudioProjectCandidate;
  readonly petName: string;
  readonly retryCost: number;
  readonly selected: boolean;
  readonly busy: boolean;
  readonly onPick: () => void;
  readonly onRetry: () => void;
}) {
  const { t } = useI18n();

  if (look.status === "done" && look.previewUrl) {
    return (
      <button type="button" className="cc-studio-look" aria-pressed={selected} onClick={onPick}>
        <img
          src={look.previewUrl}
          alt={t("cc.studio.detail.candidateAlt", { name: petName, index: look.index + 1 })}
        />
        {selected && (
          <span className="cc-studio-pick-mark" aria-hidden="true">
            <IconCheck size={11} />
          </span>
        )}
      </button>
    );
  }

  if (look.status === "failed") {
    return (
      <button
        type="button"
        className="cc-studio-look is-failed"
        title={t("cc.studio.detail.lookFailed")}
        disabled={busy}
        onClick={onRetry}
      >
        <IconMoodSad size={20} aria-hidden="true" />
        <span className="cc-studio-priced">
          <IconRefresh size={13} aria-hidden="true" />
          {t("cc.studio.detail.retryLook")}
          <CreditCost amount={retryCost} />
        </span>
      </button>
    );
  }

  return (
    <div className="cc-studio-look is-drawing" role="img" aria-label={t("cc.studio.status.creating")}>
      <img src={studioArtUrl("egg-hatching.webp")} alt="" className="is-hatching" draggable={false} />
    </div>
  );
}

function moreLooksHint(project: StudioProjectSummary): string {
  if (project.outfitOf !== null) return "cc.outfits.view.moreLooks";
  return stylesFor(project.kind).length > 0 ? "cc.studio.detail.changeBody" : "cc.studio.detail.changeWords";
}

/** Another round of looks, from the same description and style or changed ones. */
function MoreLooks({ api, project, busyId, startsOpen, isDrawing, onRun }: LookStageProps & {
  readonly startsOpen: boolean;
  readonly isDrawing: boolean;
}) {
  const { t } = useI18n();
  const conceptId = useId();
  const panelId = useId();
  const [open, setOpen] = useState(startsOpen);
  const [concept, setConcept] = useState(project.concept);
  const [style, setStyle] = useState(project.style);
  const [count, setCount] = useState(1);

  useEffect(() => {
    if (startsOpen) setOpen(true);
  }, [startsOpen]);

  const cost = count * project.costs.look;
  const locked = busyId !== null || isDrawing;
  const isMissingIdea = !concept.trim() && project.photoCount === 0;
  // What an outfit is, and the pet wearing it, are settled; there is only another try.
  const isOutfit = project.outfitOf !== null;
  const styles = stylesFor(project.kind);

  const drawMore = () => {
    const before = project.candidates.length;
    onRun({
      id: "more-looks",
      price: { amount: cost, resumeLabel: t("cc.studio.detail.drawMore") },
      send: () => api.moreStudioProjectLooks(project.id, {
        looks: count,
        ...(concept.trim() !== project.concept ? { concept: concept.trim() } : {}),
        ...(style !== project.style ? { style } : {}),
      }),
      landed: (latest) => latest.candidates.length > before,
      onDone: () => setOpen(false),
    });
  };

  return (
    <section className={`cc-studio-more ${open ? "is-open" : ""}`}>
      <button
        type="button"
        className="cc-studio-more-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        <span>
          <strong>{t("cc.studio.detail.changeTitle")}</strong>
          <small>{t(moreLooksHint(project))}</small>
        </span>
        <IconChevronDown size={17} aria-hidden="true" />
      </button>
      {open && (
        <div id={panelId} className="cc-studio-more-form">
          {!isOutfit && (
            <>
              <div className="cc-studio-field">
                <label htmlFor={conceptId}>{t("cc.studio.create.conceptLabel")}</label>
                <textarea
                  id={conceptId}
                  rows={3}
                  value={concept}
                  maxLength={STUDIO_PROJECT_LIMITS.maxConcept}
                  placeholder={t("cc.studio.create.conceptPlaceholder")}
                  disabled={locked}
                  onChange={(event) => setConcept(event.target.value)}
                />
              </div>
              {styles.length > 0 && (
                <StylePicker styles={styles} value={style} disabled={locked} onChange={setStyle} />
              )}
            </>
          )}
          <div className="cc-studio-more-foot">
            <LookCountPicker value={count} costs={project.costs} disabled={locked} onChange={setCount} />
            <Button variant="secondary" disabled={locked || isMissingIdea} onClick={drawMore}>
              <span className="cc-studio-priced">
                {isDrawing ? t("cc.studio.status.creating") : t("cc.studio.detail.drawMore")}
                <CreditCost amount={cost} />
              </span>
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
