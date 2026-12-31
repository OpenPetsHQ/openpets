import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IconCheckbox,
  IconCrown,
  IconLayoutList,
  IconRefresh,
  IconTrophy,
} from "@tabler/icons-react";

import type { ControlCenterFeedFilter } from "../../../control-center/control-center-route.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import type {
  StudioChallengeSummary,
  StudioCommentTargetKind,
  StudioCreatorProfile,
  StudioLeaderboardId,
  StudioSessionSnapshot,
} from "../../../studio/studio-contract.js";
import type { ResolvedAnnouncement } from "../../../updates/announcements-contract.js";
import { controlCenterApi } from "../control-center-api.js";
import { useReloadState } from "../hooks/useReloadState.js";
import type { GlobalStudioSession } from "../hooks/useGlobalStudioSession.js";
import { useI18n } from "../i18n.js";
import type { GetPetsCardPet } from "../pets/GetPetsPage.js";
import { type PageTab, PageTabs } from "../shell/page-kit.js";
import { showToast, useErrorToast, useNewsToast } from "../shell/toasts.js";
import type { BadgeAction } from "./badge-families.js";
import { ChallengeDetailView } from "./ChallengeDetailView.js";
import { ChallengeEnterDialog } from "./ChallengeEnterDialog.js";
import { challengesForPost, isPhotoContest } from "./post-challenges.js";
import { CreatorProfileView } from "./CreatorProfileView.js";
import { EditProfileDialog } from "./EditProfileDialog.js";
import { FeedChallengesTab } from "./FeedChallengesTab.js";
import { FeedCommentsDialog } from "./FeedCommentsDialog.js";
import { FeedPetVoteTab } from "./FeedPetVoteTab.js";
import { FeedStreamTab } from "./FeedStreamTab.js";
import type { LeaderboardView } from "./leaderboard-boards.js";
import { LeaderboardTab } from "./LeaderboardTab.js";
import type { PetLinkTarget } from "./PetLink.js";
import type { ComposerPetOption } from "./composer-pet-option.js";
import { MomentComposerDialog } from "./MomentComposerDialog.js";
import { useFeedTimeline } from "./use-feed-timeline.js";
import { useStudioSession } from "./use-studio-session.js";
import "./feed-page.css";
import "./challenges.css";

interface CommentsTarget {
  readonly kind: StudioCommentTargetKind;
  readonly id: string;
  readonly title: string;
}

export interface FeedDeepLink {
  readonly filter?: ControlCenterFeedFilter;
  readonly compose?: boolean;
  readonly challengeSlug?: string;
  readonly creatorUsername?: string;
  /** Opens the profile on this tab instead of its usual first one. */
  readonly creatorTab?: "trophies";
  readonly preTaggedPetId?: string;
  readonly seq: number;
}

const FIRST_LEADERBOARD_VIEW: LeaderboardView = { board: "makers", period: "week" };

type CommunityTabId = "feed" | "challenges" | "pet-vote" | "leaderboard";

function normalizeTabId(raw?: ControlCenterFeedFilter): CommunityTabId {
  if (raw === "challenges" || raw === "pet-vote" || raw === "feed") {
    return raw;
  }
  return "feed";
}

export function FeedPage({
  globalSession,
  deepLink,
  onConsumeDeepLink,
  latestUpdate,
  limitedDrops,
  suggestedPets,
  installedPetIds,
  installedPluginIds,
  composerPetOptions,
  primaryPetId = null,
  installProgress,
  petInstallBusy,
  onOpenWhatsNew,
  onInstallCatalogPet,
  onClaimCatalogPet,
  claimingTargetKey,
  active,
  returnTo,
  onOpenPet,
  onOpenPlugin,
  onBrowseAllPets,
  onCreatePet,
  onRemixPet,
  onOpenStudio,
  onMakePlugin,
  onOpenPage,
  onTookPart,
  onOpenCreators,
  onOpenFeedbackPets,
  onInstallPlugin,
  onRefreshPetsState,
}: {
  readonly globalSession: GlobalStudioSession;
  readonly deepLink?: FeedDeepLink | null;
  readonly onConsumeDeepLink?: () => void;
  /** The latest news from OpenPets; it opens on the Notifications page. */
  readonly latestUpdate: ResolvedAnnouncement | null;
  /** Limited drops the viewer can still claim. */
  readonly limitedDrops: readonly GetPetsCardPet[];
  readonly suggestedPets: readonly GetPetsCardPet[];
  readonly installedPetIds: ReadonlySet<string>;
  readonly installedPluginIds: ReadonlySet<string>;
  readonly composerPetOptions: readonly ComposerPetOption[];
  readonly primaryPetId?: string | null;
  readonly installProgress: PetInstallProgress | null;
  readonly petInstallBusy: boolean;
  readonly onOpenWhatsNew: () => void;
  readonly onInstallCatalogPet: (petId: string) => void;
  readonly onClaimCatalogPet?: (targetKey: string) => void;
  readonly claimingTargetKey?: string | null;
  /** False while a pet or plugin page opened from here covers Community. */
  readonly active: boolean;
  /** Set when another page opened a challenge or profile here: Back leads there, not to the tabs. */
  readonly returnTo: { readonly label: string; readonly onReturn: () => void } | null;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly onOpenPlugin: (pluginId: string) => void;
  readonly onBrowseAllPets: () => void;
  readonly onCreatePet: () => void;
  readonly onRemixPet: () => void;
  readonly onOpenStudio: () => void;
  readonly onMakePlugin: () => void;
  readonly onOpenPage: (route: "pets" | "integrations" | "plugins") => void;
  /** The viewer posted, voted, commented or entered, which can earn a badge. */
  readonly onTookPart: () => void;
  readonly onOpenCreators: () => void;
  readonly onOpenFeedbackPets?: () => void;
  readonly onInstallPlugin: (
    pluginId: string,
  ) => Promise<{ readonly ok: true; readonly installed: boolean } | { readonly ok: false; readonly error?: string }>;
  readonly onRefreshPetsState: () => Promise<void>;
}) {
  const { t } = useI18n();
  const api = controlCenterApi();

  const [tab, setTab] = useReloadState<CommunityTabId>("community-tab", "feed");
  const [activeChallengeSlug, setActiveChallengeSlug] = useReloadState<string | null>("challenge", null);
  const [activeCreatorUsername, setActiveCreatorUsername] = useReloadState<string | null>("creator", null);
  /** The link that asked for one tab of a profile; its number opens that tab again when asked twice. */
  const [creatorTabLink, setCreatorTabLink] = useState<{ readonly tab: "trophies"; readonly seq: number } | null>(null);
  const [leaderboardView, setLeaderboardView] = useReloadState<LeaderboardView>("leaderboard", FIRST_LEADERBOARD_VIEW);
  const [refreshing, setRefreshing] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerPreTaggedPetId, setComposerPreTaggedPetId] = useState<string | null>(null);
  const [composerChallengeSlug, setComposerChallengeSlug] = useState<string | null>(null);
  const [enterDialogChallenge, setEnterDialogChallenge] = useState<StudioChallengeSummary | null>(null);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<StudioCreatorProfile | null>(null);
  const [subviewRefreshSignal, setSubviewRefreshSignal] = useState(0);
  const [commentsTarget, setCommentsTarget] = useState<CommentsTarget | null>(null);

  const timelineRef = useRef<{
    applyHeart: (kind: "moment" | "pet" | "plugin", id: string, on: boolean) => Promise<void>;
    applyVote: (roundId: string, candidateId: number) => Promise<void>;
    loadCommunityData: () => Promise<void>;
    invalidateCommunityLoads: () => void;
    findChallengeBySlug: (slug: string) => StudioChallengeSummary | null;
  } | null>(null);

  /** A photo contest needs a new photo, so it starts in the composer; the rest can take an earlier post. */
  const openChallengeEntry = useCallback((challenge: StudioChallengeSummary) => {
    if (!isPhotoContest(challenge)) {
      setEnterDialogChallenge(challenge);
      return;
    }
    setComposerPreTaggedPetId(null);
    setComposerChallengeSlug(challenge.slug);
    setComposerOpen(true);
  }, []);

  const openOwnEditProfile = useCallback(async (username: string) => {
    if (!api.getCreatorProfile) return;
    const res = await api.getCreatorProfile(username);
    if (res.ok) {
      setEditingProfile(res.data);
      setEditProfileOpen(true);
    } else {
      showToast(res.message, { tone: "error" });
    }
  }, [api]);

  const studio = useStudioSession({
    globalSession,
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
          openChallengeEntry(found);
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
    limitedDrops,
    signedIn: Boolean(studio.session?.signedIn),
    onInstallPlugin,
    onRefreshPetsState,
    onTookPart,
    onOpenSignIn: (reason, pending) => studio.openSignIn(reason, pending),
    onSelectAllTab: (filter) => {
      setActiveChallengeSlug(null);
      setActiveCreatorUsername(null);
      setSubviewRefreshSignal((n) => n + 1);
      setTab(normalizeTabId(filter));
    },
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

  // Worked out again when the composer opens, so a challenge that just ended is not offered.
  const postChallenges = useMemo(
    () => (composerOpen ? challengesForPost(feed.challengesSnapshot?.active ?? [], Date.now() / 1000) : []),
    [composerOpen, feed.challengesSnapshot],
  );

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
      setCreatorTabLink(deepLink.creatorTab ? { tab: deepLink.creatorTab, seq: deepLink.seq } : null);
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
    setCreatorTabLink(null);
    setActiveCreatorUsername(username);
  }, []);

  function closeDetailView(): void {
    if (returnTo) {
      returnTo.onReturn();
      return;
    }
    setActiveChallengeSlug(null);
    setActiveCreatorUsername(null);
  }

  const handleSelectTab = useCallback((nextTab: CommunityTabId) => {
    setLeaderboardView(FIRST_LEADERBOARD_VIEW);
    setTab(nextTab);
    setActiveChallengeSlug(null);
    setActiveCreatorUsername(null);
  }, []);

  /** The rank on a profile is the all-time one, so the board opens on the same order. */
  function openAllTimeLeaderboard(): void {
    handleSelectTab("leaderboard");
    setLeaderboardView({ board: "makers", period: "all" });
  }

  const handleEnterChallenge = useCallback((challenge: StudioChallengeSummary) => {
    if (!studio.session?.signedIn) {
      studio.openSignIn(t("cc.feed.auth.reasonPost"), {
        type: "enter-challenge",
        challengeSlug: challenge.slug,
      });
      return;
    }
    openChallengeEntry(challenge);
  }, [studio, t, openChallengeEntry]);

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
      await Promise.all([feed.loadCommunityData(), studio.loadSession(true)]);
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

  function handleBadgeAction(action: BadgeAction): void {
    switch (action) {
      case "create-pet":
        onCreatePet();
        return;
      case "dress-pet":
        onOpenStudio();
        return;
      case "remix-pet":
        onRemixPet();
        return;
      case "make-plugin":
        onMakePlugin();
        return;
      case "post":
        handleOpenComposer();
        return;
      case "open-feed":
        handleSelectTab("feed");
        return;
      case "pet-vote":
        handleSelectTab("pet-vote");
        return;
      case "challenges":
        handleSelectTab("challenges");
        return;
      case "leaderboard":
        handleSelectTab("leaderboard");
        return;
      case "my-pets":
        onOpenPage("pets");
        return;
      case "agents":
        onOpenPage("integrations");
        return;
      case "plugins":
        onOpenPage("plugins");
        return;
      case "share-profile":
        if (activeCreatorUsername) {
          void feed.handleCopyShareLink({ kind: "creator", username: activeCreatorUsername });
        }
    }
  }

  function climbLeaderboard(board: StudioLeaderboardId): void {
    if (board === "makers") {
      onOpenStudio();
      return;
    }
    if (board === "loved") {
      handleOpenComposer();
      return;
    }
    const username = studio.session?.user?.username;
    if (!username) {
      studio.openSignIn(t("cc.feed.auth.reasonBadges"));
      return;
    }
    setCreatorTabLink({ tab: "trophies", seq: Date.now() });
    setActiveCreatorUsername(username);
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
    () => (primaryPetId ? composerPetOptions.find((pet) => pet.id === primaryPetId) ?? null : null),
    [primaryPetId, composerPetOptions],
  );

  const newUsername = studio.welcomeNewAccount ? studio.session?.user?.username : null;
  useNewsToast(active && newUsername ? t("cc.feed.welcomeBanner.body") : null, {
    onDismiss: studio.dismissWelcomeNewAccount,
    action: {
      label: t("cc.feed.welcomeBanner.cta"),
      onClick: () => {
        if (newUsername) void openOwnEditProfile(newUsername);
      },
    },
  });

  // A tab with nothing to show says so itself; otherwise what is already there stays put.
  const tabErrors: Readonly<Record<CommunityTabId, string | null>> = {
    feed: feed.entries.length > 0 ? feed.communityError : null,
    challenges: feed.challengesSnapshot ? feed.challengesError : null,
    "pet-vote": feed.petChoiceRounds.length > 0 ? feed.petChoiceError : null,
    leaderboard: null,
  };
  useErrorToast(active && !activeCreatorUsername && !activeChallengeSlug ? tabErrors[tab] : null, {
    action: { label: t("common.retry"), onClick: () => void feed.loadCommunityData() },
  });

  const hasUnvotedBallot = feed.openRound?.myVote === null;
  const mainTabs: readonly PageTab<CommunityTabId>[] = [
    { id: "feed", label: t("cc.feed.tab.feed"), icon: <IconLayoutList /> },
    { id: "challenges", label: t("cc.feed.tab.challenges"), icon: <IconTrophy /> },
    { id: "pet-vote", label: t("cc.feed.tab.petVote"), icon: <IconCheckbox />, dot: hasUnvotedBallot },
    { id: "leaderboard", label: t("cc.feed.tab.leaderboard"), icon: <IconCrown /> },
  ];
  const inDetailView = Boolean(activeCreatorUsername || activeChallengeSlug);

  return (
    <div className="cc-page cc-feed-page">
      {!inDetailView && (
        <>
          <h1 className="cc-visually-hidden">{t("cc.feed.title")}</h1>
          <div className="cc-feed-tabbar">
            <PageTabs label={t("cc.feed.tabsLabel")} tabs={mainTabs} value={tab} onChange={handleSelectTab} />
            <button
              type="button"
              className="cc-icon-button"
              disabled={refreshing}
              aria-label={refreshing ? t("cc.whatsNew.refreshing") : t("cc.whatsNew.refresh")}
              title={refreshing ? t("cc.whatsNew.refreshing") : t("cc.whatsNew.refresh")}
              onClick={() => void handleRefreshAll()}
            >
              <IconRefresh size={15} className={refreshing ? "cc-spin" : undefined} />
            </button>
          </div>
        </>
      )}

      {activeCreatorUsername ? (
        <CreatorProfileView
          key={creatorTabLink?.seq ?? activeCreatorUsername}
          api={api}
          username={activeCreatorUsername}
          initialTab={creatorTabLink?.tab ?? null}
          activeChallenges={feed.challengesSnapshot?.active ?? []}
          installedPetIds={installedPetIds}
          installedPluginIds={installedPluginIds}
          installingId={feed.installingId}
          heartBusyKey={feed.heartBusyKey}
          refreshSignal={subviewRefreshSignal}
          active={active}
          backLabel={returnTo?.label}
          onBack={closeDetailView}
          onOpenPet={onOpenPet}
          onOpenPlugin={onOpenPlugin}
          onInstallPlugin={(pluginId) => void feed.handleInstallPluginClick(pluginId)}
          onCreatePet={onCreatePet}
          onRemixPet={onRemixPet}
          onEditProfile={(profile) => {
            setEditingProfile(profile);
            setEditProfileOpen(true);
          }}
          onPostMoment={() => handleOpenComposer()}
          onOpenChallenge={handleOpenChallenge}
          onBadgeAction={handleBadgeAction}
          onOpenLeaderboard={openAllTimeLeaderboard}
          onCopyShareLink={(target) => void feed.handleCopyShareLink(target)}
          onToggleHeart={handleToggleHeartWithRefresh}
          onOpenComments={(kind, id, title) => setCommentsTarget({ kind, id, title })}
          onDeleteMoment={(momentId) => void feed.handleDeleteMoment(momentId).then(() => setSubviewRefreshSignal((n) => n + 1))}
          onInstallCommunityPet={(projectId, name) => void feed.handleInstallCommunityPet(projectId, name)}
          onReport={(kind, id) => void feed.handleReport(kind, id)}
          onOpenCreator={handleOpenCreator}
          onReportCreator={async (username, reason) => {
            await feed.handleReport("creator", username, reason);
          }}
        />
      ) : activeChallengeSlug ? (
        <ChallengeDetailView
          api={api}
          slug={activeChallengeSlug}
          installedPetIds={installedPetIds}
          installingId={feed.installingId}
          heartBusyKey={feed.heartBusyKey}
          refreshSignal={subviewRefreshSignal}
          active={active}
          backLabel={returnTo?.label}
          onBack={closeDetailView}
          onOpenPet={onOpenPet}
          onOpenPlugin={onOpenPlugin}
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
          error={feed.challengesError}
          onRetry={() => void feed.loadCommunityData()}
          onOpenChallenge={handleOpenChallenge}
          onEnterChallenge={handleEnterChallenge}
          onOpenCreator={handleOpenCreator}
          onOpenPet={onOpenPet}
        />
      ) : tab === "pet-vote" ? (
        <FeedPetVoteTab
          rounds={feed.petChoiceRounds}
          loading={feed.loading}
          error={feed.petChoiceError}
          viewerId={studio.session?.user?.id ?? null}
          votingCandidateId={feed.votingCandidateId}
          installedPetIds={installedPetIds}
          installingId={feed.installingId}
          onRetry={() => void feed.loadCommunityData()}
          onVote={feed.handleVoteClick}
          onCopyShareLink={(roundId) => void feed.handleCopyShareLink({ kind: "pet-choice", roundId })}
          onInstallCommunityPet={(projectId, name) => void feed.handleInstallCommunityPet(projectId, name)}
          onOpenPet={onOpenPet}
          onOpenFeedbackPets={() => onOpenFeedbackPets?.()}
        />
      ) : tab === "leaderboard" ? (
        <LeaderboardTab
          api={api}
          initialView={leaderboardView}
          viewerUsername={studio.session?.user?.username ?? null}
          refreshSignal={subviewRefreshSignal}
          active={active}
          onOpenCreator={handleOpenCreator}
          onOpenPet={onOpenPet}
          onClimb={climbLeaderboard}
        />
      ) : (
        <FeedStreamTab
          api={api}
          entries={feed.entries}
          openRound={feed.openRound}
          activeChallenges={feed.challengesSnapshot?.active ?? []}
          latestUpdate={latestUpdate}
          suggestedPets={suggestedPets}
          session={studio.session}
          loading={feed.loading}
          loadingMore={feed.loadingMore}
          loadMoreFailed={feed.loadMoreFailed}
          nextCursor={feed.nextCursor}
          communityError={feed.communityError}
          petInstallBusy={petInstallBusy}
          installProgress={installProgress}
          claimingTargetKey={claimingTargetKey}
          installedPetIds={installedPetIds}
          installedPluginIds={installedPluginIds}
          installingId={feed.installingId}
          heartBusyKey={feed.heartBusyKey}
          onRetryCommunity={() => void feed.loadCommunityData()}
          onCopyShareLink={(target) => void feed.handleCopyShareLink(target)}
          onInstallCatalogPet={onInstallCatalogPet}
          onClaimCatalogPet={onClaimCatalogPet}
          onOpenPet={onOpenPet}
          onOpenPlugin={onOpenPlugin}
          onBrowseAllPets={onBrowseAllPets}
          onOpenChallenge={handleOpenChallenge}
          onOpenPetVoteTab={() => handleSelectTab("pet-vote")}
          onOpenWhatsNew={onOpenWhatsNew}
          onOpenCreators={onOpenCreators}
          onPostMoment={() => handleOpenComposer()}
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

      <MomentComposerDialog
        isOpen={composerOpen}
        suspended={studio.signInOpen}
        petOptions={composerPetOptions}
        preTaggedPetId={composerPreTaggedPetId}
        challenges={postChallenges}
        initialChallengeSlug={composerChallengeSlug}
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
        onCreateMoment={async (input) => {
          const result = await feed.handleCreateMoment(input);
          // Someone who came from a challenge goes back to it, to see their entry there.
          if (result.ok && input.challenge && input.challenge.slug === composerChallengeSlug) {
            handleOpenChallenge(input.challenge.slug);
          }
          return result;
        }}
        onRequireSignIn={studio.requireSignIn}
      />

      <ChallengeEnterDialog
        isOpen={enterDialogChallenge !== null && !studio.signInOpen}
        api={api}
        challenge={enterDialogChallenge}
        myUsername={studio.session?.user?.username ?? null}
        onClose={() => setEnterDialogChallenge(null)}
        onEntered={(slug, message) => {
          showToast(message);
          onTookPart();
          void feed.loadCommunityData();
          setSubviewRefreshSignal((n) => n + 1);
          setActiveChallengeSlug(slug);
          setTab("challenges");
        }}
        onCreatePet={onCreatePet}
        onOpenPostAndEnter={(slug) => handleOpenComposer(null, slug)}
        onRequireSignIn={studio.requireSignIn}
      />

      <EditProfileDialog
        isOpen={editProfileOpen && !studio.signInOpen}
        api={api}
        profile={editingProfile}
        petOptions={composerPetOptions}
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
