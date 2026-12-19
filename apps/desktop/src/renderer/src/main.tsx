import React, { useCallback, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { IconSparkles, IconX } from "@tabler/icons-react";
import type { ControlCenterApi } from "../../ipc/control-center-ipc-contract.js";
import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  ResolvedAnnouncement,
} from "../../updates/announcements-contract.js";
import { AnnouncementsHost } from "./announcements/AnnouncementsHost.js";
import { Button } from "./components/ui/Button.js";
import { controlCenterApi } from "./control-center-api.js";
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
import { AppShell } from "./shell/AppShell.js";
import { ControlCenterRoutes } from "./shell/ControlCenterRoutes.js";
import { useControlCenterRouter } from "./shell/useControlCenterRouter.js";
import { usePromoDialogs } from "./shell/usePromoDialogs.js";
import { UpdateHost } from "./updates/UpdateHost.js";
import { WhatsNewHost } from "./whats-new/WhatsNewDialog.js";
import "./styles.css";
import "./shell/control-center.css";
import "./studio/studio-page.css";
import openPetsLogoUrl from "../../../assets/openpets-logo.webp";

export type { ControlCenterApi };

const api = controlCenterApi();

const RefreshIcon = () => (
  <svg className="btn-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
    <path d="M21 3v5h-5" />
    <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
    <path d="M3 21v-5h5" />
  </svg>
);

function ControlCenter() {
  const { t } = useI18n();
  const [remoteTokenHandoff, setRemoteTokenHandoff] = useState<RemoteTokenHandoffState>(null);
  const promo = usePromoDialogs(api);
  const router = useControlCenterRouter({ api });
  const credits = useStudioCredits(api);
  const studioProjects = useStudioProjects({
    api,
    signedIn: credits.signedIn,
    isStudioRoute: router.currentRoute === "studio",
  });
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
    isCommunityRoute: router.currentRoute === "feed",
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
    },
    [],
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
    + communityAttention.unreadNotifications
    + (communityAttention.hasUnseenEvent ? 1 : 0);

  return (
    <AppShell
      route={router.currentRoute}
      logoUrl={openPetsLogoUrl}
      companionCount={pets.state ? pets.myPets.length : null}
      whatsNewUnreadCount={communityUnreadCount}
      studioAttentionDot={studioProjects.hasUnseenCompletion}
      updateAvailableVersion={promo.updateStatus?.state === "available" ? promo.updateStatus.latestVersion ?? null : null}
      onOpenUpdate={promo.handleOpenUpdateModal}
      onNavigate={router.navigateToRoute}
    >
      {pets.error && <div className="error cc-banner">{pets.error}</div>}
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
            className="cc-feed-link-btn"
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
        <div className="error cc-banner flex items-center justify-between gap-3">
          <span>{pets.catalogSearchState.error}</span>
          <Button
            variant="secondary"
            size="compact"
            icon={<RefreshIcon />}
            disabled={!!pets.busy}
            onClick={pets.retryCatalogSearch}
          >
            {t("common.retry")}
          </Button>
        </div>
      )}

      <ControlCenterRoutes
        api={api}
        t={t}
        router={router}
        promo={promo}
        unlocks={unlocks}
        pets={pets}
        credits={credits}
        studioProjects={studioProjects}
        onOpenBuyCredits={credits.openBuyCredits}
        openDeepLinkedPet={openDeepLinkedPet}
        onAnnouncementAction={handleAnnouncementAction}
        onTokenHandoff={handleTokenHandoff}
        onCommunityAttentionChange={communityAttention.setAttentionFromFeed}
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
