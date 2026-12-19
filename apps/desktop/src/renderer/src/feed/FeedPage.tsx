import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  IconCheck,
  IconExternalLink,
  IconFlame,
  IconLink,
  IconLogin,
  IconLogout,
  IconNews,
  IconPlus,
  IconRefresh,
} from "@tabler/icons-react";

import type { ControlCenterFeedFilter } from "../../../control-center/control-center-route.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import type { StudioCommentTargetKind } from "../../../studio/studio-contract.js";
import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  AnnouncementSnapshot,
  ResolvedAnnouncement,
} from "../../../updates/announcements-contract.js";
import type { UpdateStatus } from "../../../updates/update-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { controlCenterApi } from "../control-center-api.js";
import { useTransientToast } from "../hooks/useTransientToast.js";
import { useI18n } from "../i18n.js";
import type { GetPetsCardPet } from "../pets/GetPetsPage.js";
import { PageHeader, PageTabs, type PageTab } from "../shell/page-kit.js";
import { FeedCommentsDialog } from "./FeedCommentsDialog.js";
import type { UpdatesCategoryFilter } from "./feed-storage.js";
import { FeedStreamTab } from "./FeedStreamTab.js";
import { FeedUpdatesTab } from "./FeedUpdatesTab.js";
import { MomentComposerDialog, type ComposerPetOption } from "./MomentComposerDialog.js";
import { StudioSignInDialog } from "./StudioSignInDialog.js";
import { useFeedTimeline } from "./use-feed-timeline.js";
import { useStudioSession } from "./use-studio-session.js";
import "../whats-new/whats-new-page.css";
import "./feed-page.css";

export interface FeedDeepLink {
  readonly filter?: ControlCenterFeedFilter;
  readonly compose?: boolean;
  readonly challengeSlug?: string;
  readonly creatorUsername?: string;
  readonly preTaggedPetId?: string;
  readonly seq: number;
}

interface FeedToastPayload {
  readonly message: string;
  readonly shareUrl?: string;
}

export function FeedPage({
  deepLink,
  onConsumeDeepLink,
  announcementSnapshot,
  updateStatus,
  motionPets,
  installedPetIds,
  installedPluginIds,
  composerPetOptions,
  installProgress,
  petInstallBusy,
  onRefreshAnnouncements,
  onMarkAnnouncementsSeen,
  onAnnouncementAction,
  onOpenUpdate,
  onInstallCatalogPet,
  onClaimCatalogPet,
  claimingTargetKey,
  onOpenPet,
  onBrowseAllPets,
  onInstallPlugin,
  onRefreshPetsState,
}: {
  readonly deepLink?: FeedDeepLink | null;
  readonly onConsumeDeepLink?: () => void;
  readonly announcementSnapshot: AnnouncementSnapshot | null;
  readonly updateStatus: UpdateStatus | null;
  readonly motionPets: readonly GetPetsCardPet[];
  readonly installedPetIds: ReadonlySet<string>;
  readonly installedPluginIds: ReadonlySet<string>;
  readonly composerPetOptions: readonly ComposerPetOption[];
  readonly installProgress: PetInstallProgress | null;
  readonly petInstallBusy: boolean;
  readonly onRefreshAnnouncements: () => Promise<void>;
  readonly onMarkAnnouncementsSeen: (ids: readonly string[]) => Promise<void>;
  readonly onAnnouncementAction: (
    post: ResolvedAnnouncement,
    action: AnnouncementAction,
    slot: AnnouncementActionSlot,
  ) => Promise<void> | void;
  readonly onOpenUpdate: () => void;
  readonly onInstallCatalogPet: (petId: string) => void;
  readonly onClaimCatalogPet?: (targetKey: string) => void;
  readonly claimingTargetKey?: string | null;
  readonly onOpenPet: (petId: string) => void;
  readonly onBrowseAllPets: () => void;
  readonly onInstallPlugin: (
    pluginId: string,
  ) => Promise<{ readonly ok: true; readonly installed: boolean } | { readonly ok: false; readonly error?: string }>;
  readonly onRefreshPetsState: () => Promise<void>;
}) {
  const { t } = useI18n();
  const api = controlCenterApi();

  const [tab, setTab] = useState<ControlCenterFeedFilter>("all");
  const [updatesFilter, setUpdatesFilter] = useState<UpdatesCategoryFilter>("all");
  const [refreshing, setRefreshing] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [commentsTarget, setCommentsTarget] = useState<{
    readonly kind: StudioCommentTargetKind;
    readonly id: string;
    readonly title: string;
  } | null>(null);
  const { toast, showToast: triggerToast } = useTransientToast<FeedToastPayload>(3_200);

  const showFeedToast = useCallback((message: string, durationMs = 3_200, shareUrl?: string) => {
    triggerToast({ message, ...(shareUrl ? { shareUrl } : {}) }, durationMs);
  }, [triggerToast]);

  const timelineRef = useRef<{
    applyHeart: (kind: "moment" | "pet" | "plugin", id: string, on: boolean) => Promise<void>;
    applyVote: (roundId: string, candidateId: number) => Promise<void>;
    loadCommunityData: () => Promise<void>;
    invalidateCommunityLoads: () => void;
  } | null>(null);

  const studio = useStudioSession({
    api,
    t,
    callbacks: {
      onReplayHeart: (kind, id, nextOn) => timelineRef.current?.applyHeart(kind, id, nextOn) ?? Promise.resolve(),
      onReplayVote: (roundId, candidateId) => timelineRef.current?.applyVote(roundId, candidateId) ?? Promise.resolve(),
      onOpenComposer: () => setComposerOpen(true),
      onSessionChangedReload: () => timelineRef.current?.loadCommunityData() ?? Promise.resolve(),
    },
  });

  const feed = useFeedTimeline({
    api,
    t,
    announcementSnapshot,
    motionPets,
    installedPetIds,
    composerPetOptions,
    signedIn: Boolean(studio.session?.signedIn),
    onMarkAnnouncementsSeen,
    onAnnouncementAction,
    onInstallPlugin,
    onRefreshPetsState,
    showToast: showFeedToast,
    onOpenSignIn: (reason, pending) => studio.openSignIn(reason, pending),
    onSelectAllTab: setTab,
  });

  timelineRef.current = {
    applyHeart: feed.applyHeart,
    applyVote: feed.applyVote,
    loadCommunityData: feed.loadCommunityData,
    invalidateCommunityLoads: feed.invalidateCommunityLoads,
  };

  // Apply deep links (e.g. legacy "whats-new" route -> Updates tab, or compose trigger)
  useEffect(() => {
    if (!deepLink) return;
    if (deepLink.filter) {
      setTab(deepLink.filter);
    }
    if (deepLink.compose) {
      if (!studio.sessionLoaded) return;
      if (studio.session?.signedIn) {
        setComposerOpen(true);
      } else {
        studio.openSignIn(t("cc.feed.auth.reasonPost"), { type: "compose" });
      }
    }
    onConsumeDeepLink?.();
  }, [deepLink, onConsumeDeepLink, studio.session?.signedIn, studio.sessionLoaded, studio.openSignIn, t]);

  async function handleRefreshAll(): Promise<void> {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([onRefreshAnnouncements(), feed.loadCommunityData(), studio.loadSession(true)]);
    } finally {
      setRefreshing(false);
    }
  }

  function handleOpenComposer(): void {
    if (!studio.session?.signedIn) {
      studio.openSignIn(t("cc.feed.auth.reasonPost"), { type: "compose" });
      return;
    }
    setComposerOpen(true);
  }

  const handleCloseComments = useCallback(() => {
    setCommentsTarget(null);
  }, []);

  const mainTabs: readonly PageTab<ControlCenterFeedFilter>[] = [
    { id: "all", label: t("cc.feed.tab.all"), icon: <IconFlame size={15} /> },
    { id: "updates", label: t("cc.feed.tab.updates"), count: feed.officialPosts.length, icon: <IconNews size={15} /> },
  ];
  const signedInAvatar = safeStudioMediaUrl(studio.session?.user?.avatarUrl ?? undefined);

  return (
    <div className="cc-page cc-feed-page">
      <PageHeader
        title={t("cc.feed.title")}
        description={t("cc.feed.description")}
        art="whats-new"
        actions={(
          <>
            <Button variant="primary" size="compact" icon={<IconPlus size={15} />} onClick={handleOpenComposer}>
              {t("cc.feed.postMoment")}
            </Button>
            <Button
              variant="secondary"
              size="compact"
              icon={<IconExternalLink size={14} />}
              onClick={() => void api.openStudioWebPath?.("/studio")}
            >
              {t("cc.feed.createInStudio")}
            </Button>
            <Button
              variant="secondary"
              size="compact"
              icon={<IconRefresh size={15} className={refreshing ? "wn-spin" : undefined} />}
              disabled={refreshing}
              onClick={() => void handleRefreshAll()}
            >
              {refreshing ? t("cc.whatsNew.refreshing") : t("cc.whatsNew.refresh")}
            </Button>
          </>
        )}
      />

      <div className="cc-feed-topbar">
        <PageTabs label={t("cc.feed.tabsLabel")} tabs={mainTabs} value={tab} onChange={setTab} />
        <div className="cc-feed-account-bar">
          {studio.session?.signedIn && studio.session.user ? (
            <div className="cc-feed-user-chip">
              {signedInAvatar ? (
                <img src={signedInAvatar} alt="" width={22} height={22} className="cc-feed-user-chip-avatar" />
              ) : (
                <span className="cc-feed-user-chip-fallback" aria-hidden="true">
                  {studio.session.user.displayName.slice(0, 1).toUpperCase()}
                </span>
              )}
              <span>@{studio.session.user.username}</span>
              <button
                type="button"
                className="cc-feed-icon-btn"
                aria-label={t("cc.feed.auth.signOut")}
                title={t("cc.feed.auth.signOut")}
                onClick={() => {
                  feed.invalidateCommunityLoads();
                  studio.logout();
                }}
              >
                <IconLogout size={14} />
              </button>
            </div>
          ) : (
            <Button
              variant="secondary"
              size="compact"
              icon={<IconLogin size={14} />}
              onClick={() => studio.openSignIn(null, null)}
            >
              {t("cc.feed.auth.signIn")}
            </Button>
          )}
        </div>
      </div>

      {toast && (
        <div className="cc-feed-toast" role="status" aria-live="polite">
          <span>
            <IconCheck size={15} aria-hidden="true" />
            {toast.message}
          </span>
          {toast.shareUrl && (
            <Button
              variant="secondary"
              size="compact"
              icon={<IconLink size={14} />}
              onClick={() => {
                const momentId = toast.shareUrl?.split("/").pop();
                if (momentId) {
                  void feed.handleCopyShareLink({ kind: "moment", id: momentId });
                }
              }}
            >
              {t("cc.feed.copyShareLink")}
            </Button>
          )}
        </div>
      )}

      {tab === "updates" ? (
        <FeedUpdatesTab
          officialPosts={feed.officialPosts}
          updatesFilter={updatesFilter}
          updateStatus={updateStatus}
          sessionNewAnnouncementIds={feed.sessionNewAnnouncementIds}
          announcementBusy={feed.announcementBusy}
          onChangeFilter={setUpdatesFilter}
          onOpenUpdate={onOpenUpdate}
          onAnnouncementAction={(item, action, slot) => void feed.handleAnnouncementCardAction(item, action, slot)}
        />
      ) : (
        <FeedStreamTab
          api={api}
          timeline={feed.timeline}
          session={studio.session}
          loading={feed.loading}
          loadingMore={feed.loadingMore}
          nextCursor={feed.nextCursor}
          communityError={feed.communityError}
          sessionNewAnnouncementIds={feed.sessionNewAnnouncementIds}
          announcementBusy={feed.announcementBusy}
          votingCandidateId={feed.votingCandidateId}
          petInstallBusy={petInstallBusy}
          installProgress={installProgress}
          claimingTargetKey={claimingTargetKey}
          effectiveInstalledPetIds={feed.effectiveInstalledPetIds}
          installedPluginIds={installedPluginIds}
          installingId={feed.installingId}
          heartBusyKey={feed.heartBusyKey}
          onRetryCommunity={() => void feed.loadCommunityData()}
          onVote={feed.handleVoteClick}
          onCopyShareLink={(target) => void feed.handleCopyShareLink(target)}
          onAnnouncementAction={(item, action, slot) => void feed.handleAnnouncementCardAction(item, action, slot)}
          onInstallCatalogPet={onInstallCatalogPet}
          onClaimCatalogPet={onClaimCatalogPet}
          onOpenPet={onOpenPet}
          onBrowseAllPets={onBrowseAllPets}
          onToggleHeart={feed.handleHeartClick}
          onOpenComments={(kind, id, title) => setCommentsTarget({ kind, id, title })}
          onInstallCommunityPet={(projectId, name) => void feed.handleInstallCommunityPet(projectId, name)}
          onInstallPlugin={(pluginId) => void feed.handleInstallPluginClick(pluginId)}
          onDeleteMoment={(momentId) => void feed.handleDeleteMoment(momentId)}
          onReport={(kind, id) => void feed.handleReport(kind, id)}
          onLoadMore={() => void feed.handleLoadMore()}
        />
      )}

      <StudioSignInDialog
        isOpen={studio.signInOpen}
        reasonMessage={studio.signInReason}
        session={studio.session}
        externalError={studio.signInExternalError}
        onClose={studio.closeSignIn}
        onStartGoogle={studio.startGoogle}
        onStartEmail={studio.startEmail}
        onVerifyEmail={studio.verifyEmail}
      />

      <MomentComposerDialog
        isOpen={composerOpen}
        suspended={studio.signInOpen}
        petOptions={feed.effectiveComposerPetOptions}
        onClose={() => setComposerOpen(false)}
        onPickImages={async (remaining) =>
          api.pickFeedImages
            ? api.pickFeedImages(remaining)
            : { ok: false, kind: "server", message: t("cc.feed.auth.errorGeneric") }
        }
        onStageBytes={async (bytes, name) =>
          api.stageFeedImageBytes
            ? api.stageFeedImageBytes({ bytes, name })
            : { ok: false, kind: "server", message: t("cc.feed.auth.errorGeneric") }
        }
        onUnstageImage={async (handle) => {
          await api.unstageFeedImage?.(handle);
        }}
        onCreateMoment={feed.handleCreateMoment}
        onRequireSignIn={studio.requireSignIn}
        onOpenStudioWeb={() => void api.openStudioWebPath?.("/studio")}
      />

      <FeedCommentsDialog
        target={commentsTarget}
        suspended={studio.signInOpen}
        signedIn={Boolean(studio.session?.signedIn)}
        onClose={handleCloseComments}
        onLoadThread={feed.handleLoadCommentThread}
        onAddComment={feed.handleAddComment}
        onDeleteComment={feed.handleDeleteComment}
        onRequireSignIn={studio.requireSignIn}
        onThreadUpdated={feed.handleCommentThreadUpdated}
      />
    </div>
  );
}
