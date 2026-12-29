import React, { Suspense, lazy, useMemo } from "react";
import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  ResolvedAnnouncement,
} from "../../../updates/announcements-contract.js";
import { PawTrail } from "../components/ui/Loading.js";
import type { GlobalStudioSession } from "../hooks/useGlobalStudioSession.js";
import type { RemotePairingResult } from "../integrations/connections-types.js";
import type { useMotionUnlocks } from "../pets/useMotionUnlocks.js";
import type { usePetsCatalogStore } from "../pets/usePetsCatalogStore.js";
import { useAppSettings } from "../settings/AppSettingsContext.js";
import type { OpenBuyCreditsOptions, useStudioCredits } from "../studio/use-studio-credits.js";
import type { useStudioProjects } from "../studio/use-studio-projects.js";
import type { useControlCenterRouter } from "./useControlCenterRouter.js";
import type { usePromoDialogs } from "./usePromoDialogs.js";

const PetDetailPage = lazy(() => import("../pets/PetDetailPage.js").then((m) => ({ default: m.PetDetailPage })));
const CompanionsPage = lazy(() => import("../pets/CompanionsPage.js").then((m) => ({ default: m.CompanionsPage })));
const GetPetsPage = lazy(() => import("../pets/GetPetsPage.js").then((m) => ({ default: m.GetPetsPage })));
const AssistantPage = lazy(() => import("../assistant/AssistantPage.js").then((m) => ({ default: m.AssistantPage })));
const SettingsPage = lazy(() => import("../settings/SettingsPage.js").then((m) => ({ default: m.SettingsPage })));
const PluginsPage = lazy(() => import("../plugins/PluginsPage.js").then((m) => ({ default: m.PluginsPage })));
const FeedbackPage = lazy(() => import("../feedback/FeedbackPage.js").then((m) => ({ default: m.FeedbackPage })));
const FeedPage = lazy(() => import("../feed/FeedPage.js").then((m) => ({ default: m.FeedPage })));
const StudioPage = lazy(() => import("../studio/StudioPage.js").then((m) => ({ default: m.StudioPage })));
const AgentsPage = lazy(() => import("../integrations/index.js").then((m) => ({ default: m.AgentsPage })));
const TeamsView = lazy(() => import("../teams/TeamsView.js").then((m) => ({ default: m.TeamsView })));

/**
 * Route-level lazy page dispatcher for the Control Center shell.
 */
export function ControlCenterRoutes(options: {
  readonly api: ControlCenterApi;
  readonly t: (key: string, vars?: Record<string, string | number>) => string;
  readonly router: ReturnType<typeof useControlCenterRouter>;
  readonly globalSession: GlobalStudioSession;
  readonly promo: ReturnType<typeof usePromoDialogs>;
  readonly unlocks: ReturnType<typeof useMotionUnlocks>;
  readonly pets: ReturnType<typeof usePetsCatalogStore>;
  readonly credits: ReturnType<typeof useStudioCredits>;
  readonly studioProjects: ReturnType<typeof useStudioProjects>;
  readonly onOpenBuyCredits: (options?: OpenBuyCreditsOptions) => void;
  readonly openDeepLinkedPet: (route: "pets" | "get-pets", petId: string) => void;
  readonly onAnnouncementAction: (
    announcement: ResolvedAnnouncement,
    action: AnnouncementAction,
    slot: AnnouncementActionSlot,
  ) => Promise<void>;
  readonly onTokenHandoff: (result: RemotePairingResult, endpoint: string | null) => void;
  readonly onCommunityAttentionChange?: (attention: {
    readonly unreadNotifications: number;
    readonly hasUnseenEvent: boolean;
  }) => void;
}) {
  const {
    api,
    t,
    router,
    globalSession,
    promo,
    unlocks,
    pets,
    credits,
    studioProjects,
    onOpenBuyCredits,
    openDeepLinkedPet,
    onAnnouncementAction,
    onTokenHandoff,
    onCommunityAttentionChange,
  } = options;
  const { settings } = useAppSettings();
  const motionPlaybackApi = useMemo(
    () => ({
      speed: settings?.preferences.motionPlaybackSpeed ?? 1,
      getPetAnimations: api.getPetAnimations,
      getPetAnimationClip: api.getPetAnimationClip,
    }),
    [settings?.preferences.motionPlaybackSpeed, api.getPetAnimations, api.getPetAnimationClip],
  );

  function renderPetsPage(): React.ReactNode {
    if (pets.selected) {
      const selected = pets.selected;
      return (
        <PetDetailPage
          key={selected.id}
          pet={selected}
          companion={pets.selectedCompanion}
          isPrimary={selected.id === pets.defaultId}
          busy={!!pets.busy}
          api={pets.petDetailApi}
          wardrobeApi={pets.wardrobeApiFor(selected)}
          backLabel={
            router.petDetailReturnTarget?.backLabel
            ?? (router.currentRoute === "get-pets" ? t("cc.nav.getPets") : t("cc.nav.companions"))
          }
          onBack={router.closePetDetail}
          onInstall={() => void pets.handleInstallGalleryPet(selected.id)}
          onRemove={() => void pets.act(t("pets.busy.removing"), async () => {
            await api.removePet(selected.id);
            router.closePetDetail();
          })}
          onMakePrimary={() => void pets.handleMakePrimary(selected)}
          onToggleVisible={() => void pets.handleDesktopVisibility(selected)}
          onRename={(displayName) => void pets.handleRename(selected, displayName)}
          onRoaming={(enabled) => void pets.handleRoaming(selected, enabled)}
          customScenes={pets.customScenes}
          onChooseScene={(sceneId) => void pets.handleChooseScene(selected.id, sceneId)}
          onBubbleLook={(look) => void pets.handleBubbleLook(selected, look)}
          onOpenAssistantProviders={router.openAssistantProviders}
          onOpenCreator={(creatorId) => {
            if (selected.communityId) {
              router.openFeedDeepLink({ creatorUsername: creatorId });
              return;
            }
            void api.openCreatorPage(creatorId).catch((err) => pets.setError(String((err as Error)?.message ?? err)));
          }}
          onToggleFavorite={(favorited) => void pets.handleToggleFavorite(selected.id, favorited)}
          onRatePet={(paws, tags) => void pets.handleRatePet(selected.id, paws, tags)}
          installProgress={pets.installProgress}
          claimingTargetKey={unlocks.claimingTargetKey}
          unlockHandlers={unlocks.motionUnlockHandlers}
        />
      );
    }

    if (router.currentRoute === "pets") {
      return (
        <CompanionsPage
          pets={pets.myPets}
          status={pets.state && pets.companions ? "ready" : pets.error ? "failed" : "loading"}
          onRetry={pets.reloadPetsData}
          primaryCompanionId={pets.companions?.primaryCompanionId ?? null}
          busy={!!pets.busy}
          motionPlaybackApi={motionPlaybackApi}
          onOpen={(petId) => {
            router.pendingDeepLinkPetIdRef.current = null;
            router.setSelectedId(petId);
          }}
          onToggleVisible={(petId) => {
            const entry = pets.allPets.find((pet) => pet.id === petId);
            if (entry) void pets.handleDesktopVisibility(entry);
          }}
          onToggleFavorite={(petId, favorited) => void pets.handleToggleFavorite(petId, favorited)}
          customScenes={pets.customScenes}
          onChooseScene={(petId, sceneId) => void pets.handleChooseScene(petId, sceneId)}
          onRemove={(petId) => void pets.act(t("pets.busy.removing"), () => api.removePet(petId))}
          onGetPets={() => router.navigateToRoute("get-pets")}
          onOpenStudio={pets.openStudio}
          onImportFile={() => void pets.act(t("pets.busy.importing"), () => api.installLocalPet())}
        />
      );
    }

    const catalogTotal = pets.catalog?.total ?? null;
    const featuredTotal = pets.catalog?.featuredCount ?? null;
    return (
      <GetPetsPage
        motionPets={pets.galleryPets.motion}
        classicPets={pets.galleryPets.classic}
        loading={!pets.state || !pets.catalog || !pets.galleryReady}
        catalogError={pets.catalog?.error ?? null}
        communityFailed={pets.communityFailed}
        hydratingRemotePages={pets.hydratingRemotePages}
        remotePagesCapped={pets.remotePagesCapped}
        counts={{
          total: catalogTotal === null ? null : catalogTotal + pets.galleryPets.communityCount,
          motion: pets.galleryPets.totalMotionCount,
          favorites: pets.galleryPets.favoritesCount,
          motionFavorites: pets.galleryPets.motionFavoritesCount,
          classicFavorites: pets.galleryPets.classicFavoritesCount,
          community: pets.communityFailed ? null : pets.galleryPets.communityCount,
          featured: featuredTotal === null ? null : featuredTotal + pets.galleryPets.communityFeaturedCount,
          originals: pets.catalog?.originalsCount ?? null,
        }}
        formatTab={pets.formatTab}
        filter={pets.filter}
        sort={pets.sort}
        insightsAvailable={Boolean(pets.catalogInsights?.available)}
        query={pets.query}
        limit={pets.galleryLimit}
        busy={!!pets.busy}
        installingPetId={pets.installingPetId}
        installProgress={pets.installProgress}
        onFormatTabChange={pets.setFormatTab}
        onFilterChange={pets.setFilter}
        onSortChange={pets.setSort}
        onQueryChange={pets.setQuery}
        onResetFilters={pets.resetFilters}
        onRetryCatalog={pets.reloadPetsData}
        onLoadMore={pets.showMoreGalleryPets}
        onOpen={(petId) => router.setSelectedId(petId)}
        onInstall={(petId) => void pets.handleInstallGalleryPet(petId)}
        onClaim={unlocks.handleClaimMotionUnlock}
        claimingTargetKey={unlocks.claimingTargetKey}
        onToggleFavorite={(petId, favorited) => void pets.handleToggleFavorite(petId, favorited)}
        onOpenMyPets={() => router.navigateToRoute("pets")}
        onOpenStudio={() => router.openStudioDeepLink({ create: true })}
        onImportFile={() => void pets.act(t("pets.busy.importing"), () => api.installLocalPet())}
        onOpenWebsiteGallery={() => void api.openGallery().catch((err) => pets.setError(String((err as Error)?.message ?? err)))}
        onRequestPet={() => {
          router.setFeedbackDeepLink({ category: "pet", compose: true });
          router.navigateToRoute("feedback");
        }}
      />
    );
  }

  function renderPage(): React.ReactNode {
    if (router.petsRouteActive) return renderPetsPage();
    if (router.currentRoute === "assistant") {
      return (
        <AssistantPage
          api={api}
          initialTab={router.assistantTab ?? "chat"}
          myPets={pets.myPets}
          onOpenPet={(petId) => {
            const generation = router.activatePetDeepLinkState("pets", petId, {
              route: "assistant",
              backLabel: t("cc.nav.assistant"),
            });
            pets.hydrateDeepLinkedPet(petId, generation);
          }}
          onOpenMyPets={() => router.navigateToRoute("pets")}
        />
      );
    }
    if (router.currentRoute === "settings") {
      return <SettingsPage updateStatus={promo.updateStatus} />;
    }
    if (router.currentRoute === "plugins") {
      return (
        <PluginsPage
          api={api}
          deepLink={router.pluginsDeepLink}
          onDeepLinkHandled={() => router.setPluginsDeepLink(null)}
          onRequestPlugin={() => {
            router.setFeedbackDeepLink({ category: "plugin", compose: true });
            router.navigateToRoute("feedback");
          }}
        />
      );
    }
    if (router.currentRoute === "studio") {
      const studioSessionKey = studioProjects.sessionKey;
      return (
        <StudioPage
          key={studioSessionKey}
          api={api}
          signedIn={globalSession.signedIn}
          sessionLoaded={globalSession.sessionLoaded}
          balance={credits.balance}
          costs={credits.costs}
          creditsError={credits.creditsError}
          lastBillingEvent={credits.lastBillingEvent}
          projects={studioProjects.projects}
          installedPetIds={pets.installedPetIdSet}
          loadingProjects={studioProjects.loading}
          projectsError={studioProjects.error}
          deepLink={router.studioDeepLink}
          onClearDeepLink={() => router.setStudioDeepLink(null)}
          onRefreshProjects={studioProjects.refreshProjects}
          onRetryCredits={() => void credits.refreshCredits()}
          onDismissBillingEvent={credits.dismissBillingEvent}
          onProjectUpdated={(project) => studioProjects.upsertProject(project, studioSessionKey)}
          onProjectRemoved={(projectId) => studioProjects.removeProject(projectId, studioSessionKey)}
          onOpenBuyCredits={onOpenBuyCredits}
          onOpenGetPets={() => router.navigateToRoute("get-pets")}
          onOpenInstalledPet={(petId) => openDeepLinkedPet("pets", petId)}
          onOpenSignIn={(reopenCreate) =>
            globalSession.openSignIn(
              null,
              reopenCreate ? () => router.openStudioDeepLink({ create: true }) : undefined,
            )}
          onPetInstalled={(petId) => {
            void pets.loadPetsData();
            openDeepLinkedPet("pets", petId);
          }}
        />
      );
    }
    if (router.currentRoute === "feedback") {
      return (
        <FeedbackPage
          signedIn={globalSession.signedIn}
          deepLink={router.feedbackDeepLink}
          onConsumeDeepLink={() => router.setFeedbackDeepLink(null)}
        />
      );
    }
    if (router.currentRoute === "feed") {
      const limitedClaimMotionPets = pets.feedMotionPets.filter((pet) => {
        const unlock = pet.unlockState;
        return Boolean(
          unlock
          && !unlock.unlocked
          && unlock.rule?.kind === "limited_claim"
          && unlock.status === "claimable",
        );
      });
      const primaryPetId = pets.defaultId || pets.companions?.primaryCompanionId || null;

      return (
        <FeedPage
          globalSession={globalSession}
          deepLink={router.feedDeepLink}
          onConsumeDeepLink={() => router.setFeedDeepLink(null)}
          announcementSnapshot={promo.announcementSnapshot}
          updateStatus={promo.updateStatus}
          motionPets={limitedClaimMotionPets}
          installedPetIds={pets.installedPetIdSet}
          installedPluginIds={pets.installedPluginIds}
          composerPetOptions={pets.composerPets}
          primaryPetId={primaryPetId}
          installProgress={pets.installProgress}
          petInstallBusy={!!pets.busy}
          onRefreshAnnouncements={promo.handleRefreshAnnouncements}
          onMarkAnnouncementsSeen={promo.handleMarkAnnouncementsFeedSeen}
          onAnnouncementAction={onAnnouncementAction}
          onOpenUpdate={promo.handleOpenUpdateModal}
          onInstallCatalogPet={(petId) => void pets.act(t("pets.busy.installing"), () => api.installPet(petId))}
          onClaimCatalogPet={unlocks.handleClaimMotionUnlock}
          claimingTargetKey={unlocks.claimingTargetKey}
          onOpenPet={(petId) => openDeepLinkedPet(pets.installedPetIdSet.has(petId) ? "pets" : "get-pets", petId)}
          onBrowseAllPets={() => router.navigateToRoute("get-pets")}
          onOpenFeedbackPets={() => {
            router.setFeedbackDeepLink({ category: "pet", compose: true });
            router.navigateToRoute("feedback");
          }}
          onCommunityAttentionChange={onCommunityAttentionChange}
          onInstallPlugin={async (pluginId) => {
            const result = await api.installCatalogPlugin(pluginId);
            if (result.ok) {
              const nextIds = new Set(result.snapshot.plugins.map((plugin) => plugin.id));
              pets.setInstalledPluginIds(nextIds);
              return { ok: true as const, installed: nextIds.has(pluginId) };
            }
            return { ok: false as const, error: result.error };
          }}
          onRefreshPetsState={async () => {
            await pets.loadPetsData();
          }}
        />
      );
    }
    if (router.currentRoute === "integrations") {
      return (
        <AgentsPage
          api={api}
          initialTab={router.agentsTab}
          tabSeq={router.agentsTabSeq}
          onTokenHandoff={onTokenHandoff}
        />
      );
    }
    return (
      <TeamsView
        api={api}
        initialTab={router.teamsReturnTab}
        tabSeq={router.teamsReturnTabSeq}
        onNavigate={router.navigateToRoute}
        onOpenPet={(petId) => {
          const generation = router.activatePetDeepLinkState("pets", petId, {
            route: "teams",
            teamsTab: "pets",
            backLabel: `${t("cc.nav.teams")} · ${t("cc.teams.tab.pets")}`,
          });
          pets.hydrateDeepLinkedPet(petId, generation);
        }}
      />
    );
  }

  return (
    <Suspense fallback={<div className="cc-page-loading"><PawTrail /></div>}>
      {renderPage()}
    </Suspense>
  );
}
