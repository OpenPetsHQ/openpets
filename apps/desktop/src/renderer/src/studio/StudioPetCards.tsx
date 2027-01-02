import React, { useState } from "react";
import { IconCheck, IconDownload, IconHeartFilled, IconRefresh, IconShare, IconTrash } from "@tabler/icons-react";

import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { SpriteFrame } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { formatTimeAgo } from "../feed/time-left.js";
import { useI18n } from "../i18n.js";
import { catalogV2SpriteLayout } from "../pet-preview-state.js";
import { PetFormatBadge } from "../pets/PetFormatBadge.js";
import { petTone } from "../pets/pet-tone.js";
import { usePrefersReducedMotion } from "../pets/use-pet-animations.js";
import { ClipPicture } from "./ClipPicture.js";
import { studioVisibilityLabelKeys, VisibilityLabel } from "./StudioPetVisibility.js";
import { studioArtUrl } from "./studio-art.js";
import { studioKindFormats, studioStatusLabelKeys, studioStyleLabelKeys } from "./studio-labels.js";
import {
  canShareStudioPet,
  isStudioProjectWorking,
  studioAnimationProgress,
  studioPetClip,
  studioPetVisibility,
} from "./studio-project-state.js";

function bestLookUrl(project: StudioProjectSummary): string | null {
  const approved = project.candidates.find((look) => look.index === project.approvedCandidate);
  if (approved?.previewUrl) {
    return approved.previewUrl;
  }
  return project.candidates.find((look) => look.previewUrl)?.previewUrl ?? null;
}

/** The card Get pets uses, with a Studio pet's own picture, line of text and footer. */
function StudioCard({ project, byline, picture, footer, onOpen }: {
  readonly project: StudioProjectSummary;
  readonly byline: string;
  readonly picture: (playing: boolean) => React.ReactNode;
  readonly footer: React.ReactNode;
  readonly onOpen: () => void;
}) {
  const { t } = useI18n();
  const reducedMotion = usePrefersReducedMotion();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const playing = (hovered || focused) && !reducedMotion;
  // Nobody else can see an unfinished pet, nor one of a kind that cannot be shared, so those do not say who can.
  const visibility = project.status === "ready" && canShareStudioPet(project) ? studioPetVisibility(project) : null;
  const description = visibility ? `${t(studioVisibilityLabelKeys[visibility])}, ${byline}` : byline;
  const hearts = visibility === "public" ? project.sharing.hearts : 0;

  return (
    <li
      className="cc-card cc-gallery-card is-classic"
      data-pet-tone={petTone(project)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        className="cc-card-open"
        aria-label={`${t("pets.aria.view", { name: project.name })} (${description})`}
        data-project-id={project.id}
        onClick={onOpen}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        <span className="cc-card-art cc-pet-backdrop is-classic">
          <PetFormatBadge {...studioKindFormats[project.kind]} />
          {picture(playing)}
          {visibility && <VisibilityLabel visibility={visibility} />}
        </span>
        <span className="cc-card-title">
          <span className="cc-card-name" title={project.name}>{project.name}</span>
        </span>
        <span className="cc-card-byline">
          <span className="cc-card-author">{byline}</span>
          {hearts > 0 && (
            <span className="cc-card-hearts">
              <IconHeartFilled aria-hidden="true" />
              {hearts}
            </span>
          )}
        </span>
      </button>
      {footer}
    </li>
  );
}

function DeleteButton({ busy, onDelete }: { readonly busy: boolean; readonly onDelete: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="cc-card-remove-btn"
      aria-label={t("cc.studio.delete")}
      title={t("cc.studio.delete")}
      disabled={busy}
      onClick={onDelete}
    >
      <IconTrash />
    </button>
  );
}

/** Without a percentage the bar keeps moving. */
function ProgressFooter({ label, percent }: { readonly label: string; readonly percent: number | null }) {
  return (
    <div className="cc-card-foot cc-card-foot-progress">
      <span className="cc-progress-label" title={label}>{label}</span>
      <div className="cc-progress-track" aria-hidden="true">
        <div
          className={`cc-progress-fill ${percent === null ? "is-indeterminate" : ""}`}
          style={percent === null ? undefined : { width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

function useStyleAndAge(project: StudioProjectSummary): string {
  const { t, locale } = useI18n();
  const age = formatTimeAgo(project.createdAt, locale);
  // A Pixel pet's only style is already on its badge.
  if (project.style === "auto" || project.kind === "pixel") return age;
  return `${t(studioStyleLabelKeys[project.style])} · ${age}`;
}

/** A pet that is not finished: how far it is, or that it is waiting for the user. */
export function UnfinishedPetCard({ project, busy, onOpen, onDelete }: {
  readonly project: StudioProjectSummary;
  readonly busy: boolean;
  readonly onOpen: () => void;
  readonly onDelete: () => void;
}) {
  const { t } = useI18n();
  const styleAndAge = useStyleAndAge(project);
  const isWorking = isStudioProjectWorking(project);
  // A finished look can be picked while others are still being drawn.
  const isUsersTurn = !isWorking || project.status === "awaiting_approval";
  const statusLabel = t(studioStatusLabelKeys[project.status]);
  const look = bestLookUrl(project);
  const { done, total } = studioAnimationProgress(project);
  const isAnimating = total > 0;

  return (
    <StudioCard
      project={project}
      byline={isUsersTurn ? statusLabel : styleAndAge}
      picture={() => (
        <img
          src={look ?? studioArtUrl(isWorking ? "egg-hatching.webp" : "egg-bed.webp")}
          alt=""
          className={isWorking && !look ? "is-hatching" : undefined}
        />
      )}
      footer={isUsersTurn ? (
        <div className="cc-card-foot">
          <DeleteButton busy={busy} onDelete={onDelete} />
          <span className="cc-spacer" />
          <Button size="compact" onClick={onOpen}>{t("cc.studio.continue")}</Button>
        </div>
      ) : (
        <ProgressFooter
          label={isAnimating
            ? t("cc.studio.detail.animatingTitle", { done, total })
            : statusLabel}
          percent={isAnimating ? (done / total) * 100 : null}
        />
      )}
      onOpen={onOpen}
    />
  );
}

/** A finished pet. It plays while pointed at. */
export function FinishedPetCard({ project, installed, outdated, installing, busy, onOpen, onInstall, onShare, onDelete }: {
  readonly project: StudioProjectSummary;
  readonly installed: boolean;
  /** The pet on the desktop is known to be older than this one. */
  readonly outdated: boolean;
  readonly installing: boolean;
  readonly busy: boolean;
  readonly onOpen: () => void;
  readonly onInstall: () => void;
  readonly onShare: () => void;
  readonly onDelete: () => void;
}) {
  const { t } = useI18n();
  const styleAndAge = useStyleAndAge(project);
  const clip = studioPetClip(project);

  const picture = (playing: boolean) => {
    if (clip) return <ClipPicture take={clip} label={project.name} playing={playing} />;
    return project.atlasUrl && (
      <SpriteFrame
        src={project.atlasUrl}
        deferSheet
        label={project.name}
        spriteLayout={catalogV2SpriteLayout}
        size="thumb"
        playing={playing}
      />
    );
  };

  return (
    <StudioCard
      project={project}
      byline={styleAndAge}
      picture={picture}
      footer={installing ? (
        <ProgressFooter label={t("cc.studio.detail.installing")} percent={null} />
      ) : (
        <div className="cc-card-foot">
          <DeleteButton busy={busy} onDelete={onDelete} />
          {canShareStudioPet(project) && (
            <button
              type="button"
              className="cc-card-share-btn"
              aria-label={t("cc.studio.share.title", { name: project.name })}
              title={t("cc.studio.share.button")}
              disabled={busy}
              onClick={onShare}
            >
              <IconShare aria-hidden="true" />
            </button>
          )}
          <span className="cc-spacer" />
          {installed && !outdated ? (
            <span className="cc-foot-note">
              <IconCheck aria-hidden="true" />
              <span>{t("cc.getPets.card.added")}</span>
            </span>
          ) : (
            <Button
              variant="secondary"
              size="compact"
              icon={outdated ? <IconRefresh /> : <IconDownload />}
              disabled={busy}
              title={outdated ? t("cc.studio.outdated") : undefined}
              ariaLabel={outdated ? undefined : t("pets.aria.install", { name: project.name })}
              onClick={onInstall}
            >
              {outdated ? t("marketplace.update") : t("cc.getPets.card.add")}
            </Button>
          )}
        </div>
      )}
      onOpen={onOpen}
    />
  );
}
