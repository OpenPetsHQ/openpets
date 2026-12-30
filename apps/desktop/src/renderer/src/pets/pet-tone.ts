import { petOpinionId } from "./pet-browser-helpers.js";

/** The flat colors a pet can stand on; shell/control-center.css gives each one its light and dark shade. */
const petTones = ["peach", "sky", "lilac", "mint", "rose"] as const;

export type PetTone = (typeof petTones)[number];

/**
 * The color behind a pet that has no scene. A pet keeps its color everywhere,
 * and a Studio pet also keeps it when it gets its own id on install. Set it as
 * `data-pet-tone`; the stages inside follow.
 */
export function petTone(pet: { readonly id: string; readonly communityId?: string }): PetTone {
  let hash = 0;
  for (const character of petOpinionId(pet)) {
    hash = (Math.imul(hash, 31) + (character.codePointAt(0) ?? 0)) >>> 0;
  }
  return petTones[hash % petTones.length] ?? petTones[0];
}
