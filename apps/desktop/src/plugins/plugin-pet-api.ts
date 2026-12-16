import { getAppStateSnapshot } from "../state/state-store.js";
import { recordOpenPetsActivity } from "../state/activity-counters-state.js";
import { applyExternalPetMoveBy, applyExternalPetMoveToHome, applyExternalPetSay, applyExternalPetWander, type PetMoveOptions, type PetWanderOptions } from "../pets/default-pet-controller.js";
import { debug } from "../shared/logger.js";

export interface PluginPetApi {
  speak(message: string): void | Promise<void>;
  moveBy(options: PetMoveOptions): void | Promise<void>;
  wander(options: PetWanderOptions): void | Promise<void>;
  moveToHome(): void | Promise<void>;
}

export const defaultPluginPetApi: PluginPetApi = {
  speak(message) {
    applyExternalPetSay(message);
    recordPluginPetActivity({ kind: "say" });
  },
  moveBy(options) { applyExternalPetMoveBy(options); },
  wander(options) { applyExternalPetWander(options); },
  moveToHome() { applyExternalPetMoveToHome(); },
};

function recordPluginPetActivity(activity: { readonly kind: "say" }): void {
  try {
    const state = getAppStateSnapshot();
    recordOpenPetsActivity({ ...activity, petId: state.preferences.defaultPetId });
  } catch (error) {
    debug("plugin", "activity record failed", { error: error instanceof Error ? error.message : String(error), kind: activity.kind });
  }
}
