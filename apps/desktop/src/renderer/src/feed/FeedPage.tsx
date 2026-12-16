import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IconArrowUpCircle,
  IconCheck,
  IconDownload,
  IconExternalLink,
  IconFlame,
  IconGift,
  IconLink,
  IconLogin,
  IconLogout,
  IconNews,
  IconPlus,
  IconRefresh,
  IconSparkles,
  IconTrophy,
} from "@tabler/icons-react";

import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  AnnouncementCategory,
  AnnouncementSnapshot,
  ResolvedAnnouncement,
} from "../../../updates/announcements-contract.js";
import type { ControlCenterFeedFilter } from "../../../control-center/control-center-route.js";
import { composeFeedTimeline } from "../../../studio/feed-timeline.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import type {
  FeedItem,
  FeedMoment,
  PetChoiceRound,
  ShareLinkTarget,
  StudioChallengeSummary,
  StudioComment,
  StudioCommentTargetKind,
  StudioCommentThread,
  StudioHeartTargetKind,
  StudioReportTargetKind,
  StudioSessionSnapshot,
} from "../../../studio/studio-contract.js";
import type { UpdateStatus } from "../../../updates/update-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { controlCenterApi } from "../control-center-api.js";
import { useI18n } from "../i18n.js";
import type { GetPetsCardPet } from "../pets/GetPetsPage.js";
import { PageHeader, PageNotice, PageTabs, type PageTab } from "../shell/page-kit.js";
import { AnnouncementFeedCard, buildBundledV5Fallback } from "../whats-new/WhatsNewPage.js";
import { FeedBallotCard } from "./FeedBallotCard.js";
import { FeedCommentsDialog } from "./FeedCommentsDialog.js";
import { FeedItemCard } from "./FeedItemCard.js";
import { MomentComposerDialog, type ComposerPetOption } from "./MomentComposerDialog.js";
import { MotionDropsCard } from "./MotionDropsCard.js";
import { StudioSignInDialog } from "./StudioSignInDialog.js";
import "../whats-new/whats-new-page.css";
import "./feed-page.css";

type UpdatesCategoryFilter = "all" | "releases" | "pets" | "plugins" | "events";

type PendingAuthAction =
  | { readonly type: "heart"; readonly kind: StudioHeartTargetKind; readonly id: string; readonly on: boolean }
  | { readonly type: "vote"; readonly roundId: string; readonly candidateId: number }
  | { readonly type: "compose" };

export interface FeedDeepLink {
  readonly filter?: ControlCenterFeedFilter;
  readonly compose?: boolean;
  readonly seq: number;
}

function matchesUpdatesFilter(category: AnnouncementCategory, filter: UpdatesCategoryFilter): boolean {
  if (filter === "all") return true;
  if (filter === "releases") return category === "release";
  if (filter === "pets") return category === "pet" || category === "outfit";
  if (filter === "plugins") return category === "plugin";
  return category === "event" || category === "feature";
}

const installedCommunityMapStorageKey = "openpets:feed-installed-community-pets";

interface InstalledCommunityPetRecord {
  readonly petId: string;
  readonly displayName: string;
}

function readInstalledCommunityMap(): Record<string, InstalledCommunityPetRecord> {
  try {
    const raw = window.localStorage.getItem(installedCommunityMapStorageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, InstalledCommunityPetRecord> = {};
    for (const [projectId, value] of Object.entries(parsed)) {
      if (
        value
        && typeof value === "object"
        && typeof (value as Record<string, unknown>).petId === "string"
        && typeof (value as Record<string, unknown>).displayName === "string"
      ) {
        result[projectId] = {
          petId: (value as Record<string, string>).petId,
          displayName: (value as Record<string, string>).displayName,
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeInstalledCommunityMap(map: Readonly<Record<string, InstalledCommunityPetRecord>>): void {
  try {
    window.localStorage.setItem(installedCommunityMapStorageKey, JSON.stringify(map));
  } catch {
    // Best-effort local persistence.
  }
}

function momentToFeedItem(moment: FeedMoment): FeedItem {
  return {
    id: Math.floor(Date.now() / 1000) * 1000 + Math.floor(Math.random() * 1000),
    kind: "moment",
    createdAt: moment.createdAt,
    actor: moment.author,
    data: {},
    comments: { count: moment.comments, preview: [] },
    moment,
  };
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
  const { t, locale } = useI18n();
  const api = controlCenterApi();

  const [tab, setTab] = useState<ControlCenterFeedFilter>("all");
  const [updatesFilter, setUpdatesFilter] = useState<UpdatesCategoryFilter>("all");
  const [session, setSession] = useState<StudioSessionSnapshot | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(!api.getStudioSession);
  const [communityItems, setCommunityItems] = useState<readonly FeedItem[]>([]);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [petChoiceRounds, setPetChoiceRounds] = useState<readonly PetChoiceRound[]>([]);
  const [activeChallenge, setActiveChallenge] = useState<StudioChallengeSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [communityError, setCommunityError] = useState<string | null>(null);
  const [announcementBusy, setAnnouncementBusy] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [installedCommunityMap, setInstalledCommunityMap] = useState<Readonly<Record<string, InstalledCommunityPetRecord>>>(() =>
    readInstalledCommunityMap(),
  );
  const [heartBusyKey, setHeartBusyKey] = useState<string | null>(null);
  const [votingCandidateId, setVotingCandidateId] = useState<number | null>(null);

  const [signInOpen, setSignInOpen] = useState(false);
  const [signInReason, setSignInReason] = useState<string | null>(null);
  const [signInExternalError, setSignInExternalError] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [commentsTarget, setCommentsTarget] = useState<{
    readonly kind: StudioCommentTargetKind;
    readonly id: string;
    readonly title: string;
  } | null>(null);
  const [toast, setToast] = useState<{ readonly message: string; readonly shareUrl?: string } | null>(null);

  const mountedRef = useRef(true);
  const pendingActionRef = useRef<PendingAuthAction | null>(null);
  const communityLoadGenRef = useRef(0);
  const communityLoadInFlightRef = useRef(0);
  const refreshStaleAfterMutationRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const sessionNewAnnouncementIdsRef = useRef<Set<string>>(new Set());
  const [sessionNewAnnouncementIds, setSessionNewAnnouncementIds] = useState<ReadonlySet<string>>(() => new Set());
  const [timelineNowMs, setTimelineNowMs] = useState(() => Date.now());

  const showToast = useCallback((message: string, shareUrl?: string) => {
    setToast({ message, ...(shareUrl ? { shareUrl } : {}) });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, shareUrl ? 6_000 : 3_200);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const loadSession = useCallback(async (refresh = false): Promise<StudioSessionSnapshot | null> => {
    if (!api.getStudioSession) {
      setSessionLoaded(true);
      return null;
    }
    try {
      const next = await api.getStudioSession(refresh);
      setSession(next);
      return next;
    } finally {
      setSessionLoaded(true);
    }
  }, [api]);

  const loadCommunityData = useCallback(async (): Promise<void> => {
    if (!api.listFeed) {
      setLoading(false);
      return;
    }
    const loadGen = ++communityLoadGenRef.current;
    communityLoadInFlightRef.current += 1;
    refreshStaleAfterMutationRef.current = false;
    setCommunityError(null);
    let results: readonly [
      Awaited<ReturnType<NonNullable<typeof api.listFeed>>>,
      Awaited<ReturnType<NonNullable<typeof api.getPetChoice>>> | { readonly ok: false; readonly kind: "offline"; readonly message: "" },
      Awaited<ReturnType<NonNullable<typeof api.getFeedChallenges>>> | { readonly ok: false; readonly kind: "offline"; readonly message: "" },
    ];
    try {
      results = await Promise.all([
        api.listFeed({}),
        api.getPetChoice ? api.getPetChoice() : Promise.resolve({ ok: false as const, kind: "offline" as const, message: "" }),
        api.getFeedChallenges ? api.getFeedChallenges() : Promise.resolve({ ok: false as const, kind: "offline" as const, message: "" }),
      ]);
    } finally {
      communityLoadInFlightRef.current = Math.max(0, communityLoadInFlightRef.current - 1);
    }

    if (!mountedRef.current || loadGen !== communityLoadGenRef.current) {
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
    }
    if (challengesResult.ok) {
      setActiveChallenge(challengesResult.data.active[0] ?? null);
    }
    setTimelineNowMs(Date.now());
    setLoading(false);
  }, [api]);

  const markMutationDuringRefresh = useCallback(() => {
    if (communityLoadInFlightRef.current > 0) {
      refreshStaleAfterMutationRef.current = true;
    }
  }, []);

  useEffect(() => {
    void loadSession(false);
    void loadCommunityData();
  }, [loadSession, loadCommunityData]);

  // Apply deep links (e.g. legacy "whats-new" route -> Updates tab, or compose trigger)
  useEffect(() => {
    if (!deepLink) return;
    if (deepLink.filter) {
      setTab(deepLink.filter);
    }
    if (deepLink.compose) {
      if (!sessionLoaded) {
        return;
      }
      if (session?.signedIn) {
        setComposerOpen(true);
      } else {
        pendingActionRef.current = { type: "compose" };
        setSignInReason(t("cc.feed.auth.reasonPost"));
        setSignInOpen(true);
      }
    }
    onConsumeDeepLink?.();
  }, [deepLink, onConsumeDeepLink, session?.signedIn, sessionLoaded, t]);

  // Track & clear unread official announcements when viewing Feed
  const unreadAnnouncementIds = announcementSnapshot?.unreadIds ?? [];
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
        activeChallenge,
        nowMs: timelineNowMs,
      }),
    [officialPosts, communityItems, petChoiceRounds, motionPets, activeChallenge, timelineNowMs],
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
      setHeartBusyKey(null);
      if (!result.ok) {
        if (result.kind === "unauthorized") {
          pendingActionRef.current = { type: "heart", kind, id, on: nextOn };
          setSignInReason(t("cc.feed.auth.reasonHeart"));
          setSignInOpen(true);
          return;
        }
        showToast(result.message);
        return;
      }
      markMutationDuringRefresh();
      const { hearted, hearts } = result.data;
      setCommunityItems((prev) =>
        prev.map((item) => {
          if (kind === "moment" && item.moment?.id === id) {
            return { ...item, moment: { ...item.moment, hearted, hearts } };
          }
          if (kind === "pet" && item.pet?.id === id) {
            return { ...item, pet: { ...item.pet, hearted, hearts } };
          }
          if (kind === "plugin" && item.plugin?.id === id) {
            return { ...item, plugin: { ...item.plugin, hearted, hearts } };
          }
          return item;
        }),
      );
    },
    [api, markMutationDuringRefresh, showToast, t],
  );

  const applyVote = useCallback(
    async (roundId: string, candidateId: number) => {
      if (!api.votePetChoice) return;
      setVotingCandidateId(candidateId);
      const result = await api.votePetChoice(roundId, candidateId);
      setVotingCandidateId(null);
      if (!result.ok) {
        if (result.kind === "unauthorized") {
          pendingActionRef.current = { type: "vote", roundId, candidateId };
          setSignInReason(t("cc.feed.auth.reasonVote"));
          setSignInOpen(true);
          return;
        }
        showToast(result.message);
        return;
      }
      markMutationDuringRefresh();
      setPetChoiceRounds((prev) => prev.map((round) => (round.id === roundId ? result.data : round)));
      showToast(t("cc.feed.ballot.voteSaved"));
    },
    [api, markMutationDuringRefresh, showToast, t],
  );

  // Listen for main-process Studio session updates (including Google OAuth deep-link completion)
  useEffect(() => {
    if (!api.onStudioSessionChanged) return;
    return api.onStudioSessionChanged(() => {
      void (async () => {
        const updated = await loadSession(false);
        if (updated?.signedIn) {
          setSignInOpen(false);
          setSignInExternalError(null);
          const pending = pendingActionRef.current;
          pendingActionRef.current = null;
          if (pending?.type === "heart") {
            await applyHeart(pending.kind, pending.id, pending.on);
          } else if (pending?.type === "vote") {
            await applyVote(pending.roundId, pending.candidateId);
          } else if (pending?.type === "compose") {
            setComposerOpen(true);
          }
        }
        await loadCommunityData();
      })();
    });
  }, [api, loadSession, loadCommunityData, applyHeart, applyVote]);

  useEffect(() => {
    if (!api.onStudioAuthError) return;
    return api.onStudioAuthError((message) => {
      setSignInExternalError(message);
      setSignInOpen(true);
    });
  }, [api]);

  async function handleRefreshAll(): Promise<void> {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([onRefreshAnnouncements(), loadCommunityData(), loadSession(true)]);
    } finally {
      setRefreshing(false);
    }
  }

  async function handleLoadMore(): Promise<void> {
    if (!api.listFeed || loadingMore || nextCursor === null) return;
    const loadGen = communityLoadGenRef.current;
    setLoadingMore(true);
    const result = await api.listFeed({ before: nextCursor });
    if (loadGen !== communityLoadGenRef.current) {
      setLoadingMore(false);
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
  }

  function handleHeartClick(kind: StudioHeartTargetKind, id: string, nextOn: boolean): void {
    if (!session?.signedIn) {
      pendingActionRef.current = { type: "heart", kind, id, on: nextOn };
      setSignInReason(t("cc.feed.auth.reasonHeart"));
      setSignInOpen(true);
      return;
    }
    void applyHeart(kind, id, nextOn);
  }

  function handleVoteClick(roundId: string, candidateId: number): void {
    if (!session?.signedIn) {
      pendingActionRef.current = { type: "vote", roundId, candidateId };
      setSignInReason(t("cc.feed.auth.reasonVote"));
      setSignInOpen(true);
      return;
    }
    void applyVote(roundId, candidateId);
  }

  function handleOpenComposer(): void {
    if (!session?.signedIn) {
      pendingActionRef.current = { type: "compose" };
      setSignInReason(t("cc.feed.auth.reasonPost"));
      setSignInOpen(true);
      return;
    }
    setComposerOpen(true);
  }

  async function handleCopyShareLink(target: ShareLinkTarget): Promise<void> {
    if (!api.copyFeedShareLink) return;
    const result = await api.copyFeedShareLink(target);
    if (!result.ok) {
      showToast(result.message);
      return;
    }
    showToast(t("cc.feed.linkCopied"));
  }

  async function handleInstallCommunityPet(projectId: string, name: string): Promise<void> {
    if (!api.installFeedCommunityPet || installingId !== null) return;
    setInstallingId(`pet:${projectId}`);
    const result = await api.installFeedCommunityPet(projectId);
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
  }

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

  async function handleInstallPluginClick(pluginId: string): Promise<void> {
    if (installingId !== null) return;
    setInstallingId(`plugin:${pluginId}`);
    try {
      const result = await onInstallPlugin(pluginId);
      if (result.ok) {
        if (result.installed) {
          showToast(t("cc.feed.pluginInstalledToast"));
        }
      } else {
        showToast(result.error || t("cc.feed.auth.errorGeneric"));
      }
    } finally {
      setInstallingId(null);
    }
  }

  async function handleDeleteMoment(momentId: string): Promise<void> {
    if (!api.deleteFeedMoment) return;
    const result = await api.deleteFeedMoment(momentId);
    if (!result.ok) {
      showToast(result.message);
      return;
    }
    markMutationDuringRefresh();
    setCommunityItems((prev) => prev.filter((item) => item.moment?.id !== momentId));
    showToast(t("cc.feed.momentDeleted"));
  }

  async function handleReport(kind: StudioReportTargetKind, id: string): Promise<void> {
    if (!session?.signedIn) {
      setSignInReason(t("cc.feed.auth.reasonReport"));
      setSignInOpen(true);
      return;
    }
    if (!api.reportFeedItem) return;
    const result = await api.reportFeedItem({ kind, id, reason: "inappropriate" });
    if (!result.ok) {
      showToast(result.message);
      return;
    }
    showToast(t("cc.feed.reportedToast"));
  }

  async function handleAnnouncementCardAction(
    post: ResolvedAnnouncement,
    action: AnnouncementAction,
    slot: AnnouncementActionSlot,
  ): Promise<void> {
    if (announcementBusy) return;
    setAnnouncementBusy(true);
    try {
      await onAnnouncementAction(post, action, slot);
    } finally {
      setAnnouncementBusy(false);
    }
  }

  const updatesCategoryTabs = useMemo<readonly PageTab<UpdatesCategoryFilter>[]>(() => {
    const counts = {
      all: officialPosts.length,
      releases: officialPosts.filter((p) => matchesUpdatesFilter(p.category, "releases")).length,
      pets: officialPosts.filter((p) => matchesUpdatesFilter(p.category, "pets")).length,
      plugins: officialPosts.filter((p) => matchesUpdatesFilter(p.category, "plugins")).length,
      events: officialPosts.filter((p) => matchesUpdatesFilter(p.category, "events")).length,
    };
    const items: PageTab<UpdatesCategoryFilter>[] = [{ id: "all", label: t("cc.whatsNew.filter.all"), count: counts.all }];
    if (counts.releases > 0) items.push({ id: "releases", label: t("cc.whatsNew.filter.releases"), count: counts.releases });
    if (counts.pets > 0) items.push({ id: "pets", label: t("cc.whatsNew.filter.pets"), count: counts.pets });
    if (counts.plugins > 0) items.push({ id: "plugins", label: t("cc.whatsNew.filter.plugins"), count: counts.plugins });
    if (counts.events > 0) items.push({ id: "events", label: t("cc.whatsNew.filter.events"), count: counts.events });
    return items;
  }, [officialPosts, t]);

  const activeUpdatesFilter: UpdatesCategoryFilter = updatesCategoryTabs.some((tItem) => tItem.id === updatesFilter)
    ? updatesFilter
    : "all";
  const visibleOfficialPosts = useMemo(
    () => officialPosts.filter((post) => matchesUpdatesFilter(post.category, activeUpdatesFilter)),
    [officialPosts, activeUpdatesFilter],
  );

  const mainTabs: readonly PageTab<ControlCenterFeedFilter>[] = [
    { id: "all", label: t("cc.feed.tab.all"), icon: <IconFlame size={15} /> },
    { id: "updates", label: t("cc.feed.tab.updates"), count: officialPosts.length, icon: <IconNews size={15} /> },
  ];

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
      const nextCount = thread.count;
      const nextPreview = thread.comments.filter((comment) => !comment.deleted).slice(0, 2);
      const samePreview = (left: readonly StudioComment[], right: readonly StudioComment[]): boolean =>
        left.length === right.length
        && left.every((entry, index) => entry.id === right[index]?.id && entry.body === right[index]?.body);

      setCommunityItems((prev) => {
        let changed = false;
        const next = prev.map((item) => {
          if (kind === "moment" && item.moment?.id === id) {
            if (
              item.moment.comments === nextCount
              && item.comments.count === nextCount
              && samePreview(item.comments.preview, nextPreview)
            ) {
              return item;
            }
            changed = true;
            return {
              ...item,
              moment: { ...item.moment, comments: nextCount },
              comments: { count: nextCount, preview: nextPreview },
            };
          }
          if (kind === "pet" && item.pet?.id === id) {
            if (
              item.pet.comments === nextCount
              && item.comments.count === nextCount
              && samePreview(item.comments.preview, nextPreview)
            ) {
              return item;
            }
            changed = true;
            return {
              ...item,
              pet: { ...item.pet, comments: nextCount },
              comments: { count: nextCount, preview: nextPreview },
            };
          }
          return item;
        });
        return changed ? next : prev;
      });
    },
    [],
  );

  const handleRequireModalSignIn = useCallback((reason: string) => {
    pendingActionRef.current = null;
    setSignInReason(reason);
    setSignInOpen(true);
  }, []);

  const handleCloseComments = useCallback(() => {
    setCommentsTarget(null);
  }, []);

  const updateAvailable = updateStatus?.state === "available" && Boolean(updateStatus.latestVersion);
  const signedInAvatar = safeStudioMediaUrl(session?.user?.avatarUrl ?? undefined);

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
          {session?.signedIn && session.user ? (
            <div className="cc-feed-user-chip">
              {signedInAvatar ? (
                <img src={signedInAvatar} alt="" width={22} height={22} className="cc-feed-user-chip-avatar" />
              ) : (
                <span className="cc-feed-user-chip-fallback" aria-hidden="true">
                  {session.user.displayName.slice(0, 1).toUpperCase()}
                </span>
              )}
              <span>@{session.user.username}</span>
              <button
                type="button"
                className="cc-feed-icon-btn"
                aria-label={t("cc.feed.auth.signOut")}
                title={t("cc.feed.auth.signOut")}
                onClick={() => {
                  communityLoadGenRef.current += 1;
                  void api.logoutStudio?.().then((next) => {
                    setSession(next);
                    void loadCommunityData();
                  });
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
              onClick={() => {
                setSignInReason(null);
                setSignInExternalError(null);
                setSignInOpen(true);
              }}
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
                  void handleCopyShareLink({ kind: "moment", id: momentId });
                }
              }}
            >
              {t("cc.feed.copyShareLink")}
            </Button>
          )}
        </div>
      )}

      {tab === "updates" ? (
        <div className="cc-feed-updates-view">
          {updateAvailable && updateStatus && (
            <section
              className="wn-update-card"
              aria-label={t("cc.whatsNew.updateReadyTitle", { version: updateStatus.latestVersion ?? "" })}
            >
              <div className="wn-update-card-icon" aria-hidden="true">
                <IconArrowUpCircle size={22} />
              </div>
              <div className="wn-update-card-copy">
                <strong>{t("cc.whatsNew.updateReadyTitle", { version: updateStatus.latestVersion ?? "" })}</strong>
                <p>{updateStatus.summary || t("cc.whatsNew.updateReadyBody")}</p>
              </div>
              <Button variant="primary" size="compact" icon={<IconDownload size={15} />} onClick={onOpenUpdate}>
                {t("cc.whatsNew.viewUpdate")}
              </Button>
            </section>
          )}

          {updatesCategoryTabs.length > 1 && (
            <div className="wn-tabs-wrap">
              <PageTabs
                tabs={updatesCategoryTabs}
                value={activeUpdatesFilter}
                onChange={setUpdatesFilter}
                label={t("cc.whatsNew.filtersLabel")}
              />
            </div>
          )}

          {visibleOfficialPosts.length === 0 ? (
            <div className="wn-empty">
              <span className="wn-empty-icon" aria-hidden="true">
                <IconGift size={22} />
              </span>
              <strong>{t("cc.whatsNew.emptyTitle")}</strong>
              <p>{t("cc.whatsNew.emptyBody")}</p>
            </div>
          ) : (
            <div className="wn-feed">
              {visibleOfficialPosts.map((post) => (
                <AnnouncementFeedCard
                  key={post.id}
                  post={post}
                  isNew={sessionNewAnnouncementIds.has(post.id)}
                  locale={locale}
                  busy={announcementBusy}
                  onAction={(item, action, slot) => void handleAnnouncementCardAction(item, action, slot)}
                />
              ))}
            </div>
          )}

          <footer className="wn-footer">
            <IconSparkles size={14} aria-hidden="true" />
            <span>{t("cc.whatsNew.footerNote")}</span>
          </footer>
        </div>
      ) : (
        <div className="cc-feed-stream">
          {communityError && (
            <PageNotice tone="warning">
              <div className="cc-feed-offline-notice">
                <span>{communityError}</span>
                <Button variant="secondary" size="compact" onClick={() => void loadCommunityData()}>
                  {t("cc.feed.retry")}
                </Button>
              </div>
            </PageNotice>
          )}

          {/* Max ONE top hero: active Pet Choice ballot OR pinned official announcement */}
          {timeline.hero?.kind === "pet-choice" && (
            <FeedBallotCard
              round={timeline.hero.round}
              viewerId={session?.user?.id ?? null}
              votingCandidateId={votingCandidateId}
              onVote={handleVoteClick}
              onCopyShareLink={(roundId) => void handleCopyShareLink({ kind: "pet-choice", roundId })}
              onOpenDetails={(roundId) => void api.openStudioWebPath?.(`/studio/pet-choice?round=${encodeURIComponent(roundId)}`)}
            />
          )}

          {timeline.hero?.kind === "announcement" && (
            <AnnouncementFeedCard
              post={timeline.hero.post}
              isNew={sessionNewAnnouncementIds.has(timeline.hero.post.id)}
              locale={locale}
              busy={announcementBusy}
              onAction={(item, action, slot) => void handleAnnouncementCardAction(item, action, slot)}
            />
          )}

          {loading && timeline.entries.length === 0 ? (
            <div className="cc-feed-loading">{t("cc.feed.loading")}</div>
          ) : (
            timeline.entries.map((entry) => {
              if (entry.kind === "announcement") {
                return (
                  <AnnouncementFeedCard
                    key={entry.key}
                    post={entry.post}
                    isNew={sessionNewAnnouncementIds.has(entry.post.id)}
                    locale={locale}
                    busy={announcementBusy}
                    onAction={(item, action, slot) => void handleAnnouncementCardAction(item, action, slot)}
                  />
                );
              }
              if (entry.kind === "pet-choice-result") {
                return (
                  <FeedBallotCard
                    key={entry.key}
                    round={entry.round}
                    viewerId={session?.user?.id ?? null}
                    votingCandidateId={votingCandidateId}
                    onVote={handleVoteClick}
                    onCopyShareLink={(roundId) => void handleCopyShareLink({ kind: "pet-choice", roundId })}
                    onOpenDetails={(roundId) =>
                      void api.openStudioWebPath?.(`/studio/pet-choice?round=${encodeURIComponent(roundId)}`)
                    }
                  />
                );
              }
              if (entry.kind === "motion-drops") {
                return (
                  <MotionDropsCard
                    key={entry.key}
                    pets={entry.pets}
                    busy={petInstallBusy}
                    installProgress={installProgress}
                    claimingTargetKey={claimingTargetKey ?? null}
                    onInstallPet={onInstallCatalogPet}
                    onClaimPet={onClaimCatalogPet}
                    onOpenPet={onOpenPet}
                    onCopyShareLink={(petId) => void handleCopyShareLink({ kind: "catalog-pet", id: petId })}
                    onBrowseAll={onBrowseAllPets}
                  />
                );
              }
              if (entry.kind === "challenge") {
                return (
                  <section key={entry.key} className="cc-feed-challenge-card">
                    <div className="cc-feed-challenge-copy">
                      <span className="cc-feed-eyebrow is-challenge">
                        <IconTrophy size={13} aria-hidden="true" />
                        {t("cc.feed.challenge.badge")}
                      </span>
                      <h3>{entry.challenge.title}</h3>
                      {entry.challenge.description && <p>{entry.challenge.description}</p>}
                    </div>
                    <div className="cc-feed-challenge-actions">
                      <Button
                        variant="primary"
                        size="compact"
                        icon={<IconExternalLink size={14} />}
                        onClick={() =>
                          void api.openStudioWebPath?.(`/studio/challenges/${encodeURIComponent(entry.challenge.slug)}`)
                        }
                      >
                        {t("cc.feed.challenge.view")}
                      </Button>
                      <Button
                        variant="secondary"
                        size="compact"
                        icon={<IconLink size={14} />}
                        onClick={() => void handleCopyShareLink({ kind: "challenge", slug: entry.challenge.slug })}
                      >
                        {t("cc.feed.share")}
                      </Button>
                    </div>
                  </section>
                );
              }
              return (
                <FeedItemCard
                  key={entry.key}
                  item={entry.item}
                  installedPetIds={effectiveInstalledPetIds}
                  installedPluginIds={installedPluginIds}
                  installingId={installingId}
                  heartBusyKey={heartBusyKey}
                  onToggleHeart={handleHeartClick}
                  onOpenComments={(kind, id, title) => setCommentsTarget({ kind, id, title })}
                  onInstallCommunityPet={(projectId, name) => void handleInstallCommunityPet(projectId, name)}
                  onInstallPlugin={(pluginId) => void handleInstallPluginClick(pluginId)}
                  onCopyShareLink={(target) => void handleCopyShareLink(target)}
                  onOpenStudioPath={(path) => void api.openStudioWebPath?.(path)}
                  onDeleteMoment={(momentId) => void handleDeleteMoment(momentId)}
                  onReport={(kind, id) => void handleReport(kind, id)}
                />
              );
            })
          )}

          {nextCursor !== null && (
            <div className="cc-feed-load-more">
              <Button variant="secondary" disabled={loadingMore} onClick={() => void handleLoadMore()}>
                {loadingMore ? t("cc.feed.loadingMore") : t("cc.feed.loadMore")}
              </Button>
            </div>
          )}
        </div>
      )}

      <StudioSignInDialog
        isOpen={signInOpen}
        reasonMessage={signInReason}
        session={session}
        externalError={signInExternalError}
        onClose={() => {
          setSignInOpen(false);
          setSignInExternalError(null);
          pendingActionRef.current = null;
        }}
        onStartGoogle={async () => {
          if (!api.startStudioGoogleAuth) return { ok: false, message: t("cc.feed.auth.errorGeneric") };
          const result = await api.startStudioGoogleAuth();
          return result.ok ? { ok: true } : { ok: false, message: result.message };
        }}
        onStartEmail={async (email) => {
          if (!api.startStudioEmailAuth) return { ok: false, message: t("cc.feed.auth.errorGeneric") };
          const result = await api.startStudioEmailAuth(email);
          return result.ok
            ? { ok: true, challengeId: result.data.challengeId, developmentCode: result.data.developmentCode }
            : { ok: false, message: result.message };
        }}
        onVerifyEmail={async (challengeId, code) => {
          if (!api.verifyStudioEmailAuth) return { ok: false, message: t("cc.feed.auth.errorGeneric") };
          const result = await api.verifyStudioEmailAuth(challengeId, code);
          if (!result.ok) {
            return { ok: false, message: result.message };
          }
          setSession(result.data);
          setSignInOpen(false);
          return { ok: true };
        }}
      />

      <MomentComposerDialog
        isOpen={composerOpen}
        suspended={signInOpen}
        petOptions={effectiveComposerPetOptions}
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
        onCreateMoment={async (input) => {
          if (!api.createFeedMoment) {
            return { ok: false, kind: "server", message: t("cc.feed.auth.errorGeneric") };
          }
          const result = await api.createFeedMoment(input);
          if (result.ok) {
            markMutationDuringRefresh();
            setCommunityItems((prev) => [momentToFeedItem(result.data.moment), ...prev]);
            setTab("all");
            showToast(t("cc.feed.composer.postedToast"), result.data.shareUrl);
          }
          return result;
        }}
        onRequireSignIn={handleRequireModalSignIn}
        onOpenStudioWeb={() => void api.openStudioWebPath?.("/studio")}
      />

      <FeedCommentsDialog
        target={commentsTarget}
        suspended={signInOpen}
        signedIn={Boolean(session?.signedIn)}
        onClose={handleCloseComments}
        onLoadThread={handleLoadCommentThread}
        onAddComment={handleAddComment}
        onDeleteComment={handleDeleteComment}
        onRequireSignIn={handleRequireModalSignIn}
        onThreadUpdated={handleCommentThreadUpdated}
      />
    </div>
  );
}
