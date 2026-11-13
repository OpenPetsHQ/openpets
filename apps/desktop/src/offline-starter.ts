import { app } from "electron";
import { join } from "node:path";
import { completeStarterPet, getAppStateSnapshot } from "./app-state.js";
import { installPetFromFolderWithResult } from "./pet-installation.js";

export const offlineStarterPetId = "v5-hoodie-cat-motion";

let initialization: Promise<void> | undefined;

/**
 * Installs the bundled Motion starter once per profile, fresh or upgraded.
 * Call after install recovery and availability refresh, before starting carriers.
 * Removing the starter later is respected: the completed marker stops reinstalls.
 */
export function initializeOfflineStarter(): Promise<void> {
  if (initialization) return initialization;
  initialization = (async () => {
    const state = getAppStateSnapshot();
    if (state.starterPetInitialization === "complete") return;
    if (!state.pets.installed.some((pet) => pet.id === offlineStarterPetId)) {
      const source = join(app.getAppPath(), "assets", "v5-starter");
      const result = await installPetFromFolderWithResult(source, offlineStarterPetId);
      if (result.petId !== offlineStarterPetId) throw new Error("Bundled starter pet id does not match.");
    }
    completeStarterPet(offlineStarterPetId);
  })().finally(() => {
    initialization = undefined;
  });
  return initialization;
}
