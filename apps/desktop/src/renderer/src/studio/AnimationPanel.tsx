import React, { useId } from "react";
import {
  IconAlertTriangle,
  IconArrowsLeftRight,
  IconCheck,
  IconChevronRight,
  IconLoader2,
  IconRefresh,
  IconResize,
} from "@tabler/icons-react";

import type { StudioAnimationWarning, StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { SpriteFrame, type SpriteFrameState } from "../components/PetSprite.js";
import { PawTrail } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import { catalogV2SpriteLayout, type PetSpriteLayout } from "../pet-preview-state.js";
import { isVersionInUse, listAnimationVersions, type AnimationVersion } from "./animation-versions.js";
import { CreditCost } from "./CreditCost.js";
import { frameCell } from "./frame-size.js";
import { studioArtUrl } from "./studio-art.js";
import { studioAnimationInfo, studioVersionLabelKeys } from "./studio-labels.js";
import type { StudioAnimation } from "./studio-project-state.js";

interface AnimationPanelProps {
  readonly project: StudioProjectSummary;
  readonly animation: StudioAnimation;
  readonly nameOf: (jobId: string) => string;
  /** What is out of the ordinary about it, if anything. */
  readonly note: string | null;
  readonly redoCost: number;
  readonly busy: boolean;
  /** The version being switched to, while Studio puts it in the pet. */
  readonly switchingTo: string | null;
  readonly onUseVersion: (version: AnimationVersion) => void;
  readonly onRedo: () => void;
  readonly onFixFrame: () => void;
  readonly onOpenAnimation: (jobId: string) => void;
}

/** The picked animation: how it looks, its versions, and the ways to put it right. */
export function AnimationPanel({
  project,
  animation,
  nameOf,
  note,
  redoCost,
  busy,
  switchingTo,
  onUseVersion,
  onRedo,
  onFixFrame,
  onOpenAnimation,
}: AnimationPanelProps) {
  const { t } = useI18n();
  const titleId = useId();
  const { rows, warning, status, mirrorOf, follows } = animation;
  const info = studioAnimationInfo(animation.jobId);
  const state = info?.state ?? "idle";
  const name = nameOf(animation.jobId);
  const isDone = status === "done";
  const versions = isDone && !mirrorOf ? listAnimationVersions(rows) : [];
  const nextVersion = versions.find((version) => version.key === switchingTo) ?? null;
  const canFixFrame = isDone && !mirrorOf && rows.every((row) => row.picks.length > 0);
  // One drawing has nothing to swap with, and both rows of looking around only fit each other.
  const canSwapFrames = versions.length > 1 && rows.length === 1;
  const isFrameWarning = warning !== null && warning.frame !== null && canFixFrame;
  const usualFrameHint = canSwapFrames ? t("cc.studio.frames.hint") : t("cc.studio.frames.hintSize");
  const frameHint = isFrameWarning ? warningText(warning, t) : usualFrameHint;
  const mirrorSource = mirrorOf ?? follows;
  // A warning is told where its fix is, so only the other notes go under the name.
  const nameNote = warning && !animation.keptEarlier ? null : note;

  return (
    <aside className="cc-panel cc-fix-panel" aria-labelledby={titleId}>
      <div className="cc-stage cc-pet-backdrop is-classic">
        <PanelPicture project={project} animation={animation} version={nextVersion} state={state} label={name} />
      </div>

      <div className="cc-fix-body">
        <div className="cc-fix-name">
          <h2 id={titleId}>{name}</h2>
          {(nameNote ?? info) && <p>{nameNote ?? t(info!.whenKey)}</p>}
        </div>

        {versions.length > 1 && (
          <VersionPicker
            animation={animation}
            versions={versions}
            state={state}
            atlasUrl={project.atlasUrl}
            busy={busy}
            switchingTo={switchingTo}
            onUse={onUseVersion}
          />
        )}

        {status !== "working" && (
          <section className="cc-fix-section">
            {isDone && <h3>{t("cc.studio.detail.changeTitle")}</h3>}
            {!follows && (
              <FixRow
                icon={<IconRefresh />}
                title={t("cc.studio.redo.submit")}
                hint={warning && !isFrameWarning ? warningText(warning, t) : t("cc.studio.redo.hint")}
                isAdvised={warning !== null && !isFrameWarning}
                cost={<CreditCost amount={redoCost} />}
                disabled={busy}
                onClick={onRedo}
              />
            )}
            {canFixFrame && (
              <FixRow
                icon={<IconResize />}
                title={t("cc.studio.frames.title")}
                hint={frameHint}
                isAdvised={isFrameWarning}
                cost={t("cc.studio.frames.free")}
                disabled={busy}
                onClick={onFixFrame}
              />
            )}
            {mirrorSource && (
              <FixRow
                icon={<IconArrowsLeftRight />}
                title={t("cc.studio.versions.openMirrored", { name: nameOf(mirrorSource) })}
                hint={t("cc.studio.versions.mirrored", { name: nameOf(mirrorSource) })}
                disabled={false}
                onClick={() => onOpenAnimation(mirrorSource)}
              />
            )}
          </section>
        )}
      </div>
    </aside>
  );
}

function warningText({ code, frame }: StudioAnimationWarning, t: ReturnType<typeof useI18n>["t"]): string {
  const number = (frame ?? 0) + 1;
  if (code === "small-frame") return t("cc.studio.warning.small", { frame: number });
  if (code === "large-frame") return t("cc.studio.warning.large", { frame: number });
  if (code === "background") return t("cc.studio.warning.background");
  return t("cc.studio.detail.flagged");
}

function PanelPicture({ project, animation, version, state, label }: {
  readonly project: StudioProjectSummary;
  readonly animation: StudioAnimation;
  /** Shown instead of the pet's own picture, which still has the version before it. */
  readonly version: AnimationVersion | null;
  readonly state: SpriteFrameState;
  readonly label: string;
}) {
  const { t } = useI18n();
  if (animation.status === "working") return <PawTrail label={t("cc.studio.fix.drawing")} />;
  if (animation.status === "done" && project.atlasUrl) {
    return version?.strips[0]?.url
      ? <VersionSprite version={version} state={state} label={label} />
      : <SpriteFrame src={project.atlasUrl} label={label} spriteLayout={catalogV2SpriteLayout} state={state} playing />;
  }
  const look = project.candidates.find((candidate) => candidate.index === project.approvedCandidate)?.previewUrl;
  return (
    <>
      <img className="cc-fix-look" src={look ?? studioArtUrl("egg-hatching.webp")} alt="" />
      {animation.status === "failed" && (
        <IconAlertTriangle className="cc-fix-look-mark cc-studio-warn" aria-hidden="true" />
      )}
    </>
  );
}

/** The picture of one version: the frames of a single animation side by side. */
function stripLayout(version: AnimationVersion): PetSpriteLayout {
  return {
    version: 2,
    frameWidth: frameCell.width,
    frameHeight: frameCell.height,
    columns: version.strips[0]?.frames ?? 1,
    rows: 1,
  };
}

function VersionSprite({ version, state, label }: {
  readonly version: AnimationVersion;
  readonly state: SpriteFrameState;
  readonly label: string;
}) {
  return (
    <SpriteFrame
      src={version.strips[0]?.url ?? undefined}
      label={label}
      spriteLayout={stripLayout(version)}
      state={state}
      playing
    />
  );
}

/** Every version plays side by side; clicking one puts it in the pet. */
function VersionPicker({ animation, versions, state, atlasUrl, busy, switchingTo, onUse }: {
  readonly animation: StudioAnimation;
  readonly versions: readonly AnimationVersion[];
  readonly state: SpriteFrameState;
  readonly atlasUrl: string | null;
  readonly busy: boolean;
  readonly switchingTo: string | null;
  readonly onUse: (version: AnimationVersion) => void;
}) {
  const { t } = useI18n();
  const inUse = versions.find((version) => isVersionInUse(version, animation.rows)) ?? null;

  return (
    <section className="cc-fix-section">
      <h3>
        {t("cc.studio.versions.title")}
        <small>{t("cc.studio.versions.hint")}</small>
      </h3>
      <ul className="cc-version-list">
        {!inUse && atlasUrl && (
          // Frames from several versions, which the website can put together.
          <li>
            <div className="cc-version is-used">
              <span className="cc-version-art">
                <SpriteFrame
                  src={atlasUrl}
                  label={t("cc.studio.versions.mixed")}
                  spriteLayout={catalogV2SpriteLayout}
                  state={state}
                  playing
                />
                <VersionMark isLoading={false} />
              </span>
              <strong>{t("cc.studio.versions.mixed")}</strong>
            </div>
          </li>
        )}
        {versions.map((version) => {
          const label = t(studioVersionLabelKeys[version.kind]);
          const isUsed = version === inUse;
          const isLoading = version.key === switchingTo;
          return (
            <li key={version.key}>
              <button
                type="button"
                className={`cc-version ${isUsed ? "is-used" : ""}`}
                aria-pressed={isUsed}
                title={version.note || label}
                disabled={busy && !isUsed}
                onClick={() => {
                  if (!isUsed && !busy) onUse(version);
                }}
              >
                <span className="cc-version-art">
                  <VersionSprite version={version} state={state} label={label} />
                  {(isUsed || isLoading) && <VersionMark isLoading={isLoading} />}
                </span>
                <strong>{label}</strong>
                {version.note && <span className="cc-version-note">{version.note}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function VersionMark({ isLoading }: { readonly isLoading: boolean }) {
  return (
    <span className="cc-version-mark">
      {isLoading ? <IconLoader2 className="cc-spin" aria-hidden="true" /> : <IconCheck aria-hidden="true" />}
    </span>
  );
}

function FixRow({ icon, title, hint, cost, isAdvised = false, disabled, onClick }: {
  readonly icon: React.ReactNode;
  readonly title: string;
  readonly hint: string;
  readonly cost?: React.ReactNode;
  /** Studio found something wrong that this puts right; the hint says what. */
  readonly isAdvised?: boolean;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  return (
    <button type="button" className={`cc-fix-row ${isAdvised ? "is-advised" : ""}`} disabled={disabled} onClick={onClick}>
      <span className="cc-fix-row-icon">{icon}</span>
      <span className="cc-fix-row-text">
        <strong>{title}</strong>
        <span>{hint}</span>
      </span>
      {cost && <span className="cc-fix-row-cost">{cost}</span>}
      <IconChevronRight className="cc-fix-row-open" aria-hidden="true" />
    </button>
  );
}
