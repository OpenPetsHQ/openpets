import { getCompanionSnapshot, updateCompanion } from "./app-state.js";
import {
  disposeCompanionCarriers,
  listCompanionCarriers,
  reconcileCompanionCarriers,
} from "./companion-carriers.js";
import { isDefaultPetAwayForLan } from "./lan-controller.js";
import { error as logError } from "./logger.js";
import type { DisplayChangeReason } from "./pet-display-coordinator.js";

function secondaryCarriers() {
  const snapshot = getCompanionSnapshot();
  return listCompanionCarriers().flatMap(([id, carrier]) => {
    const record = snapshot.companions.find((item) => item.id === id);
    return record && id !== snapshot.primaryCompanionId ? [{ record, carrier }] : [];
  });
}

export function getPinnedPetWindowIds(): readonly string[] {
  return secondaryCarriers()
    .filter(({ record, carrier }) => record.visible && carrier.getDefaultPetWindowForPlugins())
    .map(({ record }) => record.petId);
}

/** Legacy entry point; all persistent windows are reconciled by the shared pool. */
export function syncPinnedPets(_phase?: "close" | "spawn"): void {
  reconcileCompanionCarriers(getCompanionSnapshot(), isDefaultPetAwayForLan());
}

export function refreshPinnedPetContent(targetPetId?: string): void {
  for (const { record, carrier } of secondaryCarriers()) {
    if (!targetPetId || targetPetId === record.petId) carrier.refreshDefaultPetContent();
  }
}

export function reclampPinnedPetWindows(reason: DisplayChangeReason = "display-removed"): void {
  for (const { carrier } of secondaryCarriers()) carrier.reclampDefaultPetWindow(reason);
}

/** Teardown the shared owner once, without changing companion visibility. */
export function closeAllPinnedPets(): void {
  disposeCompanionCarriers();
}

export function unpinPinnedPet(petId: string): void {
  const companion = getCompanionSnapshot().companions.find((item) => item.petId === petId);
  if (!companion) return;
  if (companion.visible) updateCompanion(companion.id, { visible: false });
  syncPinnedPets();
  void import("./windows.js")
    .then(({ broadcastDashboardRefresh }) => broadcastDashboardRefresh())
    .catch((error: unknown) => {
      logError("pet.pinned", "broadcast pin change failed", error instanceof Error ? error : { error });
    });
}
