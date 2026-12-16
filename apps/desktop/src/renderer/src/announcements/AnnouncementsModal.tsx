import React, { useEffect, useState } from "react";
import type { AnnouncementAction, ResolvedAnnouncement } from "../../../updates/announcements-contract.js";
import { useI18n } from "../i18n.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { builtInPetThumbnailUrl } from "../components/PetSprite.js";

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function AnnouncementsModal({
  isOpen,
  announcement,
  isBusy,
  onClose,
  onPrimaryAction,
  onSecondaryAction,
}: {
  readonly isOpen: boolean;
  readonly announcement: ResolvedAnnouncement;
  readonly isBusy: boolean;
  readonly onClose: () => void;
  readonly onPrimaryAction: () => void;
  readonly onSecondaryAction: () => void;
}) {
  const { t } = useI18n();
  const [imgError, setImgError] = useState(false);
  const [videoError, setVideoError] = useState(false);

  const imageUrl = announcement.image?.url;
  const videoUrl = announcement.video?.url;

  useEffect(() => {
    setImgError(false);
    setVideoError(false);
  }, [announcement.id, imageUrl, videoUrl]);

  const imageFit = announcement.image?.fit ?? "cover";
  const themeClass = `cc-promo-theme-${announcement.theme}`;
  const shouldAutoPlay = Boolean(announcement.video?.autoplay) && !prefersReducedMotion();

  return (
    <AccessibleDialog
      isOpen={isOpen}
      isBusy={isBusy}
      onClose={onClose}
      titleId="announcement-dialog-title"
      className={`cc-promo-dialog ${themeClass}`}
    >
      <div className="cc-promo-head">
        <span className="cc-promo-eyebrow">
          <span className="cc-promo-eyebrow-dot" aria-hidden="true" />
          {announcement.eyebrow}
        </span>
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
        {videoUrl && !videoError ? (
          <div className="cc-promo-stage cc-promo-stage-cover">
            <video
              className="cc-promo-art cc-promo-art-cover"
              src={videoUrl}
              poster={announcement.video?.poster}
              aria-label={announcement.video?.alt || announcement.title}
              controls
              playsInline
              preload="metadata"
              autoPlay={shouldAutoPlay}
              muted={shouldAutoPlay}
              loop={Boolean(announcement.video?.loop)}
              onError={() => setVideoError(true)}
            />
          </div>
        ) : (
          <div className={`cc-promo-stage cc-promo-stage-${imageUrl && !imgError ? imageFit : "contain"}`}>
            {imageUrl && !imgError ? (
              <img
                src={imageUrl}
                alt={announcement.image?.alt || announcement.title}
                className={`cc-promo-art cc-promo-art-${imageFit}`}
                onError={() => setImgError(true)}
                draggable="false"
              />
            ) : (
              <img
                className="cc-promo-fallback-pet"
                src={builtInPetThumbnailUrl}
                alt={announcement.title}
                draggable="false"
              />
            )}
          </div>
        )}

        <div className="cc-promo-copy">
          <h2 id="announcement-dialog-title" className="cc-promo-title">
            {announcement.title}
          </h2>
          <p className="cc-promo-desc">{announcement.body}</p>
        </div>

        {announcement.highlights && announcement.highlights.length > 0 && (
          <ul className="cc-promo-highlights">
            {announcement.highlights.map((item) => (
              <li key={item} className="cc-promo-highlight-item">
                <CheckIcon />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="cc-promo-footer">
        <Button variant="secondary" size="compact" onClick={onClose} disabled={isBusy}>
          {t("whatsNew.dismiss")}
        </Button>
        {announcement.secondaryCta && (
          <Button
            variant="secondary"
            size="compact"
            onClick={onSecondaryAction}
            disabled={isBusy}
            icon={actionIcon(announcement.secondaryCta)}
            iconPosition="right"
          >
            {announcement.secondaryCta.label}
          </Button>
        )}
        {announcement.cta && (
          <Button
            variant="primary"
            size="compact"
            onClick={onPrimaryAction}
            disabled={isBusy}
            icon={actionIcon(announcement.cta)}
            iconPosition="right"
          >
            {announcement.cta.label}
          </Button>
        )}
      </div>
    </AccessibleDialog>
  );
}

function actionIcon(action: AnnouncementAction): React.ReactNode {
  if (action.type === "external") return <ExternalIcon />;
  if (action.type === "update") return <UpdateIcon />;
  return <ArrowRightIcon />;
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

function ArrowRightIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </svg>
  );
}

function UpdateIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 20h14" />
    </svg>
  );
}
