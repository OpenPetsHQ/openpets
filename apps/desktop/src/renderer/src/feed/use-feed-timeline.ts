import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { ControlCenterFeedFilter } from "../../../control-center/control-center-route.js";
import { composeFeedTimeline } from "../../../studio/feed-timeline.js";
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
import { buildBundledV5Fallback } from "../whats-new/WhatsNewPage.js";
import {
  applyCommentThreadUpdateToItems,
  applyHeartUpdateToItems,
  momentToFeedItem,
  readInstalledCommunityMap,
  writeInstalledCommunityMap,
  type InstalledCommunityPetRecord,
} from "./feed-storage.js";
import type { ComposerPetOption } from "./MomentComposerDialog.js";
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
  motionPets,
  installedPetIds,
  composerPetOptions,
  signedIn,
  onMarkAnnouncementsSeen,
  onAnnouncementAction,
  onInstallPlugin,
  onRefreshPetsState,
  showToast,
  onOpenSignIn,
  onSelectAllTab,
}: {
  readonly api: ControlCenterApi;
  readonly t: (key: string, vars?: Record<string, string | number>) => string;
  readonly announcementSnapshot: AnnouncementSnapshot | null;
  readonly motionPets: readonly GetPetsCardPet[];
  readonly installedPetIds: ReadonlySet<string>;
  readonly composerPetOptions: readonly ComposerPetOption[];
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
  readonly showToast: (message: string, durationMs?: number, shareUrl?: string) => void;
  readonly onOpenSignIn: (reason: string, pending: PendingAuthAction | null) => void;
  readonly onSelectAllTab: (filter: ControlCenterFeedFilter) => void;
}) {
  const [communityItems, setCommunityItems] = useState<readonly FeedItem[]>([]);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [petChoiceRounds, setPetChoiceRounds] = useState<readonly PetChoiceRound[]>([]);
  const [challengesSnapshot, setChallengesSnapshot] = useState<StudioChallengesSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [communityError, setCommunityError] = useState<string | null>(null);
  const [petChoiceError, setPetChoiceError] = useState<string | null>(null);
  const [announcementBusy, setAnnouncementBusy] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [installedCommunityMap, setInstalledCommunityMap] = useState<Readonly<Record<string, InstalledCommunityPetRecord>>>(() =>
    readInstalledCommunityMap(),
  );
  const [heartBusyKey, setHeartBusyKey] = useState<string | null>(null);
  const [votingCandidateId, setVotingCandidateId] = useState<number | null>(null);
  const [sessionNewAnnouncementIds, setSessionNewAnnouncementIds] = useState<ReadonlySet<string>>(() => new Set());
  const [seenAnnouncementIdsSnapshot, setSeenAnnouncementIdsSnapshot] = useState<ReadonlySet<string> | null>(null);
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
    }
    setTimelineNowMs(Date.now());
    setLoading(false);
  }, [api, communityRequests]);

  useEffect(() => {
    void loadCommunityData();
  }, [loadCommunityData]);

  // Snapshot already-seen announcement IDs on first snapshot so Slot 0 keeps pinned unseen heroes for this visit.
  const unreadAnnouncementIds = announcementSnapshot?.unreadIds ?? [];
  useEffect(() => {
    if (!announcementSnapshot || seenAnnouncementIdsSnapshot !== null) return;
    const unreadSet = new Set(announcementSnapshot.unreadIds);
    const seen = new Set<string>();
    for (const post of announcementSnapshot.feed) {
      if (!unreadSet.has(post.id)) {
        seen.add(post.id);
      }
    }
    setSeenAnnouncementIdsSnapshot(seen);
  }, [announcementSnapshot, seenAnnouncementIdsSnapshot]);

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

  const timeline = useMemo(
    () =>
      composeFeedTimeline({
        announcements: officialPosts,
        communityItems,
        petChoiceRounds,
        motionPets,
        activeChallenges: challengesSnapshot?.active ?? [],
        pastChallenges: challengesSnapshot?.past ?? [],
        seenAnnouncementIds: seenAnnouncementIdsSnapshot ?? new Set<string>(),
        nowMs: timelineNowMs,
      }),
    [officialPosts, communityItems, petChoiceRounds, motionPets, challengesSnapshot, seenAnnouncementIdsSnapshot, timelineNowMs],
  );

  useEffect(() => {
    const heroRound = timeline.hero?.kind === "pet-choice" ? timeline.hero.round : null;
    if (!heroRound || heroRound.closesAt === null) {
      return;
    }
    const delayMs = heroRound.closesAt * 1000 - Date.now();
    if (delayMs <= 0) {
      setTimelineNowMs(Date.now());
      return;
    }
    const maxTimeoutMs = 2_147_000_000;
    const timer = window.setTimeout(() => {
      setTimelineNowMs(Date.now());
    }, Math.min(delayMs + 50, maxTimeoutMs));
    return () => window.clearTimeout(timer);
  }, [timeline.hero]);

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
        showToast(result.message);
        return;
      }
      markMutationDuringRefresh();
      const { hearted, hearts } = result.data;
      setCommunityItems((prev) => applyHeartUpdateToItems(prev, kind, id, hearted, hearts));
    },
    [api, communityRequests, markMutationDuringRefresh, onOpenSignIn, showToast, t],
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
        showToast(result.message);
        return;
      }
      markMutationDuringRefresh();
      setPetChoiceRounds((prev) => prev.map((round) => (round.id === roundId ? result.data : round)));
      showToast(t("cc.feed.ballot.voteSaved"));
    },
    [api, communityRequests, markMutationDuringRefresh, onOpenSignIn, showToast, t],
  );

  const handleLoadMore = useCallback(async () => {
    if (!api.listFeed || loadingMore || nextCursor === null) return;
    const loadGen = communityRequests.begin();
    setLoadingMore(true);
    const result = await api.listFeed({ before: nextCursor });
    if (!communityRequests.isCurrent(loadGen)) {
      if (communityRequests.isMounted()) setLoadingMore(false);
      return;
    }
    setLoadingMore(false);
    if (!result.ok) {
      showToast(result.message);
      return;
    }
    setCommunityItems((prev) => {
      const seen = new Set(prev.map((item) => item.id));
      const appended = result.data.items.filter((item) => !seen.has(item.id));
      return [...prev, ...appended];
    });
    setNextCursor(result.data.next);
  }, [api, loadingMore, nextCursor, communityRequests, showToast]);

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
    showToast(result.ok ? t("cc.feed.linkCopied") : result.message);
  }, [api, communityRequests, showToast, t]);

  const handleInstallCommunityPet = useCallback(async (projectId: string, name: string) => {
    if (!api.installFeedCommunityPet || installingId !== null) return;
    setInstallingId(`pet:${projectId}`);
    const result = await api.installFeedCommunityPet(projectId);
    if (!communityRequests.isMounted()) return;
    setInstallingId(null);
    if (!result.ok) {
      showToast(result.message);
      return;
    }
    const displayName = result.data.displayName || name;
    setInstalledCommunityMap((prev) => {
      const next = { ...prev, [projectId]: { petId: result.data.petId, displayName } };
      writeInstalledCommunityMap(next);
      return next;
    });
    await onRefreshPetsState();
    showToast(t("cc.feed.petInstalledToast", { name: displayName }));
  }, [api, installingId, communityRequests, showToast, onRefreshPetsState, t]);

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
        showToast(result.error || t("cc.feed.auth.errorGeneric"));
      }
    } finally {
      if (communityRequests.isMounted()) setInstallingId(null);
    }
  }, [installingId, onInstallPlugin, communityRequests, showToast, t]);

  const handleDeleteMoment = useCallback(async (momentId: string) => {
    if (!api.deleteFeedMoment) return;
    const result = await api.deleteFeedMoment(momentId);
    if (!communityRequests.isMounted()) return;
    if (!result.ok) {
      showToast(result.message);
      return;
    }
    markMutationDuringRefresh();
    setCommunityItems((prev) => prev.filter((item) => item.moment?.id !== momentId));
    showToast(t("cc.feed.momentDeleted"));
  }, [api, communityRequests, showToast, markMutationDuringRefresh, t]);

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
    showToast(result.ok ? t("cc.feed.reportedToast") : result.message);
  }, [signedIn, onOpenSignIn, t, api, communityRequests, showToast]);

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
      if (enterChallengeSlug && api.enterFeedChallenge) {
        const entered = await api.enterFeedChallenge(enterChallengeSlug, "moment", result.data.moment.id);
        if (!communityRequests.isMounted()) return result;
        if (entered.ok) {
          showToast(t("cc.feed.challenges.postedAndEnteredToast"), 6_000, result.data.shareUrl);
        } else if (entered.kind === "conflict") {
          showToast(t("cc.feed.composer.postedChallengeClosedToast"), 6_500, result.data.shareUrl);
        } else {
          showToast(t("cc.feed.composer.postedEntryFailedToast"), 6_500, result.data.shareUrl);
        }
        void loadCommunityData();
      } else {
        showToast(t("cc.feed.composer.postedToast"), 6_000, result.data.shareUrl);
      }
    }
    return result;
  }, [api, t, communityRequests, markMutationDuringRefresh, onSelectAllTab, showToast, loadCommunityData]);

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

  const effectiveInstalledPetIds = useMemo(() => {
    const next = new Set(installedPetIds);
    for (const [projectId, record] of Object.entries(installedCommunityMap)) {
      if (installedPetIds.has(record.petId)) {
        next.add(projectId);
      }
    }
    return next;
  }, [installedPetIds, installedCommunityMap]);

  const effectiveComposerPetOptions = useMemo<readonly ComposerPetOption[]>(() => {
    const options: ComposerPetOption[] = [...composerPetOptions];
    const seen = new Set(options.map((item) => `${item.source}:${item.id}`));
    for (const [projectId, record] of Object.entries(installedCommunityMap)) {
      if (!installedPetIds.has(record.petId)) continue;
      const key = `community:${projectId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({ id: projectId, displayName: record.displayName, source: "community" });
    }
    return options;
  }, [composerPetOptions, installedCommunityMap, installedPetIds]);

  return {
    officialPosts,
    timeline,
    petChoiceRounds,
    challengesSnapshot,
    nextCursor,
    loading,
    loadingMore,
    communityError,
    petChoiceError,
    announcementBusy,
    installingId,
    heartBusyKey,
    votingCandidateId,
    sessionNewAnnouncementIds,
    effectiveInstalledPetIds,
    effectiveComposerPetOptions,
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
