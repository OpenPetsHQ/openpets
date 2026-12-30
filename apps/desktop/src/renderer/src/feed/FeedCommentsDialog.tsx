import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { IconSend, IconTrash, IconX } from "@tabler/icons-react";

import type {
  StudioComment,
  StudioCommentTargetKind,
  StudioCommentThread,
  StudioResult,
} from "../../../studio/studio-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { AccessibleDialog, ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { PawTrail } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";

function CommentRow({
  comment,
  isReply = false,
  deletingId,
  onDelete,
  onOpenCreator,
}: {
  readonly comment: StudioComment;
  readonly isReply?: boolean;
  readonly deletingId: string | null;
  readonly onDelete: (commentId: string) => void;
  readonly onOpenCreator?: (username: string) => void;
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
          {comment.author?.username && onOpenCreator ? (
            <button
              type="button"
              className="cc-feed-inline-user"
              onClick={() => onOpenCreator(comment.author!.username)}
            >
              {comment.author.name || comment.author.username}
            </button>
          ) : (
            <strong>{comment.author?.name || comment.author?.username || t("cc.feed.deletedAuthor")}</strong>
          )}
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
                onOpenCreator={onOpenCreator}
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
  suspended = false,
  signedIn,
  onClose,
  onLoadThread,
  onAddComment,
  onDeleteComment,
  onRequireSignIn,
  onThreadUpdated,
  onOpenCreator,
}: {
  readonly target: { readonly kind: StudioCommentTargetKind; readonly id: string; readonly title: string } | null;
  readonly suspended?: boolean;
  readonly signedIn: boolean;
  readonly onClose: () => void;
  readonly onLoadThread: (kind: StudioCommentTargetKind, id: string) => Promise<StudioResult<StudioCommentThread>>;
  readonly onAddComment: (kind: StudioCommentTargetKind, id: string, body: string) => Promise<StudioResult<StudioComment>>;
  readonly onDeleteComment: (commentId: string) => Promise<StudioResult<{ readonly ok: true }>>;
  readonly onRequireSignIn: (reason: string) => void;
  readonly onThreadUpdated?: (kind: StudioCommentTargetKind, id: string, thread: StudioCommentThread) => void;
  readonly onOpenCreator?: (username: string) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();

  const [thread, setThread] = useState<StudioCommentThread | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteCommentId, setConfirmDeleteCommentId] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loadGenRef = useRef(0);
  const prevSignedInRef = useRef(signedIn);
  const onLoadThreadRef = useRef(onLoadThread);
  const onThreadUpdatedRef = useRef(onThreadUpdated);
  onLoadThreadRef.current = onLoadThread;
  onThreadUpdatedRef.current = onThreadUpdated;

  const targetKind = target?.kind ?? null;
  const targetId = target?.id ?? null;

  const load = useCallback(async (kind: StudioCommentTargetKind, id: string, generation: number) => {
    setLoading(true);
    setError(null);
    const result = await onLoadThreadRef.current(kind, id);
    if (generation !== loadGenRef.current) {
      return;
    }
    setLoading(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setThread(result.data);
    onThreadUpdatedRef.current?.(kind, id, result.data);
  }, []);

  useEffect(() => {
    const generation = ++loadGenRef.current;
    setThread(null);
    setBody("");
    setError(null);
    setSubmitting(false);
    setDeletingId(null);
    if (!targetKind || !targetId) {
      setLoading(false);
      return;
    }
    void load(targetKind, targetId, generation);
    return () => {
      loadGenRef.current += 1;
    };
  }, [targetKind, targetId, load]);

  useEffect(() => {
    const wasSignedIn = prevSignedInRef.current;
    prevSignedInRef.current = signedIn;
    if (!wasSignedIn && signedIn && targetKind && targetId) {
      const generation = ++loadGenRef.current;
      void load(targetKind, targetId, generation);
    }
  }, [signedIn, targetKind, targetId, load]);

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!targetKind || !targetId || submitting) return;
    if (!signedIn) {
      onRequireSignIn(t("cc.feed.auth.reasonComment"));
      return;
    }
    const trimmed = body.trim();
    if (!trimmed) return;
    const generation = loadGenRef.current;
    setSubmitting(true);
    setError(null);
    const result = await onAddComment(targetKind, targetId, trimmed);
    if (generation !== loadGenRef.current) return;
    setSubmitting(false);
    if (!result.ok) {
      if (result.kind === "unauthorized") {
        onRequireSignIn(t("cc.feed.auth.reasonComment"));
        return;
      }
      setError(result.message);
      return;
    }
    setBody("");
    await load(targetKind, targetId, generation);
  }

  async function handleDelete(commentId: string): Promise<void> {
    if (!targetKind || !targetId || deletingId) return;
    const generation = loadGenRef.current;
    setDeletingId(commentId);
    setError(null);
    const result = await onDeleteComment(commentId);
    if (generation !== loadGenRef.current) return;
    setDeletingId(null);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    await load(targetKind, targetId, generation);
  }

  return (
    <>
      <AccessibleDialog
        isOpen={target !== null && !suspended}
        onClose={onClose}
        titleId={titleId}
        isBusy={submitting}
        className="cc-feed-dialog cc-feed-comments-modal"
      >
        <div className="cc-feed-dialog-header">
          <div>
            <h2 id={titleId} className="cc-feed-dialog-title">
              {t("cc.feed.comments.title", { name: target?.title ?? "" })}
            </h2>
            <p className="cc-feed-dialog-subtitle">
              {t("cc.feed.comments.count", { count: String(thread?.count ?? 0) })}
            </p>
          </div>
          <button type="button" className="cc-feed-icon-btn" aria-label={t("cc.feed.close")} onClick={onClose}>
            <IconX size={18} />
          </button>
        </div>

        <div className="cc-feed-dialog-body cc-feed-comments-body">
          {loading && !thread ? (
            <PawTrail label={t("cc.feed.loadingMore")} />
          ) : thread && thread.comments.length > 0 ? (
            <div className="cc-feed-comment-list">
              {thread.comments.map((comment) => (
                <CommentRow
                  key={comment.id}
                  comment={comment}
                  deletingId={deletingId}
                  onDelete={(id) => setConfirmDeleteCommentId(id)}
                  onOpenCreator={onOpenCreator ? (username) => {
                    onClose();
                    onOpenCreator(username);
                  } : undefined}
                />
              ))}
            </div>
          ) : (
            !error && <p className="cc-feed-muted">{t("cc.feed.comments.empty")}</p>
          )}
        </div>

        {error && <PageNotice tone="error">{error}</PageNotice>}

        <form className="cc-feed-comment-form cc-feed-comments-footer" onSubmit={(event) => void handleSubmit(event)}>
          <input
            type="text"
            value={body}
            maxLength={1500}
            aria-label={signedIn ? t("cc.feed.comments.placeholder") : t("cc.feed.comments.signInPlaceholder")}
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
      </AccessibleDialog>

      <ConfirmDialog
        isOpen={confirmDeleteCommentId !== null}
        title={t("cc.feed.comments.deleteConfirmTitle")}
        message={t("cc.feed.comments.deleteConfirmBody")}
        confirmLabel={t("cc.feed.comments.delete")}
        cancelLabel={t("cc.feed.cancel")}
        closeLabel={t("cc.feed.close")}
        busy={deletingId !== null}
        onClose={() => setConfirmDeleteCommentId(null)}
        onConfirm={() => {
          const id = confirmDeleteCommentId;
          setConfirmDeleteCommentId(null);
          if (id) {
            void handleDelete(id);
          }
        }}
      />
    </>
  );
}
