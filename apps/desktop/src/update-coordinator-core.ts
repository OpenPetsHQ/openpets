/**
 * Pure policy, backoff, scheduling, and snapshot state for OpenPets v5 unified auto-updates.
 * Contains no Electron, filesystem, or network dependencies.
 */

import { type AppUpdateChannel, normalizeAppUpdateChannel } from "./app-state-core.js";

export type UpdateLane = "app" | "plugins" | "pets";

export type AppUpdateCapabilityMode =
  | "in-place"
  | "manual-fallback"
  | "store-managed"
  | "dev-disabled";

export type AppLaneState =
  | "idle"
  | "checking"
  | "current"
  | "available"
  | "downloading"
  | "downloaded"
  | "installing"
  | "error";

export type PluginLaneState =
  | "idle"
  | "checking"
  | "current"
  | "updated"
  | "pending-approval"
  | "error";

export type PetLaneState =
  | "idle"
  | "checking"
  | "current"
  | "updated"
  | "available"
  | "error";

export interface AppUpdateLaneSnapshot {
  readonly state: AppLaneState;
  readonly capability: AppUpdateCapabilityMode;
  readonly currentVersion: string;
  readonly latestVersion?: string;
  readonly releaseUrl?: string;
  readonly downloadPercent?: number;
  readonly checkedAt?: number;
  readonly error?: string;
}

export interface PluginUpdateLaneSnapshot {
  readonly state: PluginLaneState;
  readonly updatedCount: number;
  readonly updatedIds: readonly string[];
  readonly pendingApprovalIds: readonly string[];
  readonly availableIds: readonly string[];
  readonly deferredIds: readonly string[];
  readonly checkedAt?: number;
  readonly error?: string;
}

export interface PetUpdateLaneSnapshot {
  readonly state: PetLaneState;
  readonly updatedCount: number;
  readonly updatedIds: readonly string[];
  readonly availableIds: readonly string[];
  readonly deferredIds: readonly string[];
  readonly checkedAt?: number;
  readonly error?: string;
}

export interface UnifiedUpdateSnapshot {
  readonly checking: boolean;
  readonly checkedAt?: number;
  readonly app: AppUpdateLaneSnapshot;
  readonly plugins: PluginUpdateLaneSnapshot;
  readonly pets: PetUpdateLaneSnapshot;
}

export interface ItemBackoffRecord {
  readonly target: string;
  readonly failureCount: number;
  readonly lastError: string;
  readonly lastAttemptAt: number;
  readonly nextRetryAt: number;
}

export type UpdateBackoffMap = Readonly<Record<string, ItemBackoffRecord>>;

export interface CachedGitHubReleaseEntry {
  readonly channel: AppUpdateChannel;
  readonly etag?: string;
  readonly latestVersion?: string;
  readonly releaseUrl?: string;
  readonly checkedAt?: number;
  readonly rateLimitResetAt?: number;
}

export interface PersistedUpdateState {
  readonly version: 1;
  readonly backoff: UpdateBackoffMap;
  readonly lastCheckedAt?: Readonly<Partial<Record<UpdateLane, number>>>;
  readonly lastPetCatalogGeneratedAt?: string;
  readonly githubReleaseCache?: CachedGitHubReleaseEntry;
}

export const defaultStartupUpdateDelayMs = 45_000;
export const defaultPeriodicUpdateIntervalMs = 4 * 60 * 60 * 1000;
export const defaultScheduleJitterRatio = 0.1;
export const defaultProgressBroadcastThrottleMs = 250;

const backoffScheduleMs = [
  15 * 60 * 1000,
  60 * 60 * 1000,
  6 * 60 * 60 * 1000,
  24 * 60 * 60 * 1000,
] as const;

const maxBackoffEntries = 200;
const maxBackoffAgeMs = 7 * 24 * 60 * 60 * 1000;

export function createEmptyPersistedUpdateState(): PersistedUpdateState {
  return {
    version: 1,
    backoff: {},
  };
}

export function createInitialUnifiedUpdateSnapshot(
  currentVersion: string,
  capability: AppUpdateCapabilityMode = "manual-fallback",
): UnifiedUpdateSnapshot {
  return {
    checking: false,
    app: {
      state: "idle",
      capability,
      currentVersion,
    },
    plugins: {
      state: "idle",
      updatedCount: 0,
      updatedIds: [],
      pendingApprovalIds: [],
      availableIds: [],
      deferredIds: [],
    },
    pets: {
      state: "idle",
      updatedCount: 0,
      updatedIds: [],
      availableIds: [],
      deferredIds: [],
    },
  };
}

export function makeBackoffKey(lane: UpdateLane, itemId: string): string {
  return `${lane}:${itemId}`;
}

export function computeBackoffDelayMs(failureCount: number): number {
  const index = Math.max(0, Math.min(Math.floor(failureCount) - 1, backoffScheduleMs.length - 1));
  return backoffScheduleMs[index];
}

export function shouldSkipDueToBackoff(
  backoff: UpdateBackoffMap,
  lane: UpdateLane,
  itemId: string,
  target: string,
  now: number,
  bypassBackoff = false,
): boolean {
  if (bypassBackoff) {
    return false;
  }
  const record = backoff[makeBackoffKey(lane, itemId)];
  if (!record) {
    return false;
  }
  if (record.target !== target) {
    return false;
  }
  return now < record.nextRetryAt;
}

export function recordBackoffFailure(
  backoff: UpdateBackoffMap,
  lane: UpdateLane,
  itemId: string,
  target: string,
  error: string,
  now: number,
): UpdateBackoffMap {
  const key = makeBackoffKey(lane, itemId);
  const existing = backoff[key];
  const failureCount = existing && existing.target === target ? existing.failureCount + 1 : 1;
  const delayMs = computeBackoffDelayMs(failureCount);
  const sanitizedError = sanitizeErrorString(error);
  const next: Record<string, ItemBackoffRecord> = {
    ...backoff,
    [key]: {
      target,
      failureCount,
      lastError: sanitizedError,
      lastAttemptAt: now,
      nextRetryAt: now + delayMs,
    },
  };
  return boundBackoffEntries(pruneExpiredBackoff(next, now));
}

export function clearBackoffFailure(
  backoff: UpdateBackoffMap,
  lane: UpdateLane,
  itemId: string,
): UpdateBackoffMap {
  const key = makeBackoffKey(lane, itemId);
  if (!(key in backoff)) {
    return backoff;
  }
  const next = { ...backoff };
  delete next[key];
  return next;
}

export function pruneExpiredBackoff(
  backoff: UpdateBackoffMap,
  now: number,
  maxAgeMs = maxBackoffAgeMs,
): UpdateBackoffMap {
  const next: Record<string, ItemBackoffRecord> = {};
  for (const [key, record] of Object.entries(backoff)) {
    if (now - record.lastAttemptAt <= maxAgeMs) {
      next[key] = record;
    }
  }
  return next;
}

export function computeNextScheduledDelayMs(options: {
  readonly baseIntervalMs?: number;
  readonly jitterRatio?: number;
  readonly random?: () => number;
} = {}): number {
  const base = options.baseIntervalMs ?? defaultPeriodicUpdateIntervalMs;
  const ratio = Math.max(0, Math.min(options.jitterRatio ?? defaultScheduleJitterRatio, 0.5));
  const random = options.random ?? Math.random;
  const clampedRandom = Math.max(0, Math.min(1, random()));
  const offset = (clampedRandom * 2 - 1) * ratio * base;
  return Math.max(1_000, Math.round(base + offset));
}

export function shouldCheckAfterPowerResume(
  lastCheckedAt: number | undefined,
  now: number,
  intervalMs = defaultPeriodicUpdateIntervalMs,
): boolean {
  if (lastCheckedAt === undefined) {
    return true;
  }
  return now - lastCheckedAt >= intervalMs;
}

export function computeLatestCheckedAt(
  snapshot: Pick<UnifiedUpdateSnapshot, "app" | "plugins" | "pets">,
): number | undefined {
  const timestamps = [snapshot.app.checkedAt, snapshot.plugins.checkedAt, snapshot.pets.checkedAt]
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (timestamps.length === 0) {
    return undefined;
  }
  return Math.max(...timestamps);
}

export function normalizePersistedUpdateState(value: unknown): PersistedUpdateState {
  if (!isPlainRecord(value) || value.version !== 1) {
    return createEmptyPersistedUpdateState();
  }

  const backoff: Record<string, ItemBackoffRecord> = {};
  if (isPlainRecord(value.backoff)) {
    for (const [key, rawRecord] of Object.entries(value.backoff)) {
      if (!isValidBackoffKey(key) || !isPlainRecord(rawRecord)) {
        continue;
      }
      const target = typeof rawRecord.target === "string" && rawRecord.target.trim() !== ""
        ? rawRecord.target.slice(0, 256)
        : null;
      const failureCount = typeof rawRecord.failureCount === "number"
        && Number.isInteger(rawRecord.failureCount)
        && rawRecord.failureCount >= 1
        ? rawRecord.failureCount
        : null;
      const lastAttemptAt = typeof rawRecord.lastAttemptAt === "number" && Number.isFinite(rawRecord.lastAttemptAt)
        ? Math.floor(rawRecord.lastAttemptAt)
        : null;
      const nextRetryAt = typeof rawRecord.nextRetryAt === "number" && Number.isFinite(rawRecord.nextRetryAt)
        ? Math.floor(rawRecord.nextRetryAt)
        : null;
      if (!target || failureCount === null || lastAttemptAt === null || nextRetryAt === null) {
        continue;
      }
      backoff[key] = {
        target,
        failureCount,
        lastError: typeof rawRecord.lastError === "string" ? sanitizeErrorString(rawRecord.lastError) : "Update failed.",
        lastAttemptAt,
        nextRetryAt,
      };
    }
  }

  const lastCheckedAt: Partial<Record<UpdateLane, number>> = {};
  if (isPlainRecord(value.lastCheckedAt)) {
    for (const lane of ["app", "plugins", "pets"] as const) {
      const ts = value.lastCheckedAt[lane];
      if (typeof ts === "number" && Number.isFinite(ts) && ts > 0) {
        lastCheckedAt[lane] = Math.floor(ts);
      }
    }
  }

  const lastPetCatalogGeneratedAt = typeof value.lastPetCatalogGeneratedAt === "string"
    && value.lastPetCatalogGeneratedAt.trim() !== ""
    && value.lastPetCatalogGeneratedAt.length <= 128
    ? value.lastPetCatalogGeneratedAt
    : undefined;

  const githubReleaseCache = normalizeGitHubReleaseCache(value.githubReleaseCache);

  return {
    version: 1,
    backoff: boundBackoffEntries(backoff),
    ...(Object.keys(lastCheckedAt).length > 0 ? { lastCheckedAt } : {}),
    ...(lastPetCatalogGeneratedAt ? { lastPetCatalogGeneratedAt } : {}),
    ...(githubReleaseCache ? { githubReleaseCache } : {}),
  };
}

function normalizeGitHubReleaseCache(value: unknown): CachedGitHubReleaseEntry | undefined {
  if (!isPlainRecord(value)) {
    return undefined;
  }
  const channel = normalizeAppUpdateChannel(value.channel);
  const etag = typeof value.etag === "string" && value.etag.trim() !== "" && value.etag.length <= 256
    ? value.etag
    : undefined;
  const latestVersion = typeof value.latestVersion === "string" && value.latestVersion.trim() !== "" && value.latestVersion.length <= 80
    ? value.latestVersion
    : undefined;
  const releaseUrl = typeof value.releaseUrl === "string" && value.releaseUrl.trim() !== "" && value.releaseUrl.length <= 2048
    ? value.releaseUrl
    : undefined;
  const checkedAt = typeof value.checkedAt === "number" && Number.isFinite(value.checkedAt) && value.checkedAt > 0
    ? Math.floor(value.checkedAt)
    : undefined;
  const rateLimitResetAt = typeof value.rateLimitResetAt === "number" && Number.isFinite(value.rateLimitResetAt) && value.rateLimitResetAt > 0
    ? Math.floor(value.rateLimitResetAt)
    : undefined;

  if (!etag && !latestVersion && !rateLimitResetAt) {
    return undefined;
  }
  return {
    channel,
    ...(etag ? { etag } : {}),
    ...(latestVersion ? { latestVersion } : {}),
    ...(releaseUrl ? { releaseUrl } : {}),
    ...(checkedAt ? { checkedAt } : {}),
    ...(rateLimitResetAt ? { rateLimitResetAt } : {}),
  };
}

function boundBackoffEntries(backoff: UpdateBackoffMap): UpdateBackoffMap {
  const entries = Object.entries(backoff);
  if (entries.length <= maxBackoffEntries) {
    return backoff;
  }
  entries.sort((a, b) => b[1].lastAttemptAt - a[1].lastAttemptAt);
  return Object.fromEntries(entries.slice(0, maxBackoffEntries));
}

function isValidBackoffKey(key: string): boolean {
  return /^(app|plugins|pets):[A-Za-z0-9._-]{1,128}$/.test(key);
}

function sanitizeErrorString(value: string): string {
  const collapsed = value.replace(/[\r\n]+/g, " ").trim();
  return (collapsed || "Update failed.").slice(0, 300);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
