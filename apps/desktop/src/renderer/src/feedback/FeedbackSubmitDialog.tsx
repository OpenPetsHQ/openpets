import React, { useEffect, useId, useState } from "react";
import {
  IconBug,
  IconChevronUp,
  IconLock,
  IconPaw,
  IconPuzzle,
  IconSparkles,
  IconX,
} from "@tabler/icons-react";

import {
  FEEDBACK_LIMITS,
  type FeedbackCategory,
  type FeedbackCreateInput,
  type FeedbackDiagnostics,
  type FeedbackPost,
  type FeedbackResult,
  type FeedbackSimilarItem,
  type FeedbackVoteResult,
} from "../../../updates/feedback-contract.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";

const categoryOptions: readonly {
  readonly id: FeedbackCategory;
  readonly labelKey: string;
  readonly icon: React.ReactNode;
}[] = [
  { id: "pet", labelKey: "cc.feedback.compose.type.pet", icon: <IconPaw size={16} /> },
  { id: "plugin", labelKey: "cc.feedback.compose.type.plugin", icon: <IconPuzzle size={16} /> },
  { id: "feature", labelKey: "cc.feedback.compose.type.feature", icon: <IconSparkles size={16} /> },
  { id: "bug", labelKey: "cc.feedback.compose.type.bug", icon: <IconBug size={16} /> },
];

export function FeedbackSubmitDialog({
  isOpen,
  initialCategory,
  savedDisplayName,
  diagnosticsPreview,
  onClose,
  onFindSimilar,
  onUpvoteSimilar,
  onOpenExisting,
  onSubmit,
}: {
  readonly isOpen: boolean;
  readonly initialCategory: FeedbackCategory;
  readonly savedDisplayName: string;
  readonly diagnosticsPreview: FeedbackDiagnostics | null;
  readonly onClose: () => void;
  readonly onFindSimilar: (query: string, category: FeedbackCategory) => Promise<FeedbackResult<readonly FeedbackSimilarItem[]>>;
  readonly onUpvoteSimilar: (postId: string, on: boolean) => Promise<FeedbackResult<FeedbackVoteResult> | null>;
  readonly onOpenExisting: (postId: string) => void;
  readonly onSubmit: (input: FeedbackCreateInput) => Promise<FeedbackResult<FeedbackPost>>;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const [category, setCategory] = useState<FeedbackCategory>(initialCategory);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [authorName, setAuthorName] = useState(savedDisplayName);
  const [authorNameDirty, setAuthorNameDirty] = useState(false);
  const savedDisplayNameRef = React.useRef(savedDisplayName);
  savedDisplayNameRef.current = savedDisplayName;
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [isPrivate, setIsPrivate] = useState(false);
  const [similar, setSimilar] = useState<readonly FeedbackSimilarItem[]>([]);
  const [similarVotingIds, setSimilarVotingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setCategory(initialCategory);
    setTitle("");
    setBody("");
    setAuthorName(savedDisplayNameRef.current);
    setAuthorNameDirty(false);
    setIncludeDiagnostics(true);
    setIsPrivate(false);
    setSimilar([]);
    setError(null);
  }, [isOpen, initialCategory]);

  useEffect(() => {
    if (!isOpen || authorNameDirty || !savedDisplayName) return;
    setAuthorName(savedDisplayName);
  }, [isOpen, authorNameDirty, savedDisplayName]);

  useEffect(() => {
    if (!isOpen || isPrivate || title.trim().length < 4) {
      setSimilar([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const result = await onFindSimilar(title.trim(), category);
      if (!cancelled && result.ok) {
        setSimilar(result.data);
      }
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, isPrivate, title, category, onFindSimilar]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();
    if (trimmedTitle.length < FEEDBACK_LIMITS.titleMin) {
      setError(t("cc.feedback.compose.errorTitleShort"));
      return;
    }
    if (trimmedBody.length < FEEDBACK_LIMITS.bodyMin) {
      setError(t("cc.feedback.compose.errorBodyShort"));
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await onSubmit({
      category,
      title: trimmedTitle,
      body: trimmedBody,
      visibility: category === "bug" && isPrivate ? "private" : "public",
      authorName: authorName.trim(),
      includeDiagnostics: category === "bug" && includeDiagnostics,
    });
    setSubmitting(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    onClose();
  }

  return (
    <AccessibleDialog isOpen={isOpen} onClose={onClose} titleId={titleId} isBusy={submitting} className="fb-modal">
      <div className="fb-modal-head">
        <div>
          <h2 id={titleId} className="fb-modal-title">{t("cc.feedback.compose.title")}</h2>
          <p className="fb-modal-subtitle">{t("cc.feedback.compose.subtitle")}</p>
        </div>
        <Button variant="secondary" size="compact" ariaLabel={t("cc.feedback.close")} disabled={submitting} onClick={onClose}>
          <IconX size={16} />
        </Button>
      </div>

      {error && <PageNotice tone="error">{error}</PageNotice>}

      <form onSubmit={(event) => void handleSubmit(event)} className="fb-list">
        <div className="fb-category-grid" role="radiogroup" aria-label={t("cc.feedback.compose.categoryLabel")}>
          {categoryOptions.map((option) => {
            const selected = category === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`fb-category-tile ${selected ? "selected" : ""}`}
                onClick={() => {
                  setCategory(option.id);
                  if (option.id !== "bug") {
                    setIsPrivate(false);
                  }
                }}
              >
                {option.icon}
                <span>{t(option.labelKey)}</span>
              </button>
            );
          })}
        </div>

        <label className="fb-field">
          <span className="fb-label">{t("cc.feedback.compose.titleLabel")}</span>
          <input
            type="text"
            className="fb-input"
            value={title}
            maxLength={FEEDBACK_LIMITS.titleMax}
            placeholder={t(`cc.feedback.compose.titlePlaceholder.${category}`)}
            onChange={(event) => setTitle(event.target.value)}
            required
          />
        </label>

        {similar.length > 0 && (
          <div className="fb-similar-box">
            <span className="fb-similar-head">{t("cc.feedback.compose.similarHeading")}</span>
            {similar.map((item) => (
              <div key={item.id} className="fb-similar-row">
                <button
                  type="button"
                  className="fb-similar-link"
                  onClick={() => {
                    onClose();
                    onOpenExisting(item.id);
                  }}
                >
                  {item.title}
                </button>
                <Button
                  variant={item.votedByMe ? "primary" : "secondary"}
                  size="compact"
                  icon={<IconChevronUp size={14} />}
                  disabled={similarVotingIds.has(item.id)}
                  onClick={() => {
                    const prevOn = item.votedByMe;
                    const prevCount = item.voteCount;
                    const nextOn = !prevOn;
                    setSimilarVotingIds((prev) => new Set(prev).add(item.id));
                    setSimilar((prev) =>
                      prev.map((candidate) =>
                        candidate.id === item.id
                          ? { ...candidate, votedByMe: nextOn, voteCount: Math.max(0, prevCount + (nextOn ? 1 : -1)) }
                          : candidate,
                      ),
                    );
                    void onUpvoteSimilar(item.id, nextOn).then((result) => {
                      setSimilarVotingIds((prev) => {
                        const next = new Set(prev);
                        next.delete(item.id);
                        return next;
                      });
                      if (!result) return;
                      if (!result.ok) {
                        setError(result.message);
                        setSimilar((prev) =>
                          prev.map((candidate) =>
                            candidate.id === item.id
                              ? { ...candidate, votedByMe: prevOn, voteCount: prevCount }
                              : candidate,
                          ),
                        );
                        return;
                      }
                      setSimilar((prev) =>
                        prev.map((candidate) =>
                          candidate.id === item.id
                            ? { ...candidate, votedByMe: result.data.votedByMe, voteCount: result.data.voteCount }
                            : candidate,
                        ),
                      );
                    });
                  }}
                >
                  {item.voteCount}
                </Button>
              </div>
            ))}
          </div>
        )}

        <label className="fb-field">
          <span className="fb-label">{t("cc.feedback.compose.bodyLabel")}</span>
          <textarea
            className="fb-textarea"
            value={body}
            maxLength={FEEDBACK_LIMITS.bodyMax}
            placeholder={t(`cc.feedback.compose.bodyPlaceholder.${category}`)}
            onChange={(event) => setBody(event.target.value)}
            required
          />
        </label>

        <label className="fb-field">
          <span className="fb-label">{t("cc.feedback.compose.nameLabel")}</span>
          <input
            type="text"
            className="fb-input"
            value={authorName}
            maxLength={FEEDBACK_LIMITS.authorNameMax}
            placeholder={t("cc.feedback.compose.namePlaceholder")}
            onChange={(event) => {
              setAuthorNameDirty(true);
              setAuthorName(event.target.value);
            }}
          />
        </label>

        {category === "bug" && (
          <>
            <label className="fb-check-row">
              <input
                type="checkbox"
                checked={includeDiagnostics}
                onChange={(event) => setIncludeDiagnostics(event.target.checked)}
              />
              <span>{t("cc.feedback.compose.includeDiagnostics")}</span>
            </label>
            {includeDiagnostics && diagnosticsPreview && (
              <details className="fb-diagnostics-box">
                <summary>{t("cc.feedback.compose.diagnosticsPreview")}</summary>
                <div className="fb-diagnostics-grid">
                  {diagnosticsPreview.appVersion && <span>v{diagnosticsPreview.appVersion}</span>}
                  {diagnosticsPreview.platform && <span>{diagnosticsPreview.platform}/{diagnosticsPreview.arch ?? "?"}</span>}
                  {diagnosticsPreview.installedPetCount !== undefined && (
                    <span>{t("cc.feedback.diagnostics.pets", { count: diagnosticsPreview.installedPetCount })}</span>
                  )}
                  {diagnosticsPreview.motionPetCount !== undefined && (
                    <span>{t("cc.feedback.diagnostics.motionPets", { count: diagnosticsPreview.motionPetCount })}</span>
                  )}
                  {diagnosticsPreview.enabledPluginCount !== undefined && (
                    <span>{t("cc.feedback.diagnostics.plugins", { count: diagnosticsPreview.enabledPluginCount })}</span>
                  )}
                </div>
              </details>
            )}
            <label className="fb-check-row">
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(event) => setIsPrivate(event.target.checked)}
              />
              <span>
                <IconLock size={13} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
                {t("cc.feedback.compose.privateBug")}
              </span>
            </label>
          </>
        )}

        <div className="fb-modal-footer">
          <Button variant="secondary" size="compact" disabled={submitting} onClick={onClose}>
            {t("cc.feedback.cancel")}
          </Button>
          <Button variant="primary" size="compact" type="submit" disabled={submitting}>
            {submitting ? t("cc.feedback.compose.submitting") : t("cc.feedback.compose.submit")}
          </Button>
        </div>
      </form>
    </AccessibleDialog>
  );
}
