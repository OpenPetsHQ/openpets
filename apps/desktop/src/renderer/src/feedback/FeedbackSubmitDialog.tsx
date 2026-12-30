import React, { useEffect, useId, useRef, useState } from "react";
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
import { PageNotice, SettingRow, Switch } from "../shell/page-kit.js";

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

export interface FeedbackDraft {
  readonly title: string;
  readonly body: string;
}

export function FeedbackSubmitDialog({
  isOpen,
  initialCategory,
  draft,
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
  readonly draft: FeedbackDraft | null;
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
  const tileRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [category, setCategory] = useState<FeedbackCategory>(initialCategory);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [authorName, setAuthorName] = useState(savedDisplayName);
  const [authorNameDirty, setAuthorNameDirty] = useState(false);
  const savedDisplayNameRef = useRef(savedDisplayName);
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
    setTitle(draft?.title ?? "");
    setBody(draft?.body ?? "");
    setAuthorName(savedDisplayNameRef.current);
    setAuthorNameDirty(false);
    setIncludeDiagnostics(true);
    setIsPrivate(false);
    setSimilar([]);
    setError(null);
  }, [isOpen, initialCategory, draft]);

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

  function selectCategory(next: FeedbackCategory) {
    setCategory(next);
    if (next !== "bug") {
      setIsPrivate(false);
    }
  }

  function focusTile(index: number) {
    const nextIndex = (index + categoryOptions.length) % categoryOptions.length;
    tileRefs.current[nextIndex]?.focus();
    selectCategory(categoryOptions[nextIndex].id);
  }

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
    <AccessibleDialog
      isOpen={isOpen}
      onClose={onClose}
      titleId={titleId}
      isBusy={submitting}
      className="cc-dialog cc-feedback-dialog"
    >
      <div className="cc-dialog-head cc-feedback-dialog-head">
        <div>
          <h2 id={titleId} className="fb-dialog-title">{t("cc.feedback.compose.title")}</h2>
          <p className="fb-dialog-subtitle">{t("cc.feedback.compose.subtitle")}</p>
        </div>
        <button
          type="button"
          className="cc-icon-button"
          aria-label={t("cc.feedback.close")}
          disabled={submitting}
          onClick={onClose}
        >
          <IconX size={16} />
        </button>
      </div>

      <form onSubmit={(event) => void handleSubmit(event)} className="cc-feedback-dialog-form">
        <div className="cc-feedback-dialog-body">
          {error && (
            <PageNotice tone="error" onDismiss={() => setError(null)}>
              {error}
            </PageNotice>
          )}

          <div className="fb-category-grid" role="radiogroup" aria-label={t("cc.feedback.compose.categoryLabel")}>
            {categoryOptions.map((option, index) => {
              const selected = category === option.id;
              return (
                <button
                  key={option.id}
                  ref={(node) => {
                    tileRefs.current[index] = node;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  className={`fb-category-tile ${selected ? "selected" : ""}`}
                  onClick={() => selectCategory(option.id)}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                      event.preventDefault();
                      focusTile(index + 1);
                    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                      event.preventDefault();
                      focusTile(index - 1);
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
            <span className="fb-field-head">
              <span className="fb-label">{t("cc.feedback.compose.titleLabel")}</span>
              <span className="fb-char-count">{title.length}/{FEEDBACK_LIMITS.titleMax}</span>
            </span>
            <input
              type="text"
              className="cc-input"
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
            <span className="fb-field-head">
              <span className="fb-label">{t("cc.feedback.compose.bodyLabel")}</span>
              <span className="fb-char-count">{body.length}/{FEEDBACK_LIMITS.bodyMax}</span>
            </span>
            <textarea
              className="cc-input cc-textarea"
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
              className="cc-input"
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
            <div className="cc-list">
              <SettingRow
                label={t("cc.feedback.compose.includeDiagnostics")}
                control={(
                  <Switch
                    checked={includeDiagnostics}
                    label={t("cc.feedback.compose.includeDiagnostics")}
                    disabled={submitting}
                    onChange={setIncludeDiagnostics}
                  />
                )}
              />
              {includeDiagnostics && diagnosticsPreview && (
                <div className="fb-diagnostics-row">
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
                </div>
              )}
              <SettingRow
                label={(
                  <span className="fb-private-label">
                    <IconLock size={13} aria-hidden="true" />
                    <span>{t("cc.feedback.compose.privateBug")}</span>
                  </span>
                )}
                control={(
                  <Switch
                    checked={isPrivate}
                    label={t("cc.feedback.compose.privateBug")}
                    disabled={submitting}
                    onChange={setIsPrivate}
                  />
                )}
              />
            </div>
          )}
        </div>

        <div className="cc-dialog-footer cc-feedback-dialog-footer">
          <Button variant="secondary" size="compact" type="button" disabled={submitting} onClick={onClose}>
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
