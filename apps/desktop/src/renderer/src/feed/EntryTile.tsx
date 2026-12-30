import React from "react";
import { IconHeart, IconHeartFilled, IconMessageCircle } from "@tabler/icons-react";

import type { FeedCommunityPet, FeedMoment } from "../../../studio/studio-contract.js";
import { safePetImage, safeStudioMediaUrl, SpriteFrame } from "../components/PetSprite.js";
import { useI18n } from "../i18n.js";
import { getCatalogPetSpriteLayout } from "../pet-preview-state.js";
import { formatCompactCount } from "../pets/pet-browser-helpers.js";
import { MomentPetPicture } from "./MomentPetPicture.js";
import { PetLink, type PetLinkTarget } from "./PetLink.js";
import type { LightboxPicture } from "./PictureLightbox.js";
import { postBackdropUrl } from "./post-backdrop.js";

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

/** What was entered or posted: a pet, a photo, or the pet a post is about. */
export function EntryPicture({ pet, moment, title, fallback, onOpenPet, onOpenPicture }: {
  readonly pet?: FeedCommunityPet;
  readonly moment?: FeedMoment;
  readonly title: string;
  /** Shown when there is no picture at all. */
  readonly fallback: React.ReactNode;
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
    const backdropUrl = postBackdropUrl(moment.scene);
    return (
      <PetLink pet={taggedPet} className="cc-tile-art is-pet" onOpenPet={onOpenPet}>
        {backdropUrl && <img className="cc-post-backdrop" src={backdropUrl} alt="" loading="lazy" />}
        <MomentPetPicture pet={taggedPet} size="detail" />
      </PetLink>
    );
  }
  return <>{fallback}</>;
}

/** The heart and comment buttons under a post or entry. */
export function EntryCheers({ kind, subject, hearts, title, heartBusy, onToggleHeart, onOpenComments }: {
  readonly kind: "pet" | "moment";
  readonly subject: FeedCommunityPet | FeedMoment;
  readonly hearts: number;
  readonly title: string;
  readonly heartBusy: boolean;
  readonly onToggleHeart: (kind: "pet" | "moment", id: string, nextOn: boolean) => void;
  readonly onOpenComments: (kind: "pet" | "moment", id: string, title: string) => void;
}) {
  const { t } = useI18n();
  const hearted = subject.hearted;
  return (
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
  );
}

/** One post in a profile's gallery: its picture first, then how to cheer for it. */
export function EntryTile({
  moment,
  title,
  heartBusy,
  onToggleHeart,
  onOpenComments,
  onOpenPet,
  onOpenPicture,
  children,
}: {
  readonly moment: FeedMoment;
  readonly title: string;
  readonly heartBusy: boolean;
  readonly onToggleHeart: (kind: "pet" | "moment", id: string, nextOn: boolean) => void;
  readonly onOpenComments: (kind: "pet" | "moment", id: string, title: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly onOpenPicture: (picture: LightboxPicture) => void;
  /** Extra actions at the end of the row. */
  readonly children?: React.ReactNode;
}) {
  const wordsAreTheArt = moment.images.length === 0 && moment.pets.length === 0;

  return (
    <article className="cc-tile">
      <EntryPicture
        moment={moment}
        title={title}
        fallback={<p className="cc-tile-art is-words">{title}</p>}
        onOpenPet={onOpenPet}
        onOpenPicture={onOpenPicture}
      />
      <div className="cc-tile-copy">
        {!wordsAreTheArt && title && <p className="cc-tile-title">{title}</p>}
      </div>
      <div className="cc-tile-actions">
        <EntryCheers
          kind="moment"
          subject={moment}
          hearts={moment.hearts}
          title={title}
          heartBusy={heartBusy}
          onToggleHeart={onToggleHeart}
          onOpenComments={onOpenComments}
        />
        {children && <div className="cc-tile-extra">{children}</div>}
      </div>
    </article>
  );
}
