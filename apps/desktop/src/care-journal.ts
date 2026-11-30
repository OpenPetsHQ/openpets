import type { OpenPetsCareTrait } from "@open-pets/plugin-sdk";

export const virtualPetPluginId = "openpets.virtual-pet";

const heartIds = [
  "heart:1", "heart:2", "heart:3", "heart:4", "heart:5",
  "heart:6", "heart:7", "heart:8", "heart:9", "heart:10",
] as const;
const memoryIds = [
  "first:feed", "first:pet", "first:play", "first:nap", "favorite",
  "treat-time", "sweet-spot", "first-gift", "reunion:hours", "reunion:day", "reunion:week",
  ...heartIds,
] as const;

export type CareMemoryId = "met" | typeof memoryIds[number];
export type CareJournalMemory = { readonly id: CareMemoryId; readonly at: number };

export type CareJournalSnapshot = {
  readonly enabled: boolean;
  readonly bond: {
    readonly hearts: number;
    readonly daysTogether: number;
    readonly trait: OpenPetsCareTrait | null;
    readonly favoriteTreat: "cookie" | "berry" | null;
    readonly favoriteTime: "morning" | "afternoon" | "evening" | "night" | null;
    readonly sweetSpot: { readonly x: number; readonly y: number } | null;
    readonly wearsBandana: boolean;
    readonly memories: readonly CareJournalMemory[];
  } | null;
};

function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function timestamp(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0 || value > 8_640_000_000_000_000) return null;
  return value;
}

function normalizedCoordinate(value: unknown): value is number {
  return typeof value === "number" && value >= 0 && value <= 1;
}

function localDay(at: number): number {
  const date = new Date(at);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

function savedTrait(value: unknown): OpenPetsCareTrait | null {
  switch (value) {
    case "playful": case "laid-back": case "cuddly": case "independent": case "foodie":
      return value;
    default:
      return null;
  }
}

/** A read-only projection of the first-party plugin's bond. Only known journal values cross IPC. */
export function readCareJournal(
  saved: unknown,
  enabled: boolean,
  currentTrait: OpenPetsCareTrait | undefined,
  now = Date.now(),
): CareJournalSnapshot {
  const raw = record(saved);
  const hearts = raw?.hearts;
  if (!raw || typeof hearts !== "number" || !Number.isInteger(hearts) || hearts < 1 || hearts > 10) {
    return { enabled, bond: null };
  }

  const memories: CareJournalMemory[] = [];
  const firstMetAt = timestamp(raw.firstMetAt);
  if (firstMetAt !== null) memories.push({ id: "met", at: firstMetAt });
  const savedMemories = record(raw.memories);
  for (const id of memoryIds) {
    const at = timestamp(savedMemories?.[id]);
    if (at !== null) memories.push({ id, at });
  }
  memories.sort((left, right) => right.at - left.at);
  const end = Math.max(now, timestamp(raw.lastInteractionAt) ?? 0);
  const daysTogether = firstMetAt === null ? 1 : Math.max(1, Math.round((localDay(end) - localDay(firstMetAt)) / 86_400_000) + 1);
  const sweetSpot = record(raw.sweetSpot);
  const favoriteTreat = raw.favoriteTreat;
  const favoriteTime = raw.favoriteTime;
  return {
    enabled,
    bond: {
      hearts,
      daysTogether,
      trait: currentTrait ?? savedTrait(raw.fallbackTrait),
      favoriteTreat: favoriteTreat === "cookie" || favoriteTreat === "berry" ? favoriteTreat : null,
      favoriteTime: favoriteTime === "morning" || favoriteTime === "afternoon"
        || favoriteTime === "evening" || favoriteTime === "night" ? favoriteTime : null,
      sweetSpot: sweetSpot && normalizedCoordinate(sweetSpot.x) && normalizedCoordinate(sweetSpot.y)
        ? { x: sweetSpot.x, y: sweetSpot.y }
        : null,
      wearsBandana: enabled && hearts === 10 && raw.bandanaHidden !== true,
      memories,
    },
  };
}
