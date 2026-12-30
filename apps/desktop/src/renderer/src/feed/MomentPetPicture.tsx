import React from "react";

import type { FeedMomentPet } from "../../../studio/studio-contract.js";
import { PetPreviewCard, safePetImage, SpriteFrame } from "../components/PetSprite.js";
import { getCatalogPetSpriteLayout } from "../pet-preview-state.js";
import { spriteStateForRow } from "./post-pose.js";

/** A pet someone tagged in a post. */
export function MomentPetPicture({ pet, size }: { readonly pet: FeedMomentPet; readonly size: "mini" | "detail" }) {
  const isMotion = pet.format === "motion" && pet.previewClipUrl !== null;
  const src = safePetImage((isMotion ? pet.previewClipUrl : pet.atlasUrl) ?? undefined);
  if (!src) {
    return null;
  }
  if (isMotion) {
    return <PetPreviewCard src={src} label={pet.name} previewFormat="image" size={size} />;
  }
  return (
    <SpriteFrame
      src={src}
      label={pet.name}
      spriteLayout={getCatalogPetSpriteLayout(pet.rows >= 11 ? 2 : undefined)}
      state={spriteStateForRow(pet.row)}
      size={size}
    />
  );
}
