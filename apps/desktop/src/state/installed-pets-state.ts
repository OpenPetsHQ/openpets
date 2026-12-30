import { rmSync } from "node:fs";
import { join } from "node:path";

import { app } from "electron";

import { builtInPet } from "../pets/built-in-pet.js";
import { warn } from "../shared/logger.js";
import type {
  CachedMotionCatalogMeta,
  InstalledPetState,
  OpenPetsStateV1,
  TeamPetOwnership,
} from "./app-state-types.js";
import {
  discoverInstalledPetsOnDisk,
  validateInstalledPetFiles,
} from "./installed-pets-disk.js";
import { applyCatalogMetaToPreferences } from "./motion-progress-core.js";
import { normalizeState } from "./state-persistence.js";
import {
  commitState,
  getAppStateSnapshot,
  getInitializedState,
  getInstalledAvailabilityChecked,
  getNeedsDiskPetRediscovery,
  setInstalledAvailabilityChecked,
  setNeedsDiskPetRediscovery,
} from "./state-store.js";
import { pendingPetRediscoveryMarkerName } from "./v5-domain.js";
import { getV5DomainRootPath } from "./state-store.js";

export function installPetState(
  pet: Omit<InstalledPetState, "builtIn" | "protected" | "installed">,
  options?: { readonly catalogMeta?: CachedMotionCatalogMeta | null },
): OpenPetsStateV1 {
  const state = getInitializedState();

  if (state.pets.installed.some((installedPet) => installedPet.id === pet.id)) {
    throw new Error(`Pet is already installed: ${pet.id}`);
  }

  const nextState = normalizeState({
    ...state,
    preferences: {
      ...state.preferences,
      installedPetCatalogMeta: applyCatalogMetaToPreferences(
        state.preferences.installedPetCatalogMeta,
        pet.id,
        options?.catalogMeta,
      ),
    },
    pets: {
      installed: [
        ...state.pets.installed,
        {
          ...pet,
          builtIn: false,
          protected: false,
          installed: true,
        },
      ],
    },
  }, getInstalledAvailabilityChecked());

  commitState(nextState);
  return getAppStateSnapshot();
}

export function upsertPetState(
  pet: Omit<InstalledPetState, "builtIn" | "protected" | "installed">,
  options?: { readonly catalogMeta?: CachedMotionCatalogMeta | null },
): OpenPetsStateV1 {
  const state = getInitializedState();
  const nextPet: InstalledPetState = {
    ...pet,
    builtIn: false,
    protected: false,
    installed: true,
  };
  const exists = state.pets.installed.some((installedPet) => installedPet.id === pet.id);
  const nextState = normalizeState({
    ...state,
    preferences: {
      ...state.preferences,
      installedPetCatalogMeta: applyCatalogMetaToPreferences(
        state.preferences.installedPetCatalogMeta,
        pet.id,
        options?.catalogMeta,
      ),
    },
    pets: {
      installed: exists
        ? state.pets.installed.map((installedPet) => installedPet.id === pet.id ? nextPet : installedPet)
        : [...state.pets.installed, nextPet],
    },
  }, getInstalledAvailabilityChecked());

  commitState(nextState);
  return getAppStateSnapshot();
}

export function installTeamPetState(
  pet: Omit<InstalledPetState, "builtIn" | "protected" | "installed"> & {
    readonly source: TeamPetOwnership;
  },
): OpenPetsStateV1 {
  const state = getInitializedState();
  const existing = state.pets.installed.find((installedPet) => installedPet.id === pet.id);
  if (pet.id === builtInPet.id || (existing && existing.source?.kind !== "team")) {
    throw new Error(`A personal pet already uses this id: ${pet.id}`);
  }
  return upsertPetState(pet);
}

export function removeTeamPetState(ownership: TeamPetOwnership): OpenPetsStateV1 {
  const state = getInitializedState();
  const existing = state.pets.installed.find(
    (pet) =>
      pet.source?.kind === "team"
      && pet.source.organizationId === ownership.organizationId
      && pet.source.itemId === ownership.itemId
      && pet.source.artifactVersionId === ownership.artifactVersionId,
  );
  if (!existing) return getAppStateSnapshot();
  return removePetState(existing.id, true);
}

export function removePetState(petId: string, allowTeam = false): OpenPetsStateV1 {
  const state = getInitializedState();
  const existing = state.pets.installed.find((pet) => pet.id === petId);

  if (!existing) {
    throw new Error(`Pet is not installed: ${petId}`);
  }
  if (!allowTeam && existing.source?.kind === "team") {
    throw new Error(
      "Team pets can only be removed by leaving the organization or by organization policy.",
    );
  }
  const hasOtherWorkingPet = state.pets.installed.some((pet) => pet.id !== petId && !pet.broken);
  if (!allowTeam && !hasOtherWorkingPet) {
    throw new Error("This is your only pet. Add another one first.");
  }

  const nextDefaultPetId = state.preferences.defaultPetId === petId ? builtInPet.id : state.preferences.defaultPetId;

  const nextState = normalizeState({
    ...state,
    preferences: {
      ...state.preferences,
      defaultPetId: nextDefaultPetId,
      enabledPetActivityIds: Object.fromEntries(
        Object.entries(state.preferences.enabledPetActivityIds ?? {}).filter(([id]) => id !== petId),
      ),
      installedPetCatalogMeta: Object.fromEntries(
        Object.entries(state.preferences.installedPetCatalogMeta ?? {}).filter(([id]) => id !== petId),
      ),
    },
    pets: {
      installed: state.pets.installed.filter((pet) => pet.id !== petId),
    },
  }, getInstalledAvailabilityChecked());

  commitState(nextState);
  return getAppStateSnapshot();
}

/** Put the built-in pet back on the list. Its files never left, so this needs no download. */
export function restoreBuiltInPetState(): OpenPetsStateV1 {
  const state = getInitializedState();
  commitState(normalizeState({
    ...state,
    pets: {
      installed: [builtInPet, ...state.pets.installed],
    },
  }, getInstalledAvailabilityChecked()));
  return getAppStateSnapshot();
}

export function markPetBroken(petId: string, brokenReason: string): OpenPetsStateV1 {
  const state = getInitializedState();

  if (petId === builtInPet.id) {
    return getAppStateSnapshot();
  }

  const nextState = normalizeState({
    ...state,
    preferences: {
      ...state.preferences,
      defaultPetId: state.preferences.defaultPetId === petId ? builtInPet.id : state.preferences.defaultPetId,
    },
    pets: {
      installed: state.pets.installed.map((pet) => pet.id === petId ? { ...pet, broken: true, brokenReason } : pet),
    },
  }, getInstalledAvailabilityChecked());

  commitState(nextState);
  return getAppStateSnapshot();
}

/**
 * During state recovery, scan userData/pets/ so users keep their installed pets
 * even when the state file was missing or corrupted.
 */
function mergeDiscoveredPetsOnDisk(
  state: OpenPetsStateV1,
  userDataPath: string,
): { readonly state: OpenPetsStateV1; readonly complete: boolean } {
  const discovery = discoverInstalledPetsOnDisk(userDataPath);
  if (discovery.pets.length === 0) return { state, complete: discovery.complete };

  const knownIds = new Set(state.pets.installed.map((pet) => pet.id));
  const missing = discovery.pets.filter((pet) => !knownIds.has(pet.id));
  if (missing.length === 0) return { state, complete: discovery.complete };

  warn("state", "rediscovered installed pets on disk during recovery", {
    petIds: missing.map((pet) => pet.id),
  });
  return {
    state: normalizeState({
      ...state,
      pets: {
        installed: [...state.pets.installed, ...missing],
      },
    }, false),
    complete: discovery.complete,
  };
}

/** Probe artwork only after interrupted installation transactions have recovered. */
export function refreshInstalledPetAvailability(): OpenPetsStateV1 {
  const initial = getInitializedState();
  const needsRediscovery = getNeedsDiskPetRediscovery();
  const discovery = needsRediscovery
    ? mergeDiscoveredPetsOnDisk(initial, app.getPath("userData"))
    : { state: initial, complete: true };
  const state = discovery.state;
  const installed = state.pets.installed.map((pet) => {
    if (pet.id === builtInPet.id) return pet;
    const brokenReason = validateInstalledPetFiles(pet.id, pet.source);
    return { ...pet, broken: brokenReason ? true : undefined, brokenReason };
  });
  const nextState = normalizeState({ ...state, pets: { installed } }, true);
  if (JSON.stringify(nextState) !== JSON.stringify(initial)) commitState(nextState);
  if (needsRediscovery && discovery.complete) {
    rmSync(join(getV5DomainRootPath(), pendingPetRediscoveryMarkerName), { force: true });
    setNeedsDiskPetRediscovery(false);
  }
  setInstalledAvailabilityChecked(true);
  return getAppStateSnapshot();
}
