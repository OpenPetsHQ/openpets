import { ensureCompanion, getCompanionSnapshot, setPrimaryCompanion } from "../state/companions-state.js";
import { getAppStateSnapshot } from "../state/state-store.js";
import { reconcileCompanionRuntime } from "./companion-runtime.js";
import { recoverDefaultPetMouseInterop, refreshDefaultPetContent } from "./default-pet-controller.js";
import { getPetAssistantService, holdPetAssistantConversationSwitch, selectPetAssistantConversation } from "../assistant/pet-assistant-host.js";
import { setDefaultInstalledPet } from "./pet-installation.js";
import { syncPinnedPets } from "./pinned-pet-controller.js";
import { PrimaryCompanionSelection } from "../app/primary-companion-selection.js";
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
