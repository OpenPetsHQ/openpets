import React from "react";

import type { PetTone } from "../pets/pet-tone.js";
import { postBackdropUrl } from "./post-backdrop.js";

/** The picture of a post about pets: they stand on the chosen backdrop, or on their own color. */
export function PostPetStage({ scene, tone, children }: {
  readonly scene: string | null;
  readonly tone: PetTone | undefined;
  readonly children: React.ReactNode;
}) {
  const backdropUrl = postBackdropUrl(scene);
  return (
    <div className={`cc-post-stage ${backdropUrl ? "has-backdrop" : ""}`} data-pet-tone={tone}>
      {backdropUrl && <img className="cc-post-backdrop" src={backdropUrl} alt="" draggable={false} />}
      {children}
    </div>
  );
}
