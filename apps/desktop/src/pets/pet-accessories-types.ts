import type { PetAccessoryChoice } from "@open-pets/pet-format/accessories";
import type { MotionAccessory, MotionPetMetadata } from "@open-pets/pet-format/motion";

export interface PetAccessorySnapshot extends MotionAccessory {
  readonly choice: PetAccessoryChoice;
}

/** What the pet page needs to show a 3D pet live. The model file itself is read separately. */
export interface PetModelSnapshot {
  readonly petId: string;
  readonly geometry: MotionPetMetadata["geometry"];
  /** Logical pixels covered by one model unit. */
  readonly scale: number;
  readonly clips: MotionPetMetadata["clips"];
  readonly accessories: readonly PetAccessorySnapshot[];
}
