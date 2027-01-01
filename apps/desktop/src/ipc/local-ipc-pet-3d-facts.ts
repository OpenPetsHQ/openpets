import type { InstalledPetPresentation } from "../pets/installed-pet-layout.js";
import { getInstalledPetDir } from "../pets/pet-paths.js";
import type { InstalledPetState } from "../state/app-state-types.js";

export interface Pet3dFacts {
  readonly is3d?: true;
  /** Its files, for an agent to copy. Changing them in place would be lost with the next update. */
  readonly folder?: string;
}

/** What an agent needs to make its own version of a 3D pet. A team's pets are not the user's to change. */
export function describe3dPet(pet: Pick<InstalledPetState, "id" | "source">, presentation: InstalledPetPresentation): Pet3dFacts {
  if (presentation.format !== "motion" || !presentation.is3d) return {};
  return pet.source?.kind === "team" ? { is3d: true } : { is3d: true, folder: getInstalledPetDir(pet.id) };
}
