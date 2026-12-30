import React, { useCallback, useEffect, useRef, useState } from "react";
import { IconPlus, IconRefresh } from "@tabler/icons-react";

import {
  isFeedbackLocale,
  type FeedbackCategory,
  type FeedbackCategoryFilter,
  type FeedbackCreateInput,
  type FeedbackDetailResult,
  type FeedbackDiagnostics,
  type FeedbackEditInput,
  type FeedbackLanguageMode,
  type FeedbackLocale,
  type FeedbackPost,
  type FeedbackReportReason,
  type FeedbackResult,
  type FeedbackSort,
  type FeedbackVoteResult,
} from "../../../updates/feedback-contract.js";
import { Button } from "../components/ui/Button.js";
import { PawMark, SkeletonGroup, SkeletonText } from "../components/ui/Loading.js";
import { controlCenterApi } from "../control-center-api.js";
import { useI18n } from "../i18n.js";
import { illustrationUrl, PageHeader, PageNotice } from "../shell/page-kit.js";
import { FeedbackDetailView } from "./FeedbackDetailView.js";
import { FeedbackPostCard } from "./FeedbackPostCard.js";
import { FeedbackSubmitDialog, type FeedbackDraft } from "./FeedbackSubmitDialog.js";
import {
  FeedbackToolbar,
  type FeedbackLanguagePref,
} from "./FeedbackToolbar.js";
import "./feedback-page.css";

export interface FeedbackDeepLink {
  readonly category?: FeedbackCategoryFilter;
  readonly compose?: boolean;
  /** Text the new post starts with. */
  readonly draft?: FeedbackDraft;
  readonly postId?: string;
}

export function FeedbackPage({
  signedIn = false,
  deepLink,
  onConsumeDeepLink,
}: {
  readonly signedIn?: boolean;
  readonly deepLink?: FeedbackDeepLink | null;
  readonly onConsumeDeepLink?: () => void;
}) {
  const { t, locale } = useI18n();
  const api = controlCenterApi();

  const [category, setCategory] = useState<FeedbackCategoryFilter>("all");
  const [sortOption, setSortOption] = useState<FeedbackSort>("top");
  const [mineOnly, setMineOnly] = useState(false);
  const [languagePref, setLanguagePref] = useState<FeedbackLanguagePref>("auto");
  const [showShipped, setShowShipped] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [items, setItems] = useState<readonly FeedbackPost[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<FeedbackDetailResult | null>(null);
  const [openingPostId, setOpeningPostId] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeCategory, setComposeCategory] = useState<FeedbackCategory>("feature");
  const [composeDraft, setComposeDraft] = useState<FeedbackDraft | null>(null);
  const [savedDisplayName, setSavedDisplayName] = useState("");
  const [diagnosticsPreview, setDiagnosticsPreview] = useState<FeedbackDiagnostics | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [votingIds, setVotingIds] = useState<ReadonlySet<string>>(() => new Set());
  const votingIdsRef = useRef<Set<string>>(new Set());
  const voteMutationSeqRef = useRef(0);
  const recentVotesRef = useRef<Map<string, { readonly seq: number; readonly voteCount: number; readonly votedByMe: boolean }>>(new Map());
  const listRequestId = useRef(0);
  const detailGenRef = useRef(0);
  const activePostIdRef = useRef<string | null>(null);

  // If user signs out while viewing "Mine", reset mineOnly cleanly.
  useEffect(() => {
    if (!signedIn && mineOnly) {
      setMineOnly(false);
    }
  }, [signedIn, mineOnly]);

  const loadProfile = useCallback(async () => {
    try {
      const profile = await api.getFeedbackProfile();
      setSavedDisplayName(profile.displayName);
      setDiagnosticsPreview(profile.diagnosticsPreview);
    } catch {
      // Best-effort profile lookup.
    }
  }, [api]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 240);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const activeAppLocale: FeedbackLocale = isFeedbackLocale(locale) ? locale : "en";
  const resolvedLocale: FeedbackLanguageMode = languagePref === "auto" ? activeAppLocale : languagePref;

  const closeDetail = useCallback(() => {
    detailGenRef.current += 1;
    activePostIdRef.current = null;
    setOpeningPostId(null);
    setError(null);
    setSelectedDetail(null);
  }, []);

  const openDetail = useCallback(async (postId: string) => {
    const reqGen = ++detailGenRef.current;
    activePostIdRef.current = postId;
    setOpeningPostId(postId);
    setError(null);
    const result = await api.getFeedbackDetail(postId, resolvedLocale);
    if (reqGen !== detailGenRef.current) return;
    setOpeningPostId(null);
    if (!result.ok) {
      activePostIdRef.current = null;
      setError(result.message);
      return;
    }
    setSelectedDetail(result.data);
  }, [api, resolvedLocale]);

  const refreshDetailIfOpen = useCallback(async (postId: string) => {
    if (activePostIdRef.current !== postId) return;
    const reqGen = ++detailGenRef.current;
    const result = await api.getFeedbackDetail(postId, resolvedLocale);
    if (reqGen !== detailGenRef.current || activePostIdRef.current !== postId) return;
    if (result.ok) {
      setSelectedDetail(result.data);
    }
  }, [api, resolvedLocale]);

  useEffect(() => {
    if (!deepLink) return;
    if (deepLink.category) {
      setCategory(deepLink.category);
      if (deepLink.category !== "all") {
        setComposeCategory(deepLink.category);
      }
    }
    if (deepLink.postId) {
      void openDetail(deepLink.postId);
    } else if (deepLink.compose) {
      closeDetail();
      setComposeCategory(deepLink.category && deepLink.category !== "all" ? deepLink.category : "feature");
      setComposeDraft(deepLink.draft ?? null);
      setComposeOpen(true);
    }
    onConsumeDeepLink?.();
  }, [deepLink, onConsumeDeepLink, openDetail, closeDetail]);

  const fetchList = useCallback(async (offset: number, append: boolean) => {
    const reqId = ++listRequestId.current;
    const startVoteSeq = voteMutationSeqRef.current;
    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
      setError(null);
    }
    const status = showShipped ? "shipped" : mineOnly ? "all" : "active";
    const result = await api.listFeedback({
      category,
      sort: sortOption,
      status,
      query: debouncedQuery,
      mine: mineOnly,
      locale: resolvedLocale,
      offset,
      limit: 30,
    });
    if (reqId !== listRequestId.current) return;
    setLoading(false);
    setLoadingMore(false);
    if (!result.ok) {
      setError(result.message);
      if (!append) setItems([]);
      return;
    }
    const reconcileVotes = (posts: readonly FeedbackPost[]): FeedbackPost[] =>
      posts.map((post) => {
        const recent = recentVotesRef.current.get(post.id);
        if (!recent || recent.seq <= startVoteSeq) return post;
        return { ...post, voteCount: recent.voteCount, votedByMe: recent.votedByMe };
      });
    const reconciled = reconcileVotes(result.data.items);
    if (!append) {
      for (const [postId, entry] of recentVotesRef.current.entries()) {
        if (entry.seq <= startVoteSeq) {
          recentVotesRef.current.delete(postId);
        }
      }
    }
    setItems((prev) => (append ? [...prev, ...reconciled] : reconciled));
    setHasMore(result.data.hasMore);
  }, [api, category, sortOption, mineOnly, showShipped, debouncedQuery, resolvedLocale]);

  useEffect(() => {
    void fetchList(0, false);
  }, [fetchList, reloadNonce]);

  const handleVote = useCallback(async (postId: string, on: boolean): Promise<FeedbackResult<FeedbackVoteResult> | null> => {
    if (votingIdsRef.current.has(postId)) {
      return null;
    }
    votingIdsRef.current.add(postId);
    setVotingIds(new Set(votingIdsRef.current));

    const optimisticSeq = ++voteMutationSeqRef.current;
    const applyOptimistic = (post: FeedbackPost): FeedbackPost => {
      if (post.id !== postId || post.votedByMe === on) return post;
      const nextCount = Math.max(0, post.voteCount + (on ? 1 : -1));
      recentVotesRef.current.set(postId, { seq: optimisticSeq, voteCount: nextCount, votedByMe: on });
      return {
        ...post,
        votedByMe: on,
        voteCount: nextCount,
      };
    };
    setItems((prev) => prev.map(applyOptimistic));
    setSelectedDetail((prev) => (prev ? { ...prev, post: applyOptimistic(prev.post) } : prev));

    try {
      const result = await api.voteFeedbackPost(postId, on);
      if (!result.ok) {
        recentVotesRef.current.delete(postId);
        setError(result.message);
        setReloadNonce((n) => n + 1);
        void refreshDetailIfOpen(postId);
        return result;
      }
      const confirmedSeq = ++voteMutationSeqRef.current;
      recentVotesRef.current.set(postId, {
        seq: confirmedSeq,
        voteCount: result.data.voteCount,
        votedByMe: result.data.votedByMe,
      });
      const applyServer = (post: FeedbackPost): FeedbackPost =>
        post.id === postId
          ? { ...post, votedByMe: result.data.votedByMe, voteCount: result.data.voteCount }
          : post;
      setItems((prev) => prev.map(applyServer));
      setSelectedDetail((prev) => (prev ? { ...prev, post: applyServer(prev.post) } : prev));
      return result;
    } finally {
      votingIdsRef.current.delete(postId);
      setVotingIds(new Set(votingIdsRef.current));
    }
  }, [api, refreshDetailIfOpen]);

  const handleCreate = useCallback(async (input: FeedbackCreateInput) => {
    const result = await api.createFeedbackPost(input);
    if (result.ok) {
      void loadProfile();
      if (signedIn && (result.data.visibility === "private" || !result.data.approved)) {
        setMineOnly(true);
        setShowShipped(false);
      }
      setReloadNonce((n) => n + 1);
      await openDetail(result.data.id);
    }
    return result;
  }, [api, loadProfile, openDetail, signedIn]);

  const handleEdit = useCallback(async (postId: string, patch: FeedbackEditInput) => {
    const result = await api.editFeedbackPost(postId, patch);
    if (result.ok) {
      setItems((prev) => prev.map((item) => (item.id === postId ? result.data : item)));
      setSelectedDetail((prev) => (prev && prev.post.id === postId ? { ...prev, post: result.data } : prev));
    }
    return result;
  }, [api]);

  const handleDelete = useCallback(async (postId: string) => {
    const result = await api.deleteFeedbackPost(postId);
    if (!result.ok) {
      setError(result.message);
      return false;
    }
    if (activePostIdRef.current === postId) {
      closeDetail();
    }
    setItems((prev) => prev.filter((item) => item.id !== postId));
    return true;
  }, [api, closeDetail]);

  const handleAddComment = useCallback(async (postId: string, body: string, authorName: string) => {
    const result = await api.addFeedbackComment(postId, { body, authorName });
    if (result.ok) {
      void loadProfile();
      await refreshDetailIfOpen(postId);
      setItems((prev) =>
        prev.map((item) => (item.id === postId ? { ...item, commentCount: item.commentCount + 1 } : item)),
      );
    }
    return result;
  }, [api, loadProfile, refreshDetailIfOpen]);

  const handleDeleteComment = useCallback(async (commentId: string) => {
    const postId = activePostIdRef.current;
    const result = await api.deleteFeedbackComment(commentId);
    if (!result.ok) {
      setError(result.message);
      return false;
    }
    if (postId) {
      await refreshDetailIfOpen(postId);
      setItems((prev) =>
        prev.map((item) => (item.id === postId ? { ...item, commentCount: Math.max(0, item.commentCount - 1) } : item)),
      );
    }
    return true;
  }, [api, refreshDetailIfOpen]);

  const handleReport = useCallback(async (
    targetKind: "post" | "comment",
    targetId: string,
    reason: FeedbackReportReason,
  ) => {
    const result = await api.reportFeedback({ targetKind, targetId, reason });
    if (!result.ok) {
      setError(result.message);
      return false;
    }
    return true;
  }, [api]);

  const handleOpenCompose = () => {
    setComposeCategory(category === "all" ? "feature" : category);
    setComposeOpen(true);
  };

  const hasActiveFilters =
    category !== "all"
    || mineOnly
    || showShipped
    || debouncedQuery.length > 0;

  const clearFilters = () => {
    setCategory("all");
    setMineOnly(false);
    setShowShipped(false);
    setSearchInput("");
    setDebouncedQuery("");
  };

  return (
    <div className="cc-page">
      <div className="cc-bounded">
        {!selectedDetail && (
          <PageHeader
            title={t("cc.feedback.title")}
            description={t("cc.feedback.subtitle")}
            art="feedback"
            actions={(
              <Button variant="primary" size="compact" icon={<IconPlus size={16} />} onClick={handleOpenCompose}>
                {t("cc.feedback.shareAction")}
              </Button>
            )}
          />
        )}

        {error && (
          <PageNotice tone="error" onDismiss={() => setError(null)}>
            <span className="cc-banner-inline">
              <span>{error}</span>
              {!selectedDetail && (
                <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} onClick={() => setReloadNonce((n) => n + 1)}>
                  {t("cc.feedback.retry")}
                </Button>
              )}
            </span>
          </PageNotice>
        )}

        {selectedDetail ? (
          <FeedbackDetailView
            key={selectedDetail.post.id}
            detail={selectedDetail}
            savedDisplayName={savedDisplayName}
            voting={votingIds.has(selectedDetail.post.id)}
            onBack={closeDetail}
            onOpenPost={(id) => void openDetail(id)}
            onVote={async (id, on) => {
              await handleVote(id, on);
            }}
            onEdit={handleEdit}
            onDelete={handleDelete}
            onAddComment={handleAddComment}
            onDeleteComment={handleDeleteComment}
            onReport={handleReport}
          />
        ) : (
          <>
            <FeedbackToolbar
              category={category}
              sortOption={sortOption}
              signedIn={signedIn}
              mineOnly={mineOnly}
              languagePref={languagePref}
              showShipped={showShipped}
              searchInput={searchInput}
              activeAppLocale={activeAppLocale}
              onCategoryChange={setCategory}
              onSortChange={setSortOption}
              onToggleMine={() => setMineOnly((prev) => !prev)}
              onLanguageChange={setLanguagePref}
              onToggleShipped={() => setShowShipped((prev) => !prev)}
              onSearchChange={setSearchInput}
            />

            {loading ? (
              <SkeletonGroup count={4} className="fb-list" label={t("cc.feedback.loadingMore")}>
                <div className="fb-card" aria-hidden="true">
                  <span className="cc-row-icon"><PawMark /></span>
                  <SkeletonText />
                </div>
              </SkeletonGroup>
            ) : items.length === 0 ? (
              error ? (
                <div className="fb-empty-card">
                  <span className="fb-empty-spot-wrap" aria-hidden="true">
                    <img
                      className="fb-empty-spot"
                      src={illustrationUrl("empty-offline")}
                      alt=""
                      draggable={false}
                    />
                  </span>
                  <strong>{t("cc.feedback.empty.offlineTitle")}</strong>
                  <p>{t("cc.feedback.empty.offlineBody")}</p>
                  <Button
                    variant="secondary"
                    size="compact"
                    icon={<IconRefresh size={14} />}
                    onClick={() => setReloadNonce((n) => n + 1)}
                  >
                    {t("cc.feedback.retry")}
                  </Button>
                </div>
              ) : hasActiveFilters ? (
                <div className="fb-empty-card">
                  <span className="fb-empty-spot-wrap" aria-hidden="true">
                    <img
                      className="fb-empty-spot"
                      src={illustrationUrl("empty-search")}
                      alt=""
                      draggable={false}
                    />
                  </span>
                  <strong>
                    {mineOnly
                      ? t("cc.feedback.empty.mineTitle")
                      : showShipped
                        ? t("cc.feedback.empty.shippedTitle")
                        : t("cc.feedback.empty.filteredTitle")}
                  </strong>
                  <p>
                    {mineOnly
                      ? t("cc.feedback.empty.mineBody")
                      : t("cc.feedback.empty.filteredBody")}
                  </p>
                  <Button variant="secondary" size="compact" onClick={clearFilters}>
                    {t("cc.feedback.empty.clearFilters")}
                  </Button>
                </div>
              ) : (
                <div className="fb-empty-card">
                  <span className="fb-empty-spot-wrap" aria-hidden="true">
                    <img
                      className="fb-empty-spot"
                      src={illustrationUrl("empty-feedback")}
                      alt=""
                      draggable={false}
                    />
                  </span>
                  <strong>{t("cc.feedback.empty.title")}</strong>
                  <p>{t("cc.feedback.empty.body")}</p>
                </div>
              )
            ) : (
              <>
                <div className="fb-list">
                  {items.map((post) => (
                    <FeedbackPostCard
                      key={post.id}
                      post={post}
                      hideCategoryChip={category !== "all"}
                      opening={openingPostId === post.id}
                      voting={votingIds.has(post.id)}
                      onVote={(postId, nextVoted) => void handleVote(postId, nextVoted)}
                      onOpen={(postId) => void openDetail(postId)}
                    />
                  ))}
                </div>

                {hasMore && (
                  <div className="fb-load-more">
                    <Button
                      variant="secondary"
                      size="compact"
                      disabled={loadingMore}
                      onClick={() => void fetchList(items.length, true)}
                    >
                      {loadingMore ? t("cc.feedback.loadingMore") : t("cc.feedback.loadMore")}
                    </Button>
                  </div>
                )}
              </>
            )}
          </>
        )}

        <FeedbackSubmitDialog
          isOpen={composeOpen}
          initialCategory={composeCategory}
          savedDisplayName={savedDisplayName}
          diagnosticsPreview={diagnosticsPreview}
          draft={composeDraft}
          onClose={() => {
            setComposeOpen(false);
            setComposeDraft(null);
          }}
          onFindSimilar={(query, cat) => api.findSimilarFeedback(query, cat, resolvedLocale)}
          onUpvoteSimilar={handleVote}
          onOpenExisting={(id) => void openDetail(id)}
          onSubmit={handleCreate}
        />
      </div>
    </div>
  );
}
