import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { IconRefresh, IconSparkles, IconX } from "@tabler/icons-react";
import type { ControlCenterApi } from "../../ipc/control-center-ipc-contract.js";
import type { StudioCreatorProfile } from "../../studio/studio-contract.js";
import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  ResolvedAnnouncement,
} from "../../updates/announcements-contract.js";
import { AnnouncementsHost } from "./announcements/AnnouncementsHost.js";
import { Button } from "./components/ui/Button.js";
import { controlCenterApi } from "./control-center-api.js";
import { useGlobalStudioSession } from "./hooks/useGlobalStudioSession.js";
import { useI18n } from "./i18n";
import type { RemotePairingResult } from "./integrations/connections-types.js";
import { RemoteTokenHandoffModal, type RemoteTokenHandoffState } from "./integrations/RemoteTokenHandoffModal.js";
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
import { PageNotice } from "./shell/page-kit.js";
import { useControlCenterRouter } from "./shell/useControlCenterRouter.js";
import { usePromoDialogs } from "./shell/usePromoDialogs.js";
import { UpdateHost } from "./updates/UpdateHost.js";
import { WhatsNewHost } from "./whats-new/WhatsNewDialog.js";
import "./styles.css";
import "./shell/control-center.css";
import "./studio/buy-credits.css";
import openPetsLogoUrl from "../../../assets/openpets-logo.webp";

export type { ControlCenterApi };

const StudioSignInDialog = lazy(() =>
  import("./feed/StudioSignInDialog.js").then((m) => ({ default: m.StudioSignInDialog })),
);
const EditProfileDialog = lazy(() =>
  import("./feed/EditProfileDialog.js").then((m) => ({ default: m.EditProfileDialog })),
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
  const [creditUnlockTarget, setCreditUnlockTarget] = useState<{
    readonly targetKey: string;
    readonly cost: number;
    readonly title: string;
    readonly busy: boolean;
    readonly error: string | null;
    readonly parentLocked: boolean;
  } | null>(null);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [editProfileLoading, setEditProfileLoading] = useState(false);
  const [editProfileError, setEditProfileError] = useState<string | null>(null);
  const [editProfileData, setEditProfileData] = useState<StudioCreatorProfile | null>(null);
  const editProfileRequestIdRef = useRef(0);

  const communityAttention = useCommunityAttention({
    api,
    showsEvents: router.currentRoute === "feed" || router.currentRoute === "notifications",
  });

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

  const loadEditProfile = useCallback(async () => {
    const username = globalSession.session?.user?.username;
    if (!username || !api.getCreatorProfile) {
      return;
    }
    const requestId = ++editProfileRequestIdRef.current;
    setEditProfileLoading(true);
    setEditProfileError(null);
    void pets.loadPetsData().catch(() => undefined);
    try {
      const result = await api.getCreatorProfile(username);
      if (requestId !== editProfileRequestIdRef.current) return;
      if (!result.ok) {
        setEditProfileError(result.message);
        return;
      }
      setEditProfileData(result.data);
    } catch (err) {
      if (requestId === editProfileRequestIdRef.current) {
        setEditProfileError(String((err as Error)?.message ?? err));
      }
    } finally {
      if (requestId === editProfileRequestIdRef.current) {
        setEditProfileLoading(false);
      }
    }
  }, [globalSession.session?.user?.username, pets.loadPetsData]);

  const handleOpenGlobalEditProfile = useCallback(() => {
    setEditProfileData(null);
    setEditProfileError(null);
    setEditProfileOpen(true);
    void loadEditProfile();
  }, [loadEditProfile]);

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
    if (action.route === "plugins" && (action.pluginId || action.tab === "installed" || action.tab === "browse")) {
      router.openPluginsDeepLink({ pluginId: action.pluginId, tab: action.tab });
      return;
    }
    if (action.route === "assistant" && action.tab === "providers") {
      router.openAssistantProviders();
      return;
    }
    if (action.route === "ai-setup") {
      router.openAgentsTab("ai-setup");
      return;
    }
    if (action.route === "whats-new") {
      router.openFeedUpdatesDeepLink();
      return;
    }
    if (action.route === "feed") {
      const feedTab =
        action.tab === "feed" || action.tab === "challenges" || action.tab === "pet-vote" || action.tab === "updates"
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

  const communityUnreadCount =
    (promo.announcementSnapshot?.unreadIds.length ?? 0)
    + communityAttention.unseenEventCount;

  const primaryComposerPet = useMemo(() => {
    const primaryId = pets.defaultId || pets.companions?.primaryCompanionId || null;
    if (!primaryId) return null;
    return pets.composerPets.find((pet) => pet.id === primaryId) ?? null;
  }, [pets.composerPets, pets.defaultId, pets.companions?.primaryCompanionId]);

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
    onEditProfile: handleOpenGlobalEditProfile,
    onBuyCredits: () => credits.openBuyCredits(),
    onRetryCredits: () => void credits.refreshCredits(),
    onSignOut: () => void globalSession.logout(),
  }), [
    globalSession,
    credits,
    router.openFeedDeepLink,
    router.navigateToRoute,
    handleOpenGlobalEditProfile,
  ]);

  return (
    <AppShell
      route={router.currentRoute === "creators"
        ? router.detailReturnTarget?.route ?? "feed"
        : router.currentRoute}
      logoUrl={openPetsLogoUrl}
      companionCount={pets.state ? pets.myPets.length : null}
      whatsNewUnreadCount={communityUnreadCount}
      studioAttentionDot={studioProjects.hasUnseenResult}
      updateAvailableVersion={promo.updateStatus?.state === "available" ? promo.updateStatus.latestVersion ?? null : null}
      onOpenUpdate={promo.handleOpenUpdateModal}
      account={accountFooter}
      notificationCount={communityAttention.unreadNotifications + communityAttention.unseenEventCount}
      mainRef={mainRef}
      onNavigate={router.navigateToRoute}
    >
      {(router.petsRouteActive || router.currentRoute === "feed" || router.currentRoute === "notifications") && pets.error && (
        <div className="cc-banner">
          <PageNotice tone="error" onDismiss={() => pets.setError("")}>
            {pets.error}
          </PageNotice>
        </div>
      )}
      {unlocks.unlockNotice && (
        <div className="cc-unlock-banner" role="status" aria-live="polite">
          <IconSparkles className="cc-unlock-banner-icon" size={18} aria-hidden="true" />
          <span className="cc-unlock-banner-text">
            {unlocks.unlockNotice.kind === "outfit"
              ? t("cc.unlock.banner.outfit", { name: unlocks.unlockNotice.displayName })
              : t("cc.unlock.banner.pet", { name: unlocks.unlockNotice.displayName })}
          </span>
          <button
            type="button"
            className="cc-link-button"
            onClick={() => {
              const targetPetId = unlocks.unlockNotice!.petId;
              const isInstalled = (pets.state?.pets.installed ?? []).some((pet) => pet.id === targetPetId);
              unlocks.setUnlockNotice(null);
              openDeepLinkedPet(isInstalled ? "pets" : "get-pets", targetPetId);
            }}
          >
            {t("cc.unlock.banner.open")}
          </button>
          <button
            type="button"
            className="cc-icon-button"
            aria-label={t("common.close")}
            onClick={() => unlocks.setUnlockNotice(null)}
          >
            <IconX size={15} />
          </button>
        </div>
      )}

      {router.petsRouteActive && pets.catalogSearchState.status === "error" && pets.catalogSearchState.error && (
        <div className="cc-banner">
          <PageNotice tone="error">
            <span className="cc-banner-inline">
              <span>{pets.catalogSearchState.error}</span>
              <Button
                variant="secondary"
                size="compact"
                icon={<IconRefresh size={14} />}
                disabled={!!pets.busy}
                onClick={pets.retryCatalogSearch}
              >
                {t("common.retry")}
              </Button>
            </span>
          </PageNotice>
        </div>
      )}

      <ControlCenterRoutes
        api={api}
        t={t}
        router={router}
        globalSession={globalSession}
        attention={communityAttention}
        promo={promo}
        unlocks={unlocks}
        pets={pets}
        credits={credits}
        studioProjects={studioProjects}
        onOpenBuyCredits={credits.openBuyCredits}
        openDeepLinkedPet={openDeepLinkedPet}
        onAnnouncementAction={handleAnnouncementAction}
        onTokenHandoff={handleTokenHandoff}
      />

      <WhatsNewHost api={api} onShown={promo.claimAutoModal} onSettled={promo.handleWhatsNewSettled} />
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
      <RemoteTokenHandoffModal handoff={remoteTokenHandoff} onDismiss={() => setRemoteTokenHandoff(null)} />
      <BuyCreditsDialog
        isOpen={credits.buyOpen}
        api={api}
        balance={credits.balance}
        costs={credits.costs}
        options={credits.buyOptions}
        lastBillingEvent={credits.lastBillingEvent}
        checkoutPending={credits.checkoutPending}
        onClose={credits.closeBuyCredits}
        onCheckoutLaunched={credits.markCheckoutLaunched}
        onRefreshCredits={credits.refreshCredits}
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
      {editProfileOpen && (
        <Suspense fallback={null}>
          <EditProfileDialog
            isOpen={editProfileOpen}
            api={api}
            profile={editProfileData}
            loadingProfile={editProfileLoading}
            loadError={editProfileError}
            onRetryLoad={() => void loadEditProfile()}
            petOptions={pets.composerPets}
            primaryPet={primaryComposerPet}
            onClose={() => {
              editProfileRequestIdRef.current += 1;
              setEditProfileOpen(false);
            }}
            onSaved={(nextSession) => {
              globalSession.applySessionSnapshot(nextSession);
            }}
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
