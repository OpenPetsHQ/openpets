import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IconCheck,
  IconFlame,
  IconLink,
  IconLogin,
  IconNews,
  IconPlus,
  IconRefresh,
  IconSparkles,
  IconTrophy,
  IconX,
} from "@tabler/icons-react";

import type { ControlCenterFeedFilter } from "../../../control-center/control-center-route.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import { isPetChoiceRoundOpen, pickFeaturedActiveChallenge } from "../../../studio/feed-timeline.js";
import type {
  StudioChallengeSummary,
  StudioCommentTargetKind,
  StudioCreatorProfile,
  StudioSessionSnapshot,
} from "../../../studio/studio-contract.js";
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
import { ChallengeDetailView } from "./ChallengeDetailView.js";
import { ChallengeEnterDialog } from "./ChallengeEnterDialog.js";
import { CreatorProfileView } from "./CreatorProfileView.js";
import { EditProfileDialog } from "./EditProfileDialog.js";
import { FeedChallengesTab } from "./FeedChallengesTab.js";
import { FeedCommentsDialog } from "./FeedCommentsDialog.js";
import { FeedPetVoteTab } from "./FeedPetVoteTab.js";
import type { UpdatesCategoryFilter } from "./feed-storage.js";
import { FeedStreamTab } from "./FeedStreamTab.js";
import { FeedUpdatesTab } from "./FeedUpdatesTab.js";
import { MomentComposerDialog, type ComposerPetOption } from "./MomentComposerDialog.js";
import { NotificationBellPopover } from "./NotificationBellPopover.js";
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

type CommunityTabId = "feed" | "challenges" | "pet-vote" | "updates";

const SEEN_EVENTS_STORAGE_KEY = "openpets:community-seen-events";

interface SeenCommunityEvents {
  readonly voteRoundId?: string;
  readonly challengeSlug?: string;
}

function readSeenCommunityEvents(): SeenCommunityEvents {
  try {
    const raw = window.localStorage.getItem(SEEN_EVENTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return {
      voteRoundId: typeof parsed.voteRoundId === "string" ? parsed.voteRoundId : undefined,
      challengeSlug: typeof parsed.challengeSlug === "string" ? parsed.challengeSlug : undefined,
    };
  } catch {
    return {};
  }
}

function writeSeenCommunityEvents(next: SeenCommunityEvents): void {
  try {
    window.localStorage.setItem(SEEN_EVENTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Best-effort local persistence.
  }
}

function normalizeTabId(raw?: ControlCenterFeedFilter): CommunityTabId {
  if (raw === "challenges" || raw === "pet-vote" || raw === "updates" || raw === "feed") {
    return raw;
  }
  return "feed";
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
  primaryPetId = null,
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
  onOpenFeedbackPets,
  onCommunityAttentionChange,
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
  readonly primaryPetId?: string | null;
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
  readonly onOpenFeedbackPets?: () => void;
  readonly onCommunityAttentionChange?: (attention: {
    readonly unreadNotifications: number;
    readonly hasUnseenEvent: boolean;
  }) => void;
  readonly onInstallPlugin: (
    pluginId: string,
  ) => Promise<{ readonly ok: true; readonly installed: boolean } | { readonly ok: false; readonly error?: string }>;
  readonly onRefreshPetsState: () => Promise<void>;
}) {
  const { t } = useI18n();
  const api = controlCenterApi();

  const [tab, setTab] = useState<CommunityTabId>("feed");
  const [updatesFilter, setUpdatesFilter] = useState<UpdatesCategoryFilter>("all");
  const [activeChallengeSlug, setActiveChallengeSlug] = useState<string | null>(null);
  const [activeCreatorUsername, setActiveCreatorUsername] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerPreTaggedPetId, setComposerPreTaggedPetId] = useState<string | null>(null);
  const [composerChallengeSlug, setComposerChallengeSlug] = useState<string | null>(null);
  const [enterDialogChallenge, setEnterDialogChallenge] = useState<StudioChallengeSummary | null>(null);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<StudioCreatorProfile | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [subviewRefreshSignal, setSubviewRefreshSignal] = useState(0);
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
    findChallengeBySlug: (slug: string) => StudioChallengeSummary | null;
  } | null>(null);

  const openOwnEditProfile = useCallback(async (username: string) => {
    if (!api.getCreatorProfile) return;
    const res = await api.getCreatorProfile(username);
    if (res.ok) {
      setEditingProfile(res.data);
      setEditProfileOpen(true);
    } else {
      showFeedToast(res.message);
    }
  }, [api, showFeedToast]);

  const studio = useStudioSession({
    api,
    t,
    callbacks: {
      onReplayHeart: async (kind, id, nextOn) => {
        await timelineRef.current?.applyHeart(kind, id, nextOn);
        setSubviewRefreshSignal((n) => n + 1);
      },
      onReplayVote: (roundId, candidateId) => timelineRef.current?.applyVote(roundId, candidateId) ?? Promise.resolve(),
      onOpenComposer: (opts) => {
        setComposerPreTaggedPetId(opts?.preTaggedPetId ?? null);
        setComposerChallengeSlug(opts?.enterChallengeSlug ?? null);
        setComposerOpen(true);
      },
      onOpenChallengeEnter: (slug) => {
        const found = timelineRef.current?.findChallengeBySlug(slug);
        if (found) {
          setEnterDialogChallenge(found);
        } else {
          setActiveCreatorUsername(null);
          setActiveChallengeSlug(slug);
          setTab("challenges");
        }
      },
      onOpenEditProfile: () => {
        setSubviewRefreshSignal((n) => n + 1);
      },
      onSessionChangedReload: async () => {
        await timelineRef.current?.loadCommunityData();
        setSubviewRefreshSignal((n) => n + 1);
      },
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
    onSelectAllTab: (filter) => setTab(normalizeTabId(filter)),
  });

  const allChallenges = useMemo<readonly StudioChallengeSummary[]>(() => {
    const snap = feed.challengesSnapshot;
    if (!snap) return [];
    return [...snap.active, ...snap.upcoming, ...snap.judging, ...snap.past];
  }, [feed.challengesSnapshot]);

  timelineRef.current = {
    applyHeart: feed.applyHeart,
    applyVote: feed.applyVote,
    loadCommunityData: feed.loadCommunityData,
    invalidateCommunityLoads: feed.invalidateCommunityLoads,
    findChallengeBySlug: (slug) => allChallenges.find((item) => item.slug === slug) ?? null,
  };

  // Mark current open Pet Vote / Featured Challenge as seen on visit so the sidebar dot clears.
  const openVoteRound = useMemo(() => {
    const nowSeconds = Date.now() / 1000;
    return feed.petChoiceRounds.find((round) => isPetChoiceRoundOpen(round, nowSeconds)) ?? null;
  }, [feed.petChoiceRounds]);
  const featuredActiveChallenge = useMemo(
    () => pickFeaturedActiveChallenge(feed.challengesSnapshot?.active ?? []),
    [feed.challengesSnapshot],
  );
  const activeMomentChallenge = useMemo(() => {
    const list = feed.challengesSnapshot?.active ?? [];
    const match = list.find((item) => item.entryKinds.includes("moment") && item.category !== "photo") ?? null;
    return match ? { slug: match.slug, title: match.title } : null;
  }, [feed.challengesSnapshot]);

  useEffect(() => {
    const seen = readSeenCommunityEvents();
    const next: SeenCommunityEvents = {
      voteRoundId: openVoteRound?.id ?? seen.voteRoundId,
      challengeSlug: featuredActiveChallenge?.slug ?? seen.challengeSlug,
    };
    if (next.voteRoundId !== seen.voteRoundId || next.challengeSlug !== seen.challengeSlug) {
      writeSeenCommunityEvents(next);
    }
    onCommunityAttentionChange?.({
      unreadNotifications,
      hasUnseenEvent: false,
    });
  }, [openVoteRound?.id, featuredActiveChallenge?.slug, unreadNotifications, onCommunityAttentionChange]);

  // Apply deep links (including cold launch & lazy sign-in preserving preTaggedPetId).
  useEffect(() => {
    if (!deepLink) return;
    if (deepLink.filter) {
      setTab(normalizeTabId(deepLink.filter));
      if (!deepLink.challengeSlug) setActiveChallengeSlug(null);
      if (!deepLink.creatorUsername) setActiveCreatorUsername(null);
    }
    if (deepLink.challengeSlug) {
      setActiveCreatorUsername(null);
      setActiveChallengeSlug(deepLink.challengeSlug);
      setTab("challenges");
    }
    if (deepLink.creatorUsername) {
      setActiveChallengeSlug(null);
      setActiveCreatorUsername(deepLink.creatorUsername);
    }
    if (deepLink.compose) {
      if (!studio.sessionLoaded) return;
      if (studio.session?.signedIn) {
        setComposerPreTaggedPetId(deepLink.preTaggedPetId ?? null);
        setComposerChallengeSlug(null);
        setComposerOpen(true);
      } else {
        studio.openSignIn(t("cc.feed.auth.reasonPost"), {
          type: "compose",
          ...(deepLink.preTaggedPetId ? { preTaggedPetId: deepLink.preTaggedPetId } : {}),
        });
      }
    }
    onConsumeDeepLink?.();
  }, [deepLink, onConsumeDeepLink, studio.session?.signedIn, studio.sessionLoaded, studio.openSignIn, t]);

  const handleOpenChallenge = useCallback((slug: string) => {
    setActiveCreatorUsername(null);
    setActiveChallengeSlug(slug);
    setTab("challenges");
  }, []);

  const handleOpenCreator = useCallback((username: string) => {
    setActiveChallengeSlug(null);
    setActiveCreatorUsername(username);
  }, []);

  const handleSelectTab = useCallback((nextTab: CommunityTabId) => {
    setTab(nextTab);
    setActiveChallengeSlug(null);
    setActiveCreatorUsername(null);
  }, []);

  const handleEnterChallenge = useCallback((challenge: StudioChallengeSummary) => {
    if (!studio.session?.signedIn) {
      studio.openSignIn(t("cc.feed.auth.reasonPost"), {
        type: "enter-challenge",
        challengeSlug: challenge.slug,
      });
      return;
    }
    setEnterDialogChallenge(challenge);
  }, [studio, t]);

  const handleToggleHeartWithRefresh = useCallback((kind: "moment" | "pet" | "plugin", id: string, nextOn: boolean) => {
    if (!studio.session?.signedIn) {
      studio.openSignIn(t("cc.feed.auth.reasonHeart"), { type: "heart", kind, id, on: nextOn });
      return;
    }
    void feed.applyHeart(kind, id, nextOn).then(() => {
      setSubviewRefreshSignal((n) => n + 1);
    });
  }, [studio, feed]);

  async function handleRefreshAll(): Promise<void> {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([onRefreshAnnouncements(), feed.loadCommunityData(), studio.loadSession(true)]);
      setSubviewRefreshSignal((n) => n + 1);
    } finally {
      setRefreshing(false);
    }
  }

  function handleOpenComposer(preTagged?: string | null, challengeSlug?: string | null): void {
    if (!studio.session?.signedIn) {
      studio.openSignIn(t("cc.feed.auth.reasonPost"), {
        type: "compose",
        ...(preTagged ? { preTaggedPetId: preTagged } : {}),
        ...(challengeSlug ? { enterChallengeSlug: challengeSlug } : {}),
      });
      return;
    }
    setComposerPreTaggedPetId(preTagged ?? null);
    setComposerChallengeSlug(challengeSlug ?? null);
    setComposerOpen(true);
  }

  const handleProfileSaved = useCallback((nextSession: StudioSessionSnapshot, nextUsername: string) => {
    const oldUsername = studio.session?.user?.username;
    studio.applySessionSnapshot(nextSession);
    if (activeCreatorUsername && oldUsername && activeCreatorUsername === oldUsername && nextUsername !== oldUsername) {
      setActiveCreatorUsername(nextUsername);
    }
    setSubviewRefreshSignal((n) => n + 1);
    void feed.loadCommunityData();
  }, [studio, activeCreatorUsername, feed]);

  const handleCloseComments = useCallback(() => {
    setCommentsTarget(null);
  }, []);

  const primaryPet = useMemo(
    () => (primaryPetId ? feed.effectiveComposerPetOptions.find((pet) => pet.id === primaryPetId) ?? null : null),
    [primaryPetId, feed.effectiveComposerPetOptions],
  );

  const activeChallengesCount = feed.challengesSnapshot?.active.length ?? 0;
  const hasUnvotedBallot = Boolean(openVoteRound && openVoteRound.myVote === null);

  const mainTabs: readonly PageTab<CommunityTabId>[] = [
    { id: "feed", label: t("cc.feed.tab.feed"), icon: <IconFlame size={15} /> },
    {
      id: "challenges",
      label: t("cc.feed.tab.challenges"),
      ...(activeChallengesCount > 0 ? { count: activeChallengesCount } : {}),
      icon: <IconTrophy size={15} />,
    },
    {
      id: "pet-vote",
      label: hasUnvotedBallot ? `${t("cc.feed.tab.petVote")} •` : t("cc.feed.tab.petVote"),
      icon: <IconSparkles size={15} />,
    },
    {
      id: "updates",
      label: t("cc.feed.tab.updates"),
      count: feed.officialPosts.length,
      icon: <IconNews size={15} />,
    },
  ];
  const signedInAvatar = safeStudioMediaUrl(studio.session?.user?.avatarUrl ?? undefined);

  return (
    <div className="cc-page cc-feed-page">
      {/* Row 1: Clean header with title, Post Moment, Refresh, Bell, and Profile chip */}
      <PageHeader
        title={t("cc.feed.title")}
        description={t("cc.feed.description")}
        art="whats-new"
        actions={(
          <div className="cc-feed-header-controls">
            <Button variant="primary" size="compact" icon={<IconPlus size={15} />} onClick={() => handleOpenComposer()}>
              {t("cc.feed.postMoment")}
            </Button>
            <Button
              variant="secondary"
              size="compact"
              icon={<IconRefresh size={15} className={refreshing ? "wn-spin" : undefined} />}
              disabled={refreshing}
              aria-label={t("cc.whatsNew.refresh")}
              onClick={() => void handleRefreshAll()}
            >
              {refreshing ? t("cc.whatsNew.refreshing") : t("cc.whatsNew.refresh")}
            </Button>
            <NotificationBellPopover
              api={api}
              signedIn={Boolean(studio.session?.signedIn)}
              unreadCount={unreadNotifications}
              onUnreadCountChange={setUnreadNotifications}
              onOpenCreator={handleOpenCreator}
              onOpenChallenge={handleOpenChallenge}
              onOpenComments={(kind, id, title) => setCommentsTarget({ kind, id, title })}
              onTargetUnavailable={() => showFeedToast(t("cc.feed.notifications.targetUnavailable"))}
              onRequireSignIn={() => studio.openSignIn(null, null)}
              refreshSignal={subviewRefreshSignal}
            />
            {studio.session?.signedIn && studio.session.user ? (
              <button
                type="button"
                className="cc-feed-user-chip is-interactive"
                onClick={() => handleOpenCreator(studio.session!.user!.username)}
                aria-label={t("cc.feed.profile.openOwn")}
              >
                {signedInAvatar ? (
                  <img src={signedInAvatar} alt="" width={22} height={22} className="cc-feed-user-chip-avatar" />
                ) : (
                  <span className="cc-feed-user-chip-fallback" aria-hidden="true">
                    {studio.session.user.displayName.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span>@{studio.session.user.username}</span>
              </button>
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
        )}
      />

      {/* Row 2: Full-width 4-tab bar separated cleanly from header controls */}
      <div className="cc-feed-tabbar">
        <PageTabs label={t("cc.feed.tabsLabel")} tabs={mainTabs} value={tab} onChange={handleSelectTab} />
      </div>

      {/* Gentle non-blocking welcome banner after first-ever account creation */}
      {studio.welcomeNewAccount && studio.session?.user && (
        <div className="cc-feed-welcome-banner" role="status">
          <div className="cc-feed-welcome-copy">
            <IconSparkles size={16} aria-hidden="true" />
            <span>{t("cc.feed.welcomeBanner.body")}</span>
          </div>
          <div className="cc-feed-welcome-actions">
            <Button
              variant="primary"
              size="compact"
              onClick={() => {
                studio.dismissWelcomeNewAccount();
                void openOwnEditProfile(studio.session!.user!.username);
              }}
            >
              {t("cc.feed.welcomeBanner.cta")}
            </Button>
            <button
              type="button"
              className="cc-feed-icon-btn"
              aria-label={t("cc.feed.close")}
              onClick={studio.dismissWelcomeNewAccount}
            >
              <IconX size={15} />
            </button>
          </div>
        </div>
      )}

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

      {activeCreatorUsername ? (
        <CreatorProfileView
          api={api}
          username={activeCreatorUsername}
          installedPetIds={feed.effectiveInstalledPetIds}
          installingId={feed.installingId}
          heartBusyKey={feed.heartBusyKey}
          refreshSignal={subviewRefreshSignal}
          onBack={() => setActiveCreatorUsername(null)}
          onEditProfile={(profile) => {
            setEditingProfile(profile);
            setEditProfileOpen(true);
          }}
          onPostMoment={() => handleOpenComposer()}
          onSignOut={() => {
            feed.invalidateCommunityLoads();
            setActiveCreatorUsername(null);
            studio.logout();
          }}
          onOpenChallenge={handleOpenChallenge}
          onCopyShareLink={(target) => void feed.handleCopyShareLink(target)}
          onToggleHeart={handleToggleHeartWithRefresh}
          onOpenComments={(kind, id, title) => setCommentsTarget({ kind, id, title })}
          onDeleteMoment={(momentId) => void feed.handleDeleteMoment(momentId).then(() => setSubviewRefreshSignal((n) => n + 1))}
          onInstallCommunityPet={(projectId, name) => void feed.handleInstallCommunityPet(projectId, name)}
          onReportCreator={async (username, reason) => {
            await feed.handleReport("creator", username, reason);
          }}
        />
      ) : activeChallengeSlug ? (
        <ChallengeDetailView
          api={api}
          slug={activeChallengeSlug}
          installedPetIds={feed.effectiveInstalledPetIds}
          installingId={feed.installingId}
          heartBusyKey={feed.heartBusyKey}
          refreshSignal={subviewRefreshSignal}
          onBack={() => setActiveChallengeSlug(null)}
          onEnterChallenge={(detail) => handleEnterChallenge(detail)}
          onOpenCreator={handleOpenCreator}
          onToggleHeart={handleToggleHeartWithRefresh}
          onOpenComments={(kind, id, title) => setCommentsTarget({ kind, id, title })}
          onCopyShareLink={(target) => void feed.handleCopyShareLink(target)}
          onInstallCommunityPet={(projectId, name) => void feed.handleInstallCommunityPet(projectId, name)}
          onReport={(kind, id) => void feed.handleReport(kind, id)}
        />
      ) : tab === "challenges" ? (
        <FeedChallengesTab
          snapshot={feed.challengesSnapshot}
          loading={feed.loading}
          error={feed.communityError}
          installedPetIds={feed.effectiveInstalledPetIds}
          installingId={feed.installingId}
          onRetry={() => void feed.loadCommunityData()}
          onOpenChallenge={handleOpenChallenge}
          onEnterChallenge={handleEnterChallenge}
          onOpenCreator={handleOpenCreator}
          onCopyShareLink={(target) => void feed.handleCopyShareLink(target)}
          onInstallCommunityPet={(projectId, name) => void feed.handleInstallCommunityPet(projectId, name)}
        />
      ) : tab === "pet-vote" ? (
        <FeedPetVoteTab
          rounds={feed.petChoiceRounds}
          pastChallenges={feed.challengesSnapshot?.past ?? []}
          viewerId={studio.session?.user?.id ?? null}
          votingCandidateId={feed.votingCandidateId}
          installedPetIds={feed.effectiveInstalledPetIds}
          installingId={feed.installingId}
          onVote={feed.handleVoteClick}
          onCopyShareLink={(roundId) => void feed.handleCopyShareLink({ kind: "pet-choice", roundId })}
          onOpenRoundDetails={(roundId) =>
            void api.openStudioWebPath?.(`/studio/pet-choice?round=${encodeURIComponent(roundId)}`)
          }
          onInstallCommunityPet={(projectId, name) => void feed.handleInstallCommunityPet(projectId, name)}
          onOpenFeedbackPets={() => onOpenFeedbackPets?.()}
        />
      ) : tab === "updates" ? (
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
          onOpenChallenge={handleOpenChallenge}
          onEnterChallenge={handleEnterChallenge}
          onOpenPetVoteTab={() => handleSelectTab("pet-vote")}
          onOpenCreator={handleOpenCreator}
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
        preTaggedPetId={composerPreTaggedPetId}
        activeMomentChallenge={activeMomentChallenge}
        defaultEnterChallengeSlug={composerChallengeSlug}
        onClose={() => {
          setComposerOpen(false);
          setComposerPreTaggedPetId(null);
          setComposerChallengeSlug(null);
        }}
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

      <ChallengeEnterDialog
        isOpen={enterDialogChallenge !== null && !studio.signInOpen}
        api={api}
        challenge={enterDialogChallenge}
        myUsername={studio.session?.user?.username ?? null}
        onClose={() => setEnterDialogChallenge(null)}
        onEntered={(slug, message) => {
          showFeedToast(message);
          void feed.loadCommunityData();
          setSubviewRefreshSignal((n) => n + 1);
          setActiveChallengeSlug(slug);
          setTab("challenges");
        }}
        onOpenPostAndEnter={(slug) => handleOpenComposer(null, slug)}
        onRequireSignIn={studio.requireSignIn}
      />

      <EditProfileDialog
        isOpen={editProfileOpen && !studio.signInOpen}
        api={api}
        profile={editingProfile}
        petOptions={feed.effectiveComposerPetOptions}
        primaryPet={primaryPet}
        onClose={() => setEditProfileOpen(false)}
        onSaved={handleProfileSaved}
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
        onOpenCreator={handleOpenCreator}
      />
    </div>
  );
}
