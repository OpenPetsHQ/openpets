import type { PetAccessoryChoice, PetAccessoryChoices } from "@open-pets/pet-format/accessories";
import { normalizePetWardrobePreference, type PetWardrobePreference } from "@open-pets/pet-format/wardrobe";

import { mergePetAssistantPersonality } from "../assistant/pet-assistant-personality.js";
import { normalizePosition } from "../pets/default-pet-position-state.js";
import { assertSafePetId } from "../pets/pet-paths.js";
import { normalizePetPoolOrder } from "../pets/pet-pool.js";
import type { PersistedPetRating } from "../pets/pet-rating-contract.js";
import { normalizePinnedPetIds } from "../pets/pinned-pets.js";
import { resolveMarkedSeenWhatsNewVersion } from "../updates/whats-new.js";
import { markOnboardingCompleted, togglePetHorizontalFlipMap } from "./app-state-core.js";
import type { OpenPetsPreferencePatch, OpenPetsStateV1 } from "./app-state-types.js";
import { patchCompanion } from "./companion-state.js";
import { ensureCompanion, setPrimaryCompanion, updateCompanion } from "./companions-state.js";
import {
  normalizeFeedbackDisplayNamePreference,
  normalizePreferences,
  validateAvailableCommandPath,
} from "./state-normalization.js";
import { normalizeState } from "./state-persistence.js";
import {
  commitState,
  getAppStateSnapshot,
  getInitializedState,
  getInstalledAvailabilityChecked,
} from "./state-store.js";

export function updatePreferences(patch: OpenPetsPreferencePatch): OpenPetsStateV1 {
  const state = getInitializedState();
  for (const [key, requireSafeNodeCommand] of [
    ["claudeCommandPath", false],
    ["nodeCommandPath", true],
    ["opencodeCommandPath", false],
    ["openclawCommandPath", false],
  ] as const) {
    const value = patch[key];
    if (value !== undefined && !validateAvailableCommandPath(value, requireSafeNodeCommand)) {
      throw new Error(`Invalid or unavailable ${key}.`);
    }
  }
  let companions = state.companions;
  if (patch.defaultPetId !== undefined && patch.defaultPetId !== state.preferences.defaultPetId) {
    const target = companions.companions.find((item) => item.petId === patch.defaultPetId);
    if (!target || state.pets.installed.find((pet) => pet.id === target.petId)?.broken) throw new Error("Default pet is unavailable.");
    companions = { ...companions, primaryCompanionId: target.id };
  }
  if (patch.personality !== undefined || patch.openDefaultPetOnLaunch !== undefined) {
    companions = patchCompanion(companions, companions.primaryCompanionId, {
      ...(patch.personality === undefined ? {} : { personality: patch.personality }),
      ...(patch.openDefaultPetOnLaunch === undefined ? {} : { visible: patch.openDefaultPetOnLaunch }),
    });
  }
  if (patch.pinnedPets !== undefined) {
    const pins = normalizePinnedPetIds(patch.pinnedPets) ?? [];
    for (const item of companions.companions) {
      if (item.id !== companions.primaryCompanionId) companions = patchCompanion(companions, item.id, { visible: pins.includes(item.petId) });
    }
  }
  const preferences = normalizePreferences({
    ...state.preferences,
    ...patch,
    personality: patch.personality === undefined
      ? state.preferences.personality
      : mergePetAssistantPersonality(state.preferences.personality, patch.personality),
  });

  const nextState = normalizeState({
    ...state,
    preferences,
    companions,
  }, getInstalledAvailabilityChecked());

  commitState(nextState);
  return getAppStateSnapshot();
}

export function getLastSeenWhatsNewVersion(): string | undefined {
  return getInitializedState().preferences.lastSeenWhatsNewVersion;
}

/** Records the running app version as seen; never moves the recorded version backwards. */
export function markWhatsNewSeen(currentVersion: string): OpenPetsStateV1 {
  const state = getInitializedState();
  const lastSeenWhatsNewVersion = resolveMarkedSeenWhatsNewVersion(state.preferences.lastSeenWhatsNewVersion, currentVersion);
  if (lastSeenWhatsNewVersion === state.preferences.lastSeenWhatsNewVersion) {
    return getAppStateSnapshot();
  }

  const nextState = normalizeState({
    ...state,
    preferences: {
      ...state.preferences,
      lastSeenWhatsNewVersion,
    },
  }, getInstalledAvailabilityChecked());
  commitState(nextState);
  return getAppStateSnapshot();
}

export function isOnboardingCompleted(): boolean {
  return getInitializedState().preferences.onboardingCompleted;
}

export function completeOnboarding(): OpenPetsStateV1 {
  const state = getInitializedState();
  const nextState = normalizeState(markOnboardingCompleted(state), getInstalledAvailabilityChecked());
  commitState(nextState);
  return getAppStateSnapshot();
}

export function setDefaultPet(defaultPetId: string): OpenPetsStateV1 {
  const state = getInitializedState();
  const targetPet = state.pets.installed.find((pet) => pet.id === defaultPetId);

  if (!targetPet) {
    throw new Error(`Cannot set unknown pet as default: ${defaultPetId}`);
  }

  if (targetPet.broken) {
    throw new Error(`Cannot set broken pet as default: ${defaultPetId}`);
  }

  setPrimaryCompanion(ensureCompanion(defaultPetId).id);
  return getAppStateSnapshot();
}

export function isPetFlippedHorizontally(petId: string): boolean {
  return Boolean(getInitializedState().preferences.petHorizontalFlip?.[petId]);
}

export function getPetAccessoryChoices(petId: string): PetAccessoryChoices {
  return getInitializedState().preferences.petAccessoryPreferences?.[petId] ?? {};
}

export function setPetAccessoryChoice(petId: string, accessoryId: string, choice: PetAccessoryChoice): void {
  assertSafePetId(petId);
  updatePreferences({
    petAccessoryPreferences: {
      ...getInitializedState().preferences.petAccessoryPreferences,
      [petId]: { ...getPetAccessoryChoices(petId), [accessoryId]: choice },
    },
  });
}

export function getPetWardrobePreference(petId: string): PetWardrobePreference | undefined {
  return getInitializedState().preferences.petWardrobePreferences?.[petId];
}

export function getEnabledPetActivityIds(petId: string): readonly string[] {
  return getInitializedState().preferences.enabledPetActivityIds?.[petId] ?? [];
}

export function setEnabledPetActivityIds(petId: string, ids: readonly string[]): void {
  assertSafePetId(petId);
  updatePreferences({
    enabledPetActivityIds: {
      ...getInitializedState().preferences.enabledPetActivityIds,
      [petId]: ids,
    },
  });
}

export function getFavoritePetIds(): readonly string[] {
  return getInitializedState().preferences.favoritePetIds ?? [];
}

/** Toggle a pet in the user's persisted favorites list and return the updated list. */
export function setPetFavorite(petId: string, favorited: boolean): readonly string[] {
  assertSafePetId(petId);
  const current = getFavoritePetIds();
  const next = favorited
    ? (current.includes(petId) ? current : [petId, ...current].slice(0, 500))
    : current.filter((candidate) => candidate !== petId);
  updatePreferences({ favoritePetIds: next });
  return getFavoritePetIds();
}

export function getPetRatings(): Readonly<Record<string, PersistedPetRating>> {
  return getInitializedState().preferences.petRatings ?? {};
}

/** Save or clear a pet's 1-5 paw rating and optional vibe tags in local preferences. */
export function setPetRating(
  petId: string,
  rating: { readonly paws: number } | null,
): Readonly<Record<string, PersistedPetRating>> {
  assertSafePetId(petId);
  const next: Record<string, PersistedPetRating> = { ...getPetRatings() };
  if (rating === null) {
    delete next[petId];
  } else {
    if (!Number.isInteger(rating.paws) || rating.paws < 1 || rating.paws > 5) {
      throw new Error("Invalid paw rating: expected an integer between 1 and 5.");
    }
    next[petId] = {
      paws: rating.paws,
      updatedAt: Date.now(),
    };
  }
  updatePreferences({ petRatings: next });
  return getPetRatings();
}

/** Replace one pet's wardrobe preference; `undefined` restores the pet's own behavior. */
export function setPetWardrobePreference(petId: string, preference: PetWardrobePreference | undefined): PetWardrobePreference | undefined {
  const state = getInitializedState();
  const next: Record<string, PetWardrobePreference> = { ...(state.preferences.petWardrobePreferences ?? {}) };
  const normalized = normalizePetWardrobePreference(preference);
  if (normalized) next[petId] = normalized;
  else delete next[petId];
  commitState(normalizeState({
    ...state,
    preferences: normalizePreferences({
      ...state.preferences,
      petWardrobePreferences: next,
    }),
  }, getInstalledAvailabilityChecked()));
  return getPetWardrobePreference(petId);
}

export function togglePetHorizontalFlip(petId: string): boolean {
  const state = getInitializedState();
  const nextFlip = togglePetHorizontalFlipMap(state.preferences.petHorizontalFlip, petId);
  commitState(normalizeState({
    ...state,
    preferences: normalizePreferences({
      ...state.preferences,
      petHorizontalFlip: nextFlip,
    }),
  }, getInstalledAvailabilityChecked()));
  return Boolean(nextFlip?.[petId]);
}

/**
 * Replace the entire pet-pool order with a new list.
 * Duplicate / unsafe IDs are removed during normalisation.
 * Pass an empty array (or undefined) to clear the pool and revert to legacy behaviour.
 */
export function setPetPoolOrder(ids: readonly string[]): OpenPetsStateV1 {
  const state = getInitializedState();
  const nextState = normalizeState({
    ...state,
    preferences: {
      ...state.preferences,
      petPoolOrder: normalizePetPoolOrder(ids),
    },
  }, getInstalledAvailabilityChecked());
  commitState(nextState);
  return getAppStateSnapshot();
}

/**
 * Replace the pinned-pet list. Unsafe / duplicate IDs are dropped during normalisation,
 * which also prunes the remembered positions of pets that are no longer pinned.
 * Pass an empty array to unpin everything and return to the legacy single-pet behaviour.
 */
export function setPinnedPets(ids: readonly string[]): OpenPetsStateV1 {
  return updatePreferences({ pinnedPets: normalizePinnedPetIds(ids) ?? [] });
}

/**
 * Pin or unpin one pet against the CURRENT saved list, so a caller holding a stale
 * snapshot cannot resurrect a pin that was removed in the meantime (for example by the
 * user closing that pet's window). The list cap is applied by normalisation.
 */
export function setPetPinned(petId: string, pinned: boolean): OpenPetsStateV1 {
  const current = getInitializedState();
  const pinnedPets = current.preferences.pinnedPets ?? [];
  const nextPinnedPets = pinned
    ? [...pinnedPets, petId]
    : pinnedPets.filter((id) => id !== petId);
  return setPinnedPets(nextPinnedPets);
}

/**
 * Remember the window position of one pinned pet so it is restored on the next launch.
 * Positions for pets that are not pinned are ignored.
 */
export function recordPinnedPetPosition(petId: string, position: unknown): OpenPetsStateV1 {
  const normalizedPosition = normalizePosition(position);
  if (!normalizedPosition) return getAppStateSnapshot();

  const current = getInitializedState();
  if (!(current.preferences.pinnedPets ?? []).includes(petId)) return getAppStateSnapshot();

  updateCompanion(ensureCompanion(petId).id, { position: normalizedPosition });
  return getAppStateSnapshot();
}

export function getPetGravityEnabled(): boolean {
  return getInitializedState().preferences.petGravityEnabled;
}

export function getPetBounciness(): number {
  return getInitializedState().preferences.petBounciness;
}

/** Settings a thrown pet needs, read fresh at release so preference changes apply immediately. */
export function getPetThrowPhysics(): { readonly gravityEnabled: boolean; readonly bounciness: number; readonly floorFriction: number } {
  const { petGravityEnabled, petBounciness, petFloorFriction } = getInitializedState().preferences;
  return { gravityEnabled: petGravityEnabled, bounciness: petBounciness, floorFriction: petFloorFriction };
}

export function setPetGravityEnabled(value: boolean): OpenPetsStateV1 {
  return updatePreferences({ petGravityEnabled: value });
}
