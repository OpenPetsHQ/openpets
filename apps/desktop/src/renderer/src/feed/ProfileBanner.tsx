import React from "react";
import {
  IconBrush,
  IconChevronRight,
  IconCrownFilled,
  IconDownload,
  IconHeartFilled,
  IconPawFilled,
  IconShirtFilled,
  IconTrophyFilled,
} from "@tabler/icons-react";

import type { StudioCreatorCompanion } from "../../../studio/studio-contract.js";
import { PetPreviewCard, safePetImage, SpriteFrame } from "../components/PetSprite.js";
import { getCatalogPetSpriteLayout } from "../pet-preview-state.js";
import { defaultProfileCoverUrl } from "./profile-covers.js";

export function initialOf(name: string): string {
  return name.trim().slice(0, 1).toUpperCase();
}

/** The parts of a profile's header. The profile page and its editor both draw them, so a preview is what you get. */
export function ProfileCover({ imageUrl, children }: {
  /** Leave out to show the cover everyone starts with. */
  readonly imageUrl: string | undefined;
  /** What stands on the cover's ground, at its end. */
  readonly children?: React.ReactNode;
}) {
  return (
    <div className="cc-profile-cover">
      <img src={imageUrl ?? defaultProfileCoverUrl} alt="" className="cc-profile-cover-picture" draggable={false} />
      <div className="cc-profile-stand">{children}</div>
    </div>
  );
}

export function ProfileAvatar({ imageUrl, isPhoto, name, petPicture }: {
  readonly imageUrl: string | undefined;
  /** A photo fills the circle; a pet stands inside it. */
  readonly isPhoto: boolean;
  readonly name: string;
  /** Drawn instead of the image, for a pet that has no picture on Studio yet. */
  readonly petPicture?: React.ReactNode;
}) {
  if (petPicture) {
    return <span className="cc-profile-avatar is-pet cc-profile-pet-picture">{petPicture}</span>;
  }
  if (imageUrl) {
    return (
      <span className={`cc-profile-avatar ${isPhoto ? "is-photo" : "is-pet"}`}>
        <img src={imageUrl} alt="" draggable={false} />
      </span>
    );
  }
  return (
    <span className="cc-profile-avatar is-initial" aria-hidden="true">
      {initialOf(name)}
    </span>
  );
}

/** The picture on the cover's edge with the name beside it, and what can be done at the end. */
export function ProfileIdentity({ avatar, name, details, actions }: {
  readonly avatar: React.ReactNode;
  readonly name: string;
  /** A quiet line under the name. */
  readonly details?: React.ReactNode;
  readonly actions?: React.ReactNode;
}) {
  return (
    <div className="cc-profile-identity">
      {avatar}
      <div className="cc-profile-names">
        <h2>{name}</h2>
        {details && <p className="cc-profile-handle">{details}</p>}
      </div>
      {actions && <div className="cc-profile-actions">{actions}</div>}
    </div>
  );
}

const STAT_ICONS = {
  pets: IconPawFilled,
  outfits: IconShirtFilled,
  downloads: IconDownload,
  hearts: IconHeartFilled,
  remixes: IconBrush,
  wins: IconTrophyFilled,
  rank: IconCrownFilled,
} as const;

export interface ProfileStat {
  readonly kind: keyof typeof STAT_ICONS;
  readonly label: string;
  readonly value: string;
  /** What is new about the number, beside it. */
  readonly news?: string;
  /** Says how the number comes about, when its name does not. */
  readonly hint?: string;
  /** Opens where the number comes from. */
  readonly onOpen?: () => void;
}

export function ProfileStats({ stats }: { readonly stats: readonly ProfileStat[] }) {
  return (
    <dl className="cc-profile-stats">
      {stats.map(({ kind, label, value, news, hint, onOpen }) => {
        const Icon = STAT_ICONS[kind];
        return (
          <div key={kind} className={`cc-profile-stat is-${kind}`} title={hint}>
            <dt>
              <Icon size={14} aria-hidden="true" />
              {onOpen ? (
                <button type="button" onClick={onOpen}>
                  {label}
                  <IconChevronRight size={13} aria-hidden="true" />
                </button>
              ) : label}
            </dt>
            <dd>
              {value}
              {news && <small>{news}</small>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Someone's featured pet, as Studio describes it. */
export function CompanionArt({ companion }: { readonly companion: StudioCreatorCompanion }) {
  const isMotion = companion.format === "motion" && companion.previewClipUrl !== null;
  const src = safePetImage((isMotion ? companion.previewClipUrl : companion.atlasUrl) ?? undefined);
  if (!src) {
    return null;
  }
  if (isMotion) {
    return <PetPreviewCard src={src} label={companion.name} previewFormat="image" />;
  }
  return (
    <SpriteFrame
      src={src}
      label={companion.name}
      spriteLayout={getCatalogPetSpriteLayout(companion.rows >= 11 ? 2 : undefined)}
      playing
    />
  );
}
