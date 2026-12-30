import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { ControlCenterFeedFilter } from "../../../control-center/control-center-route.js";
import { composeFeedStream, findOpenPetChoiceRound } from "../../../studio/feed-timeline.js";
import type {
  FeedItem,
  PetChoiceRound,
  ShareLinkTarget,
  StudioChallengesSnapshot,
  StudioCommentTargetKind,
  StudioCommentThread,
  StudioHeartTargetKind,
  StudioReportTargetKind,
} from "../../../studio/studio-contract.js";
import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  AnnouncementSnapshot,
  ResolvedAnnouncement,
} from "../../../updates/announcements-contract.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import type { GetPetsCardPet } from "../pets/GetPetsPage.js";
import { showToast } from "../shell/toasts.js";
import { buildBundledV5Fallback } from "../whats-new/bundled-announcement.js";
import {
  applyCommentThreadUpdateToItems,
  applyHeartUpdateToItems,
  momentToFeedItem,
} from "./feed-storage.js";
import type { PendingAuthAction } from "./use-studio-session.js";

/**
 * Owns community feed loading/pagination, announcements integration, timeline
 * composition, and interactive mutations (hearts, votes, installs, moments,
 * comments, reports) for FeedPage.
 */
export function useFeedTimeline({
  api,
  t,
  announcementSnapshot,
  limitedDrops,
  signedIn,
  onMarkAnnouncementsSeen,
  onAnnouncementAction,
  onInstallPlugin,
  onRefreshPetsState,
  onOpenSignIn,
  onSelectAllTab,
}: {
  readonly api: ControlCenterApi;
  readonly t: (key: string, vars?: Record<string, string | number>) => string;
  readonly announcementSnapshot: AnnouncementSnapshot | null;
  readonly limitedDrops: readonly GetPetsCardPet[];
  readonly signedIn: boolean;
  readonly onMarkAnnouncementsSeen: (ids: readonly string[]) => Promise<void>;
  readonly onAnnouncementAction: (
    post: ResolvedAnnouncement,
    action: AnnouncementAction,
    slot: AnnouncementActionSlot,
  ) => Promise<void> | void;
  readonly onInstallPlugin: (
    pluginId: string,
  ) => Promise<{ readonly ok: true; readonly installed: boolean } | { readonly ok: false; readonly error?: string }>;
  readonly onRefreshPetsState: () => Promise<void>;
  readonly onOpenSignIn: (reason: string, pending: PendingAuthAction | null) => void;
  readonly onSelectAllTab: (filter: ControlCenterFeedFilter) => void;
}) {
  const [communityItems, setCommunityItems] = useState<readonly FeedItem[]>([]);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [petChoiceRounds, setPetChoiceRounds] = useState<readonly PetChoiceRound[]>([]);
  const [challengesSnapshot, setChallengesSnapshot] = useState<StudioChallengesSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const [communityError, setCommunityError] = useState<string | null>(null);
  const [petChoiceError, setPetChoiceError] = useState<string | null>(null);
  const [challengesError, setChallengesError] = useState<string | null>(null);
  const [announcementBusy, setAnnouncementBusy] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [heartBusyKey, setHeartBusyKey] = useState<string | null>(null);
  const [votingCandidateId, setVotingCandidateId] = useState<number | null>(null);
  const [sessionNewAnnouncementIds, setSessionNewAnnouncementIds] = useState<ReadonlySet<string>>(() => new Set());
  const [timelineNowMs, setTimelineNowMs] = useState(() => Date.now());

  const communityRequests = useLatestRequest();
  const communityLoadInFlightRef = useRef(0);
  const refreshStaleAfterMutationRef = useRef(false);
  const sessionNewAnnouncementIdsRef = useRef<Set<string>>(new Set());

  const markMutationDuringRefresh = useCallback(() => {
    if (communityLoadInFlightRef.current > 0) {
      refreshStaleAfterMutationRef.current = true;
    }
  }, []);

  const invalidateCommunityLoads = useCallback(() => {
    communityRequests.invalidate();
  }, [communityRequests]);

  const loadCommunityData = useCallback(async (): Promise<void> => {
    if (!api.listFeed) {
      setLoading(false);
      return;
    }
    const loadGen = communityRequests.begin();
    communityLoadInFlightRef.current += 1;
    refreshStaleAfterMutationRef.current = false;
    setCommunityError(null);
    setPetChoiceError(null);
    setChallengesError(null);
    let results: readonly [
      Awaited<ReturnType<NonNullable<typeof api.listFeed>>>,
      Awaited<ReturnType<NonNullable<typeof api.getPetChoice>>> | { readonly ok: false; readonly kind: "offline"; readonly message: "" },
      Awaited<ReturnType<NonNullable<typeof api.getFeedChallenges>>> | { readonly ok: false; readonly kind: "offline"; readonly message: "" },
    ];
    try {
      results = await Promise.all([
        api.listFeed({}),
        api.getPetChoice ? api.getPetChoice() : Promise.resolve({ ok: false as const, kind: "offline" as const, message: "" }),
        api.getFeedChallenges
          ? api.getFeedChallenges({ surface: "community" })
          : Promise.resolve({ ok: false as const, kind: "offline" as const, message: "" }),
      ]);
    } finally {
      communityLoadInFlightRef.current = Math.max(0, communityLoadInFlightRef.current - 1);
    }

    if (!communityRequests.isCurrent(loadGen)) {
      return;
    }

    if (refreshStaleAfterMutationRef.current) {
      refreshStaleAfterMutationRef.current = false;
      await loadCommunityData();
      return;
    }

    const [feedResult, ballotResult, challengesResult] = results;
    if (feedResult.ok) {
      setCommunityItems(feedResult.data.items);
      setNextCursor(feedResult.data.next);
      setLoadMoreFailed(false);
    } else {
      setCommunityError(feedResult.message);
    }
    if (ballotResult.ok) {
      setPetChoiceRounds(ballotResult.data.enabled ? ballotResult.data.rounds : []);
    } else if (ballotResult.message) {
      setPetChoiceError(ballotResult.message);
    }
    if (challengesResult.ok) {
      setChallengesSnapshot(challengesResult.data);
    } else if (challengesResult.message) {
      setChallengesError(challengesResult.message);
    }
    setTimelineNowMs(Date.now());
    setLoading(false);
  }, [api, communityRequests]);

  useEffect(() => {
    void loadCommunityData();
  }, [loadCommunityData]);

  const unreadAnnouncementIds = announcementSnapshot?.unreadIds ?? [];

  // Track & clear unread official announcements when viewing Community
  useEffect(() => {
    if (unreadAnnouncementIds.length === 0) return;
    let added = false;
    for (const id of unreadAnnouncementIds) {
      if (!sessionNewAnnouncementIdsRef.current.has(id)) {
        sessionNewAnnouncementIdsRef.current.add(id);
        added = true;
      }
    }
    if (added) {
      setSessionNewAnnouncementIds(new Set(sessionNewAnnouncementIdsRef.current));
    }
    void onMarkAnnouncementsSeen(unreadAnnouncementIds);
  }, [unreadAnnouncementIds, onMarkAnnouncementsSeen]);

  const officialPosts = useMemo<readonly ResolvedAnnouncement[]>(() => {
    const remote = announcementSnapshot?.feed ?? [];
    const hasRemoteV5 = remote.some(
      (item) => item.category === "release" && item.version?.replace(/^v/i, "") === "5.0.0",
    );
    if (hasRemoteV5) {
      return remote;
    }
    return [...remote, buildBundledV5Fallback(t)];
  }, [announcementSnapshot?.feed, t]);

  const entries = useMemo(
    () =>
      composeFeedStream({
        communityItems,
        petChoiceRounds,
        pastChallenges: challengesSnapshot?.past ?? [],
        limitedDrops,
      }),
    [communityItems, petChoiceRounds, challengesSnapshot, limitedDrops],
  );
  const openRound = useMemo(
    () => findOpenPetChoiceRound(petChoiceRounds, timelineNowMs / 1000),
    [petChoiceRounds, timelineNowMs],
  );

  // Take the vote down the moment it closes, even if nothing else changes.
  useEffect(() => {
    if (!openRound || openRound.closesAt === null) {
      return;
    }
    const maxTimeoutMs = 2_147_000_000;
    const delayMs = Math.max(0, openRound.closesAt * 1000 - Date.now()) + 50;
    const timer = window.setTimeout(() => setTimelineNowMs(Date.now()), Math.min(delayMs, maxTimeoutMs));
    return () => window.clearTimeout(timer);
  }, [openRound, timelineNowMs]);

  const applyHeart = useCallback(
    async (kind: StudioHeartTargetKind, id: string, nextOn: boolean) => {
      if (!api.heartFeedItem) return;
      const key = `${kind}:${id}`;
      setHeartBusyKey(key);
      const result = await api.heartFeedItem({ kind, id, on: nextOn });
      if (!communityRequests.isMounted()) return;
      setHeartBusyKey(null);
      if (!result.ok) {
        if (result.kind === "unauthorized") {
          onOpenSignIn(t("cc.feed.auth.reasonHeart"), { type: "heart", kind, id, on: nextOn });
          return;
        }
        showToast(result.message, { tone: "error" });
        return;
      }
      markMutationDuringRefresh();
      const { hearted, hearts } = result.data;
      setCommunityItems((prev) => applyHeartUpdateToItems(prev, kind, id, hearted, hearts));
    },
    [api, communityRequests, markMutationDuringRefresh, onOpenSignIn, t],
  );

  const applyVote = useCallback(
    async (roundId: string, candidateId: number) => {
      if (!api.votePetChoice) return;
      setVotingCandidateId(candidateId);
      const result = await api.votePetChoice(roundId, candidateId);
      if (!communityRequests.isMounted()) return;
      setVotingCandidateId(null);
      if (!result.ok) {
        if (result.kind === "unauthorized") {
          onOpenSignIn(t("cc.feed.auth.reasonVote"), { type: "vote", roundId, candidateId });
          return;
        }
        showToast(result.message, { tone: "error" });
        return;
      }
      markMutationDuringRefresh();
      setPetChoiceRounds((prev) => prev.map((round) => (round.id === roundId ? result.data : round)));
      showToast(t("cc.feed.ballot.voteSaved"));
    },
    [api, communityRequests, markMutationDuringRefresh, onOpenSignIn, t],
  );

  const handleLoadMore = useCallback(async () => {
    if (!api.listFeed || loadingMore || nextCursor === null) return;
    const loadGen = communityRequests.begin();
    setLoadingMore(true);
    setLoadMoreFailed(false);
    const result = await api.listFeed({ before: nextCursor });
    if (!communityRequests.isCurrent(loadGen)) {
      if (communityRequests.isMounted()) setLoadingMore(false);
      return;
    }
    setLoadingMore(false);
    if (!result.ok) {
      setLoadMoreFailed(true);
      showToast(result.message, { tone: "error" });
      return;
    }
    setCommunityItems((prev) => {
      const seen = new Set(prev.map((item) => item.id));
      const appended = result.data.items.filter((item) => !seen.has(item.id));
      return [...prev, ...appended];
    });
    setNextCursor(result.data.next);
  }, [api, loadingMore, nextCursor, communityRequests]);

  const handleHeartClick = useCallback((kind: StudioHeartTargetKind, id: string, nextOn: boolean) => {
    if (!signedIn) {
      onOpenSignIn(t("cc.feed.auth.reasonHeart"), { type: "heart", kind, id, on: nextOn });
      return;
    }
    void applyHeart(kind, id, nextOn);
  }, [signedIn, onOpenSignIn, t, applyHeart]);

  const handleVoteClick = useCallback((roundId: string, candidateId: number) => {
    if (!signedIn) {
      onOpenSignIn(t("cc.feed.auth.reasonVote"), { type: "vote", roundId, candidateId });
      return;
    }
    void applyVote(roundId, candidateId);
  }, [signedIn, onOpenSignIn, t, applyVote]);

  const handleCopyShareLink = useCallback(async (target: ShareLinkTarget) => {
    if (!api.copyFeedShareLink) return;
    const result = await api.copyFeedShareLink(target);
    if (!communityRequests.isMounted()) return;
    if (result.ok) {
      showToast(t("cc.feed.linkCopied"));
    } else {
      showToast(result.message, { tone: "error" });
    }
  }, [api, communityRequests, t]);

  const handleInstallCommunityPet = useCallback(async (projectId: string, name: string) => {
    if (!api.installFeedCommunityPet || installingId !== null) return;
    setInstallingId(`pet:${projectId}`);
    const result = await api.installFeedCommunityPet(projectId);
    if (!communityRequests.isMounted()) return;
    setInstallingId(null);
    if (!result.ok) {
      showToast(result.message, { tone: "error" });
      return;
    }
    const displayName = result.data.displayName || name;
    await onRefreshPetsState();
    showToast(t("cc.feed.petInstalledToast", { name: displayName }));
  }, [api, installingId, communityRequests, onRefreshPetsState, t]);

  const handleInstallPluginClick = useCallback(async (pluginId: string) => {
    if (installingId !== null) return;
    setInstallingId(`plugin:${pluginId}`);
    try {
      const result = await onInstallPlugin(pluginId);
      if (!communityRequests.isMounted()) return;
      if (result.ok) {
        if (result.installed) {
          showToast(t("cc.feed.pluginInstalledToast"));
        }
      } else {
        showToast(result.error || t("cc.feed.auth.errorGeneric"), { tone: "error" });
      }
    } finally {
      if (communityRequests.isMounted()) setInstallingId(null);
    }
  }, [installingId, onInstallPlugin, communityRequests, t]);

  const handleDeleteMoment = useCallback(async (momentId: string) => {
    if (!api.deleteFeedMoment) return;
    const result = await api.deleteFeedMoment(momentId);
    if (!communityRequests.isMounted()) return;
    if (!result.ok) {
      showToast(result.message, { tone: "error" });
      return;
    }
    markMutationDuringRefresh();
    setCommunityItems((prev) => prev.filter((item) => item.moment?.id !== momentId));
    showToast(t("cc.feed.momentDeleted"));
  }, [api, communityRequests, markMutationDuringRefresh, t]);

  const handleReport = useCallback(async (
    kind: StudioReportTargetKind,
    id: string,
    reason = "offensive",
  ) => {
    if (!signedIn) {
      onOpenSignIn(t("cc.feed.auth.reasonReport"), null);
      return;
    }
    if (!api.reportFeedItem) return;
    const result = await api.reportFeedItem({ kind, id, reason });
    if (!communityRequests.isMounted()) return;
    if (result.ok) {
      showToast(t("cc.feed.reportedToast"));
    } else {
      showToast(result.message, { tone: "error" });
    }
  }, [signedIn, onOpenSignIn, t, api, communityRequests]);

  const handleAnnouncementCardAction = useCallback(async (
    post: ResolvedAnnouncement,
    action: AnnouncementAction,
    slot: AnnouncementActionSlot,
  ) => {
    if (announcementBusy) return;
    setAnnouncementBusy(true);
    try {
      await onAnnouncementAction(post, action, slot);
    } finally {
      if (communityRequests.isMounted()) setAnnouncementBusy(false);
    }
  }, [announcementBusy, onAnnouncementAction, communityRequests]);

  const handleCreateMoment = useCallback(async (
    input: Parameters<NonNullable<ControlCenterApi["createFeedMoment"]>>[0] & {
      readonly enterChallengeSlug?: string;
    },
  ) => {
    if (!api.createFeedMoment) {
      return { ok: false as const, kind: "server" as const, message: t("cc.feed.auth.errorGeneric") };
    }
    const { enterChallengeSlug, ...momentPayload } = input;
    const result = await api.createFeedMoment(momentPayload);
    if (result.ok && communityRequests.isMounted()) {
      markMutationDuringRefresh();
      setCommunityItems((prev) => [momentToFeedItem(result.data.moment), ...prev]);
      onSelectAllTab("feed");
      const copyLink = {
        label: t("cc.feed.copyShareLink"),
        onClick: () => void handleCopyShareLink({ kind: "moment", id: result.data.moment.id }),
      };
      if (enterChallengeSlug && api.enterFeedChallenge) {
        const entered = await api.enterFeedChallenge(enterChallengeSlug, "moment", result.data.moment.id);
        if (!communityRequests.isMounted()) return result;
        if (entered.ok) {
          showToast(t("cc.feed.challenges.postedAndEnteredToast"), { action: copyLink });
        } else if (entered.kind === "conflict") {
          showToast(t("cc.feed.composer.postedChallengeClosedToast"), { action: copyLink });
        } else {
          showToast(t("cc.feed.composer.postedEntryFailedToast"), { action: copyLink });
        }
        void loadCommunityData();
      } else {
        showToast(t("cc.feed.composer.postedToast"), { action: copyLink });
      }
    }
    return result;
  }, [api, t, communityRequests, markMutationDuringRefresh, onSelectAllTab, loadCommunityData, handleCopyShareLink]);

  const handleLoadCommentThread = useCallback(
    async (kind: StudioCommentTargetKind, id: string) =>
      api.listFeedComments
        ? api.listFeedComments({ kind, id })
        : { ok: false as const, kind: "server" as const, message: t("cc.feed.auth.errorGeneric") },
    [api, t],
  );

  const handleAddComment = useCallback(
    async (kind: StudioCommentTargetKind, id: string, body: string) =>
      api.addFeedComment
        ? api.addFeedComment({ kind, id, body })
        : { ok: false as const, kind: "server" as const, message: t("cc.feed.auth.errorGeneric") },
    [api, t],
  );

  const handleDeleteComment = useCallback(
    async (commentId: string) =>
      api.deleteFeedComment
        ? api.deleteFeedComment(commentId)
        : { ok: false as const, kind: "server" as const, message: t("cc.feed.auth.errorGeneric") },
    [api, t],
  );

  const handleCommentThreadUpdated = useCallback(
    (kind: StudioCommentTargetKind, id: string, thread: StudioCommentThread) => {
      setCommunityItems((prev) => applyCommentThreadUpdateToItems(prev, kind, id, thread));
    },
    [],
  );

  return {
    officialPosts,
    entries,
    openRound,
    petChoiceRounds,
    challengesSnapshot,
    nextCursor,
    loading,
    loadingMore,
    loadMoreFailed,
    communityError,
    petChoiceError,
    challengesError,
    announcementBusy,
    installingId,
    heartBusyKey,
    votingCandidateId,
    sessionNewAnnouncementIds,
    invalidateCommunityLoads,
    loadCommunityData,
    applyHeart,
    applyVote,
    handleLoadMore,
    handleHeartClick,
    handleVoteClick,
    handleCopyShareLink,
    handleInstallCommunityPet,
    handleInstallPluginClick,
    handleDeleteMoment,
    handleReport,
    handleAnnouncementCardAction,
    handleCreateMoment,
    handleLoadCommentThread,
    handleAddComment,
    handleDeleteComment,
    handleCommentThreadUpdated,
  };
}
