import React, { useEffect, useId, useState } from "react";
import { IconArrowRight, IconCheck, IconChevronDown, IconDownload, IconExternalLink } from "@tabler/icons-react";

import type {
  AnnouncementAction,
  AnnouncementActionSlot,
  AnnouncementImage,
  AnnouncementVideo,
  ResolvedAnnouncement,
} from "../../../updates/announcements-contract.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { UPDATE_ART } from "./update-art.js";

interface UpdatePostProps {
  readonly post: ResolvedAnnouncement;
  readonly isNew: boolean;
  readonly busy: boolean;
  readonly onAction: (post: ResolvedAnnouncement, action: AnnouncementAction, slot: AnnouncementActionSlot) => void;
}

function formatIsoDay(iso: string, locale: string): string {
  const time = Date.parse(iso);
  return Number.isFinite(time)
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(time))
    : "";
}

/** The newest official post: its own picture or our art, the story, and what is in it. */
export function LeadUpdate({ post, isNew, busy, onAction }: UpdatePostProps) {
  const hasDetails = Boolean(post.highlights?.length || post.video || post.gallery?.length);
  return (
    <article className="cc-update-lead">
      <div className={`cc-update-stage is-${post.category}`}>
        <div className="cc-update-stage-copy">
          <UpdateMeta post={post} isNew={isNew} />
          <h2>{post.title}</h2>
          <p>{post.body}</p>
          <UpdateActions post={post} busy={busy} onAction={onAction} />
        </div>
        <UpdatePicture post={post} className="cc-update-stage-art" />
      </div>
      {hasDetails && <UpdateDetails post={post} />}
    </article>
  );
}

/** An older official post; what is in it opens in place. */
export function UpdateRow({ post, isNew, busy, onAction }: UpdatePostProps) {
  const { t } = useI18n();
  const detailsId = useId();
  const [open, setOpen] = useState(false);
  const hasDetails = Boolean(post.highlights?.length || post.video || post.gallery?.length);
  return (
    <article className="cc-update-row">
      <UpdatePicture post={post} className={`cc-update-row-art is-${post.category}`} />
      <div className="cc-update-row-copy">
        <UpdateMeta post={post} isNew={isNew} />
        <h3>{post.title}</h3>
        <p>{post.body}</p>
        <div className="cc-update-row-actions">
          <UpdateActions post={post} busy={busy} quiet onAction={onAction} />
          {hasDetails && (
            <button
              type="button"
              className="cc-update-more"
              aria-expanded={open}
              aria-controls={detailsId}
              onClick={() => setOpen((current) => !current)}
            >
              {t(open ? "cc.whatsNew.showLess" : "cc.whatsNew.showMore")}
              <IconChevronDown size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      {hasDetails && open && (
        <div id={detailsId} className="cc-update-row-details">
          <UpdateDetails post={post} />
        </div>
      )}
    </article>
  );
}

function UpdateMeta({ post, isNew }: { readonly post: ResolvedAnnouncement; readonly isNew: boolean }) {
  const { t, locale } = useI18n();
  const endsOn = post.category === "event" && post.expiresAt ? formatIsoDay(post.expiresAt, locale) : "";
  const facts = [
    post.eyebrow,
    post.version ? post.version.replace(/^v/i, "") : "",
    endsOn ? t("cc.whatsNew.endsOn", { date: endsOn }) : formatIsoDay(post.publishedAt, locale),
  ].filter(Boolean);
  return (
    <div className="cc-update-meta">
      {isNew && <span className="cc-update-new">{t("cc.whatsNew.newBadge")}</span>}
      <span>{facts.join(" · ")}</span>
    </div>
  );
}

function UpdatePicture({ post, className }: { readonly post: ResolvedAnnouncement; readonly className: string }) {
  const picture = post.image ?? null;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (picture && picture.url !== failedUrl) {
    return (
      <div className={`${className} is-photo is-${picture.fit ?? "cover"}`}>
        <img
          src={picture.url}
          alt={picture.alt || post.title}
          loading="lazy"
          draggable={false}
          onError={() => setFailedUrl(picture.url)}
        />
      </div>
    );
  }
  return (
    <div className={className} aria-hidden="true">
      <img src={UPDATE_ART[post.category]} alt="" draggable={false} />
    </div>
  );
}

function UpdateDetails({ post }: { readonly post: ResolvedAnnouncement }) {
  const highlights = post.highlights ?? [];
  return (
    <div className="cc-update-details">
      {post.video && <UpdateVideo video={post.video} title={post.title} />}
      {post.gallery && post.gallery.length > 0 && <UpdateGallery pictures={post.gallery} title={post.title} />}
      {highlights.length > 0 && (
        <ul className="cc-update-highlights">
          {highlights.map((highlight) => (
            <li key={highlight}>
              <IconCheck size={16} stroke={2.6} aria-hidden="true" />
              <span>{highlight}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function UpdateVideo({ video, title }: { readonly video: AnnouncementVideo; readonly title: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [video.url]);
  if (failed) {
    return null;
  }
  const plays = Boolean(video.autoplay) && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return (
    <video
      className="cc-update-video"
      src={video.url}
      poster={video.poster}
      aria-label={video.alt || title}
      controls
      playsInline
      preload="metadata"
      autoPlay={plays}
      muted={plays}
      loop={Boolean(video.loop)}
      onError={() => setFailed(true)}
    />
  );
}

function UpdateGallery({ pictures, title }: {
  readonly pictures: readonly AnnouncementImage[];
  readonly title: string;
}) {
  const [failedUrls, setFailedUrls] = useState<ReadonlySet<string>>(new Set());
  const visible = pictures.filter((picture) => !failedUrls.has(picture.url));
  if (visible.length === 0) {
    return null;
  }
  return (
    <div className="cc-update-gallery">
      {visible.map((picture) => (
        <figure key={picture.url} className={`is-${picture.fit ?? "contain"}`}>
          <img
            src={picture.url}
            alt={picture.alt || title}
            loading="lazy"
            draggable={false}
            onError={() => setFailedUrls((current) => new Set([...current, picture.url]))}
          />
          {picture.alt && <figcaption>{picture.alt}</figcaption>}
        </figure>
      ))}
    </div>
  );
}

function actionIcon(action: AnnouncementAction): React.ReactNode {
  if (action.type === "external") return <IconExternalLink size={15} />;
  if (action.type === "update") return <IconDownload size={15} />;
  return <IconArrowRight size={15} />;
}

function UpdateActions({ post, busy, quiet = false, onAction }: Omit<UpdatePostProps, "isNew"> & {
  /** Leaves the one loud button on the page to the lead story. */
  readonly quiet?: boolean;
}) {
  const { cta, secondaryCta } = post;
  if (!cta && !secondaryCta) {
    return null;
  }
  return (
    <div className="cc-update-actions">
      {cta && (
        <Button
          variant={quiet ? "secondary" : "primary"}
          size="compact"
          disabled={busy}
          icon={actionIcon(cta)}
          iconPosition="right"
          onClick={() => onAction(post, cta, "primary")}
        >
          {cta.label}
        </Button>
      )}
      {secondaryCta && (
        <Button
          variant="secondary"
          size="compact"
          disabled={busy}
          onClick={() => onAction(post, secondaryCta, "secondary")}
        >
          {secondaryCta.label}
        </Button>
      )}
    </div>
  );
}
