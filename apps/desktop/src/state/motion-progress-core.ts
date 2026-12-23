import type {
  CatalogMotionOutfitMeta,
  CatalogPetRarity,
  CatalogUnlockRule,
} from "@open-pets/pet-format/catalog-validation";
import {
  emptyMotionLocalProgress,
  parseMotionUnlockTargetKey,
  type MotionLocalProgress,
  type MotionUnlockReason,
  type MotionUnlockedRecord,
} from "@open-pets/pet-format/motion-unlocks";
import {
  automaticOutfitChoice,
  defaultOutfitId,
  isSafeOutfitId,
  maxPetOutfits,
} from "@open-pets/pet-format/wardrobe";

import type {
  CachedMotionCatalogMeta,
  PersistedMotionProgress,
  PersistedMotionUnlockedRecord,
} from "./app-state-types.js";

const validPersistedRarities: ReadonlySet<string> = new Set<CatalogPetRarity>([
  "common",
  "rare",
  "epic",
  "legendary",
]);

const isoTimestampWithTimezone = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const maxPersistedUnlockRecords = 10_000;

const localOnlyUnlockReasons: ReadonlySet<string> = new Set<MotionUnlockReason>(["fetch_count"]);
const studioOnlyUnlockReasons: ReadonlySet<string> = new Set<MotionUnlockReason>([
  "pet_choice_vote",
  "challenge_won",
  "limited_claim",
  "credit_unlock",
]);

function normalizeCachedRarity(value: unknown): CatalogPetRarity | undefined {
  return typeof value === "string" && validPersistedRarities.has(value) ? (value as CatalogPetRarity) : undefined;
}

function normalizeCachedEdition(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 40 || /[\u0000-\u001f\u007f]/.test(trimmed)) return undefined;
  return trimmed;
}

function normalizeCachedUnlockRule(value: unknown): CatalogUnlockRule | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const rec = value as Record<string, unknown>;
  if (rec.kind === "fetch_count") {
    if (typeof rec.target === "number" && Number.isInteger(rec.target) && rec.target >= 1 && rec.target <= 1000) {
      return { kind: "fetch_count", target: rec.target };
    }
    return undefined;
  }
  if (rec.kind === "pet_choice_vote") {
    if (rec.roundId === undefined) return { kind: "pet_choice_vote" };
    if (typeof rec.roundId === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(rec.roundId)) {
      return { kind: "pet_choice_vote", roundId: rec.roundId };
    }
    return undefined;
  }
  if (rec.kind === "challenge_won") {
    if (rec.challengeSlug === undefined) return { kind: "challenge_won" };
    if (typeof rec.challengeSlug === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(rec.challengeSlug)) {
      return { kind: "challenge_won", challengeSlug: rec.challengeSlug };
    }
    return undefined;
  }
  if (rec.kind === "limited_claim") {
    if (
      typeof rec.endsAt !== "string"
      || !isoTimestampWithTimezone.test(rec.endsAt)
      || Number.isNaN(Date.parse(rec.endsAt))
    ) {
      return undefined;
    }
    if (rec.startsAt !== undefined) {
      if (
        typeof rec.startsAt !== "string"
        || !isoTimestampWithTimezone.test(rec.startsAt)
        || Number.isNaN(Date.parse(rec.startsAt))
        || Date.parse(rec.startsAt) > Date.parse(rec.endsAt)
      ) {
        return undefined;
      }
      return { kind: "limited_claim", startsAt: rec.startsAt, endsAt: rec.endsAt };
    }
    return { kind: "limited_claim", endsAt: rec.endsAt };
  }
  if (rec.kind === "credit_unlock") {
    const extraKeys = Object.keys(rec).filter((key) => key !== "kind" && key !== "credits");
    if (extraKeys.length > 0) return undefined;
    if (typeof rec.credits === "number" && Number.isInteger(rec.credits) && rec.credits >= 1 && rec.credits <= 10000) {
      return { kind: "credit_unlock", credits: rec.credits };
    }
    return undefined;
  }
  return undefined;
}

function normalizeUnlockRecordMap(
  rawRecords: unknown,
  allowedReasons: ReadonlySet<string>,
): Record<string, MotionUnlockedRecord> {
  const normalized: Record<string, MotionUnlockedRecord> = {};
  if (!rawRecords || typeof rawRecords !== "object" || Array.isArray(rawRecords)) {
    return normalized;
  }
  let count = 0;
  for (const [key, item] of Object.entries(rawRecords as Record<string, unknown>)) {
    if (count >= maxPersistedUnlockRecords) break;
    if (!parseMotionUnlockTargetKey(key)) continue;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const entry = item as Record<string, unknown>;
    const unlockedAt = typeof entry.unlockedAt === "string" && !Number.isNaN(Date.parse(entry.unlockedAt))
      ? entry.unlockedAt
      : undefined;
    const reason = typeof entry.reason === "string" && allowedReasons.has(entry.reason)
      ? (entry.reason as MotionUnlockReason)
      : undefined;
    if (!unlockedAt || !reason) continue;
    normalized[key] = { targetKey: key, unlockedAt, reason };
    count += 1;
  }
  return normalized;
}

/** Normalize persisted Motion progress and isolate Studio account records from local counts. */
export function normalizeMotionProgress(value: unknown): PersistedMotionProgress | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const rec = value as Record<string, unknown>;
  const fetchRounds = typeof rec.fetchRounds === "number" && Number.isInteger(rec.fetchRounds) && rec.fetchRounds >= 0
    ? Math.min(1_000_000, rec.fetchRounds)
    : 0;
  const normalizedLocal = normalizeUnlockRecordMap(rec.unlockedRecords, localOnlyUnlockReasons);
  const normalizedByAccount: Record<string, Record<string, MotionUnlockedRecord>> = {};

  // Migrate any earlier flat account-scoped records cleanly into accountUnlockedRecords.
  if (rec.unlockedRecords && typeof rec.unlockedRecords === "object" && !Array.isArray(rec.unlockedRecords)) {
    for (const [key, item] of Object.entries(rec.unlockedRecords as Record<string, unknown>)) {
      if (!parseMotionUnlockTargetKey(key) || !item || typeof item !== "object" || Array.isArray(item)) continue;
      const entry = item as Record<string, unknown>;
      const reason = typeof entry.reason === "string" && studioOnlyUnlockReasons.has(entry.reason)
        ? (entry.reason as MotionUnlockReason)
        : undefined;
      const unlockedAt = typeof entry.unlockedAt === "string" && !Number.isNaN(Date.parse(entry.unlockedAt))
        ? entry.unlockedAt
        : undefined;
      const accountId = typeof entry.accountId === "string" && entry.accountId.trim().length > 0 && entry.accountId.length <= 128
        ? entry.accountId.trim()
        : undefined;
      if (!reason || !unlockedAt || !accountId) continue;
      const bucket = normalizedByAccount[accountId] ?? {};
      bucket[key] = { targetKey: key, unlockedAt, reason };
      normalizedByAccount[accountId] = bucket;
    }
  }

  if (rec.accountUnlockedRecords && typeof rec.accountUnlockedRecords === "object" && !Array.isArray(rec.accountUnlockedRecords)) {
    let accountsCount = 0;
    for (const [rawAccountId, rawMap] of Object.entries(rec.accountUnlockedRecords as Record<string, unknown>)) {
      if (accountsCount >= 32) break;
      const accountId = rawAccountId.trim();
      if (!accountId || accountId.length > 128) continue;
      const parsedMap = normalizeUnlockRecordMap(rawMap, studioOnlyUnlockReasons);
      if (Object.keys(parsedMap).length === 0) continue;
      normalizedByAccount[accountId] = {
        ...(normalizedByAccount[accountId] ?? {}),
        ...parsedMap,
      };
      accountsCount += 1;
    }
  }

  const hasLocal = Object.keys(normalizedLocal).length > 0;
  const hasAccounts = Object.keys(normalizedByAccount).length > 0;
  if (fetchRounds === 0 && !hasLocal && !hasAccounts) return undefined;
  return {
    fetchRounds,
    ...(hasLocal ? { unlockedRecords: normalizedLocal } : {}),
    ...(hasAccounts ? { accountUnlockedRecords: normalizedByAccount } : {}),
  };
}

/** Normalize cached catalog rarity, edition, and outfit unlock rules for installed Motion pets. */
export function normalizeInstalledPetCatalogMeta(
  value: unknown,
): Readonly<Record<string, CachedMotionCatalogMeta>> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const result: Record<string, CachedMotionCatalogMeta> = {};
  let count = 0;
  for (const [petId, rawMeta] of Object.entries(value as Record<string, unknown>)) {
    if (count >= 500) break;
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(petId)) continue;
    if (!rawMeta || typeof rawMeta !== "object" || Array.isArray(rawMeta)) continue;
    const rec = rawMeta as Record<string, unknown>;
    const rarity = normalizeCachedRarity(rec.rarity);
    const edition = normalizeCachedEdition(rec.edition);
    let outfits: CatalogMotionOutfitMeta[] | undefined;
    if (Array.isArray(rec.outfits)) {
      const seen = new Set<string>();
      const parsed: CatalogMotionOutfitMeta[] = [];
      let namedCount = 0;
      for (const rawOutfit of rec.outfits) {
        if (!rawOutfit || typeof rawOutfit !== "object" || Array.isArray(rawOutfit)) continue;
        const o = rawOutfit as Record<string, unknown>;
        if (!isSafeOutfitId(o.id) || o.id === automaticOutfitChoice || seen.has(o.id)) continue;
        if (o.id !== defaultOutfitId) {
          namedCount += 1;
          if (namedCount > maxPetOutfits) continue;
        }
        seen.add(o.id);
        const outfitRarity = normalizeCachedRarity(o.rarity);
        const outfitEdition = normalizeCachedEdition(o.edition);
        const outfitUnlock = o.id === defaultOutfitId ? undefined : normalizeCachedUnlockRule(o.unlock);
        parsed.push({
          id: o.id,
          ...(outfitRarity ? { rarity: outfitRarity } : {}),
          ...(outfitEdition ? { edition: outfitEdition } : {}),
          ...(outfitUnlock ? { unlock: outfitUnlock } : {}),
        });
      }
      if (parsed.length > 0) outfits = parsed;
    }
    if (rarity !== undefined || edition !== undefined || outfits !== undefined) {
      result[petId] = {
        ...(rarity ? { rarity } : {}),
        ...(edition ? { edition } : {}),
        ...(outfits ? { outfits } : {}),
      };
      count += 1;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/** Return true if a catalog metadata object carries rarity, edition, or outfit entries. */
export function hasMotionCatalogMetaContent(meta: CachedMotionCatalogMeta | null | undefined): boolean {
  return Boolean(
    meta
    && (meta.rarity !== undefined
      || meta.edition !== undefined
      || (meta.outfits && meta.outfits.length > 0)),
  );
}

/** Return an updated per-pet cached catalog metadata map when `catalogMeta` is supplied. */
export function applyCatalogMetaToPreferences(
  current: Readonly<Record<string, CachedMotionCatalogMeta>> | undefined,
  petId: string,
  catalogMeta: CachedMotionCatalogMeta | null | undefined,
): Readonly<Record<string, CachedMotionCatalogMeta>> | undefined {
  if (catalogMeta === undefined) return current;
  const next = { ...(current ?? {}) };
  if (hasMotionCatalogMetaContent(catalogMeta) && catalogMeta) {
    next[petId] = catalogMeta;
  } else {
    delete next[petId];
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/** Filter persisted Motion unlock progress to fetch counts plus records visible to the active Studio account. */
export function filterMotionLocalProgress(
  persisted: PersistedMotionProgress,
  activeAccountId?: string | null,
): MotionLocalProgress {
  const filtered: Record<string, MotionUnlockedRecord> = {};
  for (const [key, record] of Object.entries(persisted.unlockedRecords ?? {})) {
    if (record.reason === "fetch_count") {
      filtered[key] = {
        targetKey: record.targetKey,
        unlockedAt: record.unlockedAt,
        reason: record.reason,
      };
    }
  }
  if (activeAccountId) {
    for (const [key, record] of Object.entries(persisted.accountUnlockedRecords?.[activeAccountId] ?? {})) {
      filtered[key] = {
        targetKey: record.targetKey,
        unlockedAt: record.unlockedAt,
        reason: record.reason,
      };
    }
  }
  return {
    fetchRounds: persisted.fetchRounds,
    unlockedRecords: Object.keys(filtered).length > 0 ? filtered : emptyMotionLocalProgress.unlockedRecords,
  };
}

/** Merge newly unlocked records into persisted Motion progress without overwriting earliest timestamps. */
export function computeNextUnlockedMotionRecords(
  current: PersistedMotionProgress,
  records: readonly PersistedMotionUnlockedRecord[],
): PersistedMotionProgress | null {
  if (records.length === 0) return null;
  const nextLocal: Record<string, MotionUnlockedRecord> = {
    ...(current.unlockedRecords ?? {}),
  };
  const nextByAccount: Record<string, Record<string, MotionUnlockedRecord>> = {};
  for (const [accountId, map] of Object.entries(current.accountUnlockedRecords ?? {})) {
    nextByAccount[accountId] = { ...map };
  }
  let changed = false;
  for (const record of records) {
    const cleanRecord: MotionUnlockedRecord = {
      targetKey: record.targetKey,
      unlockedAt: record.unlockedAt,
      reason: record.reason,
    };
    if (record.reason === "fetch_count") {
      if (!nextLocal[record.targetKey]) {
        nextLocal[record.targetKey] = cleanRecord;
        changed = true;
      }
      continue;
    }
    if (!record.accountId) {
      continue;
    }
    const accountBucket = nextByAccount[record.accountId] ?? {};
    if (!accountBucket[record.targetKey]) {
      accountBucket[record.targetKey] = cleanRecord;
      nextByAccount[record.accountId] = accountBucket;
      changed = true;
    }
  }
  if (!changed) return null;
  return {
    fetchRounds: current.fetchRounds,
    ...(Object.keys(nextLocal).length > 0 ? { unlockedRecords: nextLocal } : {}),
    ...(Object.keys(nextByAccount).length > 0 ? { accountUnlockedRecords: nextByAccount } : {}),
  };
}
