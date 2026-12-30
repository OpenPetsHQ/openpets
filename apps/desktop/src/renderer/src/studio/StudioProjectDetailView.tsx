import React, { useEffect, useRef, useState } from "react";
import {
  IconCheck,
  IconChevronLeft,
  IconDownload,
  IconPaw,
  IconPencil,
  IconRefresh,
  IconTrash,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { PetPreviewCard } from "../components/PetSprite.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useEscapeBack } from "../hooks/useEscapeBack.js";
import { useI18n } from "../i18n.js";
import { catalogV2SpriteLayout } from "../pet-preview-state.js";
import { petTone } from "../pets/pet-tone.js";
import { PetFormatBadge } from "../pets/PetFormatBadge.js";
import { PageNotice } from "../shell/page-kit.js";
import { AnimationStage } from "./AnimationStage.js";
import { EditPetDetailsDialog } from "./EditPetDetailsDialog.js";
import { LookStage } from "./LookStage.js";
import { studioArtUrl } from "./studio-art.js";
import { studioStatusLabelKeys } from "./studio-labels.js";
import type { OpenBuyCreditsOptions } from "./use-studio-credits.js";
import { isStudioProjectWorking } from "./studio-project-state.js";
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
  deleting,
  onBack,
  onDelete,
  onProjectUpdated,
  onInstalled,
  onOpenInstalledPet,
  onOpenBuyCredits,
}: {
  readonly api: ControlCenterApi;
  readonly project: StudioProjectSummary;
  /** Null while unknown. */
  readonly balance: number | null;
  readonly installed: boolean;
  readonly deleting: boolean;
  readonly onBack: () => void;
  readonly onDelete: () => void;
  readonly onProjectUpdated: (project: StudioProjectSummary) => void;
  readonly onInstalled: (petId: string) => void;
  readonly onOpenInstalledPet: () => void;
  readonly onOpenBuyCredits: (options: OpenBuyCreditsOptions) => void;
}) {
  const { t } = useI18n();
  const [installing, setInstalling] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const { busyId, error, setError, run } = useProjectActions({
    api,
    projectId: project.id,
    balance,
    onProjectUpdated,
    onOpenBuyCredits,
  });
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

  const copyLink = async () => {
    const result = await api.copyFeedShareLink({ kind: "community-pet", id: project.id });
    if (result.ok) {
      setNotice(t("cc.feed.linkCopied"));
    } else {
      setError(result.message);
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
  const lookUrl = project.candidates.find((look) => look.index === project.approvedCandidate)?.previewUrl
    ?? project.candidates.find((look) => look.previewUrl)?.previewUrl;
  const eggUrl = studioArtUrl(isStudioProjectWorking(project) ? "egg-hatching.webp" : "egg-bed.webp");

  return (
    <div className="cc-studio-detail" data-pet-tone={petTone(project)}>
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
      </div>

      <header className="cc-pet-head">
        <span className="cc-pet-avatar" aria-hidden="true">
          {isReady && project.atlasUrl ? (
            <PetPreviewCard
              src={project.atlasUrl}
              label={project.name}
              spriteLayout={catalogV2SpriteLayout}
              previewFormat="atlas"
              size="mini"
            />
          ) : (
            <img className="cc-studio-avatar-look" src={lookUrl ?? eggUrl} alt="" />
          )}
        </span>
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
            <span className="cc-pet-meta-item"><PetFormatBadge isMotion={false} /></span>
            <span className="cc-pet-meta-item">{t(studioStatusLabelKeys[project.status])}</span>
          </div>
        </div>
        <span className="cc-spacer" />
        {isReady && installed && (
          <Button
            variant="secondary"
            icon={<IconRefresh />}
            title={t("cc.studio.detail.reinstallHint")}
            disabled={currentBusyId !== null}
            onClick={() => void install()}
          >
            {installing ? t("cc.studio.detail.installing") : t("cc.studio.detail.reinstall")}
          </Button>
        )}
        {isReady && installed && (
          <Button icon={<IconPaw />} onClick={onOpenInstalledPet}>{t("cc.getPets.motion.openMyPets")}</Button>
        )}
        {isReady && !installed && (
          <Button icon={<IconDownload />} disabled={currentBusyId !== null} onClick={() => void install()}>
            {installing ? t("cc.studio.detail.installing") : t("cc.pet.addAsCompanion")}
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
      </header>

      {error && !editOpen && <PageNotice tone="error" onDismiss={() => setError(null)}>{error}</PageNotice>}
      {notice && <PageNotice tone="success" onDismiss={() => setNotice(null)}>{notice}</PageNotice>}

      {step === 0 ? (
        <LookStage api={api} project={project} busyId={currentBusyId} onRun={run} />
      ) : (
        <AnimationStage
          api={api}
          project={project}
          busyId={currentBusyId}
          onRun={run}
          onCopyLink={() => void copyLink()}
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
