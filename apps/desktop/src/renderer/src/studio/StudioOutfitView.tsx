import React, { useState } from "react";
import { IconCheck, IconChevronLeft, IconDownload, IconShirt, IconTrash } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioProjectOutfit, StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { PawTrail } from "../components/ui/Loading.js";
import { useEscapeBack } from "../hooks/useEscapeBack.js";
import { useI18n } from "../i18n.js";
import { petTone } from "../pets/pet-tone.js";
import { LoadFailed } from "../shell/page-kit.js";
import { useErrorToast } from "../shell/toasts.js";
import { AnimationWorkspace } from "./AnimationWorkspace.js";
import { LookStage } from "./LookStage.js";
import { studioStatusLabelKeys } from "./studio-labels.js";
import { useOutfitProject } from "./use-outfit-project.js";
import { useProjectActions } from "./use-project-actions.js";
import type { OpenBuyCreditsOptions } from "./use-studio-credits.js";

/**
 * One outfit of a pet, from its first looks to the pet wearing it. It is drawn
 * like a pet, but belongs to one: it installs with the pet and has no page of
 * its own in the Community.
 */
export function StudioOutfitView({
  api,
  pet,
  outfit,
  balance,
  onDesktop,
  installing,
  onBack,
  onInstall,
  onOpenOutfits,
  onPetUpdated,
  onRefreshPet,
  onOpenBuyCredits,
}: {
  readonly api: ControlCenterApi;
  readonly pet: StudioProjectSummary;
  readonly outfit: StudioProjectOutfit;
  /** Null while unknown. */
  readonly balance: number | null;
  /** The pet on the desktop already has this version of the outfit. */
  readonly onDesktop: boolean;
  readonly installing: boolean;
  readonly onBack: () => void;
  /** Puts the pet with all its finished outfits on the desktop. */
  readonly onInstall: () => void;
  /** The installed pet's page, where the outfit is put on. */
  readonly onOpenOutfits: () => void;
  readonly onPetUpdated: (pet: StudioProjectSummary) => void;
  readonly onRefreshPet: () => void;
  readonly onOpenBuyCredits: (options: OpenBuyCreditsOptions) => void;
}) {
  const { t } = useI18n();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { project, error: loadError, update, retry } = useOutfitProject({
    api,
    projectId: outfit.projectId,
    onStatusChanged: onRefreshPet,
  });
  const { busyId, error, setError, run } = useProjectActions({
    api,
    projectId: outfit.projectId,
    balance,
    onProjectUpdated: update,
    onOpenBuyCredits,
  });
  useErrorToast(error, { onDismiss: () => setError(null) });
  useEscapeBack(onBack);

  const currentBusyId = installing ? "install" : deleting ? "delete" : busyId;
  const status = project?.status ?? outfit.status;
  const isReady = status === "ready";

  const deleteOutfit = async () => {
    if (currentBusyId) return;
    setConfirmDeleteOpen(false);
    setDeleting(true);
    setError(null);
    try {
      const result = await api.deleteStudioOutfit(pet.id, outfit.id);
      if (result.ok) {
        onPetUpdated(result.data);
        onBack();
        return;
      }
      setError(result.message);
    } catch (err) {
      setError(String((err as Error)?.message ?? err));
    }
    setDeleting(false);
  };

  return (
    <div className="cc-studio-detail" data-pet-tone={petTone(pet)}>
      <div className="cc-studio-detail-nav">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconChevronLeft aria-hidden="true" />
          {t("cc.outfits.view.back", { name: pet.name })}
        </button>
      </div>

      <header className="cc-pet-head">
        <div className="cc-pet-title">
          <div className="cc-pet-name-row">
            <h1>{outfit.name}</h1>
          </div>
          <div className="cc-pet-meta">
            <span className="cc-pet-meta-item">
              <IconShirt aria-hidden="true" />
              {t("cc.outfits.view.of", { name: pet.name })}
            </span>
            <span className="cc-pet-meta-item">{t(studioStatusLabelKeys[status])}</span>
          </div>
        </div>
        <span className="cc-spacer" />
        {isReady && onDesktop && (
          <Button icon={<IconCheck />} onClick={onOpenOutfits}>{t("cc.outfits.view.wear")}</Button>
        )}
        {isReady && !onDesktop && (
          <Button icon={<IconDownload />} disabled={currentBusyId !== null} onClick={onInstall}>
            {installing ? t("cc.studio.detail.installing") : t("cc.outfits.view.add", { name: pet.name })}
          </Button>
        )}
        <button
          type="button"
          className="cc-pet-remove-btn"
          aria-label={t("cc.outfits.view.delete")}
          title={t("cc.outfits.view.delete")}
          disabled={currentBusyId !== null}
          onClick={() => setConfirmDeleteOpen(true)}
        >
          <IconTrash />
        </button>
      </header>

      {!project && loadError && <LoadFailed message={loadError} onRetry={retry} />}
      {!project && !loadError && <div className="cc-page-loading"><PawTrail /></div>}
      {project && project.approvedCandidate === null && !isReady && (
        <LookStage api={api} project={project} busyId={currentBusyId} onRun={run} />
      )}
      {project && (project.approvedCandidate !== null || isReady) && (
        <AnimationWorkspace
          api={api}
          project={project}
          busyId={currentBusyId}
          onRun={run}
          onProjectUpdated={update}
        />
      )}

      <ConfirmDialog
        isOpen={confirmDeleteOpen}
        title={t("cc.outfits.view.deleteTitle")}
        message={t("cc.outfits.view.deleteBody", { outfit: outfit.name, name: pet.name })}
        confirmLabel={t("cc.outfits.view.delete")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={() => void deleteOutfit()}
      />
    </div>
  );
}
