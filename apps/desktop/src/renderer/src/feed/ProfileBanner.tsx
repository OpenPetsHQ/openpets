import React from "react";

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
