import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  IconArrowRight,
  IconArrowUpCircle,
  IconCalendarEvent,
  IconCheck,
  IconDownload,
  IconExternalLink,
  IconGift,
  IconPin,
  IconRefresh,
  IconSparkles,
} from "@tabler/icons-react";

import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  AnnouncementCategory,
  AnnouncementSnapshot,
  ResolvedAnnouncement,
} from "../../../updates/announcements-contract.js";
import type { UpdateStatus } from "../../../updates/update-contract.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageHeader, PageNotice, PageTabs, type PageTab } from "../shell/page-kit.js";
import "./whats-new-page.css";

type FilterId = "all" | "releases" | "pets" | "plugins" | "events";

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

function matchesFilter(category: AnnouncementCategory, filter: FilterId): boolean {
  if (filter === "all") return true;
  if (filter === "releases") return category === "release";
  if (filter === "pets") return category === "pet" || category === "outfit";
  if (filter === "plugins") return category === "plugin";
  return category === "event" || category === "feature";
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

  return (
    <article className={`wn-card cc-promo-theme-${post.theme} ${post.pinned ? "is-pinned" : ""}`}>
      <div className="wn-card-meta">
        <div className="wn-card-badges">
          <span className="wn-eyebrow-pill">
            <span className="wn-eyebrow-dot" aria-hidden="true" />
            {post.eyebrow}
          </span>
          {post.version && <span className="wn-version-pill">v{post.version.replace(/^v/i, "")}</span>}
          {post.pinned && (
            <span className="wn-meta-pill wn-pinned-pill">
              <IconPin size={12} aria-hidden="true" />
              {t("cc.whatsNew.pinnedBadge")}
            </span>
          )}
          {isNew && <span className="wn-new-pill">{t("cc.whatsNew.newBadge")}</span>}
          {endsLabel && (
            <span className="wn-meta-pill">
              <IconCalendarEvent size={12} aria-hidden="true" />
              {t("cc.whatsNew.endsOn", { date: endsLabel })}
            </span>
          )}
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

export function WhatsNewPage({
  snapshot,
  updateStatus,
  onRefresh,
  onMarkSeen,
  onAction,
  onOpenUpdate,
}: {
  readonly snapshot: AnnouncementSnapshot | null;
  readonly updateStatus: UpdateStatus | null;
  readonly onRefresh: () => Promise<void>;
  readonly onMarkSeen: (ids: readonly string[]) => Promise<void>;
  readonly onAction: (post: ResolvedAnnouncement, action: AnnouncementAction, slot: AnnouncementActionSlot) => Promise<void> | void;
  readonly onOpenUpdate: () => void;
}) {
  const { t, locale } = useI18n();
  const [filter, setFilter] = useState<FilterId>("all");
  const [refreshing, setRefreshing] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState("");
  // Keep initially unread IDs highlighted as "New" during this visit while clearing the sidebar dot.
  const [sessionNewIds, setSessionNewIds] = useState<ReadonlySet<string>>(() => new Set());
  const markedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const unread = snapshot?.unreadIds ?? [];
    if (unread.length === 0) {
      return;
    }
    const toMark = unread.filter((id) => !markedRef.current.has(id));
    if (toMark.length === 0) {
      return;
    }
    for (const id of toMark) {
      markedRef.current.add(id);
    }
    setSessionNewIds((current) => {
      const next = new Set(current);
      for (const id of toMark) {
        next.add(id);
      }
      return next;
    });
    void onMarkSeen(toMark).catch((err: unknown) => {
      console.error(`[ControlCenterWhatsNewPage] mark seen failed: ${String(err)}`);
    });
  }, [snapshot?.unreadIds, onMarkSeen]);

  const posts = useMemo(() => {
    const remote = snapshot?.feed ?? [];
    const hasRemoteV5 = remote.some((item) =>
      item.category === "release" && item.version?.replace(/^v/i, "") === "5.0.0",
    );
    if (hasRemoteV5) {
      return remote;
    }
    return [...remote, buildBundledV5Fallback(t)];
  }, [snapshot?.feed, t]);

  const tabs = useMemo<readonly PageTab<FilterId>[]>(() => {
    const counts = {
      all: posts.length,
      releases: posts.filter((post) => matchesFilter(post.category, "releases")).length,
      pets: posts.filter((post) => matchesFilter(post.category, "pets")).length,
      plugins: posts.filter((post) => matchesFilter(post.category, "plugins")).length,
      events: posts.filter((post) => matchesFilter(post.category, "events")).length,
    };
    const items: PageTab<FilterId>[] = [
      { id: "all", label: t("cc.whatsNew.filter.all"), count: counts.all },
    ];
    if (counts.releases > 0) {
      items.push({ id: "releases", label: t("cc.whatsNew.filter.releases"), count: counts.releases });
    }
    if (counts.pets > 0) {
      items.push({ id: "pets", label: t("cc.whatsNew.filter.pets"), count: counts.pets });
    }
    if (counts.plugins > 0) {
      items.push({ id: "plugins", label: t("cc.whatsNew.filter.plugins"), count: counts.plugins });
    }
    if (counts.events > 0) {
      items.push({ id: "events", label: t("cc.whatsNew.filter.events"), count: counts.events });
    }
    return items;
  }, [posts, t]);

  const activeFilter: FilterId = tabs.some((tab) => tab.id === filter) ? filter : "all";
  const visiblePosts = useMemo(
    () => posts.filter((post) => matchesFilter(post.category, activeFilter)),
    [posts, activeFilter],
  );

  async function handleRefresh(): Promise<void> {
    if (refreshing) return;
    setRefreshing(true);
    setError("");
    try {
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(false);
    }
  }

  async function handleCardAction(
    post: ResolvedAnnouncement,
    action: AnnouncementAction,
    slot: AnnouncementActionSlot,
  ): Promise<void> {
    if (actionBusy) return;
    setActionBusy(true);
    setError("");
    try {
      await onAction(post, action, slot);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setActionBusy(false);
    }
  }

  const updateAvailable = updateStatus?.state === "available" && Boolean(updateStatus.latestVersion);

  return (
    <div className="cc-page">
      <PageHeader
        title={t("cc.whatsNew.title")}
        description={t("cc.whatsNew.description")}
        art="whats-new"
        actions={(
          <Button
            variant="secondary"
            size="compact"
            icon={<IconRefresh size={15} className={refreshing ? "wn-spin" : undefined} />}
            disabled={refreshing}
            onClick={() => void handleRefresh()}
          >
            {refreshing ? t("cc.whatsNew.refreshing") : t("cc.whatsNew.refresh")}
          </Button>
        )}
      />

      {error && <PageNotice tone="error">{error}</PageNotice>}

      {updateAvailable && updateStatus && (
        <section className="wn-update-card" aria-label={t("cc.whatsNew.updateReadyTitle", { version: updateStatus.latestVersion ?? "" })}>
          <div className="wn-update-card-icon" aria-hidden="true">
            <IconArrowUpCircle size={22} />
          </div>
          <div className="wn-update-card-copy">
            <strong>{t("cc.whatsNew.updateReadyTitle", { version: updateStatus.latestVersion ?? "" })}</strong>
            <p>{updateStatus.summary || t("cc.whatsNew.updateReadyBody")}</p>
          </div>
          <Button variant="primary" size="compact" icon={<IconDownload size={15} />} onClick={onOpenUpdate}>
            {t("cc.whatsNew.viewUpdate")}
          </Button>
        </section>
      )}

      {tabs.length > 1 && (
        <div className="wn-tabs-wrap">
          <PageTabs
            tabs={tabs}
            value={activeFilter}
            onChange={setFilter}
            label={t("cc.whatsNew.filtersLabel")}
          />
        </div>
      )}

      {visiblePosts.length === 0 ? (
        <div className="wn-empty">
          <span className="wn-empty-icon" aria-hidden="true">
            <IconGift size={22} />
          </span>
          <strong>{t("cc.whatsNew.emptyTitle")}</strong>
          <p>{t("cc.whatsNew.emptyBody")}</p>
        </div>
      ) : (
        <div className="wn-feed">
          {visiblePosts.map((post) => (
            <AnnouncementFeedCard
              key={post.id}
              post={post}
              isNew={sessionNewIds.has(post.id)}
              locale={locale}
              busy={actionBusy}
              onAction={(item, action, slot) => void handleCardAction(item, action, slot)}
            />
          ))}
        </div>
      )}

      <footer className="wn-footer">
        <IconSparkles size={14} aria-hidden="true" />
        <span>{t("cc.whatsNew.footerNote")}</span>
      </footer>
    </div>
  );
}
