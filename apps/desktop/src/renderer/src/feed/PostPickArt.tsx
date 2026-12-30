import React from "react";
import { IconPlus } from "@tabler/icons-react";

import { PetPreviewCard } from "../components/PetSprite.js";
import { petTone } from "../pets/pet-tone.js";
import type { ComposerPetOption } from "./composer-pet-option.js";

/**
 * Up to three small pictures held like cards: what there is to pick from, with
 * a plus, or what was picked.
 */
export function PostPickArt({ isPicked, children }: {
  readonly isPicked: boolean;
  readonly children: React.ReactNode;
}) {
  const pictures = React.Children.toArray(children).slice(0, 3);
  return (
    <span className="cc-post-pick-frame" aria-hidden="true">
      <span className="cc-post-pick-art" data-count={pictures.length}>{pictures}</span>
      {!isPicked && <span className="cc-post-pick-add"><IconPlus /></span>}
    </span>
  );
}

export function PostPickPet({ pet }: { readonly pet: ComposerPetOption }) {
  return (
    <span className="cc-post-pick-pet" data-pet-tone={petTone(pet)}>
      <PetPreviewCard {...pet.picture} label={pet.displayName} size="mini" playing={false} />
    </span>
  );
}
