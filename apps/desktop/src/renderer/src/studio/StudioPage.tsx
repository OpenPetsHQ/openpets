import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { IconRefresh, IconSparkles } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type {
  StudioActionCosts,
  StudioBillingLinkEvent,
  StudioProjectSummary,
} from "../../../studio/studio-billing-contract.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { TileSkeletons } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import { PageHeader, PageNotice } from "../shell/page-kit.js";
import { CreatePetDialog } from "./CreatePetDialog.js";
import { FinishedPetCard, UnfinishedPetRow } from "./StudioPetCards.js";
import { StudioProjectDetailView } from "./StudioProjectDetailView.js";
import { StudioWelcome } from "./StudioWelcome.js";
import type { OpenBuyCreditsOptions } from "./use-studio-credits.js";

import "./studio.css";

export interface StudioDeepLink {
  readonly projectId?: string;
  readonly create?: boolean;
  readonly seq: number;
}

export function StudioPage({
  api,
  signedIn,
  sessionLoaded,
  balance,
  costs,
  creditsError,
  lastBillingEvent,
  projects,
  projectsSettled,
  projectsError,
  openProjectId,
  installedPetIds,
  deepLink,
  onClearDeepLink,
  onOpenProject,
  onRefreshProjects,
  onRetryCredits,
  onDismissBillingEvent,
  onProjectUpdated,
  onProjectRemoved,
  onOpenBuyCredits,
  onOpenGetPets,
  onOpenCreators,
  onOpenInstalledPet,
  onOpenSignIn,
  onPetInstalled,
}: {
  readonly api: ControlCenterApi;
  readonly signedIn: boolean;
  readonly sessionLoaded: boolean;
  /** Null while unknown; Studio then decides whether a paid action can go ahead. */
  readonly balance: number | null;
  readonly costs: StudioActionCosts;
  readonly creditsError: string | null;
  readonly lastBillingEvent: StudioBillingLinkEvent | null;
  readonly projects: readonly StudioProjectSummary[];
  readonly projectsSettled: boolean;
  readonly projectsError: string | null;
  readonly openProjectId: string | null;
  readonly installedPetIds: ReadonlySet<string>;
  readonly deepLink: StudioDeepLink | null;
  readonly onClearDeepLink: () => void;
  readonly onOpenProject: (projectId: string | null) => void;
  readonly onRefreshProjects: () => Promise<void>;
  readonly onRetryCredits: () => void;
  readonly onDismissBillingEvent: () => void;
  readonly onProjectUpdated: (project: StudioProjectSummary) => void;
  readonly onProjectRemoved: (projectId: string) => void;
  readonly onOpenBuyCredits: (options?: OpenBuyCreditsOptions) => void;
  readonly onOpenGetPets: () => void;
  readonly onOpenCreators: () => void;
  readonly onOpenInstalledPet: (petId: string) => void;
  readonly onOpenSignIn: (reopenCreate?: boolean) => void;
  readonly onPetInstalled: (petId: string) => void;
}) {
  const { t } = useI18n();
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StudioProjectSummary | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const listPositionRef = useRef<{ readonly projectId: string; readonly scrollTop: number } | null>(null);

  useEffect(() => {
    if (!deepLink || !sessionLoaded) return;
    onClearDeepLink();
    if (!signedIn) {
      onOpenSignIn(deepLink.create);
      return;
    }
    onOpenProject(deepLink.projectId ?? null);
    if (deepLink.create) {
      setCreateOpen(true);
    }
  }, [deepLink, signedIn, sessionLoaded, onClearDeepLink, onOpenProject, onOpenSignIn]);

  // Until both answers are in, neither the sign-in page nor "nothing here yet" would be true.
  const isWaiting = !sessionLoaded || (signedIn && !projectsSettled);
  const openProject = signedIn ? projects.find((project) => project.id === openProjectId) ?? null : null;
  const isOpenProjectMissing = openProjectId !== null && openProject === null && !isWaiting && !projectsError;
  const isDetailOpen = openProject !== null;

  useEffect(() => {
    if (!isOpenProjectMissing) return;
    onOpenProject(null);
    setActionError(t("cc.studio.detail.missing"));
  }, [isOpenProjectMissing, onOpenProject, t]);

  // A pet opens at its top; going back returns to the same place in the list.
  useLayoutEffect(() => {
    const scroller = pageRef.current?.closest(".cc-main");
    if (!scroller) return;
    if (isDetailOpen) {
      scroller.scrollTop = 0;
      return;
    }
    const position = listPositionRef.current;
    listPositionRef.current = null;
    if (!position) return;
    scroller.scrollTop = position.scrollTop;
    pageRef.current
      ?.querySelector<HTMLElement>(`[data-project-id="${CSS.escape(position.projectId)}"]`)
      ?.focus({ preventScroll: true });
  }, [isDetailOpen]);

  const openFromList = (projectId: string) => {
    const scrollTop = pageRef.current?.closest(".cc-main")?.scrollTop ?? 0;
    listPositionRef.current = { projectId, scrollTop };
    setActionError(null);
    onOpenProject(projectId);
  };

  const install = async (project: StudioProjectSummary) => {
    if (installingId) return;
    setInstallingId(project.id);
    setActionError(null);
    try {
      const result = await api.installStudioProject(project.id);
      if (result.ok) {
        onPetInstalled(result.data.petId);
      } else {
        setActionError(result.message);
      }
    } catch (err) {
      setActionError(String((err as Error)?.message ?? err));
    } finally {
      setInstallingId(null);
    }
  };

  const deleteProject = async (projectId: string) => {
    if (deletingId) return;
    setDeleteTarget(null);
    setDeletingId(projectId);
    setActionError(null);
    try {
      const result = await api.deleteStudioProject(projectId);
      if (!result.ok) {
        setActionError(result.message);
        return;
      }
      if (openProjectId === projectId) {
        onOpenProject(null);
      }
      onProjectRemoved(projectId);
    } catch (err) {
      setActionError(String((err as Error)?.message ?? err));
    } finally {
      setDeletingId(null);
    }
  };

  const notices = (
    <>
      <BillingNotice event={lastBillingEvent} balance={balance} onDismiss={onDismissBillingEvent} />
      {signedIn && creditsError && (
        <RetryNotice message={creditsError} label={t("cc.credits.buy.refresh")} onRetry={onRetryCredits} />
      )}
      {projectsError && (
        <RetryNotice
          message={projectsError}
          label={t("common.retry")}
          onRetry={() => void onRefreshProjects()}
        />
      )}
      {actionError && (
        <PageNotice tone="error" onDismiss={() => setActionError(null)}>{actionError}</PageNotice>
      )}
    </>
  );

  if (openProject) {
    return (
      <div ref={pageRef} className="cc-page cc-studio">
        {notices}
        <StudioProjectDetailView
          key={openProject.id}
          api={api}
          project={openProject}
          balance={balance}
          installed={installedPetIds.has(openProject.petId)}
          deleting={deletingId === openProject.id}
          onBack={() => onOpenProject(null)}
          onDelete={() => void deleteProject(openProject.id)}
          onProjectUpdated={onProjectUpdated}
          onInstalled={onPetInstalled}
          onOpenInstalledPet={() => onOpenInstalledPet(openProject.petId)}
          onOpenBuyCredits={onOpenBuyCredits}
        />
      </div>
    );
  }

  const finished = projects.filter((project) => project.status === "ready");
  const unfinished = projects.filter((project) => project.status !== "ready");
  const showsWelcome = !isWaiting && !projectsError && projects.length === 0;

  return (
    <div ref={pageRef} className="cc-page cc-studio">
      {!showsWelcome && (
        <PageHeader
          title={t("cc.studio.title")}
          description={t("cc.studio.subtitle")}
          art="studio"
          actions={signedIn && (
            <Button icon={<IconSparkles size={16} />} onClick={() => setCreateOpen(true)}>
              {t("cc.studio.createCta")}
            </Button>
          )}
        />
      )}
      {notices}

      {isWaiting && <TileSkeletons count={4} className="cc-studio-grid" label={t("cc.credits.buy.loading")} />}
      {showsWelcome && (
        <StudioWelcome
          signedIn={signedIn}
          costs={costs}
          onCreate={() => setCreateOpen(true)}
          onSignIn={() => onOpenSignIn(true)}
          onBrowsePets={onOpenGetPets}
          onOpenCreators={onOpenCreators}
        />
      )}

      {unfinished.length > 0 && (
        <section className="cc-studio-section">
          <h2>{t("cc.studio.inTheWorks")}</h2>
          <ul className="cc-studio-rows">
            {unfinished.map((project) => (
              <UnfinishedPetRow key={project.id} project={project} onOpen={() => openFromList(project.id)} />
            ))}
          </ul>
        </section>
      )}

      {finished.length > 0 && (
        <section className="cc-studio-section">
          <h2>{t("cc.studio.myCreations")}</h2>
          <ul className="cc-studio-grid">
            {finished.map((project) => (
              <FinishedPetCard
                key={project.id}
                project={project}
                installed={installedPetIds.has(project.petId)}
                installing={installingId === project.id}
                busy={installingId !== null || deletingId !== null}
                onOpen={() => openFromList(project.id)}
                onInstall={() => void install(project)}
                onOpenInstalledPet={() => onOpenInstalledPet(project.petId)}
                onDelete={() => setDeleteTarget(project)}
              />
            ))}
          </ul>
        </section>
      )}

      <CreatePetDialog
        isOpen={createOpen}
        api={api}
        balance={balance}
        costs={costs}
        projects={projects}
        onClose={() => setCreateOpen(false)}
        onCreated={(created) => {
          setCreateOpen(false);
          onProjectUpdated(created);
          onOpenProject(created.id);
        }}
        onOpenBuyCredits={onOpenBuyCredits}
      />

      <ConfirmDialog
        isOpen={deleteTarget !== null}
        title={t("cc.studio.deleteConfirm.title")}
        message={t("cc.studio.deleteConfirm.body", { name: deleteTarget?.name ?? "" })}
        confirmLabel={t("cc.studio.delete")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) void deleteProject(deleteTarget.id);
        }}
      />
    </div>
  );
}

function RetryNotice({ message, label, onRetry }: {
  readonly message: string;
  readonly label: string;
  readonly onRetry: () => void;
}) {
  return (
    <PageNotice tone="error">
      <span className="cc-studio-notice">
        <span>{message}</span>
        <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} onClick={onRetry}>
          {label}
        </Button>
      </span>
    </PageNotice>
  );
}

const billingNoticeTones = {
  paid: "success",
  pending: "success",
  cancelled: "warning",
  error: "error",
} as const;

/** What happened to a checkout the user finished in their browser. */
function BillingNotice({ event, balance, onDismiss }: {
  readonly event: StudioBillingLinkEvent | null;
  readonly balance: number | null;
  readonly onDismiss: () => void;
}) {
  const { t } = useI18n();
  if (!event) return null;

  let message: string;
  switch (event.status) {
    case "paid": {
      const added = t("cc.credits.buy.added", { count: event.purchased ?? 0 });
      message = balance === null ? added : `${added} ${t("cc.credits.buy.newBalance", { balance })}`;
      break;
    }
    case "pending":
      message = t("cc.credits.buy.pending");
      break;
    case "cancelled":
      message = t("cc.credits.buy.cancelled");
      break;
    case "error":
      message = event.message ?? t("cc.credits.buy.unavailable");
      break;
  }
  return <PageNotice tone={billingNoticeTones[event.status]} onDismiss={onDismiss}>{message}</PageNotice>;
}
