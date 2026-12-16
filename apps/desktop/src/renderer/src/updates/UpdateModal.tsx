import React, { useState } from "react";
import type { UpdateStatus } from "../../../updates/update-contract.js";
import { useI18n } from "../i18n.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";

export function UpdateModal({
  isOpen,
  status,
  isBusy,
  actionError,
  onClose,
  onDownload,
  onReleaseNotes,
  onSnooze,
  onSkip,
}: {
  readonly isOpen: boolean;
  readonly status: UpdateStatus;
  readonly isBusy: boolean;
  readonly actionError?: string;
  readonly onClose: () => void;
  readonly onDownload: () => void;
  readonly onReleaseNotes: () => void;
  readonly onSnooze: () => void;
  readonly onSkip: () => void;
}) {
  const { t } = useI18n();
  const [imgError, setImgError] = useState(false);

  const imageUrl = status.image?.url;
  const [previousImage, setPreviousImage] = useState({ version: status.latestVersion, url: imageUrl });
  if (previousImage.version !== status.latestVersion || previousImage.url !== imageUrl) {
    setPreviousImage({ version: status.latestVersion, url: imageUrl });
    setImgError(false);
  }

  const version = status.latestVersion ?? "";
  const eyebrow = status.eyebrow || t("cc.updates.eyebrow");
  const title = status.title || t("cc.updates.defaultTitle", { version });
  const summary =
    status.summary ||
    t("cc.updates.defaultSummary", { currentVersion: status.currentVersion });
  const imageFit = status.image?.fit ?? "cover";
  const showReleaseNotesLink = Boolean(status.releaseUrl) && (
    status.capability === "in-place" ||
    (Boolean(status.downloadUrl) && status.releaseUrl !== status.downloadUrl)
  );
  const downloadLabel = status.capability === "in-place"
    ? t("cc.settings.updates.download")
    : t("cc.settings.updates.get");

  return (
    <AccessibleDialog
      isOpen={isOpen}
      isBusy={isBusy}
      onClose={onClose}
      titleId="update-dialog-title"
      className="cc-promo-dialog cc-promo-theme-update"
    >
      <div className="cc-promo-head">
        <div className="cc-promo-badges">
          <span className="cc-promo-eyebrow">
            <span className="cc-promo-eyebrow-dot" aria-hidden="true" />
            {eyebrow}
          </span>
          {version && <span className="cc-promo-version">v{version}</span>}
        </div>
        <button
          type="button"
          className="cc-promo-close"
          aria-label={t("common.close")}
          onClick={onClose}
          disabled={isBusy}
        >
          <CloseIcon />
        </button>
      </div>

      <div className="cc-promo-body">
        {imageUrl && !imgError && (
          <div className={`cc-promo-stage cc-promo-stage-${imageFit}`}>
            <img
              src={imageUrl}
              alt={status.image?.alt || title}
              className={`cc-promo-art cc-promo-art-${imageFit}`}
              onError={() => setImgError(true)}
              draggable="false"
            />
          </div>
        )}

        <div className="cc-promo-copy">
          <h2 id="update-dialog-title" className="cc-promo-title">
            {title}
          </h2>
          <p className="cc-promo-desc">{summary}</p>
        </div>

        {status.highlights && status.highlights.length > 0 && (
          <ul className="cc-promo-highlights">
            {status.highlights.map((item) => (
              <li key={item} className="cc-promo-highlight-item">
                <CheckIcon />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        )}

        {showReleaseNotesLink && (
          <div>
            <button
              type="button"
              className="cc-promo-text-link"
              onClick={onReleaseNotes}
              disabled={isBusy}
            >
              {t("cc.updates.releaseNotes")}
            </button>
          </div>
        )}
        {actionError && <p role="alert" className="cc-promo-desc">{actionError}</p>}
      </div>

      <div className="cc-promo-footer cc-promo-footer-split">
        <div>
          {!status.skipped && version && (
            <button
              type="button"
              className="cc-promo-text-link cc-promo-text-muted"
              onClick={onSkip}
              disabled={isBusy}
            >
              {t("cc.updates.skipVersion", { version })}
            </button>
          )}
        </div>
        <div className="cc-promo-footer-actions">
          <Button variant="secondary" size="compact" onClick={onSnooze} disabled={isBusy}>
            {t("cc.updates.remindLater")}
          </Button>
          <Button
            variant="primary"
            size="compact"
            onClick={onDownload}
            disabled={isBusy}
            icon={<ExternalIcon />}
            iconPosition="right"
          >
            {downloadLabel}
          </Button>
        </div>
      </div>
    </AccessibleDialog>
  );
}

function CloseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function ExternalIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 3h6v6" />
      <path d="M10 14 21 3" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </svg>
  );
}
