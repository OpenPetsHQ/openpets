import React from "react";

import { SpriteFrame } from "../components/PetSprite.js";
import type { MakeoverPicture } from "./pet-makeover.js";

import "./outfits.css";

/** The pet a new outfit or remix starts from. */
export function MakeoverPet({ petName, picture }: {
  readonly petName: string;
  readonly picture: MakeoverPicture;
}) {
  return (
    <div className="cc-makeover-pet cc-pet-backdrop is-classic" data-pet-tone={picture.tone}>
      <SpriteFrame src={picture.src} label={petName} spriteLayout={picture.spriteLayout} size="detail" playing />
    </div>
  );
}
