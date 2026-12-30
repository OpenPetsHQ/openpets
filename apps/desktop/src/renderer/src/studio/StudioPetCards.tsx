import React, { useState } from "react";
import { IconChevronRight, IconDownload, IconPaw, IconTrash } from "@tabler/icons-react";

import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { SpriteFrame } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { catalogV2SpriteLayout } from "../pet-preview-state.js";
import { petTone } from "../pets/pet-tone.js";
import { studioArtUrl } from "./studio-art.js";
import { studioStatusLabelKeys } from "./studio-labels.js";
import { isStudioProjectWorking, listStudioAnimations } from "./studio-project-state.js";

function bestLookUrl(project: StudioProjectSummary): string | null {
  const approved = project.candidates.find((look) => look.index === project.approvedCandidate);
  if (approved?.previewUrl) {
    return approved.previewUrl;
  }
  return project.candidates.find((look) => look.previewUrl)?.previewUrl ?? null;
}

/** A pet that is not finished: how far it is, and whether it is waiting for the user. */
export function UnfinishedPetRow({ project, onOpen }: {
  readonly project: StudioProjectSummary;
  readonly onOpen: () => void;
}) {
  const { t } = useI18n();
  const isWorking = isStudioProjectWorking(project);
  // A finished look can be picked while others are still being drawn.
  const isUsersTurn = !isWorking || project.status === "awaiting_approval";
  const look = bestLookUrl(project);
  const animations = listStudioAnimations(project.rows);
  const done = animations.filter((animation) => animation.status === "done").length;
  const showsProgress = isWorking && animations.length > 0;

  return (
    <li>
      <button
        type="button"
        className={`cc-studio-row ${isUsersTurn ? "is-waiting" : ""}`}
        data-project-id={project.id}
        onClick={onOpen}
      >
        <span className="cc-studio-row-art" data-pet-tone={petTone(project)}>
          <img
            src={look ?? studioArtUrl(isWorking ? "egg-hatching.webp" : "egg-bed.webp")}
            alt=""
            className={isWorking && !look ? "is-hatching" : undefined}
          />
        </span>
        <span className="cc-studio-row-copy">
          <strong>{project.name}</strong>
          <span>
            {showsProgress
              ? t("cc.studio.detail.animatingTitle", { done, total: animations.length })
              : t(studioStatusLabelKeys[project.status])}
          </span>
          {showsProgress && <progress className="cc-studio-progress" value={done} max={animations.length} />}
        </span>
        {isUsersTurn && <span className="cc-studio-row-cta">{t("cc.studio.continue")}</span>}
        <IconChevronRight size={18} aria-hidden="true" />
      </button>
    </li>
  );
}

/** A finished pet. It plays while pointed at. */
export function FinishedPetCard({
  project,
  installed,
  installing,
  busy,
  onOpen,
  onInstall,
  onOpenInstalledPet,
  onDelete,
}: {
  readonly project: StudioProjectSummary;
  readonly installed: boolean;
  readonly installing: boolean;
  readonly busy: boolean;
  readonly onOpen: () => void;
  readonly onInstall: () => void;
  readonly onOpenInstalledPet: () => void;
  readonly onDelete: () => void;
}) {
  const { t } = useI18n();
  const [hovered, setHovered] = useState(false);

  return (
    <li
      className="cc-studio-card"
      data-pet-tone={petTone(project)}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <button
        type="button"
        className="cc-studio-card-open cc-pet-backdrop is-classic"
        aria-label={t("pets.aria.view", { name: project.name })}
        data-project-id={project.id}
        onClick={onOpen}
      >
        {project.atlasUrl && (
          <SpriteFrame
            src={project.atlasUrl}
            deferSheet
            label={project.name}
            spriteLayout={catalogV2SpriteLayout}
            playing={hovered}
          />
        )}
      </button>
      <div className="cc-studio-card-body">
        <strong title={project.name}>{project.name}</strong>
        <div className="cc-studio-card-actions">
          {installed ? (
            <Button variant="secondary" size="compact" icon={<IconPaw size={14} />} onClick={onOpenInstalledPet}>
              {t("cc.feed.installed")}
            </Button>
          ) : (
            <Button size="compact" icon={<IconDownload size={14} />} disabled={busy} onClick={onInstall}>
              {installing ? t("cc.studio.detail.installing") : t("cc.feed.install")}
            </Button>
          )}
          <button
            type="button"
            className="cc-icon-button"
            aria-label={t("cc.studio.delete")}
            title={t("cc.studio.delete")}
            disabled={busy}
            onClick={onDelete}
          >
            <IconTrash size={14} />
          </button>
        </div>
      </div>
    </li>
  );
}
