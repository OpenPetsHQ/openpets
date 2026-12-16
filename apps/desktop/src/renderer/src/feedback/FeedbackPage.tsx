import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IconBug,
  IconCheck,
  IconChevronUp,
  IconLanguage,
  IconLock,
  IconMessageCircle,
  IconPaw,
  IconPlus,
  IconPuzzle,
  IconRefresh,
  IconSearch,
  IconSparkles,
} from "@tabler/icons-react";

import {
  FEEDBACK_LOCALES,
  feedbackLocaleLabel,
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
import { controlCenterApi } from "../control-center-api.js";
import { useI18n } from "../i18n.js";
import { IllustratedEmpty, PageHeader, PageNotice, PageTabs, Select, type PageTab } from "../shell/page-kit.js";
import { FeedbackDetailView } from "./FeedbackDetailView.js";
import { FeedbackSubmitDialog } from "./FeedbackSubmitDialog.js";
import "./feedback-page.css";

type FeedbackSortOption = FeedbackSort | "mine";
type FeedbackLanguagePref = "auto" | FeedbackLanguageMode;

export interface FeedbackDeepLink {
  readonly category?: FeedbackCategoryFilter;
  readonly compose?: boolean;
  readonly postId?: string;
}

function formatRelativeDate(unixSeconds: number, locale: string): string {
  const diffSeconds = Math.round(unixSeconds - Date.now() / 1000);
  const abs = Math.abs(diffSeconds);
  try {
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    if (abs < 60) return rtf.format(diffSeconds, "second");
    if (abs < 3600) return rtf.format(Math.round(diffSeconds / 60), "minute");
    if (abs < 86400) return rtf.format(Math.round(diffSeconds / 3600), "hour");
    if (abs < 86400 * 30) return rtf.format(Math.round(diffSeconds / 86400), "day");
  } catch {
    // Fall back to date format.
  }
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(unixSeconds * 1000));
  } catch {
    return "";
  }
}

export function FeedbackPage({
  deepLink,
  onConsumeDeepLink,
}: {
  readonly deepLink?: FeedbackDeepLink | null;
  readonly onConsumeDeepLink?: () => void;
}) {
  const { t, locale } = useI18n();
  const api = controlCenterApi();

  const [category, setCategory] = useState<FeedbackCategoryFilter>("all");
  const [sortOption, setSortOption] = useState<FeedbackSortOption>("top");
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
  const [detailLoading, setDetailLoading] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeCategory, setComposeCategory] = useState<FeedbackCategory>("feature");
  const [savedDisplayName, setSavedDisplayName] = useState("");
  const [diagnosticsPreview, setDiagnosticsPreview] = useState<FeedbackDiagnostics | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [votingIds, setVotingIds] = useState<ReadonlySet<string>>(() => new Set());
  const votingIdsRef = useRef<Set<string>>(new Set());
  const listRequestId = useRef(0);
  const detailGenRef = useRef(0);
  const activePostIdRef = useRef<string | null>(null);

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

  const languageOptions = useMemo(() => {
    const others = FEEDBACK_LOCALES.filter((code) => code !== activeAppLocale).map((code) => ({
      value: code,
      label: feedbackLocaleLabel(code),
    }));
    return [
      { value: "auto", label: t("cc.feedback.language.auto", { language: feedbackLocaleLabel(activeAppLocale) }) },
      { value: "original", label: t("cc.feedback.language.original") },
      ...others,
    ];
  }, [t, activeAppLocale]);

  const closeDetail = useCallback(() => {
    detailGenRef.current += 1;
    activePostIdRef.current = null;
    setDetailLoading(false);
    setError(null);
    setSelectedDetail(null);
  }, []);

  const openDetail = useCallback(async (postId: string) => {
    const reqGen = ++detailGenRef.current;
    activePostIdRef.current = postId;
    setDetailLoading(true);
    setError(null);
    const result = await api.getFeedbackDetail(postId, resolvedLocale);
    if (reqGen !== detailGenRef.current) return;
    setDetailLoading(false);
    if (!result.ok) {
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
      setComposeOpen(true);
    }
    onConsumeDeepLink?.();
  }, [deepLink, onConsumeDeepLink, openDetail, closeDetail]);

  const fetchList = useCallback(async (offset: number, append: boolean) => {
    const reqId = ++listRequestId.current;
    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
      setError(null);
    }
    const mine = sortOption === "mine";
    const sort: FeedbackSort = mine ? "new" : sortOption;
    const status = showShipped ? "shipped" : mine ? "all" : "active";
    const result = await api.listFeedback({
      category,
      sort,
      status,
      query: debouncedQuery,
      mine,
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
    setItems((prev) => (append ? [...prev, ...result.data.items] : result.data.items));
    setHasMore(result.data.hasMore);
  }, [api, category, sortOption, showShipped, debouncedQuery, resolvedLocale]);

  useEffect(() => {
    void fetchList(0, false);
  }, [fetchList, reloadNonce]);

  const tabs: readonly PageTab<FeedbackCategoryFilter>[] = useMemo(() => [
    { id: "all", label: t("cc.feedback.tab.all") },
    { id: "pet", label: t("cc.feedback.tab.pet"), icon: <IconPaw size={15} /> },
    { id: "plugin", label: t("cc.feedback.tab.plugin"), icon: <IconPuzzle size={15} /> },
    { id: "feature", label: t("cc.feedback.tab.feature"), icon: <IconSparkles size={15} /> },
    { id: "bug", label: t("cc.feedback.tab.bug"), icon: <IconBug size={15} /> },
  ], [t]);

  const sortOptions = useMemo(() => [
    { value: "top", label: t("cc.feedback.sort.top") },
    { value: "trending", label: t("cc.feedback.sort.trending") },
    { value: "new", label: t("cc.feedback.sort.new") },
    { value: "mine", label: t("cc.feedback.sort.mine") },
  ], [t]);

  const handleVote = useCallback(async (postId: string, on: boolean): Promise<FeedbackResult<FeedbackVoteResult> | null> => {
    if (votingIdsRef.current.has(postId)) {
      return null;
    }
    votingIdsRef.current.add(postId);
    setVotingIds(new Set(votingIdsRef.current));

    const applyOptimistic = (post: FeedbackPost): FeedbackPost => {
      if (post.id !== postId || post.votedByMe === on) return post;
      return {
        ...post,
        votedByMe: on,
        voteCount: Math.max(0, post.voteCount + (on ? 1 : -1)),
      };
    };
    setItems((prev) => prev.map(applyOptimistic));
    setSelectedDetail((prev) => (prev ? { ...prev, post: applyOptimistic(prev.post) } : prev));

    try {
      const result = await api.voteFeedbackPost(postId, on);
      if (!result.ok) {
        setError(result.message);
        setReloadNonce((n) => n + 1);
        void refreshDetailIfOpen(postId);
        return result;
      }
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
      if (result.data.visibility === "private" || !result.data.approved) {
        setSortOption("mine");
        setShowShipped(false);
      }
      setReloadNonce((n) => n + 1);
      await openDetail(result.data.id);
    }
    return result;
  }, [api, loadProfile, openDetail]);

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

  return (
    <div className="cc-page">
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

      {error && (
        <PageNotice tone="error" onDismiss={() => setError(null)}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <span>{error}</span>
            {!selectedDetail && (
              <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} onClick={() => setReloadNonce((n) => n + 1)}>
                {t("cc.feedback.retry")}
              </Button>
            )}
          </div>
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
          <div className="fb-tabs-wrap">
            <PageTabs
              label={t("cc.feedback.tabsAria")}
              tabs={tabs}
              value={category}
              onChange={(next) => setCategory(next)}
            />
          </div>

          <div className="fb-toolbar">
            <label className="cc-search">
              <IconSearch aria-hidden="true" />
              <input
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder={t("cc.feedback.searchPlaceholder")}
                aria-label={t("cc.feedback.searchPlaceholder")}
              />
            </label>

            <Select
              label={t("cc.feedback.sortLabel")}
              options={sortOptions}
              value={sortOption}
              onChange={(value) => {
                setSortOption(value as FeedbackSortOption);
                if (value === "mine") {
                  setShowShipped(false);
                }
              }}
            />

            <Select
              label={t("cc.feedback.languageLabel")}
              options={languageOptions}
              value={languagePref}
              onChange={(value) => {
                setLanguagePref(value as FeedbackLanguagePref);
              }}
            />

            {sortOption !== "mine" && (
              <button
                type="button"
                className={`fb-filter-pill ${showShipped ? "active" : ""}`}
                aria-pressed={showShipped}
                onClick={() => setShowShipped((prev) => !prev)}
              >
                <IconCheck size={14} />
                {t("cc.feedback.filter.shipped")}
              </button>
            )}
          </div>

          {loading || detailLoading ? (
            <div className="fb-list" aria-busy="true">
              <div className="fb-skeleton" />
              <div className="fb-skeleton" />
              <div className="fb-skeleton" />
            </div>
          ) : items.length === 0 ? (
            <IllustratedEmpty
              art="empty-search"
              title={
                sortOption === "mine"
                  ? t("cc.feedback.empty.mineTitle")
                  : showShipped
                    ? t("cc.feedback.empty.shippedTitle")
                    : t("cc.feedback.empty.title")
              }
              body={
                sortOption === "mine"
                  ? t("cc.feedback.empty.mineBody")
                  : t("cc.feedback.empty.body")
              }
              actions={(
                <Button variant="primary" size="compact" icon={<IconPlus size={15} />} onClick={handleOpenCompose}>
                  {t("cc.feedback.shareAction")}
                </Button>
              )}
            />
          ) : (
            <>
              <div className="fb-list">
                {items.map((post) => {
                  const voteDisabled =
                    votingIds.has(post.id) || post.visibility === "private" || post.locked || post.status === "closed" || !post.approved;
                  return (
                    <article key={post.id} className="fb-card">
                      {post.visibility === "private" ? (
                        <div className="fb-private-slot" title={t("cc.feedback.badge.private")}>
                          <IconLock size={17} />
                        </div>
                      ) : (
                        <button
                          type="button"
                          className={`fb-vote-btn ${post.votedByMe ? "voted" : ""}`}
                          disabled={voteDisabled}
                          aria-pressed={post.votedByMe}
                          aria-label={t("cc.feedback.voteAria", { count: post.voteCount })}
                          onClick={() => void handleVote(post.id, !post.votedByMe)}
                        >
                          <IconChevronUp size={17} />
                          <span>{post.voteCount}</span>
                        </button>
                      )}

                      <button type="button" className="fb-card-main" onClick={() => void openDetail(post.id)}>
                        <div className="fb-card-head">
                          <h3 className="fb-card-title">{post.title}</h3>
                          <span className={`fb-chip fb-chip-${post.category}`}>{t(`cc.feedback.category.${post.category}`)}</span>
                          {post.status === "building" && (
                            <span className="fb-chip fb-chip-building">{t("cc.feedback.status.building")}</span>
                          )}
                          {post.status === "shipped" && (
                            <span className="fb-chip fb-chip-shipped">
                              {post.shippedVersion
                                ? t("cc.feedback.status.shippedVersion", { version: post.shippedVersion })
                                : t("cc.feedback.status.shipped")}
                            </span>
                          )}
                          {post.visibility === "private" && (
                            <span className="fb-chip fb-chip-private">
                              <IconLock size={11} />
                              {t("cc.feedback.badge.private")}
                            </span>
                          )}
                          {!post.approved && (
                            <span className="fb-chip fb-chip-pending">{t("cc.feedback.badge.pending")}</span>
                          )}
                          {post.teamReplied && (
                            <span className="fb-chip fb-chip-team">{t("cc.feedback.badge.teamReplied")}</span>
                          )}
                        </div>
                        <p className="fb-card-excerpt">{post.body}</p>
                        <div className="fb-card-meta">
                          <span>{post.authorName || t("cc.feedback.anonymousAuthor")}</span>
                          <span className="fb-meta-sep">·</span>
                          <span>{formatRelativeDate(post.createdAt, locale)}</span>
                          <span className="fb-meta-sep">·</span>
                          <span className="fb-meta-stat">
                            <IconMessageCircle size={13} />
                            {post.commentCount}
                          </span>
                          {post.translated && (
                            <>
                              <span className="fb-meta-sep">·</span>
                              <span className="fb-meta-stat fb-translated-tag">
                                <IconLanguage size={13} />
                                {t("cc.feedback.translatedFrom", { language: feedbackLocaleLabel(post.sourceLocale) })}
                              </span>
                            </>
                          )}
                        </div>
                      </button>
                    </article>
                  );
                })}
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
        onClose={() => setComposeOpen(false)}
        onFindSimilar={(query, cat) => api.findSimilarFeedback(query, cat, resolvedLocale)}
        onUpvoteSimilar={handleVote}
        onOpenExisting={(id) => void openDetail(id)}
        onSubmit={handleCreate}
      />
    </div>
  );
}
