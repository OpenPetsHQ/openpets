import React from "react";

import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { useI18n } from "../i18n.js";
import type { OutfitIdeaId } from "./outfit-ideas.js";
import { NewOutfitTile, OutfitIdeas, StudioOutfitTile } from "./OutfitTiles.js";
import { canAddOutfit } from "./pet-makeover.js";

/** The outfits of a finished pet on its Studio page, or ideas for a first one. */
export function StudioOutfits({ pet, onOpen, onNew }: {
  readonly pet: StudioProjectSummary;
  readonly onOpen: (outfitProjectId: string) => void;
  readonly onNew: (idea: OutfitIdeaId | null) => void;
}) {
  const { t } = useI18n();
  if (pet.outfits.length === 0) {
    return canAddOutfit(pet)
      ? <OutfitIdeas petName={pet.name} lookCost={pet.costs.look} onNew={onNew} />
      : null;
  }
  return (
    <section className="cc-group">
      <div className="cc-group-head">
        <h2 className="cc-group-title">
          {t("cc.pet.outfit.title")}
          <span className="cc-count">{pet.outfits.length}</span>
        </h2>
      </div>
      <div className="cc-outfit-grid">
        {pet.outfits.map((outfit) => (
          <StudioOutfitTile key={outfit.projectId} outfit={outfit} onOpen={() => onOpen(outfit.projectId)} />
        ))}
        {canAddOutfit(pet) && <NewOutfitTile onNew={onNew} />}
      </div>
    </section>
  );
}
