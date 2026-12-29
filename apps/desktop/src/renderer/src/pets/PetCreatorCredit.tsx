import React, { useState } from "react";
import { IconChevronRight, IconExternalLink, IconRosetteDiscountCheckFilled } from "@tabler/icons-react";

import openPetsLogoUrl from "../../../../assets/openpets-logo.webp";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { isMadeByOpenPets, petAuthorName } from "./pet-browser-helpers.js";
import type { PetDetailPet, PetDetailTranslate } from "./pet-detail-types.js";

function CreatorAvatar({ name, official, avatarUrl }: {
  readonly name: string;
  readonly official: boolean;
  readonly avatarUrl: string | null | undefined;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imageUrl = official ? openPetsLogoUrl : safeStudioMediaUrl(avatarUrl ?? undefined);

  return (
    <span className="cc-creator-avatar" aria-hidden="true">
      {imageUrl && imageUrl !== failedUrl
        ? <img src={imageUrl} alt="" draggable={false} onError={() => setFailedUrl(imageUrl)} />
        : name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Who made the pet, leading to their page when they have one. */
export function PetCreatorCredit({ pet, compact = false, onOpenCreator, t }: {
  readonly pet: PetDetailPet;
  /** A small version for the page header. */
  readonly compact?: boolean;
  readonly onOpenCreator?: (creatorId: string) => void;
  readonly t: PetDetailTranslate;
}) {
  const name = petAuthorName(pet);
  if (!name) return null;

  const creator = pet.stats?.creator ?? null;
  const official = isMadeByOpenPets(pet);
  const className = `cc-creator ${compact ? "is-compact" : ""}`;
  const content = (
    <>
      <CreatorAvatar name={name} official={official} avatarUrl={creator?.avatarUrl} />
      <span className="cc-creator-text">
        {!compact && <span className="cc-creator-label">{t("cc.pet.about.createdBy")}</span>}
        <span className="cc-creator-name">
          <strong>{name}</strong>
          {official && <IconRosetteDiscountCheckFilled aria-hidden="true" />}
        </span>
      </span>
    </>
  );

  if (!creator || !onOpenCreator) {
    return (
      <div className={className} title={compact ? t("cc.pet.about.creator", { name }) : undefined}>
        {content}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={className}
      aria-label={t("cc.pet.about.creator", { name })}
      title={compact ? t("cc.pet.about.creator", { name }) : undefined}
      onClick={() => onOpenCreator(creator.id)}
    >
      {content}
      {!compact && (
        <span className="cc-creator-go" aria-hidden="true">
          {pet.communityId ? <IconChevronRight /> : <IconExternalLink />}
        </span>
      )}
    </button>
  );
}
