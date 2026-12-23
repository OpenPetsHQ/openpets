import React, { useEffect, useState } from "react";
import {
  IconCheck,
  IconDownload,
  IconExternalLink,
  IconLogin,
  IconPaw,
  IconRefresh,
  IconSparkles,
  IconTrash,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type {
  StudioActionCosts,
  StudioBillingLinkEvent,
  StudioProjectSummary,
} from "../../../studio/studio-billing-contract.js";
import { SpriteFrame } from "../components/PetSprite.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageHeader, PageNotice } from "../shell/page-kit.js";
import { QuickCreatePetDialog } from "./QuickCreatePetDialog.js";
import { StudioProjectDetailView } from "./StudioProjectDetailView.js";
import { studioArtUrl } from "./studio-art.js";
import { studioStatusLabelKeys } from "./studio-labels.js";
import { isStudioProjectActive } from "./use-studio-projects.js";
import type { OpenBuyCreditsOptions } from "./use-studio-credits.js";

export interface StudioDeepLink {
  readonly projectId?: string;
  readonly create?: boolean;
  readonly seq: number;
}

export function StudioPage({
  api,
  signedIn,
  sessionLoaded = true,
  balance,
  costs,
  creditsError,
  lastBillingEvent,
  projects,
  installedPetIds,
  loadingProjects,
  projectsError,
  deepLink,
  onClearDeepLink,
  onRefreshProjects,
  onRetryCredits,
  onDismissBillingEvent,
  onProjectUpdated,
  onProjectRemoved,
  onOpenBuyCredits,
  onOpenGetPets,
  onOpenInstalledPet,
  onOpenSignIn,
  onPetInstalled,
}: {
  readonly api: ControlCenterApi;
  readonly signedIn: boolean;
  readonly sessionLoaded?: boolean;
  readonly balance: number;
  readonly costs: StudioActionCosts;
  readonly creditsError?: string | null;
  readonly lastBillingEvent?: StudioBillingLinkEvent | null;
  readonly projects: readonly StudioProjectSummary[];
  readonly installedPetIds: ReadonlySet<string>;
  readonly loadingProjects: boolean;
  readonly projectsError: string | null;
  readonly deepLink: StudioDeepLink | null;
  readonly onClearDeepLink: () => void;
  readonly onRefreshProjects: () => Promise<void>;
  readonly onRetryCredits?: () => void;
  readonly onDismissBillingEvent?: () => void;
  readonly onProjectUpdated: (project: StudioProjectSummary) => void;
  readonly onProjectRemoved: (projectId: string) => void;
  readonly onOpenBuyCredits: (options?: OpenBuyCreditsOptions) => void;
  readonly onOpenGetPets: () => void;
  readonly onOpenInstalledPet: (petId: string) => void;
  readonly onOpenSignIn: (reopenCreate?: boolean) => void;
  readonly onPetInstalled: (petId: string) => void;
}) {
  const { t } = useI18n();
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StudioProjectSummary | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [hoveredProjectId, setHoveredProjectId] = useState<string | null>(null);

  useEffect(() => {
    if (!deepLink) return;
    if (deepLink.projectId) {
      setSelectedProjectId(deepLink.projectId);
      onClearDeepLink();
      return;
    }
    if (deepLink.create) {
      if (!sessionLoaded) {
        return;
      }
      if (signedIn) {
        setCreateOpen(true);
        onClearDeepLink();
      } else {
        onClearDeepLink();
        onOpenSignIn(true);
      }
      return;
    }
    onClearDeepLink();
  }, [deepLink, signedIn, sessionLoaded, onClearDeepLink, onOpenSignIn]);

  const selectedProject = selectedProjectId
    ? projects.find((project) => project.id === selectedProjectId) ?? null
    : null;

  const fullPetCost = costs.look + costs.animate;

  const isProjectInstalled = (project: StudioProjectSummary): boolean => (
    installedPetIds.has(project.petId) || installedPetIds.has(project.id)
  );

  const handleInstallCard = async (project: StudioProjectSummary) => {
    if (busyId) return;
    setBusyId(project.id);
    setActionError(null);
    try {
      const res = await api.installStudioProject(project.id);
      if (!res.ok) {
        setActionError(res.message);
        return;
      }
      onPetInstalled(res.data.petId);
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || busyId) return;
    const targetId = deleteTarget.id;
    setBusyId(targetId);
    setActionError(null);
    try {
      const res = await api.deleteStudioProject(targetId);
      if (!res.ok) {
        setActionError(res.message);
        return;
      }
      setDeleteTarget(null);
      if (selectedProjectId === targetId) {
        setSelectedProjectId(null);
      }
      onProjectRemoved(targetId);
    } finally {
      setBusyId(null);
    }
  };

  if (signedIn && selectedProject) {
    return (
      <div className="cc-page">
        <StudioProjectDetailView
          api={api}
          project={selectedProject}
          balance={balance}
          installed={isProjectInstalled(selectedProject)}
          onBack={() => setSelectedProjectId(null)}
          onProjectUpdated={onProjectUpdated}
          onProjectRemoved={(projectId) => {
            setSelectedProjectId(null);
            onProjectRemoved(projectId);
          }}
          onInstalled={onPetInstalled}
          onOpenInstalledPet={() => onOpenInstalledPet(selectedProject.petId)}
          onOpenBuyCredits={(need, resumeLabel, onResume) =>
            onOpenBuyCredits({ need, resumeLabel, onResume })}
        />
      </div>
    );
  }

  return (
    <div className="cc-page">
      {signedIn ? (
        <PageHeader
          title={t("cc.studio.title")}
          description={t("cc.studio.subtitle")}
          art="studio"
          actions={(
            <>
              <button
                type="button"
                className="cc-icon-button"
                aria-label={t("cc.whatsNew.refresh")}
                title={t("cc.whatsNew.refresh")}
                disabled={loadingProjects}
                onClick={() => void onRefreshProjects()}
              >
                <IconRefresh size={15} className={loadingProjects ? "wn-spin" : undefined} />
              </button>
              <Button
                variant="primary"
                size="compact"
                icon={<IconSparkles size={15} />}
                onClick={() => setCreateOpen(true)}
              >
                {t("cc.studio.createCta")}
              </Button>
            </>
          )}
        />
      ) : (
        <PageHeader
          title={t("cc.studio.title")}
          description={t("cc.studio.subtitle")}
        />
      )}

      {lastBillingEvent && (
        <PageNotice
          tone={
            lastBillingEvent.status === "error"
              ? "error"
              : lastBillingEvent.status === "cancelled"
                ? "warning"
                : "success"
          }
          onDismiss={onDismissBillingEvent}
        >
          <span>
            {lastBillingEvent.status === "paid" && (
              <>
                <strong>
                  {t("cc.credits.buy.added", { count: lastBillingEvent.purchased ?? 0 })}
                </strong>{" "}
                {t("cc.credits.buy.newBalance", { balance })}
              </>
            )}
            {lastBillingEvent.status === "pending" && t("cc.credits.buy.pending")}
            {lastBillingEvent.status === "cancelled" && t("cc.credits.buy.cancelled")}
            {lastBillingEvent.status === "error" && (lastBillingEvent.message ?? t("cc.credits.buy.unavailable"))}
          </span>
        </PageNotice>
      )}

      {signedIn && creditsError && (
        <PageNotice tone="error">
          <span>{creditsError}</span>
          {onRetryCredits && (
            <>
              <span className="cc-spacer" />
              <Button
                variant="secondary"
                size="compact"
                icon={<IconRefresh size={14} />}
                onClick={onRetryCredits}
              >
                {t("cc.credits.buy.refresh")}
              </Button>
            </>
          )}
        </PageNotice>
      )}

      {actionError && (
        <PageNotice tone="error" onDismiss={() => setActionError(null)}>
          <span>{actionError}</span>
        </PageNotice>
      )}

      {projectsError && (
        <PageNotice tone="error">
          <span>{projectsError}</span>
          <span className="cc-spacer" />
          <Button
            variant="secondary"
            size="compact"
            icon={<IconRefresh size={14} />}
            disabled={loadingProjects}
            onClick={() => void onRefreshProjects()}
          >
            {t("common.retry")}
          </Button>
        </PageNotice>
      )}

      {!signedIn ? (
        <>
          <section className="cc-studio-showcase">
            <div className="cc-studio-showcase-copy">
              <span className="cc-studio-eyebrow">{t("cc.studio.signedOut.eyebrow")}</span>
              <h3>{t("cc.studio.signedOut.title")}</h3>
              <p>{t("cc.studio.signedOut.body", { look: costs.look, animate: costs.animate, total: fullPetCost })}</p>
              <div className="cc-studio-cost-pills" aria-label={t("cc.studio.signedOut.pricingLabel")}>
                <span className="cc-studio-cost-pill">
                  <img src={studioArtUrl("coin.webp")} alt="" width={14} height={14} className="cc-coin-icon is-sm" draggable={false} />
                  {t("cc.studio.signedOut.pillLook", { look: costs.look })}
                </span>
                <span className="cc-studio-cost-pill">
                  {t("cc.studio.signedOut.pillAnimate", { animate: costs.animate })}
                </span>
                <span className="cc-studio-cost-pill is-total">
                  {t("cc.studio.signedOut.pillTotal", { total: fullPetCost })}
                </span>
              </div>
              <div className="cc-studio-empty-actions">
                <Button variant="primary" icon={<IconLogin size={15} />} onClick={() => onOpenSignIn()}>
                  {t("cc.unlock.signIn")}
                </Button>
                <Button variant="secondary" onClick={onOpenGetPets}>
                  {t("cc.studio.empty.browseFree")}
                </Button>
              </div>
            </div>
            <div className="cc-studio-showcase-art">
              <div className="cc-studio-glow" aria-hidden="true" />
              <img
                src={studioArtUrl("studio-hero.webp")}
                alt=""
                width={560}
                height={178}
                draggable={false}
                fetchPriority="high"
              />
            </div>
          </section>

          <div className="cc-studio-steps-grid">
            <article className="cc-studio-step-card">
              <div className="cc-studio-step-head">
                <span className="cc-studio-step-num">1</span>
                <div className="cc-studio-step-copy">
                  <strong>{t("cc.studio.steps.describe")}</strong>
                  <span className="cc-studio-step-caption">{t("cc.studio.steps.describeCaption")}</span>
                </div>
              </div>
              <div className="cc-studio-step-art">
                <img
                  src={studioArtUrl("step-describe.webp")}
                  alt=""
                  loading="lazy"
                  draggable={false}
                />
              </div>
            </article>

            <article className="cc-studio-step-card">
              <div className="cc-studio-step-head">
                <span className="cc-studio-step-num">2</span>
                <div className="cc-studio-step-copy">
                  <strong>{t("cc.studio.steps.choose")}</strong>
                  <span className="cc-studio-step-caption">{t("cc.studio.steps.chooseCaption")}</span>
                </div>
              </div>
              <div className="cc-studio-step-art">
                <div className="cc-studio-look-trio">
                  <div className="cc-studio-look-tile">
                    <img src={studioArtUrl("look-1.webp")} alt="" loading="lazy" draggable={false} />
                  </div>
                  <div className="cc-studio-look-tile is-picked">
                    <img src={studioArtUrl("look-2.webp")} alt="" loading="lazy" draggable={false} />
                    <span className="cc-studio-look-check" aria-hidden="true">
                      <IconCheck size={11} />
                    </span>
                  </div>
                  <div className="cc-studio-look-tile">
                    <img src={studioArtUrl("look-3.webp")} alt="" loading="lazy" draggable={false} />
                  </div>
                </div>
              </div>
            </article>

            <article className="cc-studio-step-card">
              <div className="cc-studio-step-head">
                <span className="cc-studio-step-num">3</span>
                <div className="cc-studio-step-copy">
                  <strong>{t("cc.studio.steps.install")}</strong>
                  <span className="cc-studio-step-caption">{t("cc.studio.steps.installCaption")}</span>
                </div>
              </div>
              <div className="cc-studio-step-art">
                <img
                  src={studioArtUrl("step-home.webp")}
                  alt=""
                  loading="lazy"
                  draggable={false}
                />
              </div>
            </article>
          </div>
        </>
      ) : loadingProjects && projects.length === 0 ? (
        <div className="cc-studio-grid" aria-busy="true" aria-label={t("cc.credits.buy.loading")}>
          <div className="cc-studio-skeleton-card" />
          <div className="cc-studio-skeleton-card" />
          <div className="cc-studio-skeleton-card" />
        </div>
      ) : projects.length === 0 ? (
        <>
          <section className="cc-studio-empty-stage">
            <div className="cc-studio-empty-art">
              <div className="cc-studio-glow is-warm" aria-hidden="true" />
              <img
                src={studioArtUrl("egg-bed.webp")}
                alt=""
                width={175}
                height={140}
                draggable={false}
                fetchPriority="high"
              />
            </div>
            <h3>{t("cc.studio.empty.title")}</h3>
            <p>
              {t("cc.studio.empty.body", {
                look: costs.look,
                animate: costs.animate,
                total: fullPetCost,
              })}
            </p>
            <div className="cc-studio-empty-actions">
              {balance === 0 ? (
                <Button
                  variant="primary"
                  icon={(
                    <img
                      src={studioArtUrl("coin.webp")}
                      alt=""
                      width={15}
                      height={15}
                      className="cc-coin-icon is-sm"
                      draggable={false}
                    />
                  )}
                  onClick={() => onOpenBuyCredits({ need: fullPetCost })}
                >
                  {t("cc.studio.empty.getCredits")}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<IconSparkles size={15} />}
                  onClick={() => setCreateOpen(true)}
                >
                  {t("cc.studio.createCta")}
                </Button>
              )}
              <Button variant="secondary" onClick={onOpenGetPets}>
                {t("cc.studio.empty.browseFree")}
              </Button>
            </div>
          </section>

          <section className="cc-studio-earn-banner">
            <div className="cc-studio-earn-banner-art">
              <div className="cc-studio-glow is-emerald" aria-hidden="true" />
              <img
                src={studioArtUrl("earn-hero.webp")}
                alt=""
                width={140}
                height={80}
                loading="lazy"
                draggable={false}
              />
            </div>
            <div className="cc-studio-earn-banner-copy">
              <h3>{t("cc.credits.buy.earnFree")}</h3>
              <p>{t("cc.studio.earnBanner.body")}</p>
            </div>
            <Button
              variant="secondary"
              size="compact"
              icon={(
                <img
                  src={studioArtUrl("coin.webp")}
                  alt=""
                  width={15}
                  height={15}
                  className="cc-coin-icon is-sm"
                  draggable={false}
                />
              )}
              onClick={() => void api.openStudioProjectWeb("earn")}
            >
              {t("cc.credits.buy.earnFree")}
            </Button>
          </section>
        </>
      ) : (
        <>
          <div className="cc-studio-toolbar">
            <h3>{t("cc.studio.myCreations")}</h3>
            <span className="cc-spacer" />
            <button
              type="button"
              className="cc-link-button"
              onClick={() => void api.openStudioProjectWeb()}
            >
              {t("cc.studio.openWeb")}
              <IconExternalLink size={14} aria-hidden="true" />
            </button>
          </div>
          <div className="cc-studio-grid">
            {projects.map((project) => {
              const firstDonePreview = project.candidates.find((c) => c.status === "done" && c.previewUrl)?.previewUrl;
              const isActiveJob = isStudioProjectActive(project.status);
              const installed = project.status === "ready" && isProjectInstalled(project);
              const installing = busyId === project.id;
              return (
                <article
                  key={project.id}
                  className="cc-studio-card"
                  onPointerEnter={() => setHoveredProjectId(project.id)}
                  onPointerLeave={() => setHoveredProjectId((current) => (current === project.id ? null : current))}
                >
                  <button
                    type="button"
                    className="cc-studio-card-preview"
                    aria-label={t("pets.aria.view", { name: project.name })}
                    onClick={() => setSelectedProjectId(project.id)}
                  >
                    {project.status === "ready" && project.atlasUrl ? (
                      <SpriteFrame
                        src={project.atlasUrl}
                        label={project.name}
                        size="thumb"
                        playing={hoveredProjectId === project.id}
                      />
                    ) : firstDonePreview ? (
                      <img src={firstDonePreview} alt={project.name} />
                    ) : (
                      <img
                        src={studioArtUrl(isActiveJob ? "egg-hatching.webp" : "egg-bed.webp")}
                        alt=""
                        className={`cc-studio-egg-art ${isActiveJob ? "is-hatching" : ""}`}
                        draggable={false}
                      />
                    )}
                  </button>
                  <div className="cc-studio-card-body">
                    <div className="cc-studio-card-title">
                      <strong>{project.name}</strong>
                      <span className={`cc-studio-status-badge is-${installed ? "ready" : project.status}`}>
                        {installed ? t("cc.feed.installed") : t(studioStatusLabelKeys[project.status])}
                      </span>
                    </div>
                    <div className="cc-studio-card-actions">
                      {project.status === "ready" ? (
                        installed ? (
                          <Button
                            variant="secondary"
                            size="compact"
                            icon={<IconPaw size={14} />}
                            onClick={() => onOpenInstalledPet(project.petId)}
                          >
                            {t("cc.getPets.motion.openMyPets")}
                          </Button>
                        ) : (
                          <Button
                            variant="primary"
                            size="compact"
                            icon={<IconDownload size={14} />}
                            disabled={busyId !== null}
                            onClick={() => void handleInstallCard(project)}
                          >
                            {installing ? t("cc.studio.detail.installing") : t("cc.studio.install")}
                          </Button>
                        )
                      ) : (
                        <Button
                          variant="secondary"
                          size="compact"
                          onClick={() => setSelectedProjectId(project.id)}
                        >
                          {t("cc.studio.continue")}
                        </Button>
                      )}
                      <button
                        type="button"
                        className="cc-icon-button"
                        aria-label={t("cc.studio.openWebProject")}
                        title={t("cc.studio.openWebProject")}
                        onClick={() => void api.openStudioProjectWeb(project.id)}
                      >
                        <IconExternalLink size={14} />
                      </button>
                      <button
                        type="button"
                        className="cc-icon-button"
                        aria-label={t("cc.studio.delete")}
                        title={t("cc.studio.delete")}
                        disabled={busyId !== null}
                        onClick={() => setDeleteTarget(project)}
                      >
                        <IconTrash size={14} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      <QuickCreatePetDialog
        isOpen={createOpen}
        api={api}
        balance={balance}
        costs={costs}
        onClose={() => setCreateOpen(false)}
        onCreated={(created) => {
          setCreateOpen(false);
          onProjectUpdated(created);
          setSelectedProjectId(created.id);
        }}
        onOpenBuyCredits={(need) => onOpenBuyCredits({ need })}
      />

      <ConfirmDialog
        isOpen={deleteTarget !== null}
        title={t("cc.studio.deleteConfirm.title")}
        message={t("cc.studio.deleteConfirm.body", { name: deleteTarget?.name ?? "" })}
        confirmLabel={t("cc.studio.delete")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        busy={deleteTarget !== null && busyId === deleteTarget.id}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
