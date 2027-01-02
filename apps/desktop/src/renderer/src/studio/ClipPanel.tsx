import React, { useId } from "react";
import { IconAlertTriangle, IconCheck, IconLoader2, IconRefresh, IconTrash } from "@tabler/icons-react";

import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import type { StudioClipTake, StudioProjectClip } from "../../../studio/studio-clips-contract.js";
import { PawTrail } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import { ClipPicture } from "./ClipPicture.js";
import { CreditCost } from "./CreditCost.js";
import { FixRow } from "./FixRow.js";
import { studioArtUrl } from "./studio-art.js";
import { clipName, clipWhen } from "./studio-labels.js";
import { clipInUse, clipState } from "./studio-project-state.js";

/** The picked animation of a Motion or Pixel pet: how it looks, its versions, and what can be done about it. */
export function ClipPanel({ project, clip, note, busy, switchingTo, reducedMotion, onUseTake, onRedo, onRemove }: {
  readonly project: StudioProjectSummary;
  readonly clip: StudioProjectClip;
  /** What is out of the ordinary about it, if anything. */
  readonly note: string | null;
  readonly busy: boolean;
  /** The version being switched to, while Studio puts it in the pet. */
  readonly switchingTo: number | null;
  readonly reducedMotion: boolean;
  readonly onUseTake: (take: StudioClipTake) => void;
  readonly onRedo: () => void;
  readonly onRemove: () => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const name = clipName(clip, t);
  const state = clipState(clip);
  const isWarned = state === "done" && clipInUse(clip)?.isFlagged === true;
  // A warning is told where its fix is, so only the other notes go under the name.
  const isNoteTheWarning = isWarned && clip.error === null;
  const nameNote = isNoteTheWarning ? null : note;
  const shownTake = clip.takes.find((take) => take.id === switchingTo) ?? clipInUse(clip);

  return (
    <aside className="cc-panel cc-fix-panel" aria-labelledby={titleId}>
      <div className="cc-stage cc-pet-backdrop is-classic">
        <PanelPicture project={project} state={state} take={shownTake} label={name} reducedMotion={reducedMotion} />
      </div>

      <div className="cc-fix-body">
        <div className="cc-fix-name">
          <h2 id={titleId}>{name}</h2>
          <p>{nameNote ?? clip.trick?.description ?? clipWhen(clip, t)}</p>
        </div>

        {state === "done" && clip.takes.length > 1 && (
          <section className="cc-fix-section">
            <h3>
              {t("cc.studio.versions.title")}
              <small>{t("cc.studio.versions.hint")}</small>
            </h3>
            <ul className="cc-version-list">
              {clip.takes.map((take, index) => (
                <li key={take.id}>
                  <TakeButton
                    take={take}
                    label={t(index === 0 ? "cc.studio.versions.original" : "cc.studio.versions.redrawn")}
                    isUsed={take.id === clip.takeId}
                    isLoading={take.id === switchingTo}
                    busy={busy}
                    reducedMotion={reducedMotion}
                    onUse={() => onUseTake(take)}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}

        {state !== "working" && (
          <section className="cc-fix-section">
            {state === "done" && <h3>{t("cc.studio.detail.changeTitle")}</h3>}
            <FixRow
              icon={<IconRefresh />}
              title={t("cc.studio.redo.submit")}
              hint={isWarned ? t("cc.studio.clip.edge") : t("cc.studio.clip.redoHint")}
              isAdvised={isWarned}
              cost={<CreditCost amount={project.costs.regenerate} />}
              disabled={busy}
              onClick={onRedo}
            />
            {clip.isRemovable && (
              <FixRow
                icon={<IconTrash />}
                title={t("cc.studio.clip.remove")}
                hint={t("cc.studio.clip.removeHint")}
                disabled={busy}
                onClick={onRemove}
              />
            )}
          </section>
        )}
      </div>
    </aside>
  );
}

function PanelPicture({ project, state, take, label, reducedMotion }: {
  readonly project: StudioProjectSummary;
  readonly state: ReturnType<typeof clipState>;
  readonly take: StudioClipTake | null;
  readonly label: string;
  readonly reducedMotion: boolean;
}) {
  const { t } = useI18n();
  if (state === "working") return <PawTrail label={t("cc.studio.fix.drawing")} />;
  if (take) return <ClipPicture take={take} label={label} playing={!reducedMotion} />;
  const look = project.candidates.find((candidate) => candidate.index === project.approvedCandidate)?.previewUrl;
  return (
    <>
      <img className="cc-fix-look" src={look ?? studioArtUrl("egg-hatching.webp")} alt="" />
      <IconAlertTriangle className="cc-fix-look-mark cc-studio-warn" aria-hidden="true" />
    </>
  );
}

/** Every version plays side by side; clicking one puts it in the pet. */
function TakeButton({ take, label, isUsed, isLoading, busy, reducedMotion, onUse }: {
  readonly take: StudioClipTake;
  readonly label: string;
  readonly isUsed: boolean;
  readonly isLoading: boolean;
  readonly busy: boolean;
  readonly reducedMotion: boolean;
  readonly onUse: () => void;
}) {
  return (
    <button
      type="button"
      className={`cc-version ${isUsed ? "is-used" : ""}`}
      aria-pressed={isUsed}
      title={take.note || label}
      disabled={busy && !isUsed}
      onClick={() => {
        if (!isUsed && !busy) onUse();
      }}
    >
      <span className="cc-version-art">
        <ClipPicture take={take} label={label} playing={!reducedMotion} />
        {(isUsed || isLoading) && (
          <span className="cc-version-mark">
            {isLoading ? <IconLoader2 className="cc-spin" aria-hidden="true" /> : <IconCheck aria-hidden="true" />}
          </span>
        )}
      </span>
      <strong>{label}</strong>
      {take.note && <span className="cc-version-note">{take.note}</span>}
    </button>
  );
}
