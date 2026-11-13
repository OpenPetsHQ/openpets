import { app } from "electron";
import { join } from "node:path";
import { completeFreshStarterPet, getAppStateSnapshot, getV5DomainOrigin } from "./app-state.js";
import { installPetFromFolderWithResult } from "./pet-installation.js";

export const offlineStarterPetId = "v5-hoodie-cat-motion";

let initialization: Promise<void> | undefined;

/** Call after install recovery and availability refresh, before starting carriers. */
export function initializeOfflineStarter(): Promise<void> {
  if (initialization) return initialization;
  initialization = (async () => {
    if (getV5DomainOrigin() !== "fresh") return;
    const state = getAppStateSnapshot();
    if (state.starterPetInitialization === "complete") return;
    if (state.starterPetInitialization === "pending" && !state.pets.installed.some((pet) => pet.id === offlineStarterPetId)) {
      const source = join(app.getAppPath(), "assets", "v5-starter");
      const result = await installPetFromFolderWithResult(source, offlineStarterPetId);
      if (result.petId !== offlineStarterPetId) throw new Error("Bundled starter pet id does not match.");
    }
    completeFreshStarterPet(offlineStarterPetId);
  })().finally(() => {
    initialization = undefined;
  });
  return initialization;
}
