import React from "react";

import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { SpriteFrame } from "../components/PetSprite.js";
import { useI18n } from "../i18n.js";
import { catalogV2SpriteLayout } from "../pet-preview-state.js";
import { AddOutfitTile, StudioOutfitTile } from "./OutfitTiles.js";
import { canAddOutfit } from "./pet-makeover.js";

/** The Outfits tab of a finished pet in Studio: its usual look, its outfits and a place for one more. */
export function StudioOutfits({ pet, onOpen, onNew }: {
  readonly pet: StudioProjectSummary;
  readonly onOpen: (outfitProjectId: string) => void;
  readonly onNew: () => void;
}) {
  const { t } = useI18n();
  const picture = (
    <span className="cc-outfit-art">
      <SpriteFrame src={pet.atlasUrl ?? undefined} label={pet.name} spriteLayout={catalogV2SpriteLayout} size="mini" />
    </span>
  );
  return (
    <section className="cc-group">
      {pet.outfits.length === 0 && (
        <p className="cc-muted cc-outfits-none">{t("cc.pet.outfit.none", { name: pet.name })}</p>
      )}
      <div className="cc-outfit-grid">
        <div className="cc-outfit is-usual">
          {picture}
          <span className="cc-outfit-name">{t("pets.wardrobe.defaultOutfit")}</span>
        </div>
        {pet.outfits.map((outfit) => (
          <StudioOutfitTile key={outfit.projectId} outfit={outfit} onOpen={() => onOpen(outfit.projectId)} />
        ))}
        {canAddOutfit(pet) && <AddOutfitTile picture={picture} onAdd={onNew} />}
      </div>
    </section>
  );
}
