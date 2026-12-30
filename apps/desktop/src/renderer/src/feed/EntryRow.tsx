import React from "react";
import { IconHeartFilled, IconPuzzle, IconQuote } from "@tabler/icons-react";

import type { StudioChallengeEntry } from "../../../studio/studio-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { formatCompactCount } from "../pets/pet-browser-helpers.js";
import { EntryCheers, EntryPicture } from "./EntryPicture.js";
import type { PetLinkTarget } from "./PetLink.js";
import type { LightboxPicture } from "./PictureLightbox.js";

/** One challenge entry in the standings: its place, a small picture, whose it is, and its hearts. */
export function EntryRow({
  entry,
  rank,
  title,
  titleLink,
  heartBusy,
  onToggleHeart,
  onOpenComments,
  onOpenCreator,
  onOpenPet,
  onOpenPicture,
  children,
}: {
  readonly entry: StudioChallengeEntry;
  /** Left out while the entries are not in order of hearts. */
  readonly rank?: number;
  readonly title: string;
  /** The title as a link, for entries that have a page of their own. */
  readonly titleLink: React.ReactNode;
  readonly heartBusy: boolean;
  readonly onToggleHeart: (kind: "pet" | "moment", id: string, nextOn: boolean) => void;
  readonly onOpenComments: (kind: "pet" | "moment", id: string, title: string) => void;
  readonly onOpenCreator: (username: string) => void;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly onOpenPicture: (picture: LightboxPicture) => void;
  /** Extra actions at the end of the row. */
  readonly children?: React.ReactNode;
}) {
  const { pet, moment, user, hearts } = entry;
  const subject = pet ?? moment;
  const avatarUrl = safeStudioMediaUrl(user.avatarUrl ?? undefined);
  const FallbackIcon = entry.plugin ? IconPuzzle : IconQuote;

  return (
    <li className="cc-entry-row">
      {rank !== undefined && (
        <span className={`cc-entry-rank ${rank <= 3 ? `is-rank-${rank}` : ""}`}>{rank}</span>
      )}
      <div className="cc-entry-picture">
        <EntryPicture
          pet={pet}
          moment={moment}
          title={title}
          fallback={<span className="cc-tile-art"><FallbackIcon size={22} aria-hidden="true" /></span>}
          onOpenPet={onOpenPet}
          onOpenPicture={onOpenPicture}
        />
      </div>
      <div className="cc-entry-copy">
        {title && <p>{titleLink}</p>}
        <button type="button" className="cc-entry-author" onClick={() => onOpenCreator(user.username)}>
          {avatarUrl
            ? <img src={avatarUrl} alt="" loading="lazy" />
            : <span aria-hidden="true">{(user.name || user.username).slice(0, 1).toUpperCase()}</span>}
          <span>{user.name || user.username}</span>
        </button>
      </div>
      <div className="cc-entry-actions">
        {subject ? (
          <EntryCheers
            kind={pet ? "pet" : "moment"}
            subject={subject}
            hearts={hearts}
            title={title}
            heartBusy={heartBusy}
            onToggleHeart={onToggleHeart}
            onOpenComments={onOpenComments}
          />
        ) : (
          <span className="cc-entry-hearts">
            <IconHeartFilled size={16} aria-hidden="true" />
            {formatCompactCount(hearts)}
          </span>
        )}
        {children}
      </div>
    </li>
  );
}
