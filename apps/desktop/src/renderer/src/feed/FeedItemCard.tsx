import React, { useRef, useState } from "react";
import {
  IconCheck,
  IconDots,
  IconDownload,
  IconExternalLink,
  IconFlag,
  IconHeart,
  IconHeartFilled,
  IconLink,
  IconMessageCircle,
  IconPuzzle,
  IconShirt,
  IconSparkles,
  IconTrash,
  IconTrophy,
  IconX,
} from "@tabler/icons-react";

import type {
  FeedItem,
  FeedMoment,
  ShareLinkTarget,
  StudioCommentTargetKind,
  StudioHeartTargetKind,
  StudioReportTargetKind,
} from "../../../studio/studio-contract.js";
import { PetPreviewCard, safePetImage, safeStudioMediaUrl, SpriteFrame } from "../components/PetSprite.js";
import { AccessibleDialog, ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useAnchoredPopover } from "../hooks/useAnchoredPopover.js";
import { useI18n } from "../i18n.js";
import { getCatalogPetSpriteLayout } from "../pet-preview-state.js";
import { formatCompactCount } from "../pets/pet-browser-helpers.js";
import { RarityBadge } from "../pets/motion-rarity.js";

const studioAtlasLayout = getCatalogPetSpriteLayout(2);

function formatRelativeTime(unixSeconds: number, locale: string): string {
  const diffSeconds = Math.round(unixSeconds - Date.now() / 1000);
  const abs = Math.abs(diffSeconds);
  try {
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    if (abs < 60) return rtf.format(diffSeconds, "second");
    if (abs < 3600) return rtf.format(Math.round(diffSeconds / 60), "minute");
    if (abs < 86400) return rtf.format(Math.round(diffSeconds / 3600), "hour");
    if (abs < 86400 * 30) return rtf.format(Math.round(diffSeconds / 86400), "day");
  } catch {
    // Fall back to short date formatting.
  }
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(unixSeconds * 1000));
  } catch {
    return "";
  }
}

function eventContextLabel(item: FeedItem, t: (key: string, params?: Record<string, string>) => string): string | null {
  switch (item.kind) {
    case "pet_shared":
      return t("cc.feed.event.petShared");
    case "pet_remixed": {
      const source = item.data.source as { readonly name?: unknown } | undefined;
      const sourceName = typeof source?.name === "string" && source.name ? source.name : null;
      return sourceName
        ? t("cc.feed.event.petRemixedNamed", { name: sourceName })
        : t("cc.feed.event.petRemixed");
    }
    case "milestone": {
      const hearts = typeof item.data.hearts === "number" ? String(item.data.hearts) : "";
      return hearts ? t("cc.feed.event.milestone", { count: hearts }) : t("cc.feed.event.milestoneGeneric");
    }
    case "challenge_entry": {
      const ch = item.data.challenge as { readonly title?: unknown } | undefined;
      return typeof ch?.title === "string" && ch.title
        ? t("cc.feed.event.challengeEntryNamed", { title: ch.title })
        : t("cc.feed.event.challengeEntry");
    }
    case "challenge_won": {
      const ch = item.data.challenge as { readonly title?: unknown } | undefined;
      return typeof ch?.title === "string" && ch.title
        ? t("cc.feed.event.challengeWonNamed", { title: ch.title })
        : t("cc.feed.event.challengeWon");
    }
    case "moment":
      return item.moment?.playdate ? t("cc.feed.event.playdate") : null;
  }
}

function resolveHeartInfo(item: FeedItem): {
  readonly kind: StudioHeartTargetKind;
  readonly id: string;
  readonly hearted: boolean;
  readonly hearts: number;
} | null {
  if (item.moment) {
    return { kind: "moment", id: item.moment.id, hearted: item.moment.hearted, hearts: item.moment.hearts };
  }
  if (item.pet) {
    return { kind: "pet", id: item.pet.id, hearted: item.pet.hearted, hearts: item.pet.hearts };
  }
  if (item.plugin) {
    return { kind: "plugin", id: item.plugin.id, hearted: item.plugin.hearted, hearts: item.plugin.hearts };
  }
  return null;
}

function resolveCommentTarget(item: FeedItem): { readonly kind: StudioCommentTargetKind; readonly id: string; readonly title: string } | null {
  if (item.moment) {
    return { kind: "moment", id: item.moment.id, title: item.moment.author.name };
  }
  if (item.pet) {
    return { kind: "pet", id: item.pet.id, title: item.pet.name };
  }
  return null;
}

function resolveShareTarget(item: FeedItem): ShareLinkTarget | null {
  if (item.moment) return { kind: "moment", id: item.moment.id };
  if (item.pet) return { kind: "community-pet", id: item.pet.id };
  if (item.plugin) return { kind: "plugin", id: item.plugin.id };
  return null;
}

function resolveStudioWebPath(item: FeedItem): string {
  if (item.moment) return `/studio/moments/${encodeURIComponent(item.moment.id)}`;
  if (item.pet) return `/studio/community/${encodeURIComponent(item.pet.id)}`;
  return `/studio/u/${encodeURIComponent(item.actor.username)}`;
}

function resolveReportTarget(item: FeedItem): { readonly kind: StudioReportTargetKind; readonly id: string } | null {
  if (item.moment) return { kind: "moment", id: item.moment.id };
  if (item.pet) return { kind: "pet", id: item.pet.id };
  return null;
}

function MomentBody({
  moment,
  onOpenLightbox,
}: {
  readonly moment: FeedMoment;
  readonly onOpenLightbox: (url: string, alt: string) => void;
}) {
  const { t } = useI18n();
  const safeImages = moment.images
    .map((img) => ({ ...img, safeUrl: safeStudioMediaUrl(img.url) }))
    .filter((img): img is typeof img & { readonly safeUrl: string } => Boolean(img.safeUrl));
  const fallbackAlt = moment.caption.trim() || t("cc.feed.imagePreview");

  return (
    <div className="cc-feed-moment-body">
      {moment.caption.trim().length > 0 && <p className="cc-feed-caption">{moment.caption}</p>}

      {safeImages.length > 0 && (
        <div className={`cc-feed-images count-${Math.min(4, safeImages.length)}`}>
          {safeImages.slice(0, 4).map((image) => (
            <button
              key={image.id}
              type="button"
              className="cc-feed-image-btn"
              aria-label={t("cc.feed.imagePreview")}
              onClick={() => onOpenLightbox(image.safeUrl, fallbackAlt)}
            >
              <img
                src={image.safeUrl}
                alt={fallbackAlt}
                width={image.width}
                height={image.height}
                loading="lazy"
              />
            </button>
          ))}
        </div>
      )}

      {moment.pets.length > 0 && (
        <div className={`cc-feed-moment-stage scene-${moment.scene ?? "plain"}`}>
          <div className="cc-feed-moment-pets">
            {moment.pets.map((pet, index) => {
              const isMotion = pet.format === "motion" && Boolean(pet.previewClipUrl);
              const spriteSrc = isMotion ? pet.previewClipUrl ?? undefined : pet.atlasUrl ?? undefined;
              const safeSrc = safePetImage(spriteSrc);
              return (
                <div key={`${pet.source}-${pet.id}-${index}`} className="cc-feed-moment-pet">
                  {safeSrc && isMotion ? (
                    <PetPreviewCard
                      src={safeSrc}
                      label={pet.name}
                      previewFormat="image"
                      size="mini"
                    />
                  ) : safeSrc ? (
                    <SpriteFrame
                      src={safeSrc}
                      label={pet.name}
                      spriteLayout={getCatalogPetSpriteLayout(pet.rows >= 11 ? 2 : undefined)}
                      size="mini"
                    />
                  ) : null}
                  <span className="cc-feed-moment-pet-pill">
                    {pet.name}
                    {pet.format === "motion" && <span className="cc-feed-pill-motion">Motion</span>}
                    {pet.format === "motion" && (
                      <RarityBadge rarity={pet.rarity} edition={pet.edition} showEdition compact />
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function FeedItemCard({
  item,
  installedPetIds,
  installedPluginIds,
  installingId,
  heartBusyKey,
  onToggleHeart,
  onOpenComments,
  onInstallCommunityPet,
  onInstallPlugin,
  onCopyShareLink,
  onOpenStudioPath,
  onOpenCreator,
  onOpenChallenge,
  onDeleteMoment,
  onReport,
}: {
  readonly item: FeedItem;
  readonly installedPetIds: ReadonlySet<string>;
  readonly installedPluginIds: ReadonlySet<string>;
  readonly installingId: string | null;
  readonly heartBusyKey: string | null;
  readonly onToggleHeart: (kind: StudioHeartTargetKind, id: string, nextOn: boolean) => void;
  readonly onOpenComments: (kind: StudioCommentTargetKind, id: string, title: string) => void;
  readonly onInstallCommunityPet: (projectId: string, name: string) => void;
  readonly onInstallPlugin: (pluginId: string) => void;
  readonly onCopyShareLink: (target: ShareLinkTarget) => void;
  readonly onOpenStudioPath: (path: string) => void;
  readonly onOpenCreator?: (username: string) => void;
  readonly onOpenChallenge?: (slug: string) => void;
  readonly onDeleteMoment: (momentId: string) => void;
  readonly onReport: (kind: StudioReportTargetKind, id: string) => void;
}) {
  const { t, locale } = useI18n();
  const [lightbox, setLightbox] = useState<{ readonly url: string; readonly alt: string } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmReportOpen, setConfirmReportOpen] = useState(false);

  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuPopoverRef = useRef<HTMLDivElement>(null);

  useAnchoredPopover({
    open: menuOpen,
    onClose: () => setMenuOpen(false),
    triggerRef: menuTriggerRef,
    popoverRef: menuPopoverRef,
    placement: "bottom-end",
    offset: 6,
  });

  const avatarUrl = safeStudioMediaUrl(item.actor.avatarUrl ?? undefined);
  const contextLabel = eventContextLabel(item, t);
  const heartInfo = resolveHeartInfo(item);
  const commentTarget = resolveCommentTarget(item);
  const shareTarget = resolveShareTarget(item);
  const reportTarget = resolveReportTarget(item);
  const heartKey = heartInfo ? `${heartInfo.kind}:${heartInfo.id}` : null;
  const isHeartBusy = heartKey !== null && heartBusyKey === heartKey;

  const petInstalled = item.pet ? installedPetIds.has(item.pet.id) : false;
  const pluginInstalled = item.plugin ? installedPluginIds.has(item.plugin.id) : false;
  const isInstallingThisPet = item.pet !== undefined && installingId === `pet:${item.pet.id}`;
  const isInstallingThisPlugin = item.plugin !== undefined && installingId === `plugin:${item.plugin.id}`;

  return (
    <article className="cc-feed-card">
      <header className="cc-feed-card-header">
        <button
          type="button"
          className="cc-feed-actor"
          onClick={() => {
            if (onOpenCreator) {
              onOpenCreator(item.actor.username);
            } else {
              onOpenStudioPath(`/studio/u/${encodeURIComponent(item.actor.username)}`);
            }
          }}
        >
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="cc-feed-avatar" width={34} height={34} loading="lazy" />
          ) : (
            <span className="cc-feed-avatar-fallback" aria-hidden="true">
              {(item.actor.name || item.actor.username).slice(0, 1).toUpperCase()}
            </span>
          )}
          <span className="cc-feed-actor-meta">
            <strong>{item.actor.name || item.actor.username}</strong>
            <span className="cc-feed-actor-sub">
              @{item.actor.username}
              <span aria-hidden="true">·</span>
              {formatRelativeTime(item.createdAt, locale)}
            </span>
          </span>
        </button>

        {contextLabel && (
          <span className={`cc-feed-event-pill ${item.kind === "challenge_won" ? "is-winner" : ""}`}>
            {item.kind === "challenge_won" && <IconTrophy size={12} aria-hidden="true" />}
            {contextLabel}
          </span>
        )}
      </header>

      {item.pet && (
        <div className="cc-feed-subject-card">
          <div className="cc-feed-subject-art">
            <SpriteFrame
              src={item.pet.atlasUrl ?? undefined}
              label={item.pet.name}
              spriteLayout={studioAtlasLayout}
              size="detail"
            />
          </div>
          <div className="cc-feed-subject-copy">
            <div className="cc-feed-subject-title-row">
              <h3>{item.pet.name}</h3>
              <span className="cc-feed-pill-subtle">{t("cc.feed.classicBadge")}</span>
              {item.pet.outfits.length > 0 && (
                <span className="cc-feed-pill-subtle">
                  <IconShirt size={11} aria-hidden="true" />
                  {item.pet.outfits.length}
                </span>
              )}
            </div>
            {item.pet.description && <p className="cc-feed-subject-desc">{item.pet.description}</p>}
            <div className="cc-feed-stat-row">
              <span>
                <IconDownload size={13} aria-hidden="true" />
                {formatCompactCount(item.pet.downloads)}
              </span>
              <span>
                <IconHeartFilled size={13} aria-hidden="true" />
                {formatCompactCount(item.pet.hearts)}
              </span>
            </div>
            <div className="cc-feed-subject-actions">
              {petInstalled ? (
                <span className="cc-feed-installed-chip">
                  <IconCheck size={14} aria-hidden="true" />
                  {t("cc.feed.installed")}
                </span>
              ) : (
                <Button
                  variant="primary"
                  size="compact"
                  icon={<IconDownload size={14} />}
                  disabled={installingId !== null}
                  onClick={() => onInstallCommunityPet(item.pet!.id, item.pet!.name)}
                >
                  {isInstallingThisPet ? t("cc.feed.installing") : t("cc.feed.installPet")}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {item.plugin && (
        <div className="cc-feed-subject-card is-plugin">
          <div className="cc-feed-plugin-icon" aria-hidden="true">
            {safeStudioMediaUrl(item.plugin.iconUrl ?? undefined) ? (
              <img src={safeStudioMediaUrl(item.plugin.iconUrl ?? undefined)} alt="" width={44} height={44} loading="lazy" />
            ) : (
              <IconPuzzle size={26} />
            )}
          </div>
          <div className="cc-feed-subject-copy">
            <div className="cc-feed-subject-title-row">
              <h3>{item.plugin.name}</h3>
              {item.plugin.version && <span className="cc-feed-pill-subtle">v{item.plugin.version}</span>}
              <span className="cc-feed-pill-subtle">{item.plugin.category}</span>
            </div>
            {item.plugin.description && <p className="cc-feed-subject-desc">{item.plugin.description}</p>}
            <div className="cc-feed-stat-row">
              <span>
                <IconDownload size={13} aria-hidden="true" />
                {formatCompactCount(item.plugin.downloads)}
              </span>
              <span>
                <IconHeartFilled size={13} aria-hidden="true" />
                {formatCompactCount(item.plugin.hearts)}
              </span>
            </div>
            <div className="cc-feed-subject-actions">
              {pluginInstalled ? (
                <span className="cc-feed-installed-chip">
                  <IconCheck size={14} aria-hidden="true" />
                  {t("cc.feed.installed")}
                </span>
              ) : (
                <Button
                  variant="primary"
                  size="compact"
                  icon={<IconDownload size={14} />}
                  disabled={installingId !== null}
                  onClick={() => onInstallPlugin(item.plugin!.id)}
                >
                  {isInstallingThisPlugin ? t("cc.feed.installing") : t("cc.feed.installPlugin")}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {item.moment && (
        <MomentBody moment={item.moment} onOpenLightbox={(url, alt) => setLightbox({ url, alt })} />
      )}

      {item.comments.preview.length > 0 && commentTarget && (
        <div className="cc-feed-comments-preview">
          {item.comments.preview.slice(0, 2).map((comment) => (
            <div key={comment.id} className="cc-feed-comment-snippet">
              <strong>{comment.author?.name || comment.author?.username || t("cc.feed.deletedAuthor")}</strong>
              <span>{comment.body}</span>
            </div>
          ))}
        </div>
      )}

      <footer className="cc-feed-card-footer">
        <div className="cc-feed-footer-left">
          {heartInfo && (
            <button
              type="button"
              className={`cc-feed-action-btn ${heartInfo.hearted ? "is-hearted" : ""}`}
              aria-pressed={heartInfo.hearted}
              disabled={isHeartBusy}
              onClick={() => onToggleHeart(heartInfo.kind, heartInfo.id, !heartInfo.hearted)}
            >
              {heartInfo.hearted ? <IconHeartFilled size={16} /> : <IconHeart size={16} />}
              <span>{formatCompactCount(heartInfo.hearts)}</span>
            </button>
          )}

          {commentTarget && (
            <button
              type="button"
              className="cc-feed-action-btn"
              onClick={() => onOpenComments(commentTarget.kind, commentTarget.id, commentTarget.title)}
            >
              <IconMessageCircle size={16} />
              <span>{item.comments.count}</span>
            </button>
          )}

          {shareTarget && (
            <button
              type="button"
              className="cc-feed-action-btn"
              onClick={() => onCopyShareLink(shareTarget)}
            >
              <IconLink size={15} />
              <span>{t("cc.feed.share")}</span>
            </button>
          )}
        </div>

        <div className="cc-feed-footer-right">
          {item.moment?.challenge && (
            <button
              type="button"
              className="cc-feed-challenge-tag"
              onClick={() => {
                if (onOpenChallenge) {
                  onOpenChallenge(item.moment!.challenge!.slug);
                } else {
                  onOpenStudioPath(`/studio/challenges/${encodeURIComponent(item.moment!.challenge!.slug)}`);
                }
              }}
            >
              <IconSparkles size={12} aria-hidden="true" />
              {item.moment.challenge.title}
            </button>
          )}

          <div className="cc-post-menu-wrap">
            <button
              ref={menuTriggerRef}
              type="button"
              className={`cc-feed-icon-btn ${menuOpen ? "is-open" : ""}`}
              aria-label={t("cc.feed.moreActions")}
              aria-expanded={menuOpen}
              title={t("cc.feed.moreActions")}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <IconDots size={16} />
            </button>

            <div
              ref={menuPopoverRef}
              popover="manual"
              className="cc-popover-layer cc-post-menu-popover"
            >
              {menuOpen && (
                <div className="cc-popover-menu-list">
                  <button
                    type="button"
                    className="cc-popover-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenStudioPath(resolveStudioWebPath(item));
                    }}
                  >
                    <IconExternalLink size={14} aria-hidden="true" />
                    <span>{t("cc.feed.openInStudio")}</span>
                  </button>
                  {item.moment?.mine ? (
                    <button
                      type="button"
                      className="cc-popover-menu-item is-danger"
                      onClick={() => {
                        setMenuOpen(false);
                        setConfirmDeleteOpen(true);
                      }}
                    >
                      <IconTrash size={14} aria-hidden="true" />
                      <span>{t("cc.feed.deleteMoment")}</span>
                    </button>
                  ) : reportTarget ? (
                    <button
                      type="button"
                      className="cc-popover-menu-item is-danger"
                      onClick={() => {
                        setMenuOpen(false);
                        setConfirmReportOpen(true);
                      }}
                    >
                      <IconFlag size={14} aria-hidden="true" />
                      <span>{t("cc.feed.report")}</span>
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </div>
      </footer>

      <AccessibleDialog
        isOpen={lightbox !== null}
        onClose={() => setLightbox(null)}
        ariaLabel={t("cc.feed.imagePreview")}
        className="cc-feed-lightbox-modal"
      >
        {lightbox && (
          <div className="cc-feed-lightbox-content">
            <button
              type="button"
              className="cc-feed-lightbox-close"
              aria-label={t("cc.feed.close")}
              onClick={() => setLightbox(null)}
            >
              <IconX size={18} />
            </button>
            <img src={lightbox.url} alt={lightbox.alt} />
          </div>
        )}
      </AccessibleDialog>

      {item.moment?.mine && (
        <ConfirmDialog
          isOpen={confirmDeleteOpen}
          title={t("cc.feed.deleteMomentConfirm.title")}
          message={t("cc.feed.deleteMomentConfirm.body")}
          confirmLabel={t("cc.feed.confirmDelete")}
          cancelLabel={t("cc.feed.cancel")}
          closeLabel={t("cc.feed.close")}
          onClose={() => setConfirmDeleteOpen(false)}
          onConfirm={() => {
            setConfirmDeleteOpen(false);
            onDeleteMoment(item.moment!.id);
          }}
        />
      )}

      {reportTarget && !item.moment?.mine && (
        <ConfirmDialog
          isOpen={confirmReportOpen}
          title={t("cc.feed.reportConfirm.title")}
          message={t("cc.feed.reportConfirm.body")}
          confirmLabel={t("cc.feed.report")}
          cancelLabel={t("cc.feed.cancel")}
          closeLabel={t("cc.feed.close")}
          onClose={() => setConfirmReportOpen(false)}
          onConfirm={() => {
            setConfirmReportOpen(false);
            onReport(reportTarget.kind, reportTarget.id);
          }}
        />
      )}
    </article>
  );
}
