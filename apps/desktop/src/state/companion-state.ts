import { normalizeDefaultPetPositionState, normalizePosition, type DefaultPetPosition, type DefaultPetPositionState } from "../pets/default-pet-position-state.js";
import { defaultBubbleLook, normalizeBubbleLook, validateBubbleLookPatch, type BubbleLook } from "./bubble-look-core.js";
import {
  defaultPetAssistantPersonality,
  mergePetAssistantPersonality,
  normalizePetAssistantPersonality,
  validatePetAssistantPersonalityPatch,
  type PetAssistantPersonality,
  type PetAssistantPersonalityPatch,
} from "../assistant/pet-assistant-personality.js";

export interface CompanionRecord {
  readonly id: string;
  readonly petId: string;
  readonly displayName: string;
  readonly visible: boolean;
  readonly roamingEnabled: boolean;
  /** Background world shown behind the pet in the Control Center; absent until the user picks one. */
  readonly previewScene?: string;
  readonly position: DefaultPetPosition | null;
  readonly perMonitorPositions?: DefaultPetPositionState["perMonitorPositions"];
  readonly personality: PetAssistantPersonality;
  /** This pet's own speech bubble look; absent means it uses the global default. */
  readonly bubbleLook?: BubbleLook;
}

export interface CompanionSnapshot {
  readonly primaryCompanionId: string;
  readonly companions: readonly CompanionRecord[];
  readonly pluginPresenters: Readonly<Record<string, string>>;
}

export type CompanionPatch = {
  readonly displayName?: string;
  readonly visible?: boolean;
  readonly roamingEnabled?: boolean;
  readonly previewScene?: string;
  readonly position?: DefaultPetPosition | null;
  readonly personality?: PetAssistantPersonalityPatch;
  /** Changes part of the pet's own look; `null` returns it to the global default. */
  readonly bubbleLook?: Partial<BubbleLook> | null;
};

/**
 * The Control Center owns which scenes exist, so a scene retired in an update
 * stays a valid saved value and simply falls back to that pet's default.
 */
function isPreviewSceneId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(value);
}

type Pet = { readonly id: string; readonly displayName: string; readonly broken?: boolean };
type Legacy = {
  readonly defaultPetId: string;
  readonly visible: boolean;
  readonly pinnedPets: readonly string[];
  readonly positions: Readonly<Record<string, DefaultPetPosition>>;
  readonly defaultPosition?: DefaultPetPositionState;
  readonly personality: PetAssistantPersonality;
};

/**
 * A companion has one name. The personality's `petName` (what the pet calls
 * itself in chat) always mirrors the companion's display name.
 */
function withCompanionName(personality: PetAssistantPersonality, displayName: string): PetAssistantPersonality {
  return normalizePetAssistantPersonality({ ...personality, petName: displayName });
}

/** On first import, a customised legacy pet name becomes the primary companion's name. */
function legacyPersonalName(legacy: Legacy): string | null {
  const name = legacy.personality.petName.trim();
  return name && name !== defaultPetAssistantPersonality.petName ? name : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function patchBubbleLook(
  current: BubbleLook | undefined,
  patch: CompanionPatch["bubbleLook"],
  inheritedLook: BubbleLook,
): BubbleLook | undefined {
  if (patch === undefined) return current;
  if (patch === null) return undefined;
  return { ...(current ?? inheritedLook), ...validateBubbleLookPatch(patch) };
}

/** Import legacy state once, or reconcile V5 identities with the installed inventory. */
export function normalizeCompanions(
  value: unknown,
  pets: readonly Pet[],
  legacy: Legacy,
  createId: () => string,
): CompanionSnapshot {
  if (value !== undefined && (!isRecord(value) || !Array.isArray(value.companions) || !isRecord(value.pluginPresenters) || typeof value.primaryCompanionId !== "string")) {
    throw new Error("Invalid persisted companion state.");
  }
  const saved = isRecord(value) ? value : null;
  const records = saved && Array.isArray(saved.companions) ? saved.companions : [];
  const savedPetIds = new Set<string>();
  const savedIds = new Set<string>();
  for (const entry of records) {
    if (!isRecord(entry) || typeof entry.id !== "string" || !entry.id || typeof entry.petId !== "string" || !entry.petId || savedIds.has(entry.id) || savedPetIds.has(entry.petId)) {
      throw new Error("Invalid or duplicate persisted companion identity.");
    }
    savedIds.add(entry.id);
    savedPetIds.add(entry.petId);
  }
  const companions: CompanionRecord[] = [];
  const usedIds = new Set<string>();
  for (const pet of pets) {
    if (companions.some((candidate) => candidate.petId === pet.id)) continue;
    const existing = records.find((entry) => isRecord(entry) && entry.petId === pet.id);
    const entry = isRecord(existing) ? existing : null;
    const id = typeof entry?.id === "string" && entry.id.length > 0 && !usedIds.has(entry.id) ? entry.id : createId();
    if (!id || usedIds.has(id)) throw new Error("Companion id generator returned a duplicate or empty id.");
    usedIds.add(id);
    const isLegacyPrimary = pet.id === legacy.defaultPetId;
    const positionState = normalizeDefaultPetPositionState(entry);
    const ownsLegacyMonitorHistory = saved ? saved.primaryCompanionId === id : isLegacyPrimary;
    const perMonitorPositions = positionState.perMonitorPositions
      ?? (ownsLegacyMonitorHistory ? legacy.defaultPosition?.perMonitorPositions : undefined);
    const importedName = !saved && isLegacyPrimary ? legacyPersonalName(legacy) : null;
    const displayName = typeof entry?.displayName === "string" && entry.displayName.trim()
      ? entry.displayName
      : importedName ?? pet.displayName;
    const personality = entry
      ? normalizePetAssistantPersonality(entry.personality)
      : !saved && isLegacyPrimary ? legacy.personality : defaultPetAssistantPersonality;
    const bubbleLook = normalizeBubbleLook(entry?.bubbleLook);
    companions.push({
      id,
      petId: pet.id,
      displayName,
      visible: typeof entry?.visible === "boolean" ? entry.visible : !saved && (isLegacyPrimary ? legacy.visible : legacy.pinnedPets.includes(pet.id)),
      roamingEnabled: typeof entry?.roamingEnabled === "boolean" ? entry.roamingEnabled : false,
      ...(isPreviewSceneId(entry?.previewScene) ? { previewScene: entry.previewScene } : {}),
      position: positionState.position ?? (!saved ? (isLegacyPrimary ? legacy.defaultPosition?.position : legacy.positions[pet.id]) : undefined) ?? null,
      ...(perMonitorPositions ? { perMonitorPositions } : {}),
      personality: withCompanionName(personality, displayName),
      ...(bubbleLook ? { bubbleLook } : {}),
    });
  }
  if (companions.length === 0) throw new Error("At least one installed pet is required.");
  const isBroken = (companion: CompanionRecord): boolean => Boolean(pets.find((pet) => pet.id === companion.petId)?.broken);
  const requestedPrimary = typeof saved?.primaryCompanionId === "string"
    ? companions.find((item) => item.id === saved.primaryCompanionId && !isBroken(item))
    : companions.find((item) => item.petId === legacy.defaultPetId && !isBroken(item));
  // When the primary pet is gone, a pet already on the desktop takes over before a hidden one.
  const primary = requestedPrimary
    ?? companions.find((item) => item.visible && !isBroken(item))
    ?? companions.find((item) => !isBroken(item));
  if (!primary) throw new Error("No usable companion is installed.");
  const pluginPresenters: Record<string, string> = {};
  if (saved && isRecord(saved.pluginPresenters)) {
    for (const [pluginId, companionId] of Object.entries(saved.pluginPresenters)) {
      if (typeof companionId === "string" && companions.some((item) => item.id === companionId)) {
        Object.defineProperty(pluginPresenters, pluginId, { value: companionId, enumerable: true, configurable: true, writable: true });
      }
    }
  }
  return { primaryCompanionId: primary.id, companions, pluginPresenters };
}

/**
 * Validates and applies a patch. `inheritedLook` is the bubble look a pet without
 * its own shows now, so its first partial change keeps the rest of that look.
 */
export function patchCompanion(
  snapshot: CompanionSnapshot,
  id: string,
  patch: CompanionPatch,
  inheritedLook: BubbleLook = defaultBubbleLook,
): CompanionSnapshot {
  const current = snapshot.companions.find((item) => item.id === id);
  if (!current) throw new Error(`Unknown companion: ${id}`);
  if (!isRecord(patch)) throw new Error("Invalid companion patch.");
  if (patch.displayName !== undefined && (typeof patch.displayName !== "string" || !patch.displayName.trim() || new TextEncoder().encode(patch.displayName.trim()).byteLength > 64)) throw new Error("Invalid companion display name.");
  if (patch.visible !== undefined && typeof patch.visible !== "boolean") throw new Error("Invalid companion visibility.");
  if (patch.roamingEnabled !== undefined && typeof patch.roamingEnabled !== "boolean") throw new Error("Invalid companion roaming preference.");
  if (patch.previewScene !== undefined && !isPreviewSceneId(patch.previewScene)) throw new Error("Invalid companion preview scene.");
  const position = patch.position === null ? null : patch.position === undefined ? current.position : normalizePosition(patch.position);
  if (position === undefined) throw new Error("Invalid companion position.");
  const personality = patch.personality === undefined
    ? current.personality
    : mergePetAssistantPersonality(current.personality, validatePetAssistantPersonalityPatch(patch.personality));
  const displayName = patch.displayName?.trim() ?? current.displayName;
  const { bubbleLook: currentBubbleLook, ...currentRecord } = current;
  const bubbleLook = patchBubbleLook(currentBubbleLook, patch.bubbleLook, inheritedLook);
  const next: CompanionRecord = {
    ...currentRecord,
    displayName,
    visible: patch.visible ?? current.visible,
    roamingEnabled: patch.roamingEnabled ?? current.roamingEnabled,
    ...(patch.previewScene === undefined ? {} : { previewScene: patch.previewScene }),
    position,
    personality: withCompanionName(personality, displayName),
    ...(bubbleLook ? { bubbleLook } : {}),
  };
  return { ...snapshot, companions: snapshot.companions.map((item) => item.id === id ? next : item) };
}
