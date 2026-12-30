import { warn } from "../shared/logger.js";
import { getAppStateSnapshot } from "../state/state-store.js";
import { welcomeCompanionForPet } from "./companion-carriers.js";

/**
 * Runs an install the user asked for in the app. A pet they did not have yet
 * then arrives on the desktop; one they already had keeps its visibility.
 */
export async function installAndWelcomePet<Installed extends { readonly petId: string }>(
  install: () => Promise<Installed>,
): Promise<Installed> {
  const ownedBefore = new Set(getAppStateSnapshot().pets.installed.map((pet) => pet.id));
  const installed = await install();
  if (ownedBefore.has(installed.petId)) return installed;
  try {
    welcomeCompanionForPet(installed.petId);
  } catch (error) {
    // The pet is installed either way, and its page still has the "On desktop" switch.
    warn("pet.default", "new pet could not be shown", {
      petId: installed.petId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  return installed;
}
