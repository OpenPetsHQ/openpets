import React from "react";
import { IconChevronUp, IconLanguage, IconLock, IconMessageCircle } from "@tabler/icons-react";

import { feedbackLocaleLabel, type FeedbackPost } from "../../../updates/feedback-contract.js";
import { useI18n } from "../i18n.js";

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

/** Summary card for one feedback post on FeedbackPage. */
export function FeedbackPostCard({
  post,
  hideCategoryChip = false,
  opening = false,
  voting,
  onVote,
  onOpen,
}: {
  readonly post: FeedbackPost;
  readonly hideCategoryChip?: boolean;
  readonly opening?: boolean;
  readonly voting: boolean;
  readonly onVote: (postId: string, nextVoted: boolean) => void;
  readonly onOpen: (postId: string) => void;
}) {
  const { t, locale } = useI18n();
  const voteDisabled =
    voting || post.visibility === "private" || post.locked || post.status === "closed" || !post.approved;

  return (
    <article className={`fb-card ${opening ? "is-opening" : ""}`} aria-busy={opening || undefined}>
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
          onClick={() => onVote(post.id, !post.votedByMe)}
        >
          <IconChevronUp size={17} />
          <span>{post.voteCount}</span>
        </button>
      )}

      <button type="button" className="fb-card-main" disabled={opening} onClick={() => onOpen(post.id)}>
        <div className="fb-card-head">
          <h3 className="fb-card-title">{post.title}</h3>
          {!hideCategoryChip && (
            <span className={`fb-chip fb-chip-${post.category}`}>{t(`cc.feedback.category.${post.category}`)}</span>
          )}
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
}
