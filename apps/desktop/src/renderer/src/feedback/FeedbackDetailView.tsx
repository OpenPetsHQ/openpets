import React, { useEffect, useState } from "react";
import {
  IconArrowLeft,
  IconArrowRight,
  IconChevronUp,
  IconEdit,
  IconFlag,
  IconLanguage,
  IconLock,
  IconPin,
  IconTrash,
} from "@tabler/icons-react";

import {
  FEEDBACK_LIMITS,
  FEEDBACK_REPORT_REASONS,
  feedbackLocaleLabel,
  type FeedbackComment,
  type FeedbackDetailResult,
  type FeedbackEditInput,
  type FeedbackPost,
  type FeedbackReportReason,
  type FeedbackResult,
} from "../../../updates/feedback-contract.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useEscapeBack } from "../hooks/useEscapeBack.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";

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
    // Fall back to formatted date below.
  }
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(unixSeconds * 1000));
  } catch {
    return "";
  }
}

type PendingDelete =
  | { readonly kind: "post"; readonly id: string }
  | { readonly kind: "comment"; readonly id: string };

export function FeedbackDetailView({
  detail,
  savedDisplayName,
  voting = false,
  onBack,
  onOpenPost,
  onVote,
  onEdit,
  onDelete,
  onAddComment,
  onDeleteComment,
  onReport,
}: {
  readonly detail: FeedbackDetailResult;
  readonly savedDisplayName: string;
  readonly voting?: boolean;
  readonly onBack: () => void;
  readonly onOpenPost: (postId: string) => void;
  readonly onVote: (postId: string, on: boolean) => Promise<void>;
  readonly onEdit: (postId: string, patch: FeedbackEditInput) => Promise<FeedbackResult<FeedbackPost>>;
  readonly onDelete: (postId: string) => Promise<boolean>;
  readonly onAddComment: (postId: string, body: string, authorName: string) => Promise<FeedbackResult<FeedbackComment>>;
  readonly onDeleteComment: (commentId: string) => Promise<boolean>;
  readonly onReport: (targetKind: "post" | "comment", targetId: string, reason: FeedbackReportReason) => Promise<boolean>;
}) {
  const { t, locale } = useI18n();
  const { post, mergedInto, pinnedComment, comments } = detail;

  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(post.originalTitle ?? post.title);
  const [editBody, setEditBody] = useState(post.originalBody ?? post.body);
  const [editBusy, setEditBusy] = useState(false);
  const [showOriginalPost, setShowOriginalPost] = useState(false);
  const [originalCommentIds, setOriginalCommentIds] = useState<ReadonlySet<string>>(() => new Set());
  const [commentBody, setCommentBody] = useState("");
  const [commentAuthor, setCommentAuthor] = useState(savedDisplayName);
  const [commentAuthorDirty, setCommentAuthorDirty] = useState(false);
  const [commentBusy, setCommentBusy] = useState(false);
  const [reportingTarget, setReportingTarget] = useState<{ kind: "post" | "comment"; id: string } | null>(null);
  const [reportBusy, setReportBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<{ tone: "error" | "success" | "warning"; text: string } | null>(null);

  useEscapeBack(onBack, { disabled: editing });

  useEffect(() => {
    if (!commentAuthorDirty && savedDisplayName) {
      setCommentAuthor(savedDisplayName);
    }
  }, [commentAuthorDirty, savedDisplayName]);

  const votingDisabled =
    voting || post.visibility === "private" || post.locked || post.mergedIntoId !== null || post.status === "closed" || !post.approved;
  const commentingDisabled = post.locked || post.mergedIntoId !== null;
  const displayAuthor = post.authorName || t("cc.feedback.anonymousAuthor");
  const canTogglePostOriginal = Boolean(post.translated && (post.originalTitle || post.originalBody));
  const displayedPostTitle = showOriginalPost && post.originalTitle ? post.originalTitle : post.title;
  const displayedPostBody = showOriginalPost && post.originalBody ? post.originalBody : post.body;

  function toggleCommentOriginal(commentId: string) {
    setOriginalCommentIds((prev) => {
      const next = new Set(prev);
      if (next.has(commentId)) {
        next.delete(commentId);
      } else {
        next.add(commentId);
      }
      return next;
    });
  }

  async function handleSaveEdit(event: React.FormEvent) {
    event.preventDefault();
    const trimmedTitle = editTitle.trim();
    const trimmedBody = editBody.trim();
    if (trimmedTitle.length < FEEDBACK_LIMITS.titleMin) {
      setNotice({ tone: "error", text: t("cc.feedback.compose.errorTitleShort") });
      return;
    }
    if (trimmedBody.length < FEEDBACK_LIMITS.bodyMin) {
      setNotice({ tone: "error", text: t("cc.feedback.compose.errorBodyShort") });
      return;
    }
    setEditBusy(true);
    setNotice(null);
    const result = await onEdit(post.id, { title: trimmedTitle, body: trimmedBody });
    setEditBusy(false);
    if (!result.ok) {
      setNotice({ tone: "error", text: result.message });
      return;
    }
    setEditing(false);
  }

  async function handleSubmitComment(event: React.FormEvent) {
    event.preventDefault();
    if (commentBody.trim().length < FEEDBACK_LIMITS.commentMin) {
      setNotice({ tone: "error", text: t("cc.feedback.detail.commentTooShort") });
      return;
    }
    setCommentBusy(true);
    setNotice(null);
    const result = await onAddComment(post.id, commentBody.trim(), commentAuthor.trim());
    setCommentBusy(false);
    if (!result.ok) {
      setNotice({ tone: "error", text: result.message });
      return;
    }
    setCommentBody("");
  }

  async function handleReportReason(reason: FeedbackReportReason) {
    if (!reportingTarget || reportBusy) return;
    setReportBusy(true);
    const ok = await onReport(reportingTarget.kind, reportingTarget.id, reason);
    setReportBusy(false);
    setReportingTarget(null);
    if (ok) {
      setNotice({ tone: "success", text: t("cc.feedback.report.thanks") });
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    const target = pendingDelete;
    try {
      if (target.kind === "post") {
        await onDelete(target.id);
      } else {
        await onDeleteComment(target.id);
      }
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="cc-stack">
      <div className="fb-back-row">
        <button type="button" className="cc-back" onClick={onBack}>
          <IconArrowLeft size={15} aria-hidden="true" />
          <span>{t("cc.feedback.detail.back")}</span>
        </button>
      </div>

      {notice && (
        <PageNotice tone={notice.tone} onDismiss={() => setNotice(null)}>
          {notice.text}
        </PageNotice>
      )}

      {mergedInto && (
        <PageNotice tone="warning">
          <span className="cc-banner-inline">
            <span>{t("cc.feedback.detail.mergedNotice", { title: mergedInto.title })}</span>
            <Button variant="secondary" size="compact" icon={<IconArrowRight size={14} />} iconPosition="right" onClick={() => onOpenPost(mergedInto.id)}>
              {t("cc.feedback.detail.openMergedTarget")}
            </Button>
          </span>
        </PageNotice>
      )}

      <article className="fb-detail-card">
        <div className="fb-detail-top">
          {post.visibility === "private" ? (
            <div className="fb-private-slot" title={t("cc.feedback.badge.private")}>
              <IconLock size={18} />
            </div>
          ) : (
            <button
              type="button"
              className={`fb-vote-btn ${post.votedByMe ? "voted" : ""}`}
              disabled={votingDisabled}
              aria-pressed={post.votedByMe}
              aria-label={t("cc.feedback.voteAria", { count: post.voteCount })}
              onClick={() => void onVote(post.id, !post.votedByMe)}
            >
              <IconChevronUp size={18} />
              <span>{post.voteCount}</span>
            </button>
          )}

          <div className="fb-detail-main">
            <div className="fb-card-head">
              <span className={`fb-chip fb-chip-${post.category}`}>{t(`cc.feedback.category.${post.category}`)}</span>
              {post.status === "building" && <span className="fb-chip fb-chip-building">{t("cc.feedback.status.building")}</span>}
              {post.status === "shipped" && (
                <span className="fb-chip fb-chip-shipped">
                  {post.shippedVersion
                    ? t("cc.feedback.status.shippedVersion", { version: post.shippedVersion })
                    : t("cc.feedback.status.shipped")}
                </span>
              )}
              {post.status === "closed" && <span className="fb-chip fb-chip-closed">{t("cc.feedback.status.closed")}</span>}
              {post.visibility === "private" && (
                <span className="fb-chip fb-chip-private">
                  <IconLock size={11} />
                  {t("cc.feedback.badge.private")}
                </span>
              )}
              {!post.approved && <span className="fb-chip fb-chip-pending">{t("cc.feedback.badge.pending")}</span>}
            </div>

            {editing ? (
              <form onSubmit={(event) => void handleSaveEdit(event)} className="fb-list">
                <div className="fb-field">
                  <div className="fb-field-head">
                    <span className="fb-label">{t("cc.feedback.compose.titleLabel")}</span>
                    <span className="fb-char-count">{editTitle.length}/{FEEDBACK_LIMITS.titleMax}</span>
                  </div>
                  <input
                    type="text"
                    className="cc-input"
                    value={editTitle}
                    maxLength={FEEDBACK_LIMITS.titleMax}
                    onChange={(event) => setEditTitle(event.target.value)}
                  />
                </div>
                <div className="fb-field">
                  <div className="fb-field-head">
                    <span className="fb-label">{t("cc.feedback.compose.bodyLabel")}</span>
                    <span className="fb-char-count">{editBody.length}/{FEEDBACK_LIMITS.bodyMax}</span>
                  </div>
                  <textarea
                    className="cc-input cc-textarea"
                    value={editBody}
                    maxLength={FEEDBACK_LIMITS.bodyMax}
                    onChange={(event) => setEditBody(event.target.value)}
                  />
                </div>
                <div className="fb-inline-footer">
                  <Button variant="secondary" size="compact" type="button" disabled={editBusy} onClick={() => setEditing(false)}>
                    {t("cc.feedback.cancel")}
                  </Button>
                  <Button variant="primary" size="compact" type="submit" disabled={editBusy}>
                    {t("cc.feedback.detail.saveEdit")}
                  </Button>
                </div>
              </form>
            ) : (
              <>
                <h1 className="fb-detail-title">{displayedPostTitle}</h1>
                <div className="fb-card-meta">
                  <span>{displayAuthor}</span>
                  <span className="fb-meta-sep">·</span>
                  <span>{formatRelativeDate(post.createdAt, locale)}</span>
                  {canTogglePostOriginal && (
                    <>
                      <span className="fb-meta-sep">·</span>
                      <span className="fb-meta-stat fb-translated-tag">
                        <IconLanguage size={13} />
                        {t("cc.feedback.translatedFrom", { language: feedbackLocaleLabel(post.sourceLocale) })}
                      </span>
                      <button
                        type="button"
                        className="fb-translate-toggle"
                        onClick={() => setShowOriginalPost((prev) => !prev)}
                      >
                        {showOriginalPost ? t("cc.feedback.showTranslation") : t("cc.feedback.showOriginal")}
                      </button>
                    </>
                  )}
                </div>
                <p className="fb-detail-body">{displayedPostBody}</p>
              </>
            )}
          </div>
        </div>

        {post.diagnostics && (
          <details className="fb-diagnostics-box">
            <summary>{t("cc.feedback.detail.attachedDiagnostics")}</summary>
            <div className="fb-diagnostics-grid">
              {post.diagnostics.appVersion && <span>v{post.diagnostics.appVersion}</span>}
              {post.diagnostics.platform && <span>{post.diagnostics.platform}/{post.diagnostics.arch ?? "?"}</span>}
              {post.diagnostics.installedPetCount !== undefined && (
                <span>{t("cc.feedback.diagnostics.pets", { count: post.diagnostics.installedPetCount })}</span>
              )}
              {post.diagnostics.motionPetCount !== undefined && (
                <span>{t("cc.feedback.diagnostics.motionPets", { count: post.diagnostics.motionPetCount })}</span>
              )}
              {post.diagnostics.enabledPluginCount !== undefined && (
                <span>{t("cc.feedback.diagnostics.plugins", { count: post.diagnostics.enabledPluginCount })}</span>
              )}
            </div>
          </details>
        )}

        <div className="fb-detail-actions">
          {post.canEdit && !editing && (
            <Button
              variant="secondary"
              size="compact"
              icon={<IconEdit size={14} />}
              onClick={() => {
                setEditTitle(post.originalTitle ?? post.title);
                setEditBody(post.originalBody ?? post.body);
                setEditing(true);
              }}
            >
              {t("cc.feedback.detail.edit")}
            </Button>
          )}
          {post.authoredByMe && (
            <Button
              variant="danger"
              size="compact"
              icon={<IconTrash size={14} />}
              disabled={deleting}
              onClick={() => setPendingDelete({ kind: "post", id: post.id })}
            >
              {t("cc.feedback.detail.delete")}
            </Button>
          )}
          {!post.authoredByMe && post.visibility === "public" && (
            <Button
              variant="secondary"
              size="compact"
              icon={<IconFlag size={14} />}
              disabled={reportBusy}
              onClick={() => setReportingTarget({ kind: "post", id: post.id })}
            >
              {t("cc.feedback.report.action")}
            </Button>
          )}
        </div>

        {reportingTarget?.kind === "post" && (
          <div className="fb-report-bar">
            <span>{t("cc.feedback.report.prompt")}</span>
            {FEEDBACK_REPORT_REASONS.map((reason) => (
              <Button
                key={reason}
                variant="secondary"
                size="compact"
                disabled={reportBusy}
                onClick={() => void handleReportReason(reason)}
              >
                {t(`cc.feedback.report.reason.${reason}`)}
              </Button>
            ))}
            <Button variant="secondary" size="compact" disabled={reportBusy} onClick={() => setReportingTarget(null)}>
              {t("cc.feedback.cancel")}
            </Button>
          </div>
        )}
      </article>

      {pinnedComment && (
        <section className="fb-pinned-reply" aria-label={t("cc.feedback.detail.pinnedTeamNote")}>
          <div className="fb-comment-head">
            <span className="fb-chip fb-chip-team">
              <IconPin size={12} />
              {pinnedComment.authorName || t("cc.feedback.teamBadge")}
            </span>
            <div className="fb-comment-meta-group">
              {pinnedComment.translated && pinnedComment.originalBody && (
                <button
                  type="button"
                  className="fb-translate-toggle"
                  onClick={() => toggleCommentOriginal(pinnedComment.id)}
                >
                  {originalCommentIds.has(pinnedComment.id) ? t("cc.feedback.showTranslation") : t("cc.feedback.showOriginal")}
                </button>
              )}
              <span>{formatRelativeDate(pinnedComment.createdAt, locale)}</span>
            </div>
          </div>
          <p className="fb-comment-body">
            {originalCommentIds.has(pinnedComment.id) && pinnedComment.originalBody
              ? pinnedComment.originalBody
              : pinnedComment.body}
          </p>
        </section>
      )}

      <section className="fb-comments-section">
        <h2 className="fb-comments-heading">
          {t("cc.feedback.detail.commentsTitle", { count: comments.length })}
        </h2>

        {comments.length === 0 ? (
          <p className="cc-muted fb-no-comments">{t("cc.feedback.detail.noComments")}</p>
        ) : (
          comments.map((comment) => (
            <div key={comment.id} className={`fb-comment-card ${comment.isTeam ? "is-team" : ""}`}>
              <div className="fb-comment-head">
                <div className="fb-comment-meta-group">
                  <strong>{comment.authorName || (comment.isTeam ? t("cc.feedback.teamBadge") : t("cc.feedback.anonymousAuthor"))}</strong>
                  {comment.isTeam && <span className="fb-chip fb-chip-team">{t("cc.feedback.teamBadge")}</span>}
                  <span>·</span>
                  <span>{formatRelativeDate(comment.createdAt, locale)}</span>
                  {comment.translated && comment.originalBody && (
                    <>
                      <span>·</span>
                      <button
                        type="button"
                        className="fb-translate-toggle"
                        onClick={() => toggleCommentOriginal(comment.id)}
                      >
                        {originalCommentIds.has(comment.id) ? t("cc.feedback.showTranslation") : t("cc.feedback.showOriginal")}
                      </button>
                    </>
                  )}
                </div>
                <div className="fb-comment-actions">
                  {comment.authoredByMe && (
                    <button
                      type="button"
                      className="cc-icon-button"
                      aria-label={t("cc.feedback.detail.delete")}
                      title={t("cc.feedback.detail.delete")}
                      disabled={deleting}
                      onClick={() => setPendingDelete({ kind: "comment", id: comment.id })}
                    >
                      <IconTrash size={14} />
                    </button>
                  )}
                  {!comment.authoredByMe && !comment.isTeam && post.visibility === "public" && (
                    <button
                      type="button"
                      className="cc-icon-button"
                      aria-label={t("cc.feedback.report.action")}
                      title={t("cc.feedback.report.action")}
                      disabled={reportBusy}
                      onClick={() => setReportingTarget({ kind: "comment", id: comment.id })}
                    >
                      <IconFlag size={14} />
                    </button>
                  )}
                </div>
              </div>
              <p className="fb-comment-body">
                {originalCommentIds.has(comment.id) && comment.originalBody ? comment.originalBody : comment.body}
              </p>
              {reportingTarget?.kind === "comment" && reportingTarget.id === comment.id && (
                <div className="fb-report-bar">
                  <span>{t("cc.feedback.report.prompt")}</span>
                  {FEEDBACK_REPORT_REASONS.map((reason) => (
                    <Button
                      key={reason}
                      variant="secondary"
                      size="compact"
                      disabled={reportBusy}
                      onClick={() => void handleReportReason(reason)}
                    >
                      {t(`cc.feedback.report.reason.${reason}`)}
                    </Button>
                  ))}
                  <Button variant="secondary" size="compact" disabled={reportBusy} onClick={() => setReportingTarget(null)}>
                    {t("cc.feedback.cancel")}
                  </Button>
                </div>
              )}
            </div>
          ))
        )}

        {commentingDisabled ? (
          <PageNotice tone="warning">{t("cc.feedback.detail.commentsLocked")}</PageNotice>
        ) : (
          <form onSubmit={(event) => void handleSubmitComment(event)} className="fb-comment-form">
            <textarea
              className="cc-input cc-textarea"
              value={commentBody}
              maxLength={FEEDBACK_LIMITS.commentMax}
              placeholder={t("cc.feedback.detail.commentPlaceholder")}
              onChange={(event) => setCommentBody(event.target.value)}
            />
            <div className="fb-comment-form-footer">
              <input
                type="text"
                className="cc-input fb-author-input"
                value={commentAuthor}
                maxLength={FEEDBACK_LIMITS.authorNameMax}
                placeholder={t("cc.feedback.compose.namePlaceholder")}
                onChange={(event) => {
                  setCommentAuthorDirty(true);
                  setCommentAuthor(event.target.value);
                }}
              />
              <span className="fb-char-count">
                {commentBody.length}/{FEEDBACK_LIMITS.commentMax}
              </span>
              <Button variant="primary" size="compact" type="submit" disabled={commentBusy || commentBody.trim().length < FEEDBACK_LIMITS.commentMin}>
                {commentBusy ? t("cc.feedback.detail.postingComment") : t("cc.feedback.detail.postComment")}
              </Button>
            </div>
          </form>
        )}
      </section>

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title={
          pendingDelete?.kind === "comment"
            ? t("cc.feedback.detail.deleteCommentTitle")
            : t("cc.feedback.detail.deletePostTitle")
        }
        message={
          pendingDelete?.kind === "comment"
            ? t("cc.feedback.detail.deleteCommentBody")
            : t("cc.feedback.detail.deletePostBody")
        }
        confirmLabel={t("cc.feedback.detail.delete")}
        cancelLabel={t("cc.feedback.cancel")}
        closeLabel={t("cc.feedback.close")}
        danger
        busy={deleting}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
