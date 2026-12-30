import React from "react";

import { studioArtUrl } from "./studio-art.js";

/** Classic pets made by OpenPets, in the order they join a gang. */
const gangPets = [
  "corgi-scout",
  "azure",
  "robot",
  "crumb",
  "frog",
  "foxbow",
  "sporecap",
  "penguin",
  "cactus-star",
  "halloween-ghost",
  "raccoon",
  "nori",
  "snail-mail",
  "woolbell",
  "rabbit",
  "chomp",
] as const;

type GangPet = (typeof gangPets)[number];
type GangSize = "small" | "medium" | "large";

const coinsBySize = {
  small: "coins-small.webp",
  medium: "coins-medium.webp",
  large: "coins-large.webp",
} as const;

function gangSize(count: number): GangSize {
  if (count <= 3) return "small";
  return count <= 8 ? "medium" : "large";
}

/** The newest pets stand at the back; the first ones stand in front, on both sides of the coins. */
function arrangeGang(count: number): { readonly back: readonly (readonly GangPet[])[]; readonly front: readonly GangPet[] } {
  const pets = gangPets.slice(0, count);
  switch (gangSize(count)) {
    case "small":
      return { back: [], front: pets };
    case "medium":
      return { back: [pets.slice(2)], front: pets.slice(0, 2) };
    case "large": {
      const middle = 4 + Math.ceil((pets.length - 4) / 2);
      return { back: [pets.slice(middle), pets.slice(4, middle)], front: pets.slice(0, 4) };
    }
  }
}

/** As many pets as a credit pack is good for, up to a whole crowd, gathered around its coins. */
export function PetGang({ count }: { readonly count: number }) {
  const { back, front } = arrangeGang(count);
  const half = Math.ceil(front.length / 2);
  const size = gangSize(count);

  return (
    <span className={`cc-pet-gang is-${size} cc-pet-backdrop is-classic`} aria-hidden="true">
      {back.map((row) => (
        <span key={row[0]} className="cc-pet-gang-row">{row.map(renderPet)}</span>
      ))}
      <span className="cc-pet-gang-row">
        {front.slice(0, half).map(renderPet)}
        <img className="cc-pet-gang-coins" src={studioArtUrl(coinsBySize[size])} alt="" draggable={false} />
        {front.slice(half).map(renderPet)}
      </span>
    </span>
  );
}

function renderPet(pet: GangPet): React.ReactNode {
  return <img key={pet} src={`studio/gang/${pet}.webp`} alt="" draggable={false} />;
}
