import React, { useEffect, useState } from "react";
import {
  IconArrowRight,
  IconCalendarEvent,
  IconCheck,
  IconDownload,
  IconExternalLink,
  IconPin,
} from "@tabler/icons-react";

import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  ResolvedAnnouncement,
} from "../../../updates/announcements-contract.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import "./whats-new-page.css";

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function formatDate(iso: string, locale: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) {
    return "";
  }
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(parsed));
  } catch {
    return iso.slice(0, 10);
  }
}

function actionIcon(action: AnnouncementAction): React.ReactNode {
  if (action.type === "external") return <IconExternalLink size={15} />;
  if (action.type === "update") return <IconDownload size={15} />;
  return <IconArrowRight size={15} />;
}

export function buildBundledV5Fallback(t: (key: string) => string): ResolvedAnnouncement {
  return {
    id: "__bundled-v5-0-0__",
    startsAt: "2026-01-01T00:00:00Z",
    publishedAt: "2026-05-01T00:00:00Z",
    pinned: false,
    presentation: "feed",
    showInFeed: true,
    bannerDismissible: true,
    theme: "launch",
    category: "release",
    version: "5.0.0",
    eyebrow: t("cc.whatsNew.fallback.eyebrow"),
    title: t("cc.whatsNew.fallback.title"),
    body: t("cc.whatsNew.fallback.body"),
    highlights: [
      t("cc.whatsNew.fallback.highlight1"),
      t("cc.whatsNew.fallback.highlight2"),
      t("cc.whatsNew.fallback.highlight3"),
      t("cc.whatsNew.fallback.highlight4"),
    ],
    cta: {
      type: "navigate",
      label: t("cc.whatsNew.fallback.cta"),
      route: "get-pets",
    },
    secondaryCta: {
      type: "navigate",
      label: t("cc.whatsNew.fallback.secondaryCta"),
      route: "ai-setup",
    },
  };
}

export function AnnouncementFeedCard({
  post,
  isNew,
  locale,
  busy,
  onAction,
}: {
  readonly post: ResolvedAnnouncement;
  readonly isNew: boolean;
  readonly locale: string;
  readonly busy: boolean;
  readonly onAction: (post: ResolvedAnnouncement, action: AnnouncementAction, slot: AnnouncementActionSlot) => void;
}) {
  const { t } = useI18n();
  const [imageFailed, setImageFailed] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [failedGalleryUrls, setFailedGalleryUrls] = useState<ReadonlySet<string>>(() => new Set());

  const imageUrl = post.image?.url;
  const videoUrl = post.video?.url;
  const galleryKey = post.gallery?.map((item) => item.url).join("\0") ?? "";

  useEffect(() => {
    setImageFailed(false);
  }, [imageUrl]);

  useEffect(() => {
    setVideoFailed(false);
  }, [videoUrl]);

  useEffect(() => {
    setFailedGalleryUrls(new Set());
  }, [galleryKey]);

  const publishedLabel = formatDate(post.publishedAt, locale);
  const endsLabel = post.expiresAt && post.category === "event"
    ? formatDate(post.expiresAt, locale)
    : "";
  const imageFit = post.image?.fit ?? "cover";
  const shouldAutoPlay = Boolean(post.video?.autoplay) && !prefersReducedMotion();

  const visibleGallery = post.gallery
    ? post.gallery.filter((item) => !failedGalleryUrls.has(item.url))
    : [];

  // Cap secondary badges at 2 to keep card headers crisp (priority: version, pinned, new, endsOn).
  const secondaryBadges: React.ReactNode[] = [];
  if (post.version) {
    secondaryBadges.push(
      <span key="version" className="wn-version-pill">v{post.version.replace(/^v/i, "")}</span>,
    );
  }
  if (post.pinned && secondaryBadges.length < 2) {
    secondaryBadges.push(
      <span key="pinned" className="wn-meta-pill wn-pinned-pill">
        <IconPin size={12} aria-hidden="true" />
        {t("cc.whatsNew.pinnedBadge")}
      </span>,
    );
  }
  if (isNew && secondaryBadges.length < 2) {
    secondaryBadges.push(
      <span key="new" className="wn-new-pill">{t("cc.whatsNew.newBadge")}</span>,
    );
  }
  if (endsLabel && secondaryBadges.length < 2) {
    secondaryBadges.push(
      <span key="ends" className="wn-meta-pill">
        <IconCalendarEvent size={12} aria-hidden="true" />
        {t("cc.whatsNew.endsOn", { date: endsLabel })}
      </span>,
    );
  }

  return (
    <article className={`wn-card cc-promo-theme-${post.theme} ${post.pinned ? "is-pinned" : ""}`}>
      <div className="wn-card-meta">
        <div className="wn-card-badges">
          <span className="wn-eyebrow-pill">
            <span className="wn-eyebrow-dot" aria-hidden="true" />
            {post.eyebrow}
          </span>
          {secondaryBadges}
        </div>
        {publishedLabel && (
          <time className="wn-date" dateTime={post.publishedAt}>
            {publishedLabel}
          </time>
        )}
      </div>

      {post.video && !videoFailed && (
        <div className="wn-media wn-media-video">
          <video
            className="wn-video"
            src={post.video.url}
            poster={post.video.poster}
            aria-label={post.video.alt || post.title}
            controls
            playsInline
            preload="metadata"
            autoPlay={shouldAutoPlay}
            muted={shouldAutoPlay}
            loop={Boolean(post.video.loop)}
            onError={() => setVideoFailed(true)}
          />
        </div>
      )}

      {post.image && !imageFailed && (
        <div className={`wn-media wn-media-${imageFit}`}>
          <img
            src={post.image.url}
            alt={post.image.alt || post.title}
            className={`wn-image wn-image-${imageFit}`}
            loading="lazy"
            draggable="false"
            onError={() => setImageFailed(true)}
          />
        </div>
      )}

      {visibleGallery.length > 0 && (
        <div className={`wn-gallery wn-gallery-cols-${Math.min(visibleGallery.length, 3)}`}>
          {post.gallery!.map((item, index) => {
            if (failedGalleryUrls.has(item.url)) {
              return null;
            }
            const fit = item.fit ?? "contain";
            return (
              <figure key={`${item.url}-${index}`} className={`wn-gallery-tile wn-gallery-fit-${fit}`}>
                <img
                  src={item.url}
                  alt={item.alt || post.title}
                  loading="lazy"
                  draggable="false"
                  onError={() => {
                    setFailedGalleryUrls((current) => {
                      const next = new Set(current);
                      next.add(item.url);
                      return next;
                    });
                  }}
                />
                {item.alt && <figcaption className="wn-gallery-caption">{item.alt}</figcaption>}
              </figure>
            );
          })}
        </div>
      )}

      <div className="wn-card-copy">
        <h2 className="wn-card-title">{post.title}</h2>
        <p className="wn-card-body">{post.body}</p>
      </div>

      {post.highlights && post.highlights.length > 0 && (
        <ul className="wn-highlights">
          {post.highlights.map((item, index) => (
            <li key={`${index}-${item}`} className="wn-highlight-item">
              <span className="wn-highlight-check" aria-hidden="true">
                <IconCheck size={13} stroke={2.6} />
              </span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}

      {(post.cta || post.secondaryCta) && (
        <div className="wn-card-actions">
          {post.cta && (
            <Button
              variant="primary"
              size="compact"
              disabled={busy}
              icon={actionIcon(post.cta)}
              iconPosition="right"
              onClick={() => onAction(post, post.cta!, "primary")}
            >
              {post.cta.label}
            </Button>
          )}
          {post.secondaryCta && (
            <Button
              variant="secondary"
              size="compact"
              disabled={busy}
              icon={actionIcon(post.secondaryCta)}
              iconPosition="right"
              onClick={() => onAction(post, post.secondaryCta!, "secondary")}
            >
              {post.secondaryCta.label}
            </Button>
          )}
        </div>
      )}
    </article>
  );
}
