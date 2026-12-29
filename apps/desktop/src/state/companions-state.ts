import {
  normalizeDefaultPetPositionState,
  normalizePosition,
  recordDefaultPetPositionState,
  resetDefaultPetPositionState,
  type DefaultPetPosition,
} from "../pets/default-pet-position-state.js";
import { bubbleLookFromPreferences } from "./bubble-look-core.js";
import {
  patchCompanion,
  type CompanionPatch,
  type CompanionRecord,
  type CompanionSnapshot,
} from "./companion-state.js";
import { normalizeState } from "./state-persistence.js";
import {
  addCompanionListener,
  commitState,
  getInitializedState,
  getInstalledAvailabilityChecked,
} from "./state-store.js";

export function getCompanionSnapshot(): CompanionSnapshot {
  return structuredClone(getInitializedState().companions);
}

export function subscribeCompanions(listener: (snapshot: CompanionSnapshot) => void): () => void {
  return addCompanionListener(listener);
}

export function ensureCompanion(petId: string): CompanionRecord {
  const companion = getInitializedState().companions.companions.find((item) => item.petId === petId);
  if (!companion) throw new Error(`Pet is not installed: ${petId}`);
  return structuredClone(companion);
}

export function setPrimaryCompanion(id: string): CompanionSnapshot {
  const state = getInitializedState();
  const companion = state.companions.companions.find((item) => item.id === id);
  if (!companion || !state.pets.installed.some((pet) => pet.id === companion.petId && !pet.broken)) {
    throw new Error(`Companion is not available: ${id}`);
  }
  if (id === state.companions.primaryCompanionId) return getCompanionSnapshot();
  commitState(normalizeState({ ...state, companions: { ...state.companions, primaryCompanionId: id } }, getInstalledAvailabilityChecked()));
  return getCompanionSnapshot();
}

export function updateCompanion(id: string, patch: CompanionPatch): CompanionSnapshot {
  const state = getInitializedState();
  const inheritedLook = bubbleLookFromPreferences(state.preferences);
  const companions = patchCompanion(state.companions, id, patch, inheritedLook);
  commitState(normalizeState({ ...state, companions }, getInstalledAvailabilityChecked()));
  return getCompanionSnapshot();
}

export function setPluginPresenter(pluginId: string, id: string | null): CompanionSnapshot {
  if (typeof pluginId !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(pluginId)) throw new Error("Invalid plugin id.");
  const state = getInitializedState();
  if (id !== null && !state.companions.companions.some((companion) => companion.id === id)) throw new Error("Unknown companion.");
  const presenters = { ...state.companions.pluginPresenters };
  if (id === null) delete presenters[pluginId];
  else presenters[pluginId] = id;
  commitState(normalizeState({ ...state, companions: { ...state.companions, pluginPresenters: presenters } }, getInstalledAvailabilityChecked()));
  return getCompanionSnapshot();
}

/** A display key records a monitor position. An explicit reset clears that companion's monitor history. */
export function setCompanionDesktopPosition(id: string, position: DefaultPetPosition, displayKey?: string): void {
  const state = getInitializedState();
  const companion = state.companions.companions.find((item) => item.id === id);
  if (!companion || !normalizePosition(position)) return;
  const next = displayKey === undefined
    ? resetDefaultPetPositionState(position)
    : recordDefaultPetPositionState(normalizeDefaultPetPositionState(companion), position, displayKey);
  const updated = { ...companion, position: next.position ?? null, perMonitorPositions: next.perMonitorPositions };
  const companions: CompanionSnapshot = {
    ...state.companions,
    companions: state.companions.companions.map((item) => item.id === id ? updated : item),
  };
  commitState(normalizeState({ ...state, companions }, getInstalledAvailabilityChecked()));
}
