import React, { useCallback, useEffect, useId, useState } from "react";
import { IconSend, IconTrash, IconX } from "@tabler/icons-react";

import type {
  StudioComment,
  StudioCommentTargetKind,
  StudioCommentThread,
  StudioResult,
} from "../../../studio-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";
import { FeedModalDialog } from "./FeedModalDialog.js";

function CommentRow({
  comment,
  isReply = false,
  deletingId,
  onDelete,
}: {
  readonly comment: StudioComment;
  readonly isReply?: boolean;
  readonly deletingId: string | null;
  readonly onDelete: (commentId: string) => void;
}) {
  const { t } = useI18n();
  const avatarUrl = safeStudioMediaUrl(comment.author?.avatarUrl ?? undefined);
  return (
    <div className={`cc-feed-comment-row ${isReply ? "is-reply" : ""}`}>
      {avatarUrl ? (
        <img src={avatarUrl} alt="" className="cc-feed-comment-avatar" width={26} height={26} loading="lazy" />
      ) : (
        <span className="cc-feed-comment-avatar-fallback" aria-hidden="true">
          {(comment.author?.name || comment.author?.username || "?").slice(0, 1).toUpperCase()}
        </span>
      )}
      <div className="cc-feed-comment-content">
        <div className="cc-feed-comment-meta">
          <strong>{comment.author?.name || comment.author?.username || t("cc.feed.deletedAuthor")}</strong>
          {comment.canDelete && !comment.deleted && (
            <button
              type="button"
              className="cc-feed-icon-btn"
              aria-label={t("cc.feed.comments.delete")}
              disabled={deletingId === comment.id}
              onClick={() => onDelete(comment.id)}
            >
              <IconTrash size={13} />
            </button>
          )}
        </div>
        <p className={comment.deleted ? "cc-feed-comment-deleted" : undefined}>
          {comment.deleted ? t("cc.feed.comments.deletedBody") : comment.body}
        </p>
        {comment.replies.length > 0 && (
          <div className="cc-feed-comment-replies">
            {comment.replies.map((reply) => (
              <CommentRow
                key={reply.id}
                comment={reply}
                isReply
                deletingId={deletingId}
                onDelete={onDelete}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function FeedCommentsDialog({
  target,
  signedIn,
  onClose,
  onLoadThread,
  onAddComment,
  onDeleteComment,
  onRequireSignIn,
  onCountChanged,
}: {
  readonly target: { readonly kind: StudioCommentTargetKind; readonly id: string; readonly title: string } | null;
  readonly signedIn: boolean;
  readonly onClose: () => void;
  readonly onLoadThread: (kind: StudioCommentTargetKind, id: string) => Promise<StudioResult<StudioCommentThread>>;
  readonly onAddComment: (kind: StudioCommentTargetKind, id: string, body: string) => Promise<StudioResult<StudioComment>>;
  readonly onDeleteComment: (commentId: string) => Promise<StudioResult<{ readonly ok: true }>>;
  readonly onRequireSignIn: (reason: string) => void;
  readonly onCountChanged: (kind: StudioCommentTargetKind, id: string, count: number) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();

  const [thread, setThread] = useState<StudioCommentThread | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!target) return;
    setLoading(true);
    setError(null);
    const result = await onLoadThread(target.kind, target.id);
    setLoading(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setThread(result.data);
    onCountChanged(target.kind, target.id, result.data.count);
  }, [target, onLoadThread, onCountChanged]);

  useEffect(() => {
    if (!target) {
      setThread(null);
      setBody("");
      setError(null);
      return;
    }
    void load();
  }, [target, load]);

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!target || submitting) return;
    if (!signedIn) {
      onRequireSignIn(t("cc.feed.auth.reasonComment"));
      return;
    }
    const trimmed = body.trim();
    if (!trimmed) return;
    setSubmitting(true);
    setError(null);
    const result = await onAddComment(target.kind, target.id, trimmed);
    setSubmitting(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setBody("");
    await load();
  }

  async function handleDelete(commentId: string): Promise<void> {
    if (!target || deletingId) return;
    setDeletingId(commentId);
    setError(null);
    const result = await onDeleteComment(commentId);
    setDeletingId(null);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    await load();
  }

  return (
    <FeedModalDialog
      isOpen={target !== null}
      onClose={onClose}
      titleId={titleId}
      isBusy={submitting}
      className="cc-feed-comments-modal"
    >
      <div className="cc-feed-dialog-header">
        <div>
          <h1 id={titleId} className="cc-feed-dialog-title">
            {t("cc.feed.comments.title", { name: target?.title ?? "" })}
          </h1>
          <p className="cc-feed-dialog-subtitle">
            {t("cc.feed.comments.count", { count: String(thread?.count ?? 0) })}
          </p>
        </div>
        <button type="button" className="cc-feed-icon-btn" aria-label={t("cc.feed.close")} onClick={onClose}>
          <IconX size={18} />
        </button>
      </div>

      <div className="cc-feed-dialog-body cc-feed-comments-body">
        {error && <PageNotice tone="error">{error}</PageNotice>}

        {loading && !thread ? (
          <p className="cc-feed-muted">{t("cc.feed.loading")}</p>
        ) : thread && thread.comments.length > 0 ? (
          <div className="cc-feed-comment-list">
            {thread.comments.map((comment) => (
              <CommentRow
                key={comment.id}
                comment={comment}
                deletingId={deletingId}
                onDelete={(id) => void handleDelete(id)}
              />
            ))}
          </div>
        ) : (
          <p className="cc-feed-muted">{t("cc.feed.comments.empty")}</p>
        )}

        <form className="cc-feed-comment-form" onSubmit={(event) => void handleSubmit(event)}>
          <input
            type="text"
            value={body}
            maxLength={1500}
            placeholder={signedIn ? t("cc.feed.comments.placeholder") : t("cc.feed.comments.signInPlaceholder")}
            disabled={submitting}
            onChange={(event) => setBody(event.target.value)}
          />
          <Button
            type="submit"
            variant="primary"
            size="compact"
            icon={<IconSend size={14} />}
            disabled={submitting || (signedIn && !body.trim())}
          >
            {signedIn ? t("cc.feed.comments.send") : t("cc.feed.auth.signIn")}
          </Button>
        </form>
      </div>
    </FeedModalDialog>
  );
}
