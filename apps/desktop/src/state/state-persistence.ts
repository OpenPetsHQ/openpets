import { randomUUID } from "node:crypto";

import { app } from "electron";

import {
  defaultPetAssistantPersonality,
  normalizePetAssistantPersonality,
  petAssistantPersonalityLimits,
  validatePetAssistantPersonalityPatch,
} from "../assistant/pet-assistant-personality.js";
import { builtInPet, legacyBuiltInPetId } from "../pets/built-in-pet.js";
import { normalizeDefaultPetPositionState, normalizePosition } from "../pets/default-pet-position-state.js";
import { assertSafePetId } from "../pets/pet-paths.js";
import { warn } from "../shared/logger.js";
import { resolveStartupLastSeenWhatsNewVersion } from "../updates/whats-new.js";
import type { OpenPetsStateV1 } from "./app-state-types.js";
import { normalizeCompanions, type CompanionSnapshot } from "./companion-state.js";
import { normalizeInstalledPets, normalizeSource } from "./installed-pets-disk.js";
import {
  createDefaultState,
  isRecord,
  normalizeActivity,
  normalizePreferences,
} from "./state-normalization.js";

const uuidV4Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const pluginPresenterIdPattern = /^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/;

/** Refuse import when normalization would silently discard a source value. */
function assertPreserved(source: unknown, normalized: unknown, path: string): void {
  if (Array.isArray(source)) {
    if (!Array.isArray(normalized) || source.length !== normalized.length) throw new Error(`Invalid ${path}.`);
    source.forEach((value, index) => assertPreserved(value, normalized[index], `${path}[${index}]`));
    return;
  }
  if (isRecord(source)) {
    if (!isRecord(normalized)) throw new Error(`Invalid ${path}.`);
    for (const [key, value] of Object.entries(source)) {
      if (!Object.hasOwn(normalized, key)) throw new Error(`Unknown ${path}.${key}.`);
      assertPreserved(value, normalized[key], `${path}.${key}`);
    }
    return;
  }
  if (source !== normalized) throw new Error(`Invalid ${path}.`);
}

function validateInstalledRecords(value: unknown): readonly string[] {
  if (!isRecord(value) || !Array.isArray(value.installed) || Object.keys(value).some((key) => key !== "installed")) {
    throw new Error("Invalid installed pets.");
  }
  const ids = new Set<string>();
  for (const pet of value.installed) {
    if (!isRecord(pet) || typeof pet.id !== "string" || typeof pet.displayName !== "string" || !pet.displayName.trim()) {
      throw new Error("Invalid installed pet record.");
    }
    if (pet.id !== builtInPet.id && pet.id !== legacyBuiltInPetId) assertSafePetId(pet.id);
    if (ids.has(pet.id)) throw new Error("Duplicate installed pet.");
    ids.add(pet.id);
    const allowed = new Set(["id", "displayName", "description", "builtIn", "protected", "installed", "source", "broken", "brokenReason"]);
    if (Object.keys(pet).some((key) => !allowed.has(key))) throw new Error("Unknown installed pet field.");
    for (const key of ["builtIn", "protected", "installed", "broken"]) {
      if (pet[key] !== undefined && typeof pet[key] !== "boolean") throw new Error(`Invalid installed pet ${key}.`);
    }
    for (const key of ["description", "brokenReason"]) {
      if (pet[key] !== undefined && typeof pet[key] !== "string") throw new Error(`Invalid installed pet ${key}.`);
    }
    if (pet.source !== undefined) {
      const normalized = normalizeSource(pet.source);
      if (!normalized) throw new Error("Invalid installed pet source.");
      assertPreserved(pet.source, normalized, "pet.source");
    }
  }
  return [...ids];
}

function validateCommonState(value: unknown): { record: Record<string, unknown>; petIds: readonly string[] } {
  if (!isRecord(value) || !isRecord(value.preferences)) throw new Error("Invalid OpenPets state preferences.");
  // Pre-release v5 builds also wrote a one-time starter marker; normalization drops it.
  const allowed = new Set(["version", "preferences", "pets", "defaultPet", "activity", "companions", "starterPetInitialization"]);
  if (Object.keys(value).some((key) => !allowed.has(key))) throw new Error("Unknown OpenPets state field.");
  const petIds = validateInstalledRecords(value.pets);
  if (value.defaultPet !== undefined) assertPreserved(value.defaultPet, normalizeDefaultPetPositionState(value.defaultPet), "defaultPet");
  if (value.activity !== undefined) assertPreserved(value.activity, normalizeActivity(value.activity), "activity");
  return { record: value, petIds };
}

/** Validate a serialized V5 state structure before reading or writing disk state. */
export function validatePersistedState(value: unknown): void {
  const { record, petIds } = validateCommonState(value);
  if (record.version !== 5 || !(petIds.includes(builtInPet.id) || petIds.includes(legacyBuiltInPetId))) {
    throw new Error("Invalid V5 state version or inventory.");
  }
  const preferences = record.preferences as Record<string, unknown>;
  assertPreserved(preferences, normalizePreferences(preferences), "preferences");
  for (const key of ["defaultPetId", "openDefaultPetOnLaunch", "personality", "pinnedPets", "pinnedPetPositions"]) {
    if (Object.hasOwn(preferences, key)) throw new Error(`Unexpected V5 preference projection: ${key}.`);
  }
  if (isRecord(record.defaultPet) && Object.hasOwn(record.defaultPet, "position")) throw new Error("Unexpected V5 position projection.");
  const snapshot = record.companions;
  if (!isRecord(snapshot) || !Array.isArray(snapshot.companions) || !isRecord(snapshot.pluginPresenters)
    || typeof snapshot.primaryCompanionId !== "string"
    || Object.keys(snapshot).some((key) => !["primaryCompanionId", "companions", "pluginPresenters"].includes(key))) {
    throw new Error("Invalid V5 companion snapshot.");
  }
  const ids = new Set<string>();
  const companionPetIds = new Set<string>();
  for (const companion of snapshot.companions) {
    if (!isRecord(companion) || typeof companion.id !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(companion.id)
      || typeof companion.petId !== "string" || !petIds.includes(companion.petId)
      || ids.has(companion.id) || companionPetIds.has(companion.petId)
      || typeof companion.displayName !== "string" || !companion.displayName.trim()
      || Buffer.byteLength(companion.displayName, "utf8") > petAssistantPersonalityLimits.petNameBytes
      || typeof companion.visible !== "boolean" || typeof companion.roamingEnabled !== "boolean"
      || Object.keys(companion).some((key) => !["id", "petId", "displayName", "visible", "roamingEnabled", "position", "perMonitorPositions", "personality"].includes(key))) {
      throw new Error("Invalid V5 companion record.");
    }
    if (companion.position !== null) {
      if (!normalizePosition(companion.position)) throw new Error("Invalid companion position.");
      assertPreserved(companion.position, normalizePosition(companion.position), "companion.position");
    }
    if (companion.perMonitorPositions !== undefined) {
      assertPreserved(companion.perMonitorPositions, normalizeDefaultPetPositionState(companion).perMonitorPositions, "companion.perMonitorPositions");
    }
    const personality = validatePetAssistantPersonalityPatch(companion.personality);
    if (Object.keys(personality).length !== 5) throw new Error("Incomplete companion personality.");
    assertPreserved(companion.personality, normalizePetAssistantPersonality(companion.personality), "companion.personality");
    ids.add(companion.id);
    companionPetIds.add(companion.petId);
  }
  if (!ids.has(snapshot.primaryCompanionId) || companionPetIds.size !== petIds.length) throw new Error("Incomplete V5 companion identity.");
  for (const [pluginId, id] of Object.entries(snapshot.pluginPresenters)) {
    if (!/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(pluginId) || typeof id !== "string" || !ids.has(id)) {
      throw new Error("Invalid V5 plugin presenter.");
    }
  }
}

function withoutKey(record: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([entry]) => entry !== key));
}

/**
 * v4 and earlier bundled a Classic Hoodie Cat under the id "builtin". It is now
 * the bundled Motion Hoodie Cat, so every reference to the old id moves to the
 * Motion built-in. The companion keeps its id, name, personality and position.
 */
function migrateLegacyBuiltInPet(record: Record<string, unknown>): Record<string, unknown> {
  const renameId = (id: unknown): unknown => id === legacyBuiltInPetId ? builtInPet.id : id;
  const renameKeys = (value: unknown): unknown => isRecord(value)
    ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [renameId(key) as string, entry]))
    : value;
  const migrated: Record<string, unknown> = { ...record };
  delete migrated.starterPetInitialization;

  if (isRecord(record.pets) && Array.isArray(record.pets.installed)) {
    const installed = record.pets.installed.filter((pet) => !(isRecord(pet) && pet.id === legacyBuiltInPetId));
    migrated.pets = { ...record.pets, installed };
  }

  if (isRecord(record.preferences)) {
    const preferences = record.preferences;
    migrated.preferences = {
      ...preferences,
      ...(preferences.defaultPetId === undefined ? {} : { defaultPetId: renameId(preferences.defaultPetId) }),
      ...(Array.isArray(preferences.pinnedPets) ? { pinnedPets: preferences.pinnedPets.map(renameId) } : {}),
      ...(Array.isArray(preferences.petPoolOrder) ? { petPoolOrder: preferences.petPoolOrder.map(renameId) } : {}),
      ...(preferences.pinnedPetPositions === undefined ? {} : { pinnedPetPositions: renameKeys(preferences.pinnedPetPositions) }),
      ...(preferences.petHorizontalFlip === undefined ? {} : { petHorizontalFlip: renameKeys(preferences.petHorizontalFlip) }),
      // Classic outfit choices do not exist on the Motion built-in.
      ...(isRecord(preferences.petWardrobePreferences) ? { petWardrobePreferences: withoutKey(preferences.petWardrobePreferences, legacyBuiltInPetId) } : {}),
    };
  }

  if (isRecord(record.activity)) {
    migrated.activity = { ...record.activity, perPetActivityCounts: renameKeys(record.activity.perPetActivityCounts) };
  }

  if (isRecord(record.companions) && Array.isArray(record.companions.companions)) {
    const hasLegacyCompanion = record.companions.companions.some((companion) => isRecord(companion) && companion.petId === legacyBuiltInPetId);
    const companions = record.companions.companions
      .filter((companion) => !(hasLegacyCompanion && isRecord(companion) && companion.petId === builtInPet.id))
      .map((companion) => isRecord(companion) ? { ...companion, petId: renameId(companion.petId) } : companion);
    migrated.companions = { ...record.companions, companions };
  }
  return migrated;
}

/**
 * Strip only damaged or duplicate entries from a persisted V5 companion snapshot
 * so healthy companions keep their UUIDs, names, personalities, and chat archives.
 */
function sanitizeCompanionsSnapshot(raw: Record<string, unknown>): Record<string, unknown> {
  const rawList = Array.isArray(raw.companions) ? raw.companions : [];
  const seenIds = new Set<string>();
  const seenPetIds = new Set<string>();
  const companions: Record<string, unknown>[] = [];
  for (const entry of rawList) {
    if (!isRecord(entry)) continue;
    if (typeof entry.id !== "string" || !uuidV4Pattern.test(entry.id) || seenIds.has(entry.id)) continue;
    if (typeof entry.petId !== "string" || !entry.petId || seenPetIds.has(entry.petId)) continue;
    seenIds.add(entry.id);
    seenPetIds.add(entry.petId);
    const cleaned: Record<string, unknown> = { ...entry };
    if (typeof cleaned.displayName === "string") {
      const trimmed = cleaned.displayName.trim();
      cleaned.displayName = trimmed && Buffer.byteLength(trimmed, "utf8") <= petAssistantPersonalityLimits.petNameBytes
        ? trimmed
        : undefined;
    }
    companions.push(cleaned);
  }
  const primaryCompanionId = typeof raw.primaryCompanionId === "string" && seenIds.has(raw.primaryCompanionId)
    ? raw.primaryCompanionId
    : "";
  const pluginPresenters: Record<string, string> = {};
  if (isRecord(raw.pluginPresenters)) {
    for (const [pluginId, companionId] of Object.entries(raw.pluginPresenters)) {
      if (pluginPresenterIdPattern.test(pluginId) && typeof companionId === "string" && seenIds.has(companionId)) {
        pluginPresenters[pluginId] = companionId;
      }
    }
  }
  return { primaryCompanionId, companions, pluginPresenters };
}

/** Normalize raw state input and surface whether any invalid installed-pet entries were dropped. */
export function normalizeStateWithMeta(
  value: unknown,
  respectBroken: boolean,
  recoveryUserDataPath?: string,
): { readonly state: OpenPetsStateV1; readonly droppedInvalidPets: boolean } {
  const record = migrateLegacyBuiltInPet(isRecord(value) ? value : {});
  if (record.version !== undefined && record.version !== 1 && record.version !== 5) {
    warn("state", "encountered unexpected state version; salvaging compatible fields", { version: record.version });
  }
  const defaultPetRecord = isRecord(record.defaultPet) ? record.defaultPet : {};
  const preferencesRecord = isRecord(record.preferences) ? record.preferences : {};
  const defaultState = createDefaultState();
  const defaultPet = normalizeDefaultPetPositionState(defaultPetRecord);
  const { pets: installedPets, droppedInvalid: droppedInvalidPets } = normalizeInstalledPets(record, recoveryUserDataPath);
  const defaultPetId = typeof preferencesRecord.defaultPetId === "string"
    && installedPets.some((pet) => pet.id === preferencesRecord.defaultPetId)
    ? preferencesRecord.defaultPetId
    : builtInPet.id;

  const preferences = normalizePreferences({
    ...defaultState.preferences,
    ...preferencesRecord,
    defaultPetId,
  });
  const companionPets = respectBroken ? installedPets : installedPets.map((pet) => ({ ...pet, broken: false }));
  const legacyCompanionContext = {
    defaultPetId,
    visible: preferences.openDefaultPetOnLaunch,
    pinnedPets: preferences.pinnedPets ?? [],
    positions: preferences.pinnedPetPositions ?? {},
    defaultPosition: defaultPet,
    personality: preferences.personality,
  };
  let companions: CompanionSnapshot;
  if (record.version === 5 && isRecord(record.companions)) {
    const sanitized = sanitizeCompanionsSnapshot(record.companions);
    try {
      companions = normalizeCompanions(sanitized, companionPets, legacyCompanionContext, randomUUID);
    } catch (error) {
      warn("state", "sanitized companion state could not be normalized; rebuilding companion records from installed pets", {
        reason: error instanceof Error ? error.message : String(error),
      });
      companions = normalizeCompanions(undefined, companionPets, legacyCompanionContext, randomUUID);
    }
  } else {
    companions = normalizeCompanions(undefined, companionPets, legacyCompanionContext, randomUUID);
  }
  const primary = companions.companions.find((item) => item.id === companions.primaryCompanionId)!;
  const pinned = companions.companions.filter((item) => item.id !== primary.id && item.visible);
  return {
    droppedInvalidPets,
    state: {
      version: 5,
      companions,
      preferences: {
        ...preferences,
        defaultPetId: primary.petId,
        openDefaultPetOnLaunch: primary.visible,
        personality: primary.personality,
        pinnedPets: pinned.map((item) => item.petId),
        pinnedPetPositions: Object.fromEntries(pinned.filter((item) => item.position !== null).map((item) => [item.petId, item.position!])),
      },
      pets: {
        installed: installedPets,
      },
      activity: normalizeActivity(record.activity),
    },
  };
}

/** Normalize raw state input into a canonical V5 state snapshot. */
export function normalizeState(
  value: unknown,
  respectBroken: boolean,
  recoveryUserDataPath?: string,
): OpenPetsStateV1 {
  return normalizeStateWithMeta(value, respectBroken, recoveryUserDataPath).state;
}

export function withStartupWhatsNewSeenVersion(state: OpenPetsStateV1, isFreshInstall: boolean): OpenPetsStateV1 {
  const lastSeenWhatsNewVersion = resolveStartupLastSeenWhatsNewVersion({
    storedVersion: state.preferences.lastSeenWhatsNewVersion,
    isFreshInstall,
    currentVersion: app.getVersion(),
  });
  if (lastSeenWhatsNewVersion === state.preferences.lastSeenWhatsNewVersion) return state;

  return {
    ...state,
    preferences: {
      ...state.preferences,
      lastSeenWhatsNewVersion,
    },
  };
}

function stripUndefinedKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : stripUndefinedKeys(item)));
  }
  if (value !== null && typeof value === "object") {
    const cleaned: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (entry !== undefined) {
        cleaned[key] = stripUndefinedKeys(entry);
      }
    }
    return cleaned;
  }
  return value;
}

/** Serialize an in-memory V5 state snapshot by stripping derived companion projections. */
export function serializeState(state: OpenPetsStateV1): unknown {
  const {
    defaultPetId: _defaultPetId,
    openDefaultPetOnLaunch: _openDefaultPetOnLaunch,
    personality: _personality,
    pinnedPets: _pinnedPets,
    pinnedPetPositions: _pinnedPetPositions,
    ...preferences
  } = state.preferences;
  return stripUndefinedKeys({
    ...state,
    preferences,
  });
}
