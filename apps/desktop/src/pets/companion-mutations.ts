import type { CompanionPatch, CompanionSnapshot } from "../state/companion-state.js";
import { ensureCompanion, getCompanionSnapshot, setPrimaryCompanion, updateCompanion } from "../state/companions-state.js";
import { getAppStateSnapshot } from "../state/state-store.js";
import { reconcileCompanionRuntime } from "./companion-runtime.js";
import { recoverDefaultPetMouseInterop, refreshDefaultPetContent, syncPinnedPets } from "./companion-carriers.js";
import { getPetAssistantService, holdPetAssistantConversationSwitch, selectPetAssistantConversation } from "../assistant/pet-assistant-host.js";
import { setDefaultInstalledPet } from "./pet-installation.js";
import { refreshPetWindowsForPetId } from "./pet-window-refresh.js";
import { PrimaryCompanionSelection } from "../app/primary-companion-selection.js";
import { debug } from "../shared/logger.js";
import { notifyCompanionsRefresh, notifyDashboardRefresh, notifyPetsRefresh, notifyTrayMenuRefresh } from "../shared/shell-ui-port.js";
import { companionConversationId } from "../assistant/v5-conversation-store.js";

async function preparePrimaryConversation(companionId: string): Promise<void> {
  const companion = getCompanionSnapshot().companions.find((item) => item.id === companionId);
  if (!companion || !getAppStateSnapshot().pets.installed.some((pet) => pet.id === companion.petId && !pet.broken)) {
    throw new Error(`Companion is not available: ${companionId}`);
  }
  if (getPetAssistantService()) {
    await selectPetAssistantConversation(companionConversationId(companionId));
  }
}

export const primaryCompanionSelection = new PrimaryCompanionSelection({
  getSnapshot: getCompanionSnapshot,
  getCompanionIdForPet: (petId) => ensureCompanion(petId).id,
  prepare: preparePrimaryConversation,
  setPrimary: setPrimaryCompanion,
  setDefaultPet: setDefaultInstalledPet,
  hold: holdPetAssistantConversationSwitch,
});

/** Save a companion patch and re-render that pet's windows when its bubble look changed. */
export function applyCompanionPatch(companionId: string, patch: CompanionPatch): CompanionSnapshot {
  const snapshot = updateCompanion(companionId, patch);
  const companion = snapshot.companions.find((item) => item.id === companionId);
  if (companion && patch.bubbleLook !== undefined) {
    debug("pet.window", "speech bubble look changed", { petId: companion.petId, look: companion.bubbleLook ?? "default" });
    refreshPetWindowsForPetId(companion.petId, "speech bubble look change");
  }
  return snapshot;
}

/** Reconcile companion carrier windows and notify all UI surfaces in order. */
export function reconcileAfterCompanionMutation(): void {
  reconcileCompanionRuntime();
  notifyCompanionsRefresh();
  notifyPetsRefresh();
  notifyDashboardRefresh();
  notifyTrayMenuRefresh();
}

export async function setPrimaryCompanionWithRuntime(companionId: string): Promise<ReturnType<typeof getCompanionSnapshot>> {
  const snapshot = await primaryCompanionSelection.setPrimary(companionId);
  reconcileAfterCompanionMutation();
  return snapshot;
}

export async function setDefaultPetWithRuntime(petId: string): Promise<ReturnType<typeof getAppStateSnapshot>> {
  await primaryCompanionSelection.setDefaultPet(petId);
  refreshDefaultPetContent();
  recoverDefaultPetMouseInterop("default-pet-changed");
  setTimeout(() => recoverDefaultPetMouseInterop("default-pet-changed+500ms"), 500).unref?.();
  syncPinnedPets();
  reconcileAfterCompanionMutation();
  return getAppStateSnapshot();
}
