import React from "react";

import { PetPreviewCard } from "../components/PetSprite.js";
import { installedPetSpritesheetUrl } from "../pet-preview-state.js";
import type { PetDetailPet } from "./pet-detail-types.js";
import type { PetWardrobeSnapshot } from "./wardrobe-state.js";

/** An installed pet standing in one of its outfits. */
export function OutfitPicture({ pet, wardrobe, outfitId, label }: {
  readonly pet: PetDetailPet;
  readonly wardrobe?: PetWardrobeSnapshot | null;
  readonly outfitId: string;
  readonly label: string;
}) {
  const petFormat = pet.format === "motion" ? "image" : pet.previewFormat;
  return (
    <span className="cc-outfit-art">
      <PetPreviewCard
        src={installedPetSpritesheetUrl(pet.id, outfitId)}
        label={label}
        spriteLayout={pet.spriteLayout}
        previewFormat={wardrobe?.previewFormat ?? petFormat}
        previewWidth={wardrobe?.previewWidth ?? pet.previewWidth}
        previewHeight={wardrobe?.previewHeight ?? pet.previewHeight}
        size="mini"
      />
    </span>
  );
}
