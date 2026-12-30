import React, { Suspense, lazy, useMemo } from "react";
import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  ResolvedAnnouncement,
} from "../../../updates/announcements-contract.js";
import { PawTrail } from "../components/ui/Loading.js";
import type { NotificationTarget } from "../feed/notification-view.js";
import type { PetLinkTarget } from "../feed/PetLink.js";
import type { CommunityAttention } from "../feed/use-community-attention.js";
import type { GlobalStudioSession } from "../hooks/useGlobalStudioSession.js";
import type { RemotePairingResult } from "../integrations/connections-types.js";
import type { useMotionUnlocks } from "../pets/useMotionUnlocks.js";
import type { usePetsCatalogStore } from "../pets/usePetsCatalogStore.js";
import { useAppSettings } from "../settings/AppSettingsContext.js";
import type { OpenBuyCreditsOptions, useStudioCredits } from "../studio/use-studio-credits.js";
import type { useStudioProjects } from "../studio/use-studio-projects.js";
import type { DetailReturnTarget, useControlCenterRouter } from "./useControlCenterRouter.js";
import type { usePromoDialogs } from "./usePromoDialogs.js";

const PetDetailPage = lazy(() => import("../pets/PetDetailPage.js").then((m) => ({ default: m.PetDetailPage })));
const CompanionsPage = lazy(() => import("../pets/CompanionsPage.js").then((m) => ({ default: m.CompanionsPage })));
const GetPetsPage = lazy(() => import("../pets/GetPetsPage.js").then((m) => ({ default: m.GetPetsPage })));
const PetMakerPage = lazy(() => import("../pets/PetMakerPage.js").then((m) => ({ default: m.PetMakerPage })));
const AssistantPage = lazy(() => import("../assistant/AssistantPage.js").then((m) => ({ default: m.AssistantPage })));
const SettingsPage = lazy(() => import("../settings/SettingsPage.js").then((m) => ({ default: m.SettingsPage })));
const PluginsPage = lazy(() => import("../plugins/PluginsPage.js").then((m) => ({ default: m.PluginsPage })));
const FeedbackPage = lazy(() => import("../feedback/FeedbackPage.js").then((m) => ({ default: m.FeedbackPage })));
const FeedPage = lazy(() => import("../feed/FeedPage.js").then((m) => ({ default: m.FeedPage })));
const NotificationsPage = lazy(() => import("../feed/NotificationsPage.js").then((m) => ({ default: m.NotificationsPage })));
const StudioPage = lazy(() => import("../studio/StudioPage.js").then((m) => ({ default: m.StudioPage })));
const AgentsPage = lazy(() => import("../integrations/index.js").then((m) => ({ default: m.AgentsPage })));
const CreatorsPage = lazy(() => import("../creators/CreatorsPage.js").then((m) => ({ default: m.CreatorsPage })));
const TeamsView = lazy(() => import("../teams/TeamsView.js").then((m) => ({ default: m.TeamsView })));

/**
 * Route-level lazy page dispatcher for the Control Center shell.
 */
export function ControlCenterRoutes(options: {
  readonly api: ControlCenterApi;
  readonly t: (key: string, vars?: Record<string, string | number>) => string;
  readonly router: ReturnType<typeof useControlCenterRouter>;
  readonly globalSession: GlobalStudioSession;
  readonly attention: CommunityAttention;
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
}) {
  const {
    api,
    t,
    router,
    globalSession,
    attention,
    promo,
    unlocks,
    pets,
    credits,
    studioProjects,
    onOpenBuyCredits,
    openDeepLinkedPet,
    onAnnouncementAction,
    onTokenHandoff,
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
            router.detailReturnTarget?.backLabel
            ?? router.openMaker?.name
            ?? (router.currentRoute === "get-pets" ? t("cc.nav.getPets") : t("cc.nav.companions"))
          }
          onBack={router.closeDetail}
          onInstall={() => void pets.handleInstallGalleryPet(selected.id)}
          onRemove={() => void pets.act(t("pets.busy.removing"), async () => {
            await api.removePet(selected.id);
            router.closeDetail();
          })}
          onMakePrimary={() => void pets.handleMakePrimary(selected)}
          onToggleVisible={() => void pets.handleDesktopVisibility(selected)}
          onRename={(displayName) => void pets.handleRename(selected, displayName)}
          onRoaming={(enabled) => void pets.handleRoaming(selected, enabled)}
          customScenes={pets.customScenes}
          onChooseScene={(sceneId) => void pets.handleChooseScene(selected.id, sceneId)}
          onBubbleLook={(look) => void pets.handleBubbleLook(selected, look)}
          onOpenAssistantProviders={router.openAssistantProviders}
          onOpenCreator={(creator) => {
            const returnTarget: DetailReturnTarget = {
              route: router.currentRoute,
              backLabel: pets.selectedCompanion?.displayName ?? selected.displayName,
              petId: selected.id,
            };
            if (creator.kind === "profile") {
              router.openFeedDeepLink({ creatorUsername: creator.username, returnTarget });
              return;
            }
            if (router.openMaker?.name === creator.name) {
              // This pet was opened from its maker's page, so go back there.
              router.closeDetail();
              return;
            }
            router.openMakerPage({ name: creator.name, returnTarget });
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
          loadError={pets.error}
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

    if (router.openMaker) {
      return (
        <PetMakerPage
          name={router.openMaker.name}
          pets={pets.makerPets}
          loading={!pets.state || !pets.catalog || !pets.galleryReady || pets.hydratingRemotePages}
          limit={pets.galleryLimit}
          busy={!!pets.busy}
          installingPetId={pets.installingPetId}
          installProgress={pets.installProgress}
          insightsAvailable={Boolean(pets.catalogInsights?.available)}
          claimingTargetKey={unlocks.claimingTargetKey}
          backLabel={router.openMaker.returnTarget.backLabel}
          onBack={router.closeMakerPage}
          onLoadMore={pets.showMoreGalleryPets}
          onOpen={router.setSelectedId}
          onInstall={(petId) => void pets.handleInstallGalleryPet(petId)}
          onClaim={unlocks.handleClaimMotionUnlock}
          onToggleFavorite={(petId, favorited) => void pets.handleToggleFavorite(petId, favorited)}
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
        onOpenCreators={() => router.openCreators({ route: "get-pets", backLabel: t("cc.nav.getPets") })}
      />
    );
  }

  const feedReturnTarget: DetailReturnTarget = { route: "feed", backLabel: t("cc.nav.feed") };
  const notificationsReturnTarget: DetailReturnTarget = {
    route: "notifications",
    backLabel: t("cc.nav.notifications"),
  };

  async function openCommunityPet(pet: PetLinkTarget, returnTarget: DetailReturnTarget): Promise<void> {
    const isListed = pets.allPets.some((entry) => entry.id === pet.id || entry.communityId === pet.id);
    if (pet.source === "community" && !isListed) {
      const sharedPetIds = await pets.loadCommunityPets({ fresh: true });
      if (!sharedPetIds.has(pet.id)) {
        pets.setError(t("cc.feed.petGone"));
        return;
      }
    }
    const route = pets.installedPetIdSet.has(pet.id) ? "pets" : "get-pets";
    const generation = router.activatePetDeepLinkState(route, pet.id, returnTarget);
    pets.hydrateDeepLinkedPet(pet.id, generation);
  }

  function openNotificationTarget(target: Exclude<NotificationTarget, { type: "comments" }>): void {
    switch (target.type) {
      case "challenge":
        router.openFeedDeepLink({ challengeSlug: target.slug, returnTarget: notificationsReturnTarget });
        return;
      case "creator":
        router.openFeedDeepLink({ creatorUsername: target.username, returnTarget: notificationsReturnTarget });
        return;
      case "pet-vote":
        router.openFeedDeepLink({ filter: "pet-vote" });
        return;
      case "pet":
        void openCommunityPet({ source: "community", id: target.id }, notificationsReturnTarget);
        return;
      case "plugin":
        router.openPluginsDeepLink({ pluginId: target.id, returnTarget: notificationsReturnTarget });
        return;
      case "studio":
        router.navigateToRoute("studio");
        return;
      case "plugin-publishing": {
        const query = target.pluginId ? `?plugin=${encodeURIComponent(target.pluginId)}` : "";
        void api.openStudioWebPath(`/studio/plugins/my${query}`)
          .catch((err: unknown) => pets.setError(String((err as Error)?.message ?? err)));
      }
    }
  }

  function renderNotificationsPage(): React.ReactNode {
    return (
      <NotificationsPage
        api={api}
        active={router.currentRoute === "notifications"}
        signedIn={globalSession.signedIn}
        viewerUsername={globalSession.session?.user?.username ?? null}
        attention={attention}
        onOpenPetVote={() => openNotificationTarget({ type: "pet-vote" })}
        onOpenTarget={openNotificationTarget}
        onSignIn={() => globalSession.openSignIn()}
      />
    );
  }

  function renderFeedPage(): React.ReactNode {
    const limitedClaimMotionPets = pets.feedMotionPets.filter((pet) => {
      const unlock = pet.unlockState;
      return Boolean(
        unlock
        && !unlock.unlocked
        && unlock.rule?.kind === "limited_claim"
        && unlock.status === "claimable",
      );
    });
    const suggestedPets = pets.feedMotionPets
      .filter((pet) => !pet.installed)
      .sort((left, right) => (right.stats?.downloads ?? 0) - (left.stats?.downloads ?? 0))
      .slice(0, 3);
    const primaryPetId = pets.defaultId || pets.companions?.primaryCompanionId || null;

    return (
      <FeedPage
        globalSession={globalSession}
        deepLink={router.feedDeepLink}
        onConsumeDeepLink={() => router.setFeedDeepLink(null)}
        announcementSnapshot={promo.announcementSnapshot}
        updateStatus={promo.updateStatus}
        limitedDrops={limitedClaimMotionPets}
        suggestedPets={suggestedPets}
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
        active={router.currentRoute === "feed"}
        returnTo={router.detailReturnTarget
          ? { label: router.detailReturnTarget.backLabel, onReturn: router.closeDetail }
          : null}
        onOpenPet={(pet) => void openCommunityPet(pet, feedReturnTarget)}
        onOpenPlugin={(pluginId) => router.openPluginsDeepLink({ pluginId, returnTarget: feedReturnTarget })}
        onBrowseAllPets={() => router.navigateToRoute("get-pets")}
        onCreatePet={() => router.openStudioDeepLink({ create: true })}
        onOpenCreators={() => router.openCreators(feedReturnTarget)}
        onOpenFeedbackPets={() => {
          router.setFeedbackDeepLink({ category: "pet", compose: true });
          router.navigateToRoute("feedback");
        }}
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

  function renderPage(): React.ReactNode {
    if (router.petsRouteActive) return renderPetsPage();
    if (router.currentRoute === "assistant") {
      return (
        <AssistantPage
          api={api}
          initialTab={router.assistantTab ?? "chat"}
          myPets={pets.myPets}
          customSceneIds={pets.customScenes.ids}
          motionPlaybackApi={motionPlaybackApi}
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
          returnTo={router.detailReturnTarget
            ? { label: router.detailReturnTarget.backLabel, onReturn: router.closeDetail }
            : null}
          onRequestPlugin={() => {
            router.setFeedbackDeepLink({ category: "plugin", compose: true });
            router.navigateToRoute("feedback");
          }}
          onReportPlugin={(plugin) => {
            const name = plugin.name ?? plugin.id;
            router.setFeedbackDeepLink({
              category: "bug",
              compose: true,
              draft: { title: `${name}: `, body: `\n\n${name} (${plugin.id} ${plugin.version})` },
            });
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
          balance={credits.loaded && !credits.creditsError ? credits.balance : null}
          costs={credits.costs}
          creditsError={credits.creditsError}
          lastBillingEvent={credits.lastBillingEvent}
          projects={studioProjects.projects}
          projectsSettled={studioProjects.settled}
          projectsError={studioProjects.error}
          openProjectId={studioProjects.openProjectId}
          installedPetIds={pets.installedPetIdSet}
          deepLink={router.studioDeepLink}
          onClearDeepLink={() => router.setStudioDeepLink(null)}
          onOpenProject={studioProjects.setOpenProjectId}
          onRefreshProjects={studioProjects.refreshProjects}
          onRetryCredits={() => void credits.refreshCredits()}
          onDismissBillingEvent={credits.dismissBillingEvent}
          onProjectUpdated={(project) => studioProjects.upsertProject(project, studioSessionKey)}
          onProjectRemoved={(projectId) => studioProjects.removeProject(projectId, studioSessionKey)}
          onOpenBuyCredits={onOpenBuyCredits}
          onOpenGetPets={() => router.navigateToRoute("get-pets")}
          onOpenCreators={() => router.openCreators({ route: "studio", backLabel: t("cc.nav.studio") })}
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
    if (router.currentRoute === "creators") {
      return (
        <CreatorsPage
          api={api}
          backLabel={router.detailReturnTarget?.backLabel ?? t("cc.nav.feed")}
          onBack={router.closeDetail}
          onOpenStudio={() => router.navigateToRoute("studio")}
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

  // A page opened from Community or Notifications comes back to the same place there,
  // so the opener stays mounted, hidden, while that page is open.
  const feedActive = router.currentRoute === "feed";
  const notificationsActive = router.currentRoute === "notifications";
  const openerRoute = router.detailReturnTarget?.route;
  const keepsFeed = feedActive || openerRoute === "feed";
  const keepsNotifications = notificationsActive || openerRoute === "notifications";

  return (
    <Suspense fallback={<div className="cc-page-loading"><PawTrail /></div>}>
      {keepsFeed && <div hidden={!feedActive}>{renderFeedPage()}</div>}
      {keepsNotifications && <div hidden={!notificationsActive}>{renderNotificationsPage()}</div>}
      {!feedActive && !notificationsActive && renderPage()}
    </Suspense>
  );
}
