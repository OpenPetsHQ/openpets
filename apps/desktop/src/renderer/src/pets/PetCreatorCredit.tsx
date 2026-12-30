import React, { useState } from "react";
import { IconChevronRight, IconRosetteDiscountCheckFilled } from "@tabler/icons-react";

import openPetsAvatarUrl from "../../../../assets/openpets-avatar.webp";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { isMadeByOpenPets, petAuthorName, petCreatorLink, type PetCreatorLink } from "./pet-browser-helpers.js";
import type { PetDetailPet, PetDetailTranslate } from "./pet-detail-types.js";

function CreatorAvatar({ name, official, avatarUrl }: {
  readonly name: string;
  readonly official: boolean;
  readonly avatarUrl: string | null | undefined;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imageUrl = official ? openPetsAvatarUrl : safeStudioMediaUrl(avatarUrl ?? undefined);

  return (
    <span className="cc-creator-avatar" aria-hidden="true">
      {imageUrl && imageUrl !== failedUrl
        ? <img src={imageUrl} alt="" draggable={false} onError={() => setFailedUrl(imageUrl)} />
        : name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Who made the pet, leading to their page. */
export function PetCreatorCredit({ pet, onOpenCreator, t }: {
  readonly pet: PetDetailPet;
  readonly onOpenCreator?: (creator: PetCreatorLink) => void;
  readonly t: PetDetailTranslate;
}) {
  const name = petAuthorName(pet);
  if (!name) return null;

  const link = petCreatorLink(pet);
  const official = isMadeByOpenPets(pet);
  const content = (
    <>
      <CreatorAvatar name={name} official={official} avatarUrl={pet.stats?.creator?.avatarUrl} />
      <span className="cc-creator-text">
        <span className="cc-creator-label">{t("cc.pet.about.createdBy")}</span>
        <span className="cc-creator-name">
          <strong>{name}</strong>
          {official && <IconRosetteDiscountCheckFilled aria-hidden="true" />}
        </span>
      </span>
    </>
  );

  if (!link || !onOpenCreator) {
    return <div className="cc-creator">{content}</div>;
  }

  return (
    <button
      type="button"
      className="cc-creator"
      aria-label={t("cc.pet.about.creator", { name })}
      onClick={() => onOpenCreator(link)}
    >
      {content}
      <span className="cc-creator-go" aria-hidden="true">
        <IconChevronRight />
      </span>
    </button>
  );
}
