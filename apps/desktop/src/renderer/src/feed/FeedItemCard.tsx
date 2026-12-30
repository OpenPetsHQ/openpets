import React, { useRef, useState } from "react";
import {
  IconCheck,
  IconDots,
  IconDownload,
  IconFlag,
  IconHeart,
  IconHeartFilled,
  IconLink,
  IconMessageCircle,
  IconPaw,
  IconPuzzle,
  IconTrash,
  IconX,
} from "@tabler/icons-react";

import type {
  FeedItem,
  FeedMoment,
  FeedMomentPet,
  ShareLinkTarget,
  StudioChallengeSummary,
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
import { resolveChallengeArt } from "./challenge-art.js";
import { ChallengeBand, type ChallengeRole } from "./ChallengeBand.js";
import { MomentPetPicture } from "./MomentPetPicture.js";
import { PetLink, type PetLinkTarget } from "./PetLink.js";
import { PictureLightbox, type LightboxPicture } from "./PictureLightbox.js";
import { postPictureFit } from "./post-media.js";
import { PostPetStage } from "./PostPetStage.js";
import { formatTimeAgo } from "./time-left.js";
import { petTone } from "../pets/pet-tone.js";

const studioAtlasLayout = getCatalogPetSpriteLayout(2);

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
    // The band on top of the card names the challenge.
    case "challenge_entry":
    case "challenge_won":
      return null;
    case "moment":
      return item.moment?.playdate ? t("cc.feed.event.playdate") : null;
  }
}

/** The challenge a post was entered in or won; older entry posts name it only in the event. */
function resolvePostChallenge(item: FeedItem): { readonly slug: string; readonly title: string } | null {
  const event = item.data.challenge as { readonly slug?: unknown; readonly title?: unknown } | undefined;
  if (typeof event?.slug === "string" && event.slug && typeof event.title === "string" && event.title) {
    return { slug: event.slug, title: event.title };
  }
  return item.moment?.challenge ?? null;
}

/** A shared pet carries a challenge only when it was made from that contest's winning photo. */
function resolveChallengeRole(item: FeedItem): ChallengeRole {
  if (item.kind === "challenge_won") return "winner";
  if (item.kind === "pet_shared") return "prize";
  return "entry";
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

function resolveReportTarget(item: FeedItem): { readonly kind: StudioReportTargetKind; readonly id: string } | null {
  if (item.moment) return { kind: "moment", id: item.moment.id };
  if (item.pet) return { kind: "pet", id: item.pet.id };
  return null;
}

/** Studio's default description opens with the pet's name, which the post already shows in bold. */
function descriptionAfterName(pet: { readonly name: string; readonly description: string }): string {
  const { name, description } = pet;
  return description.startsWith(name) ? description.slice(name.length).replace(/^[,:\s]+/, "") : description;
}

const MAX_PICTURES = 4;
/** Short posts without a picture read as a headline. */
const HEADLINE_MAX_CHARS = 120;

function PostPictures({ moment, onOpenLightbox }: {
  readonly moment: FeedMoment;
  readonly onOpenLightbox: (url: string, alt: string) => void;
}) {
  const { t } = useI18n();
  const alt = moment.caption.trim() || t("cc.feed.imagePreview");
  const pictures = moment.images.slice(0, MAX_PICTURES).flatMap((picture) => {
    const url = safeStudioMediaUrl(picture.url);
    return url ? [{ ...picture, url }] : [];
  });
  const [onlyPicture] = pictures;
  if (!onlyPicture) {
    return null;
  }
  const isContained = pictures.length === 1 && postPictureFit(onlyPicture) === "contain";
  let layoutClass = `is-grid count-${pictures.length}`;
  if (pictures.length === 1) {
    layoutClass = isContained ? "is-contain" : "is-fill";
  }

  return (
    <div className={`cc-post-pictures ${layoutClass}`}>
      {isContained && (
        <img className="cc-post-backfill" src={onlyPicture.url} alt="" aria-hidden="true" loading="lazy" />
      )}
      {pictures.map((picture) => (
        <button
          key={picture.id}
          type="button"
          aria-label={t("cc.feed.imagePreview")}
          onClick={() => onOpenLightbox(picture.url, alt)}
        >
          <img src={picture.url} alt={alt} width={picture.width} height={picture.height} loading="lazy" />
        </button>
      ))}
    </div>
  );
}

function MomentPets({ moment, onOpenPet }: {
  readonly moment: FeedMoment;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
}) {
  const size = moment.pets.length === 1 ? "detail" : "mini";
  return (
    <PostPetStage scene={moment.scene} tone={moment.pets[0] ? petTone(moment.pets[0]) : undefined}>
      {moment.pets.map((pet, index) => (
        <PetLink
          key={`${pet.source}-${pet.id}-${index}`}
          pet={pet}
          className="cc-post-stage-pet"
          onOpenPet={onOpenPet}
        >
          <span className="cc-post-pet-picture"><MomentPetPicture pet={pet} size={size} /></span>
          <span className="cc-feed-moment-pet-pill">
            {pet.name}
            {pet.format === "motion" && <RarityBadge rarity={pet.rarity} edition={pet.edition} showEdition compact />}
          </span>
        </PetLink>
      ))}
    </PostPetStage>
  );
}

/** Pets tagged on a post whose picture already fills the card. */
function TaggedPets({ pets, onOpenPet }: {
  readonly pets: readonly FeedMomentPet[];
  readonly onOpenPet: (pet: PetLinkTarget) => void;
}) {
  return (
    <div className="cc-post-tags">
      {pets.map((pet, index) => (
        <PetLink
          key={`${pet.source}-${pet.id}-${index}`}
          pet={pet}
          className="cc-feed-moment-pet-pill"
          onOpenPet={onOpenPet}
        >
          <IconPaw size={13} aria-hidden="true" />
          {pet.name}
        </PetLink>
      ))}
    </div>
  );
}

function MomentBody({ moment, onOpenPet, onOpenLightbox }: {
  readonly moment: FeedMoment;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly onOpenLightbox: (url: string, alt: string) => void;
}) {
  const caption = moment.caption.trim();
  const hasPictures = moment.images.length > 0;
  const isHeadline = !hasPictures && moment.pets.length === 0 && caption.length <= HEADLINE_MAX_CHARS;

  return (
    <>
      {caption && <p className={`cc-feed-caption ${isHeadline ? "is-headline" : ""}`}>{moment.caption}</p>}
      {hasPictures && <PostPictures moment={moment} onOpenLightbox={onOpenLightbox} />}
      {hasPictures && moment.pets.length > 0 && <TaggedPets pets={moment.pets} onOpenPet={onOpenPet} />}
      {!hasPictures && moment.pets.length > 0 && <MomentPets moment={moment} onOpenPet={onOpenPet} />}
    </>
  );
}

/** The line under the author: what happened, linked to the pet it is about. */
function PostContext({ item, onOpenPet }: {
  readonly item: FeedItem;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
}) {
  const { t } = useI18n();
  const label = eventContextLabel(item, t);
  if (label === null) {
    return item.actor.name && item.actor.name !== item.actor.username
      ? <span className="cc-feed-actor-context">@{item.actor.username}</span>
      : null;
  }
  const original = item.kind === "pet_remixed" ? item.pet?.remixOf ?? null : null;
  return (
    <PetLink pet={original} className="cc-feed-actor-context is-event" onOpenPet={onOpenPet}>{label}</PetLink>
  );
}

export function FeedItemCard({
  item,
  activeChallenges,
  installedPetIds,
  installedPluginIds,
  installingId,
  heartBusyKey,
  onToggleHeart,
  onOpenComments,
  onInstallCommunityPet,
  onInstallPlugin,
  onCopyShareLink,
  onOpenCreator,
  onOpenChallenge,
  onOpenPet,
  onOpenPlugin,
  onDeleteMoment,
  onReport,
}: {
  readonly item: FeedItem;
  readonly activeChallenges: readonly StudioChallengeSummary[];
  readonly installedPetIds: ReadonlySet<string>;
  readonly installedPluginIds: ReadonlySet<string>;
  readonly installingId: string | null;
  readonly heartBusyKey: string | null;
  readonly onToggleHeart: (kind: StudioHeartTargetKind, id: string, nextOn: boolean) => void;
  readonly onOpenComments: (kind: StudioCommentTargetKind, id: string, title: string) => void;
  readonly onInstallCommunityPet: (projectId: string, name: string) => void;
  readonly onInstallPlugin: (pluginId: string) => void;
  readonly onCopyShareLink: (target: ShareLinkTarget) => void;
  readonly onOpenCreator: (username: string) => void;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly onOpenPlugin: (pluginId: string) => void;
  readonly onDeleteMoment: (momentId: string) => void;
  readonly onReport: (kind: StudioReportTargetKind, id: string) => void;
}) {
  const { t, locale } = useI18n();
  const [lightbox, setLightbox] = useState<LightboxPicture | null>(null);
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
  const actorName = item.actor.name || item.actor.username;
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

  const { plugin } = item;
  const pluginIconUrl = safeStudioMediaUrl(plugin?.iconUrl ?? undefined);
  const challenge = resolvePostChallenge(item);
  const runningChallenge = activeChallenges.find((candidate) => candidate.slug === challenge?.slug) ?? null;
  const challengeArt = challenge ? resolveChallengeArt(runningChallenge ?? challenge) : null;
  const challengeRole = resolveChallengeRole(item);
  const cardClassName = [
    "cc-feed-card",
    challengeArt && challengeRole === "entry" ? `is-challenge ${challengeArt.toneClass}` : "",
    challengeArt && challengeRole !== "entry" ? "is-challenge is-won is-tone-cup" : "",
  ].filter(Boolean).join(" ");

  function openComments(): void {
    if (commentTarget) {
      onOpenComments(commentTarget.kind, commentTarget.id, commentTarget.title);
    }
  }

  return (
    <article className={cardClassName}>
      {challenge && challengeArt && (
        <ChallengeBand
          art={challengeArt}
          title={challenge.title}
          role={challengeRole}
          running={runningChallenge}
          onOpen={() => onOpenChallenge(challenge.slug)}
        />
      )}
      <header className="cc-feed-card-header">
        <div className="cc-feed-actor">
          <button
            type="button"
            className="cc-feed-actor-avatar"
            aria-label={actorName}
            onClick={() => onOpenCreator(item.actor.username)}
          >
            {avatarUrl ? (
              <img src={avatarUrl} alt="" className="cc-feed-avatar" width={34} height={34} loading="lazy" />
            ) : (
              <span className="cc-feed-avatar-fallback" aria-hidden="true">
                {actorName.slice(0, 1).toUpperCase()}
              </span>
            )}
          </button>
          <div className="cc-feed-actor-meta">
            <button
              type="button"
              className="cc-feed-actor-name"
              onClick={() => onOpenCreator(item.actor.username)}
            >
              {actorName}
            </button>
            <span className="cc-feed-actor-sub">
              <PostContext item={item} onOpenPet={onOpenPet} />
              <span className="cc-feed-actor-time">{formatTimeAgo(item.createdAt, locale)}</span>
            </span>
          </div>
        </div>
        {(item.moment?.mine || reportTarget) && (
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
              className="cc-popover cc-post-menu-popover"
            >
              {menuOpen && (
                <div className="cc-popover-menu-list">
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
        )}
      </header>

      {item.pet && (
        <>
          <p className="cc-feed-caption">
            <PetLink pet={{ source: "community", id: item.pet.id }} onOpenPet={onOpenPet}>
              <strong>{item.pet.name}</strong>
            </PetLink>{" "}
            {descriptionAfterName(item.pet)}
          </p>
          <PetLink
            pet={{ source: "community", id: item.pet.id }}
            className="cc-post-stage"
            onOpenPet={onOpenPet}
          >
            <SpriteFrame
              src={item.pet.atlasUrl ?? undefined}
              label={item.pet.name}
              spriteLayout={studioAtlasLayout}
              size="detail"
            />
          </PetLink>
        </>
      )}

      {plugin && (
        <button type="button" className="cc-post-plugin" onClick={() => onOpenPlugin(plugin.id)}>
          <span className="cc-feed-plugin-icon" aria-hidden="true">
            {pluginIconUrl ? (
              <img src={pluginIconUrl} alt="" width={44} height={44} loading="lazy" />
            ) : (
              <IconPuzzle size={26} />
            )}
          </span>
          <span className="cc-post-plugin-copy">
            <strong>{plugin.name}</strong>
            <span>{plugin.description}</span>
          </span>
        </button>
      )}

      {item.moment && (
        <MomentBody onOpenPet={onOpenPet} moment={item.moment} onOpenLightbox={(url, alt) => setLightbox({ url, alt })} />
      )}

      <footer className="cc-post-actions">
        {heartInfo && (
          <button
            type="button"
            className={`cc-feed-action-btn ${heartInfo.hearted ? "is-hearted" : ""}`}
            aria-label={t("cc.feed.action.like")}
            aria-pressed={heartInfo.hearted}
            disabled={isHeartBusy}
            onClick={() => onToggleHeart(heartInfo.kind, heartInfo.id, !heartInfo.hearted)}
          >
            {heartInfo.hearted ? <IconHeartFilled size={19} /> : <IconHeart size={19} />}
            {heartInfo.hearts > 0 && <span>{formatCompactCount(heartInfo.hearts)}</span>}
          </button>
        )}

        {commentTarget && (
          <button
            type="button"
            className="cc-feed-action-btn"
            aria-label={t("cc.feed.action.comments")}
            onClick={openComments}
          >
            <IconMessageCircle size={19} />
            {item.comments.count > 0 && <span>{formatCompactCount(item.comments.count)}</span>}
          </button>
        )}

        {shareTarget && (
          <button
            type="button"
            className="cc-feed-action-btn"
            aria-label={t("cc.feed.copyShareLink")}
            title={t("cc.feed.copyShareLink")}
            onClick={() => onCopyShareLink(shareTarget)}
          >
            <IconLink size={18} />
          </button>
        )}

        <div className="cc-post-actions-end">
          {item.pet && (
            <PostInstallButton
              label={isInstallingThisPet ? t("cc.feed.installing") : t("cc.feed.installPet")}
              installed={petInstalled}
              disabled={installingId !== null}
              onInstall={() => onInstallCommunityPet(item.pet!.id, item.pet!.name)}
            />
          )}
          {item.plugin && (
            <PostInstallButton
              label={isInstallingThisPlugin ? t("cc.feed.installing") : t("cc.feed.installPlugin")}
              installed={pluginInstalled}
              disabled={installingId !== null}
              onInstall={() => onInstallPlugin(item.plugin!.id)}
            />
          )}
        </div>
      </footer>

      {commentTarget && item.comments.preview.length > 0 && (
        <button type="button" className="cc-post-comments" onClick={openComments}>
          {item.comments.preview.slice(0, 2).map((comment) => (
            <span key={comment.id}>
              <strong>{comment.author?.name || comment.author?.username || t("cc.feed.deletedAuthor")}</strong>{" "}
              {comment.body}
            </span>
          ))}
        </button>
      )}

      <PictureLightbox picture={lightbox} onClose={() => setLightbox(null)} />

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

function PostInstallButton({ label, installed, disabled, onInstall }: {
  readonly label: string;
  readonly installed: boolean;
  readonly disabled: boolean;
  readonly onInstall: () => void;
}) {
  const { t } = useI18n();
  if (installed) {
    return (
      <span className="cc-feed-installed-chip">
        <IconCheck size={14} aria-hidden="true" />
        {t("cc.feed.installed")}
      </span>
    );
  }
  return (
    <Button variant="primary" size="compact" icon={<IconDownload size={14} />} disabled={disabled} onClick={onInstall}>
      {label}
    </Button>
  );
}
