import React from "react";

import { petTone } from "../pets/pet-tone.js";

/** A pet named in Community. `own` pets were never shared, so they have no page to open. */
export interface PetLinkTarget {
  readonly source: "catalog" | "community" | "own";
  readonly id: string;
}

/** A pet's picture or name that opens its page. */
export function PetLink({ pet, className, onOpenPet, children }: {
  readonly pet: PetLinkTarget | null;
  readonly className?: string;
  readonly onOpenPet: (pet: PetLinkTarget) => void;
  readonly children: React.ReactNode;
}) {
  if (pet === null || pet.source === "own") {
    return <span className={className} data-pet-tone={pet ? petTone(pet) : undefined}>{children}</span>;
  }
  return (
    <button
      type="button"
      className={`cc-pet-link ${className ?? ""}`}
      data-pet-tone={petTone(pet)}
      onClick={() => onOpenPet(pet)}
    >
      {children}
    </button>
  );
}
