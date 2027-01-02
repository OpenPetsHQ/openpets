import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ControlCenterApi } from "../../ipc/control-center-ipc-contract.js";
import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  ResolvedAnnouncement,
} from "../../updates/announcements-contract.js";
import { AnnouncementsHost } from "./announcements/AnnouncementsHost.js";
import { controlCenterApi } from "./control-center-api.js";
import { useKeepForReload } from "./hooks/useReloadState.js";
import { useGlobalStudioSession } from "./hooks/useGlobalStudioSession.js";
import { useI18n } from "./i18n";
import type { RemotePairingResult } from "./integrations/connections-types.js";
import { RemoteTokenHandoffModal, type RemoteTokenHandoffState } from "./integrations/RemoteTokenHandoffModal.js";
import { useBadgeToast } from "./feed/use-badge-toast.js";
import { useCommunityAttention } from "./feed/use-community-attention.js";
import { useMotionUnlocks } from "./pets/useMotionUnlocks.js";
import { usePetsCatalogStore } from "./pets/usePetsCatalogStore.js";
import { BuyCreditsDialog } from "./studio/BuyCreditsDialog.js";
import { CreditUnlockConfirmDialog } from "./studio/CreditUnlockConfirmDialog.js";
import { useStudioCredits } from "./studio/use-studio-credits.js";
import { useStudioProjects } from "./studio/use-studio-projects.js";
import { AppSettingsProvider } from "./settings/AppSettingsContext.js";
import { AppShell, type ShellAccountFooterState } from "./shell/AppShell.js";
import { ControlCenterRoutes } from "./shell/ControlCenterRoutes.js";
import { CornerDock } from "./shell/CornerDock.js";
import { useErrorToast, useNewsToast } from "./shell/toasts.js";
import { studioProjectKey, useControlCenterRouter, type DetailReturnTarget } from "./shell/useControlCenterRouter.js";
import { usePromoDialogs } from "./shell/usePromoDialogs.js";
import { useSupport, type SupportContext } from "./support/use-support.js";
import { UpdateHost } from "./updates/UpdateHost.js";
import { WhatsNewHost } from "./whats-new/WhatsNewDialog.js";
import "./styles.css";
import "./shell/control-center.css";
import "./studio/buy-credits.css";
import "./whats-new/whats-new.css";
import openPetsLogoUrl from "../../../assets/openpets-logo.webp";

export type { ControlCenterApi };

const StudioSignInDialog = lazy(() =>
  import("./feed/StudioSignInDialog.js").then((m) => ({ default: m.StudioSignInDialog })),
);

const api = controlCenterApi();

function ControlCenter() {
  const { t } = useI18n();
  const [remoteTokenHandoff, setRemoteTokenHandoff] = useState<RemoteTokenHandoffState>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const routeScrollPositionsRef = useRef(new Map<string, number>());
  const prevRouteKeyRef = useRef<string | null>(null);
  const prevSelectedIdRef = useRef<string>("");
  const prevReturnRouteRef = useRef<string | null>(null);

  const promo = usePromoDialogs(api);
  const router = useControlCenterRouter({ api });
  const globalSession = useGlobalStudioSession({ api, t });
  const credits = useStudioCredits(api);
  const studioProjects = useStudioProjects({
    api,
    signedIn: credits.signedIn,
    isStudioRoute: router.currentRoute === "studio",
    onCreditsMayHaveChanged: () => void credits.refreshCredits(),
  });
  useKeepForReload(studioProjectKey, studioProjects.openProjectId);
  const [creditUnlockTarget, setCreditUnlockTarget] = useState<{
    readonly targetKey: string;
    readonly cost: number;
    readonly title: string;
    readonly busy: boolean;
    readonly error: string | null;
    readonly parentLocked: boolean;
  } | null>(null);

  const communityAttention = useCommunityAttention({
    api,
    showsEvents: router.currentRoute === "feed"
      || (router.currentRoute === "notifications" && router.notificationsTab === "for-you"),
  });

  useBadgeToast({
    api,
    unreadNotifications: communityAttention.unreadNotifications,
    onOpenBadges: () => {
      const username = globalSession.session?.user?.username;
      if (username) router.openFeedDeepLink({ creatorUsername: username, creatorTab: "trophies" });
    },
  });

  const support = useSupport({
    api,
    accountId: globalSession.session?.user?.id ?? null,
    isOpen: router.currentRoute === "support",
  });

  const openSupport = useCallback((context: SupportContext, returnTarget: DetailReturnTarget) => {
    support.setContext(context);
    router.openSupport(returnTarget);
  }, [support.setContext, router.openSupport]);

  const getHelpWithCredits = () => {
    credits.closeBuyCredits();
    const context: SupportContext = { topic: "credits", projectId: null, page: "Credits" };
    if (router.currentRoute === "support") {
      support.setContext(context);
      return;
    }
    openSupport(context, {
      route: router.currentRoute,
      backLabel: t("cc.feed.profile.back"),
      petId: router.selectedId || undefined,
    });
  };

  // Late binding lets `useMotionUnlocks` report errors into the pets store while
  // letting `usePetsCatalogStore` consume reactive `motionUnlocks` state.
  const storeErrorRef = useRef<(message: string) => void>(() => undefined);
  const handleUnlockError = useCallback((message: string) => storeErrorRef.current(message), []);
  const handleNavigateFeed = useCallback(() => router.navigateToRoute("feed"), [router.navigateToRoute]);
  const handleOpenPetVote = useCallback(
    () => router.openFeedDeepLink({ filter: "pet-vote" }),
    [router.openFeedDeepLink],
  );
  const handleOpenChallenges = useCallback(
    (challengeSlug?: string) => router.openFeedDeepLink({ filter: "challenges", challengeSlug }),
    [router.openFeedDeepLink],
  );

  const handleRequestCreditUnlock = useCallback(
    (targetKey: string, cost: number, title?: string) => {
      const openUnlockDialog = () => {
        let parentLocked = false;
        if (targetKey.startsWith("outfit:")) {
          const petId = targetKey.split(":")[1] ?? "";
          const parentTarget = unlocksRef.current?.targets[`pet:${petId}`];
          if (parentTarget && !parentTarget.unlocked) {
            parentLocked = true;
          }
        }
        setCreditUnlockTarget({
          targetKey,
          cost,
          title: title ?? targetKey,
          busy: false,
          error: null,
          parentLocked,
        });
      };

      if (!globalSession.signedIn) {
        globalSession.openSignIn(null, () => {
          void credits.refreshCredits();
          openUnlockDialog();
        });
        return;
      }

      openUnlockDialog();
    },
    [globalSession.signedIn, globalSession.openSignIn, credits.refreshCredits],
  );
  const unlocksRef = useRef<{ readonly targets: Readonly<Record<string, { readonly unlocked: boolean }>> } | null>(null);

  const unlocks = useMotionUnlocks({
    api,
    onError: handleUnlockError,
    onOpenFeed: handleNavigateFeed,
    onOpenPetVote: handleOpenPetVote,
    onOpenChallenges: handleOpenChallenges,
    onRequestCreditUnlock: handleRequestCreditUnlock,
  });
  unlocksRef.current = unlocks.motionUnlocks;

  const confirmCreditUnlock = useCallback(async () => {
    if (!creditUnlockTarget || creditUnlockTarget.busy || creditUnlockTarget.parentLocked) return;
    setCreditUnlockTarget((current) => (current ? { ...current, busy: true, error: null } : null));
    const result = await unlocks.handlePurchaseMotionUnlock(creditUnlockTarget.targetKey);
    if (result.ok) {
      void credits.refreshCredits();
      setCreditUnlockTarget(null);
      return;
    }
    if (result.kind === "insufficient_credits") {
      const target = creditUnlockTarget;
      setCreditUnlockTarget(null);
      credits.openBuyCredits({
        need: target.cost,
        resumeLabel: t("cc.unlock.buyWithCredits", { credits: target.cost }),
        onResume: () => handleRequestCreditUnlock(target.targetKey, target.cost, target.title),
      });
      return;
    }
    setCreditUnlockTarget((current) => (current ? { ...current, busy: false, error: result.message } : null));
  }, [creditUnlockTarget, unlocks, credits, t, handleRequestCreditUnlock]);

  const pets = usePetsCatalogStore({
    api,
    t,
    currentRoute: router.currentRoute,
    petsRouteActive: router.petsRouteActive,
    selectedId: router.selectedId,
    makerName: router.openMaker?.name ?? null,
    setSelectedId: router.setSelectedId,
    petDeepLinkGenRef: router.petDeepLinkGenRef,
    pendingDeepLinkPetIdRef: router.pendingDeepLinkPetIdRef,
    motionUnlocks: unlocks.motionUnlocks,
  });
  storeErrorRef.current = pets.setError;

  // Clear pet/catalog action errors when navigating away from routes that display them.
  useEffect(() => {
    if (!router.petsRouteActive && router.currentRoute !== "feed") {
      pets.setError("");
    }
  }, [router.petsRouteActive, router.currentRoute, pets.setError]);

  // Continuously track list scroll position while not on a detail view so
  // switching to a shorter detail page cannot clamp the saved scrollTop.
  useEffect(() => {
    const scroller = mainRef.current;
    if (!scroller || router.selectedId) return;
    const routeKey = router.currentRoute;
    const onScroll = () => {
      routeScrollPositionsRef.current.set(routeKey, scroller.scrollTop);
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [router.currentRoute, router.selectedId]);

  // Reset scroll on route switches while restoring saved list scroll on detail back-nav.
  useEffect(() => {
    const scroller = mainRef.current;
    const nextRouteKey = router.currentRoute;
    const prevRouteKey = prevRouteKeyRef.current;
    const prevSelectedId = prevSelectedIdRef.current;
    const nextSelectedId = router.selectedId;
    const returnedToOpener = prevRouteKey !== nextRouteKey && prevReturnRouteRef.current === nextRouteKey;

    if (scroller && prevRouteKey !== null) {
      if (!prevSelectedId && nextSelectedId) {
        scroller.scrollTop = 0;
      } else if (returnedToOpener || (prevSelectedId && !nextSelectedId)) {
        const saved = routeScrollPositionsRef.current.get(nextRouteKey) ?? 0;
        window.requestAnimationFrame(() => {
          if (mainRef.current) {
            mainRef.current.scrollTop = saved;
          }
        });
      } else if (prevRouteKey !== nextRouteKey) {
        scroller.scrollTop = 0;
      }
    }

    prevRouteKeyRef.current = nextRouteKey;
    prevSelectedIdRef.current = nextSelectedId;
    prevReturnRouteRef.current = router.detailReturnTarget?.route ?? null;
  }, [router.currentRoute, router.selectedId, router.detailReturnTarget]);

  const openDeepLinkedPet = useCallback((route: "pets" | "get-pets", petId: string) => {
    const generation = router.activatePetDeepLinkState(route, petId);
    pets.hydrateDeepLinkedPet(petId, generation);
  }, [router.activatePetDeepLinkState, pets.hydrateDeepLinkedPet]);

  const handleTokenHandoff = useCallback(
    (result: RemotePairingResult, endpoint: string | null) => setRemoteTokenHandoff({ result, endpoint }),
    [],
  );

  async function handleAnnouncementAction(
    announcement: ResolvedAnnouncement,
    action: AnnouncementAction,
    slot: AnnouncementActionSlot,
  ): Promise<void> {
    if (action.type === "external") {
      await api.openAnnouncementLink(announcement.id, slot);
      return;
    }
    if (action.type === "update") {
      if (promo.updateStatus?.state === "available") {
        promo.handleOpenUpdateModal();
        return;
      }
      const checked = await api.checkForUpdates().catch(() => null);
      if (checked?.state === "available") {
        promo.setUpdateStatus(checked);
        promo.handleOpenUpdateModal();
      } else {
        router.navigateToRoute("settings");
      }
      return;
    }
    if ((action.route === "pets" || action.route === "get-pets") && action.petId) {
      openDeepLinkedPet(action.route, action.petId);
      return;
    }
    if (action.route === "plugins") {
      const tab = action.tab === "installed" || action.tab === "browse" ? action.tab : undefined;
      if (action.pluginId || tab) {
        router.openPluginsDeepLink({ pluginId: action.pluginId, tab });
        return;
      }
    }
    if (action.route === "assistant" && action.tab === "providers") {
      router.openAssistantProviders();
      return;
    }
    if (action.route === "ai-setup") {
      router.openAgentsTab("ai-setup");
      return;
    }
    // Published posts can still name the tab news had in Community before.
    if (action.route === "whats-new" || (action.route === "feed" && action.tab === "updates")) {
      router.openWhatsNew();
      return;
    }
    if (action.route === "feed") {
      const feedTab =
        action.tab === "feed" || action.tab === "challenges" || action.tab === "pet-vote"
          ? action.tab
          : undefined;
      router.openFeedDeepLink({
        filter: feedTab,
        challengeSlug: action.challengeSlug,
        creatorUsername: action.creatorUsername,
      });
      return;
    }
    router.navigateToRoute(action.route);
  }

  const accountFooter = useMemo<ShellAccountFooterState>(() => ({
    loading: !globalSession.sessionLoaded,
    signedIn: globalSession.signedIn,
    username: globalSession.session?.user?.username ?? null,
    displayName: globalSession.session?.user?.displayName ?? null,
    avatarUrl: globalSession.session?.user?.avatarUrl ?? null,
    creditsBalance: credits.loaded ? credits.balance : null,
    creditsError: credits.creditsError,
    onSignIn: () => globalSession.openSignIn(),
    onOpenProfile: () => {
      const username = globalSession.session?.user?.username;
      if (username) {
        router.openFeedDeepLink({ creatorUsername: username });
      } else {
        router.navigateToRoute("feed");
      }
    },
    unreadSupport: support.unread,
    onOpenSupport: () => router.openSupport(null),
    onOpenCredits: () => router.navigateToRoute("credits"),
    onRetryCredits: () => void credits.refreshCredits(),
    onSignOut: () => void globalSession.logout(),
  }), [
    globalSession,
    credits,
    router.openFeedDeepLink,
    router.navigateToRoute,
    router.openSupport,
    support.unread,
  ]);

  // When My pets has nothing to show yet, the page itself says what went wrong.
  const petsPageFailed = router.currentRoute === "pets" && (pets.state === null || pets.companions === null);
  useErrorToast(petsPageFailed ? null : pets.error, { onDismiss: () => pets.setError("") });
  useErrorToast(
    router.petsRouteActive && pets.catalogSearchState.status === "error" ? pets.catalogSearchState.error : null,
    { action: { label: t("common.retry"), onClick: pets.retryCatalogSearch } },
  );

  const { unlockNotice, setUnlockNotice } = unlocks;
  useNewsToast(
    unlockNotice && t(unlockNotice.kind === "outfit" ? "cc.unlock.banner.outfit" : "cc.unlock.banner.pet", {
      name: unlockNotice.displayName,
    }),
    {
      onDismiss: () => setUnlockNotice(null),
      action: {
        label: t("cc.unlock.banner.open"),
        onClick: () => {
          if (!unlockNotice) return;
          const isInstalled = (pets.state?.pets.installed ?? []).some((pet) => pet.id === unlockNotice.petId);
          openDeepLinkedPet(isInstalled ? "pets" : "get-pets", unlockNotice.petId);
        },
      },
    },
  );

  return (
    <AppShell
      route={router.currentRoute === "creators"
        ? router.detailReturnTarget?.route ?? "feed"
        : router.currentRoute}
      logoUrl={openPetsLogoUrl}
      companionCount={pets.state ? pets.myPets.length : null}
      communityAttentionDot={communityAttention.unseenEventCount > 0}
      hasUnreadNews={promo.unreadNewsIds.length > 0}
      studioAttentionDot={studioProjects.hasUnseenResult}
      updateAvailableVersion={promo.updateStatus?.state === "available" ? promo.updateStatus.latestVersion ?? null : null}
      onOpenUpdate={promo.handleOpenUpdateModal}
      account={accountFooter}
      onOpenSocialLink={(id) => void api.openSocialLink(id)}
      notificationCount={communityAttention.unreadNotifications + communityAttention.unseenEventCount + support.unread}
      mainRef={mainRef}
      onNavigate={router.navigateToRoute}
    >
      <ControlCenterRoutes
        api={api}
        t={t}
        router={router}
        globalSession={globalSession}
        attention={communityAttention}
        support={support}
        promo={promo}
        unlocks={unlocks}
        pets={pets}
        credits={credits}
        studioProjects={studioProjects}
        onOpenBuyCredits={credits.openBuyCredits}
        onOpenSupport={openSupport}
        onGetHelpWithCredits={getHelpWithCredits}
        openDeepLinkedPet={openDeepLinkedPet}
        onAnnouncementAction={handleAnnouncementAction}
        onTokenHandoff={handleTokenHandoff}
      />

      <WhatsNewHost
        api={api}
        onGet3dPets={() => {
          pets.setFormatTab("3d");
          router.navigateToRoute("get-pets");
        }}
        onShown={promo.claimAutoModal}
        onSettled={promo.handleWhatsNewSettled}
      />
      <CornerDock>
        <UpdateHost
          api={api}
          whatsNewSettled={promo.whatsNewSettled}
          openRequestCount={promo.updateModalRequestCount}
          isOpen={promo.activePromoDialog === "update"}
          hideBanner={promo.activePromoDialog !== null}
          openDialog={promo.openUpdateDialog}
          closeDialog={promo.closeUpdateDialog}
          onStatusChange={promo.handleUpdateStatusChange}
          onSettled={promo.handleUpdatePromptSettled}
        />
        <AnnouncementsHost
          api={api}
          whatsNewSettled={promo.whatsNewSettled}
          canAutoShow={promo.whatsNewSettled && promo.updatePromptSettled}
          openDialog={promo.openAnnouncementDialog}
          closeDialog={promo.closeAnnouncementDialog}
          suppressBanner={promo.activePromoDialog !== null || Boolean(promo.updateStatus?.state === "available" && promo.updateStatus.shouldShowBanner)}
          onAction={handleAnnouncementAction}
          onSnapshotChange={promo.setAnnouncementSnapshot}
        />
      </CornerDock>
      <RemoteTokenHandoffModal handoff={remoteTokenHandoff} onDismiss={() => setRemoteTokenHandoff(null)} />
      <BuyCreditsDialog
        api={api}
        balance={credits.balance}
        kindCosts={credits.kindCosts}
        options={credits.buyOptions}
        lastBillingEvent={credits.lastBillingEvent}
        checkoutPending={credits.checkoutPending}
        onClose={credits.closeBuyCredits}
        onCheckoutLaunched={credits.markCheckoutLaunched}
        onRefreshCredits={credits.refreshCredits}
        onGetHelp={getHelpWithCredits}
      />
      {creditUnlockTarget && (
        <CreditUnlockConfirmDialog
          isOpen
          title={creditUnlockTarget.title}
          cost={creditUnlockTarget.cost}
          balance={credits.balance}
          parentLocked={creditUnlockTarget.parentLocked}
          busy={creditUnlockTarget.busy}
          error={creditUnlockTarget.error}
          onClose={() => setCreditUnlockTarget(null)}
          onConfirm={() => void confirmCreditUnlock()}
          onGetCredits={() => {
            const target = creditUnlockTarget;
            setCreditUnlockTarget(null);
            credits.openBuyCredits({
              need: target.cost,
              resumeLabel: t("cc.unlock.buyWithCredits", { credits: target.cost }),
              onResume: () => handleRequestCreditUnlock(target.targetKey, target.cost, target.title),
            });
          }}
        />
      )}
      {globalSession.signInOpen && (
        <Suspense fallback={null}>
          <StudioSignInDialog
            isOpen={globalSession.signInOpen}
            reasonMessage={globalSession.signInReason}
            session={globalSession.session}
            externalError={globalSession.signInExternalError}
            onClose={globalSession.closeSignIn}
            onStartGoogle={globalSession.startGoogle}
            onStartEmail={globalSession.startEmail}
            onVerifyEmail={globalSession.verifyEmail}
          />
        </Suspense>
      )}
    </AppShell>
  );
}

function App() {
  return (
    <AppSettingsProvider api={api}>
      <ControlCenter />
    </AppSettingsProvider>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
