import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { IconSparkles } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import {
  outfitVersion,
  type StudioKindCosts,
  type StudioBillingLinkEvent,
  type StudioProjectSummary,
  type StudioProjectOutfit,
} from "../../../studio/studio-billing-contract.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { PetCardSkeletons } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import { LoadFailed, PageHeader } from "../shell/page-kit.js";
import { useErrorToast, useNewsToast } from "../shell/toasts.js";
import { CreatePetCard } from "./CreatePetCard.js";
import { CreatePetDialog } from "./CreatePetDialog.js";
import { FinishedPetCard, UnfinishedPetCard } from "./StudioPetCards.js";
import { StudioProjectDetailView } from "./StudioProjectDetailView.js";
import { ShareStudioPetDialog } from "./ShareStudioPetDialog.js";
import { studioArtUrl } from "./studio-art.js";
import { StudioWelcome } from "./StudioWelcome.js";
import { isDesktopPetOutdated, isOnDesktop, type InstalledStudioVersion } from "./studio-project-state.js";
import { StudioOutfitView } from "./StudioOutfitView.js";
import type { OpenBuyCreditsOptions } from "./use-studio-credits.js";

import "./studio.css";
import "./animation-workspace.css";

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
  kindCosts,
  creditsError,
  lastBillingEvent,
  projects,
  projectsSettled,
  projectsError,
  openProjectId,
  installedPetIds,
  installedStudioVersions,
  deepLink,
  onClearDeepLink,
  onOpenProject,
  onRefreshProjects,
  onRetryCredits,
  onDismissBillingEvent,
  onProjectUpdated,
  onProjectRemoved,
  onOpenBuyCredits,
  onOpenCredits,
  onOpenGetPets,
  onOpenCreators,
  onPostToFeed,
  onGetHelp,
  onOpenInstalledPet,
  onNewOutfit,
  onOpenSignIn,
  onPetInstalled,
}: {
  readonly api: ControlCenterApi;
  readonly signedIn: boolean;
  readonly sessionLoaded: boolean;
  /** Null while unknown; Studio then decides whether a paid action can go ahead. */
  readonly balance: number | null;
  readonly kindCosts: StudioKindCosts;
  readonly creditsError: string | null;
  readonly lastBillingEvent: StudioBillingLinkEvent | null;
  readonly projects: readonly StudioProjectSummary[];
  readonly projectsSettled: boolean;
  readonly projectsError: string | null;
  readonly openProjectId: string | null;
  readonly installedPetIds: ReadonlySet<string>;
  /** By project id, for the installed pets whose version is known. */
  readonly installedStudioVersions: ReadonlyMap<string, InstalledStudioVersion>;
  readonly deepLink: StudioDeepLink | null;
  readonly onClearDeepLink: () => void;
  readonly onOpenProject: (projectId: string | null) => void;
  readonly onRefreshProjects: () => Promise<void>;
  readonly onRetryCredits: () => void;
  readonly onDismissBillingEvent: () => void;
  readonly onProjectUpdated: (project: StudioProjectSummary) => void;
  readonly onProjectRemoved: (projectId: string) => void;
  readonly onOpenBuyCredits: (options: OpenBuyCreditsOptions) => void;
  readonly onOpenCredits: () => void;
  readonly onOpenGetPets: () => void;
  readonly onOpenCreators: () => void;
  /** Opens a new post in the Community with this shared pet in it. */
  readonly onPostToFeed: (project: StudioProjectSummary) => void;
  readonly onGetHelp: (project: StudioProjectSummary) => void;
  readonly onOpenInstalledPet: (petId: string, tab?: "outfits") => void;
  readonly onNewOutfit: (project: StudioProjectSummary) => void;
  readonly onOpenSignIn: (reopenCreate?: boolean) => void;
  readonly onPetInstalled: (petId: string) => void;
}) {
  const { t } = useI18n();
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StudioProjectSummary | null>(null);
  const [shareTargetId, setShareTargetId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // Going back from an outfit returns to the pet's outfits, not to its animations.
  const [outfitsOpenFor, setOutfitsOpenFor] = useState<string | null>(null);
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
  const dressedPet = signedIn ? projects.find((project) => findOutfit(project, openProjectId)) ?? null : null;
  const openOutfit = dressedPet ? findOutfit(dressedPet, openProjectId) : null;
  const isDetailOpen = openProject !== null || openOutfit !== null;
  const isOpenProjectMissing = openProjectId !== null && !isDetailOpen && !isWaiting && !projectsError;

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
  }, [isDetailOpen, openProjectId]);

  const openFromList = (projectId: string) => {
    const scrollTop = pageRef.current?.closest(".cc-main")?.scrollTop ?? 0;
    listPositionRef.current = { projectId, scrollTop };
    setActionError(null);
    setOutfitsOpenFor(null);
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

  const balanceError = signedIn && !projectsError ? creditsError : null;
  useErrorToast(balanceError, { action: { label: t("cc.credits.buy.refresh"), onClick: onRetryCredits } });
  useErrorToast(projects.length > 0 ? projectsError : null, {
    action: { label: t("common.retry"), onClick: () => void onRefreshProjects() },
  });
  useErrorToast(actionError, { onDismiss: () => setActionError(null) });
  useBillingToast(lastBillingEvent, balance, onDismissBillingEvent);

  const shareTarget = projects.find((project) => project.id === shareTargetId);
  const shareDialog = shareTarget && (
    <ShareStudioPetDialog
      key={shareTarget.id}
      api={api}
      project={shareTarget}
      balance={balance}
      onClose={() => setShareTargetId(null)}
      onProjectUpdated={onProjectUpdated}
      onOpenBuyCredits={onOpenBuyCredits}
      onPostToFeed={() => {
        setShareTargetId(null);
        onPostToFeed(shareTarget);
      }}
      onGetHelp={() => {
        setShareTargetId(null);
        onGetHelp(shareTarget);
      }}
    />
  );

  if (dressedPet && openOutfit) {
    const installed = installedStudioVersions.get(dressedPet.id);
    return (
      <div ref={pageRef} className="cc-page cc-studio">
        <StudioOutfitView
          key={openOutfit.projectId}
          api={api}
          pet={dressedPet}
          outfit={openOutfit}
          balance={balance}
          onDesktop={installed?.outfitVersions.includes(outfitVersion(openOutfit)) ?? false}
          installing={installingId === dressedPet.id}
          onBack={() => {
            setOutfitsOpenFor(dressedPet.id);
            onOpenProject(dressedPet.id);
          }}
          onInstall={() => void install(dressedPet)}
          onOpenOutfits={() => onOpenInstalledPet(dressedPet.petId, "outfits")}
          onPetUpdated={onProjectUpdated}
          onRefreshPet={() => void onRefreshProjects()}
          onOpenBuyCredits={onOpenBuyCredits}
        />
      </div>
    );
  }

  if (openProject) {
    return (
      <div ref={pageRef} className="cc-page cc-studio">
        <StudioProjectDetailView
          key={openProject.id}
          api={api}
          project={openProject}
          balance={balance}
          installed={isOnDesktop(openProject, installedPetIds)}
          replacesOfficial={!isOnDesktop(openProject, installedPetIds) && installedPetIds.has(openProject.petId)}
          outdated={isDesktopPetOutdated(openProject, installedStudioVersions.get(openProject.id))}
          versionUnknown={!installedStudioVersions.has(openProject.id)}
          deleting={deletingId === openProject.id}
          opensOutfits={outfitsOpenFor === openProject.id}
          onBack={() => onOpenProject(null)}
          onDelete={() => void deleteProject(openProject.id)}
          onProjectUpdated={onProjectUpdated}
          onInstalled={onPetInstalled}
          onOpenInstalledPet={() => onOpenInstalledPet(openProject.petId)}
          onOpenBuyCredits={onOpenBuyCredits}
          onOpenOutfit={onOpenProject}
          onNewOutfit={() => onNewOutfit(openProject)}
          onShare={() => setShareTargetId(openProject.id)}
          onGetHelp={() => onGetHelp(openProject)}
        />
        {shareDialog}
      </div>
    );
  }

  const finished = projects.filter((project) => project.status === "ready");
  const unfinished = projects.filter((project) => project.status !== "ready");
  const showsWelcome = !isWaiting && !projectsError && projects.length === 0;
  const createCard = (
    <li>
      <CreatePetCard onCreate={() => setCreateOpen(true)} onRemix={onOpenGetPets} />
    </li>
  );

  return (
    <div ref={pageRef} className="cc-page cc-studio">
      {!showsWelcome && (
        <PageHeader
          title={t("cc.studio.title")}
          description={t(kindCosts.motion || kindCosts.pixel ? "cc.studio.subtitle" : "cc.studio.subtitleSoon")}
          art="studio"
          actions={signedIn && (
            <>
              <Button icon={<IconSparkles size={16} />} onClick={() => setCreateOpen(true)}>
                {t("cc.studio.createCta")}
              </Button>
              {balance !== null && (
                <Button
                  variant="secondary"
                  icon={<img src={studioArtUrl("coin.webp")} alt="" width={16} height={16} draggable={false} />}
                  onClick={onOpenCredits}
                >
                  {t("cc.credits.pill", { count: balance })}
                </Button>
              )}
            </>
          )}
        />
      )}
      {projectsError && projects.length === 0 && (
        <LoadFailed message={projectsError} onRetry={() => void onRefreshProjects()} />
      )}
      {isWaiting && <PetCardSkeletons count={5} className="cc-gallery-grid" label={t("cc.credits.buy.loading")} />}
      {showsWelcome && (
        <StudioWelcome
          signedIn={signedIn}
          kindCosts={kindCosts}
          onCreate={() => setCreateOpen(true)}
          onSignIn={() => onOpenSignIn(true)}
          onBrowsePets={onOpenGetPets}
          onOpenCreators={onOpenCreators}
        />
      )}

      {unfinished.length > 0 && (
        <section className="cc-studio-section">
          <h2>{t("cc.studio.inTheWorks")}</h2>
          <ul className="cc-gallery-grid">
            {unfinished.map((project) => (
              <UnfinishedPetCard
                key={project.id}
                project={project}
                busy={installingId !== null || deletingId !== null}
                onOpen={() => openFromList(project.id)}
                onDelete={() => setDeleteTarget(project)}
              />
            ))}
            {finished.length === 0 && createCard}
          </ul>
        </section>
      )}

      {finished.length > 0 && (
        <section className="cc-studio-section">
          <h2>{t("cc.studio.myCreations")}</h2>
          <ul className="cc-gallery-grid">
            {finished.map((project) => (
              <FinishedPetCard
                key={project.id}
                project={project}
                installed={isOnDesktop(project, installedPetIds)}
                outdated={isDesktopPetOutdated(project, installedStudioVersions.get(project.id))}
                installing={installingId === project.id}
                busy={installingId !== null || deletingId !== null}
                onOpen={() => openFromList(project.id)}
                onInstall={() => void install(project)}
                onShare={() => setShareTargetId(project.id)}
                onDelete={() => setDeleteTarget(project)}
              />
            ))}
            {createCard}
          </ul>
        </section>
      )}

      {shareDialog}

      <CreatePetDialog
        isOpen={createOpen}
        api={api}
        balance={balance}
        kindCosts={kindCosts}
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

function findOutfit(pet: StudioProjectSummary, outfitProjectId: string | null): StudioProjectOutfit | null {
  return pet.outfits.find((outfit) => outfit.projectId === outfitProjectId) ?? null;
}

/** What happened to a checkout the user finished in their browser. */
function useBillingToast(event: StudioBillingLinkEvent | null, balance: number | null, onDismiss: () => void): void {
  const { t } = useI18n();
  let news: string | null = null;
  let failure: string | null = null;
  switch (event?.status) {
    case "paid": {
      const added = t("cc.credits.buy.added", { count: event.purchased ?? 0 });
      news = balance === null ? added : `${added} ${t("cc.credits.buy.newBalance", { balance })}`;
      break;
    }
    case "pending":
      news = t("cc.credits.buy.pending");
      break;
    case "error":
      failure = event.message ?? t("cc.credits.buy.unavailable");
      break;
  }
  useNewsToast(news, { onDismiss });
  useErrorToast(failure, { onDismiss });
}
