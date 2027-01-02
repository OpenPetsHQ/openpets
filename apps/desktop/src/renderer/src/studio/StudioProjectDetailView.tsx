import React, { useEffect, useRef, useState } from "react";
import {
  IconCheck,
  IconChevronLeft,
  IconDownload,
  IconPaw,
  IconPencil,
  IconRefresh,
  IconShare,
  IconTrash,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useEscapeBack } from "../hooks/useEscapeBack.js";
import { useI18n } from "../i18n.js";
import { PetFormatBadge } from "../pets/PetFormatBadge.js";
import { PageNotice } from "../shell/page-kit.js";
import { useErrorToast } from "../shell/toasts.js";
import { AnimationWorkspace } from "./AnimationWorkspace.js";
import { ClipWorkspace } from "./ClipWorkspace.js";
import { EditPetDetailsDialog } from "./EditPetDetailsDialog.js";
import { LookStage } from "./LookStage.js";
import { VisibilityLabel } from "./StudioPetVisibility.js";
import { studioKindFormats, studioStatusLabelKeys } from "./studio-labels.js";
import { canShareStudioPet, studioPetVisibility } from "./studio-project-state.js";
import { StudioOutfits } from "./StudioOutfits.js";
import { StudioPetTabs, type StudioPetTab } from "./StudioPetTabs.js";
import type { OpenBuyCreditsOptions } from "./use-studio-credits.js";
import { useProjectActions } from "./use-project-actions.js";

const stepKeys = ["cc.studio.detail.step.look", "cc.studio.detail.step.animate", "cc.studio.status.ready"] as const;

function currentStep(project: StudioProjectSummary): number {
  if (project.approvedCandidate === null && project.status !== "ready") return 0;
  return project.status === "ready" ? 2 : 1;
}

/** One Studio pet, from its first looks to the finished pet on the desktop. */
export function StudioProjectDetailView({
  api,
  project,
  balance,
  installed,
  outdated,
  replacesOfficial,
  versionUnknown,
  deleting,
  opensOutfits,
  onBack,
  onDelete,
  onProjectUpdated,
  onInstalled,
  onOpenInstalledPet,
  onOpenBuyCredits,
  onOpenOutfit,
  onNewOutfit,
  onShare,
  onGetHelp,
}: {
  readonly api: ControlCenterApi;
  readonly project: StudioProjectSummary;
  /** Null while unknown. */
  readonly balance: number | null;
  readonly installed: boolean;
  /** The pet on the desktop is known to be older than this one. */
  readonly outdated: boolean;
  /** It was installed before the app kept versions, so an update may or may not change it. */
  readonly versionUnknown: boolean;
  /** The official pet this is a copy of is installed, and gives way to it. */
  readonly replacesOfficial: boolean;
  readonly deleting: boolean;
  /** Starts on the outfits, for someone coming back from one. */
  readonly opensOutfits: boolean;
  readonly onBack: () => void;
  readonly onDelete: () => void;
  readonly onProjectUpdated: (project: StudioProjectSummary) => void;
  readonly onInstalled: (petId: string) => void;
  readonly onOpenInstalledPet: () => void;
  readonly onOpenBuyCredits: (options: OpenBuyCreditsOptions) => void;
  readonly onOpenOutfit: (outfitProjectId: string) => void;
  readonly onNewOutfit: () => void;
  readonly onShare: () => void;
  readonly onGetHelp: () => void;
}) {
  const { t } = useI18n();
  const [installing, setInstalling] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [tab, setTab] = useState<StudioPetTab>(opensOutfits ? "outfits" : "animations");
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const { busyId, error, setError, run } = useProjectActions({
    api,
    projectId: project.id,
    balance,
    onProjectUpdated,
    onOpenBuyCredits,
  });
  // The edit dialog shows its own error above its buttons.
  useErrorToast(editOpen ? null : error, { onDismiss: () => setError(null) });
  const currentBusyId = installing ? "install" : deleting ? "delete" : busyId;

  useEscapeBack(onBack);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  const install = async () => {
    if (currentBusyId) return;
    setInstalling(true);
    setError(null);
    try {
      const result = await api.installStudioProject(project.id);
      if (result.ok) {
        onInstalled(result.data.petId);
      } else {
        setError(result.message);
      }
    } catch (err) {
      setError(String((err as Error)?.message ?? err));
    } finally {
      setInstalling(false);
    }
  };

  const saveDetails = (details: { readonly name: string; readonly description: string }) => run({
    id: "details",
    send: () => api.updateStudioProjectDetails(project.id, details),
    landed: (latest) => latest.name === details.name && latest.description === details.description,
    onDone: () => setEditOpen(false),
  });

  const step = currentStep(project);

  const isReady = step === 2;
  // The other kinds are made of clips, and cannot wear outfits yet.
  const isClassic = project.kind === "classic";

  return (
    <div className="cc-studio-detail">
      <div className="cc-studio-detail-nav">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconChevronLeft aria-hidden="true" />
          {t("cc.studio.detail.back")}
        </button>
        {!isReady && (
          <ol className="cc-studio-steps">
            {stepKeys.map((key, index) => (
              <li
                key={key}
                className={index < step ? "is-done" : undefined}
                aria-current={index === step ? "step" : undefined}
              >
                <span aria-hidden="true">{index < step ? <IconCheck size={12} /> : index + 1}</span>
                {t(key)}
              </li>
            ))}
          </ol>
        )}
        <button type="button" className="cc-link-button" onClick={onGetHelp}>{t("cc.support.needHelp")}</button>
      </div>

      <header className="cc-pet-head cc-studio-pet-head">
        <div className="cc-pet-title">
          <div className="cc-pet-name-row">
            <h1 ref={headingRef} tabIndex={-1}>{project.name}</h1>
            <button
              type="button"
              className="cc-pet-name-btn"
              aria-label={t("cc.studio.detail.edit")}
              title={t("cc.studio.detail.edit")}
              disabled={currentBusyId !== null}
              onClick={() => {
                setError(null);
                setEditOpen(true);
              }}
            >
              <IconPencil />
            </button>
          </div>
          <div className="cc-pet-meta">
            <span className="cc-pet-meta-item"><PetFormatBadge {...studioKindFormats[project.kind]} /></span>
            <span className="cc-pet-meta-item">
              {isReady && canShareStudioPet(project)
                ? <VisibilityLabel visibility={studioPetVisibility(project)} />
                : t(studioStatusLabelKeys[project.status])}
            </span>
          </div>
        </div>
        <div className="cc-studio-pet-actions">
          {isReady && canShareStudioPet(project) && (
            <Button variant="secondary" icon={<IconShare />} disabled={currentBusyId !== null} onClick={onShare}>
              {t("cc.studio.share.button")}
            </Button>
          )}
          {isReady && installed && versionUnknown && (
            <Button
              variant="secondary"
              icon={<IconRefresh />}
              title={t("cc.studio.detail.reinstallHint")}
              disabled={currentBusyId !== null}
              onClick={() => void install()}
            >
              {installing ? t("cc.studio.detail.installing") : t("marketplace.update")}
            </Button>
          )}
          {isReady && installed && (
            <Button icon={<IconPaw />} onClick={onOpenInstalledPet}>{t("cc.getPets.motion.openMyPets")}</Button>
          )}
          {isReady && !installed && (
            <Button
              icon={<IconDownload />}
              title={replacesOfficial ? t("cc.outfits.replacesOfficial", { name: project.name }) : undefined}
              disabled={currentBusyId !== null}
              onClick={() => void install()}
            >
              {installing
                ? t("cc.studio.detail.installing")
                : t(replacesOfficial ? "cc.studio.detail.reinstall" : "cc.pet.addAsCompanion")}
            </Button>
          )}
          <button
            type="button"
            className="cc-pet-remove-btn"
            aria-label={t("cc.studio.delete")}
            title={t("cc.studio.delete")}
            disabled={currentBusyId !== null}
            onClick={() => setConfirmDeleteOpen(true)}
          >
            <IconTrash />
          </button>
        </div>
        {step > 0 && project.description && <p className="cc-studio-pet-about">{project.description}</p>}
      </header>

      {isReady && installed && outdated && (
        <PageNotice
          tone="info"
          title={t("cc.studio.outdated")}
          action={(
            <Button size="compact" icon={<IconRefresh />} disabled={currentBusyId !== null} onClick={() => void install()}>
              {installing ? t("cc.studio.detail.installing") : t("cc.studio.detail.reinstall")}
            </Button>
          )}
        />
      )}

      {isReady && isClassic && (
        <StudioPetTabs pet={project} shown={tab} onShow={setTab} onNewOutfit={onNewOutfit} />
      )}

      {step === 0 && <LookStage api={api} project={project} busyId={currentBusyId} onRun={run} />}
      {isReady && tab === "outfits" && (
        <StudioOutfits pet={project} onOpen={onOpenOutfit} onNew={onNewOutfit} />
      )}
      {step > 0 && !isClassic && (
        <ClipWorkspace api={api} project={project} busyId={currentBusyId} onRun={run} />
      )}
      {step > 0 && isClassic && !(isReady && tab === "outfits") && (
        <AnimationWorkspace
          api={api}
          project={project}
          busyId={currentBusyId}
          underTab={isReady}
          onRun={run}
          onProjectUpdated={onProjectUpdated}
        />
      )}

      <EditPetDetailsDialog
        isOpen={editOpen}
        project={project}
        busy={busyId === "details"}
        error={error}
        onClose={() => {
          setError(null);
          setEditOpen(false);
        }}
        onSave={saveDetails}
      />

      <ConfirmDialog
        isOpen={confirmDeleteOpen}
        title={t("cc.studio.deleteConfirm.title")}
        message={t("cc.studio.deleteConfirm.body", { name: project.name })}
        confirmLabel={t("cc.studio.delete")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={() => {
          setConfirmDeleteOpen(false);
          onDelete();
        }}
      />
    </div>
  );
}
