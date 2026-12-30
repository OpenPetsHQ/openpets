import React from "react";
import { IconHeart, IconHeartFilled, IconMessageCircle } from "@tabler/icons-react";

import type { FeedCommunityPet, FeedMoment, StudioCreator } from "../../../studio/studio-contract.js";
import { safePetImage, safeStudioMediaUrl, SpriteFrame } from "../components/PetSprite.js";
import { useI18n } from "../i18n.js";
import { getCatalogPetSpriteLayout } from "../pet-preview-state.js";
import { formatCompactCount } from "../pets/pet-browser-helpers.js";
import { MomentPetPicture } from "./MomentPetPicture.js";
import { PetLink, type PetLinkTarget } from "./PetLink.js";
import type { LightboxPicture } from "./PictureLightbox.js";

const studioAtlasLayout = getCatalogPetSpriteLayout(2);

/** A shared pet standing still; its small pose picture is preferred over the heavy atlas. */
export function SharedPetPicture({ pet }: { readonly pet: FeedCommunityPet }) {
  const poseUrl = safeStudioMediaUrl(pet.poseUrl ?? undefined);
  if (poseUrl) {
    return <img src={poseUrl} alt={pet.name} className="cc-shared-pet-pose" loading="lazy" />;
  }
  return (
    <SpriteFrame
      src={safePetImage(pet.atlasUrl ?? undefined)}
      label={pet.name}
      spriteLayout={studioAtlasLayout}
      size="detail"
      playing={false}
    />
  );
}

function TilePicture({ pet, moment, title, onOpenPet, onOpenPicture }: {
  readonly pet: FeedCommunityPet | undefined;
  readonly moment: FeedMoment | undefined;
  readonly title: string;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly onOpenPicture: (picture: LightboxPicture) => void;
}) {
  const { t } = useI18n();
  if (pet) {
    return (
      <PetLink pet={{ source: "community", id: pet.id }} className="cc-tile-art is-pet" onOpenPet={onOpenPet}>
        <SharedPetPicture pet={pet} />
      </PetLink>
    );
  }

  const photoUrl = safeStudioMediaUrl(moment?.images[0]?.url);
  if (photoUrl) {
    return (
      <button
        type="button"
        className="cc-tile-art is-photo"
        aria-label={t("cc.feed.imagePreview")}
        onClick={() => onOpenPicture({ url: photoUrl, alt: title })}
      >
        <img src={photoUrl} alt="" loading="lazy" />
      </button>
    );
  }

  const taggedPet = moment?.pets[0];
  if (taggedPet) {
    return (
      <PetLink pet={taggedPet} className="cc-tile-art is-pet" onOpenPet={onOpenPet}>
        <MomentPetPicture pet={taggedPet} size="detail" />
      </PetLink>
    );
  }
  return <p className="cc-tile-art is-words">{title}</p>;
}

/** One entry or post in a gallery: its picture first, then who made it and how to cheer for it. */
export function EntryTile({
  pet,
  moment,
  title,
  titleLink,
  author,
  rank,
  hearts,
  heartBusy,
  onToggleHeart,
  onOpenComments,
  onOpenCreator,
  onOpenPet,
  onOpenPicture,
  children,
}: {
  readonly pet?: FeedCommunityPet;
  readonly moment?: FeedMoment;
  readonly title: string;
  /** The title as a link, for entries that have a page of their own. */
  readonly titleLink?: React.ReactNode;
  /** Left out on the author's own page. */
  readonly author?: StudioCreator;
  /** Set for the top three. */
  readonly rank?: 1 | 2 | 3;
  readonly hearts: number;
  readonly heartBusy: boolean;
  readonly onToggleHeart: (kind: "pet" | "moment", id: string, nextOn: boolean) => void;
  readonly onOpenComments: (kind: "pet" | "moment", id: string, title: string) => void;
  readonly onOpenCreator?: (username: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly onOpenPicture: (picture: LightboxPicture) => void;
  /** Extra actions at the end of the row. */
  readonly children?: React.ReactNode;
}) {
  const { t } = useI18n();
  const subject = pet ?? moment;
  const kind = pet ? "pet" : "moment";
  const hearted = subject?.hearted ?? false;
  const avatarUrl = safeStudioMediaUrl(author?.avatarUrl ?? undefined);
  const wordsAreTheArt = !pet && moment !== undefined && moment.images.length === 0 && moment.pets.length === 0;

  return (
    <article className={`cc-tile ${rank ? `is-ranked is-rank-${rank}` : ""}`}>
      <TilePicture
        pet={pet}
        moment={moment}
        title={title}
        onOpenPet={onOpenPet}
        onOpenPicture={onOpenPicture}
      />
      {rank && <span className="cc-tile-medal">{rank}</span>}
      <div className="cc-tile-copy">
        {!wordsAreTheArt && title && <p className="cc-tile-title">{titleLink ?? title}</p>}
        {author && onOpenCreator && (
          <button type="button" className="cc-tile-author" onClick={() => onOpenCreator(author.username)}>
            {avatarUrl
              ? <img src={avatarUrl} alt="" loading="lazy" />
              : <span aria-hidden="true">{(author.name || author.username).slice(0, 1).toUpperCase()}</span>}
            <span>{author.name || author.username}</span>
          </button>
        )}
      </div>
      <div className="cc-tile-actions">
        {subject ? (
          <>
            <button
              type="button"
              className={`cc-feed-action-btn ${hearted ? "is-hearted" : ""}`}
              aria-label={t("cc.feed.action.like")}
              aria-pressed={hearted}
              disabled={heartBusy}
              onClick={() => onToggleHeart(kind, subject.id, !hearted)}
            >
              {hearted ? <IconHeartFilled size={18} /> : <IconHeart size={18} />}
              {hearts > 0 && <span>{formatCompactCount(hearts)}</span>}
            </button>
            <button
              type="button"
              className="cc-feed-action-btn"
              aria-label={t("cc.feed.action.comment")}
              onClick={() => onOpenComments(kind, subject.id, title)}
            >
              <IconMessageCircle size={18} />
              {subject.comments > 0 && <span>{subject.comments}</span>}
            </button>
          </>
        ) : (
          <span className="cc-tile-hearts">
            <IconHeartFilled size={16} aria-hidden="true" />
            {formatCompactCount(hearts)}
          </span>
        )}
        {children && <div className="cc-tile-extra">{children}</div>}
      </div>
    </article>
  );
}
