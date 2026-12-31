import React, { useId } from "react";
import { IconHeartFilled, IconLink, IconPencil, IconWorld, IconX } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { SpriteFrame } from "../components/PetSprite.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { catalogV2SpriteLayout } from "../pet-preview-state.js";
import { petTone } from "../pets/pet-tone.js";
import { PageNotice } from "../shell/page-kit.js";
import { showToast } from "../shell/toasts.js";
import { VisibilityLabel } from "./StudioPetVisibility.js";
import { studioPetVisibility, type StudioPetVisibility } from "./studio-project-state.js";
import { useProjectActions } from "./use-project-actions.js";
import type { OpenBuyCreditsOptions } from "./use-studio-credits.js";

const visibilityBodyKeys = {
  private: "cc.studio.share.privateBody",
  public: "cc.studio.share.publicBody",
  hidden: "cc.studio.detail.hidden",
} as const satisfies Record<StudioPetVisibility, string>;

/** Who can see a finished pet, and everything there is to do with it once others can. */
export function ShareStudioPetDialog({
  api,
  project,
  balance,
  onClose,
  onProjectUpdated,
  onOpenBuyCredits,
  onPostToFeed,
  onGetHelp,
}: {
  readonly api: ControlCenterApi;
  readonly project: StudioProjectSummary;
  readonly balance: number | null;
  readonly onClose: () => void;
  readonly onProjectUpdated: (project: StudioProjectSummary) => void;
  readonly onOpenBuyCredits: (options: OpenBuyCreditsOptions) => void;
  readonly onPostToFeed: () => void;
  readonly onGetHelp: () => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const bodyId = useId();
  const { busyId, error, setError, run } = useProjectActions({
    api,
    projectId: project.id,
    balance,
    onProjectUpdated,
    onOpenBuyCredits,
  });
  const visibility = studioPetVisibility(project);
  const isBusy = busyId !== null;

  const copyLink = async (onFailed: (message: string) => void) => {
    const result = await api.copyFeedShareLink({ kind: "community-pet", id: project.id });
    if (result.ok) {
      showToast(t("cc.feed.linkCopied"));
    } else {
      onFailed(result.message);
    }
  };

  /** Studio posts the pet to the feed by itself, so there is nothing left to do here. */
  const finishSharing = (updated: StudioProjectSummary) => {
    if (studioPetVisibility(updated) !== "public") return;
    onClose();
    showToast(t("cc.studio.share.done", { name: updated.name }), {
      action: {
        label: t("cc.feed.copyShareLink"),
        onClick: () => void copyLink((message) => showToast(message, { tone: "error" })),
      },
    });
  };

  const makePublic = () => run({
    id: "share",
    send: () => api.setStudioProjectSharing(project.id, true),
    landed: (latest) => latest.sharing.public,
    onDone: finishSharing,
  });

  const makePrivate = () => run({
    id: "share",
    send: () => api.setStudioProjectSharing(project.id, false),
    landed: (latest) => !latest.sharing.public,
  });

  return (
    <AccessibleDialog
      isOpen
      onClose={onClose}
      titleId={titleId}
      descriptionId={bodyId}
      isBusy={isBusy}
      className="cc-dialog cc-share-pet"
    >
      <div className="cc-share-pet-stage cc-pet-backdrop is-classic" data-pet-tone={petTone(project)}>
        {project.atlasUrl && (
          <SpriteFrame
            src={project.atlasUrl}
            label={project.name}
            spriteLayout={catalogV2SpriteLayout}
            size="detail"
            playing={false}
          />
        )}
        <button type="button" className="cc-icon-button" aria-label={t("common.close")} onClick={onClose}>
          <IconX size={16} />
        </button>
      </div>

      <div className="cc-share-pet-copy">
        <h2 id={titleId}>{t("cc.studio.share.title", { name: project.name })}</h2>
        <div className="cc-share-pet-status">
          <VisibilityLabel visibility={visibility} />
          {visibility === "public" && project.sharing.hearts > 0 && (
            <span className="cc-share-pet-hearts">
              <IconHeartFilled size={13} aria-hidden="true" />
              {project.sharing.hearts}
            </span>
          )}
        </div>
        <p id={bodyId}>{t(visibilityBodyKeys[visibility])}</p>
      </div>

      {error && <PageNotice tone="error">{error}</PageNotice>}

      <div className="cc-share-pet-actions">
        {visibility === "private" && (
          <Button fullWidth icon={<IconWorld />} disabled={isBusy} onClick={() => void makePublic()}>
            {t("cc.studio.share.makePublic")}
          </Button>
        )}
        {visibility === "public" && (
          <>
            <Button fullWidth icon={<IconLink />} disabled={isBusy} onClick={() => void copyLink(setError)}>
              {t("cc.feed.copyShareLink")}
            </Button>
            <Button fullWidth variant="secondary" icon={<IconPencil />} disabled={isBusy} onClick={onPostToFeed}>
              {t("cc.studio.share.post")}
            </Button>
          </>
        )}
        {visibility === "hidden" && (
          <Button fullWidth variant="secondary" disabled={isBusy} onClick={onGetHelp}>
            {t("cc.support.needHelp")}
          </Button>
        )}
        {visibility !== "private" && (
          <button type="button" className="cc-link-button" disabled={isBusy} onClick={() => void makePrivate()}>
            {t("cc.studio.detail.unshare")}
          </button>
        )}
      </div>
    </AccessibleDialog>
  );
}
