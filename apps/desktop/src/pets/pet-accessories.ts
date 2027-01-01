import { join } from "node:path";

import {
  isPetAccessoryChoice,
  resolveAccessoryChoice,
  type PetAccessoryChoice,
} from "@open-pets/pet-format/accessories";
import { motionMaxModelBytes, type MotionModel, type MotionPetMetadata } from "@open-pets/pet-format/motion";
import { readBoundedRegularFile } from "@open-pets/pet-format/node/files";

import { info } from "../shared/logger.js";
import { getAppStateSnapshot } from "../state/state-store.js";
import { getPetAccessoryChoices, setPetAccessoryChoice } from "../state/preferences-state.js";
import { readInstalledPetPackage } from "./installed-pet-layout.js";
import type { PetModelSnapshot } from "./pet-accessories-types.js";
import { assertSafePetId, getPetDir } from "./pet-paths.js";

/**
 * Owns what a 3D pet can put on and what the user chose. The pet's window
 * decides when an automatic accessory is worn, because it knows his mood.
 */

const listeners = new Set<(petId: string) => void>();

export function subscribePetAccessoryChanges(listener: (petId: string) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

interface InstalledModel {
  readonly source: "personal" | "team";
  readonly metadata: MotionPetMetadata;
  readonly model: MotionModel;
}

async function readInstalledModel(petId: string): Promise<InstalledModel | null> {
  assertSafePetId(petId);
  const pet = getAppStateSnapshot().pets.installed.find((candidate) => candidate.id === petId);
  const source = pet?.source?.kind === "team" ? "team" : "personal";
  const petPackage = await readInstalledPetPackage(petId, source);
  if (petPackage.format !== "motion" || !petPackage.metadata.model) return null;
  return { source, metadata: petPackage.metadata, model: petPackage.metadata.model };
}

/** The 3D facts of an installed pet, or null for every other kind of pet. */
export async function getPetModelSnapshot(petId: string): Promise<PetModelSnapshot | null> {
  const installed = await readInstalledModel(petId);
  if (!installed) return null;
  const { metadata, model } = installed;
  const choices = getPetAccessoryChoices(petId);
  return {
    petId,
    geometry: metadata.geometry,
    scale: model.scale,
    clips: metadata.clips,
    accessories: (model.accessories ?? []).map((accessory) => ({
      ...accessory,
      choice: resolveAccessoryChoice(accessory, choices),
    })),
  };
}

export async function readInstalledPetModel(petId: string): Promise<Uint8Array> {
  const installed = await readInstalledModel(petId);
  if (!installed) throw new Error("Installed pet has no 3D model.");
  return readBoundedRegularFile(join(getPetDir(petId, installed.source), installed.model.file), motionMaxModelBytes, "3D pet model");
}

export async function updatePetAccessory(petId: string, accessoryId: string, choice: unknown): Promise<PetModelSnapshot | null> {
  if (!isPetAccessoryChoice(choice)) throw new Error("Invalid accessory choice.");
  const installed = await readInstalledModel(petId);
  const accessory = installed?.model.accessories?.find((candidate) => candidate.id === accessoryId);
  if (!accessory) throw new Error("This pet has no such accessory.");
  if (choice === "auto" && !accessory.during?.length) throw new Error("This accessory is never worn by itself.");
  savePetAccessory(petId, accessoryId, choice);
  return getPetModelSnapshot(petId);
}

function savePetAccessory(petId: string, accessoryId: string, choice: PetAccessoryChoice): void {
  setPetAccessoryChoice(petId, accessoryId, choice);
  info("pet.wardrobe", "accessory choice updated", { petId, accessoryId, choice });
  for (const listener of listeners) listener(petId);
}
