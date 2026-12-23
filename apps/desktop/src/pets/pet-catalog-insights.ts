/**
 * Fetches public pet stats (downloads, views, hearts, creator attribution) from
 * the OpenPets Studio insights API and records best-effort catalog detail views.
 *
 * All network failures degrade cleanly to `{ available: false, items: {} }` so
 * Get Pets remains fast and usable offline.
 */

import { randomUUID } from "node:crypto";

import { fetchBoundedResponse } from "../shared/bounded-http.js";
import { marketplaceOrigin } from "../plugins/plugin-marketplace.js";
import {
  isPetRatingTagId,
  normalizePetRatingTags,
  type PetRatingDistribution,
  type PetRatingSummary,
  type PetRatingTagCount,
  type PetRatingTagId,
} from "./pet-rating-contract.js";

export type { PetRatingDistribution, PetRatingSummary, PetRatingTagCount, PetRatingTagId };

export interface CatalogPetCreator {
  readonly id: string;
  readonly name: string;
  readonly url: string;
}

export interface CatalogPetInsights {
  readonly downloads: number;
  readonly views: number;
  readonly hearts: number;
  readonly ratingAverage?: number | null;
  readonly ratingCount?: number;
  readonly ratingDistribution?: PetRatingDistribution;
  readonly topTags?: readonly PetRatingTagCount[];
  readonly creator: CatalogPetCreator | null;
}

export interface CatalogInsightsSnapshot {
  readonly available: boolean;
  readonly items: Readonly<Record<string, CatalogPetInsights>>;
}

const summaryTimeoutMs = 5_000;
const viewTimeoutMs = 4_000;
const maxSummaryBytes = 2 * 1024 * 1024;
const cacheTtlMs = 5 * 60_000;
const allowedCreatorIdPattern = /^[a-z0-9:_-]{1,128}$/i;

export interface DeviceHeartResult {
  readonly synced: boolean;
  readonly hearts?: number;
}

export interface DeviceRatingResult {
  readonly synced: boolean;
  readonly summary?: PetRatingSummary;
}

export interface PetCatalogInsightsClient {
  getSummary(options?: { readonly refresh?: boolean }): Promise<CatalogInsightsSnapshot>;
  recordView(slug: string): Promise<boolean>;
  setDeviceHeart(slug: string, deviceId: string, on: boolean): Promise<DeviceHeartResult>;
  setDeviceRating(
    slug: string,
    deviceId: string,
    paws: number | null,
    tags?: readonly PetRatingTagId[],
  ): Promise<DeviceRatingResult>;
  resetCache(): void;
}

/**
 * Resolve the insights catalog key for a catalog pet.
 * Published catalog v3 pets key insights by their `/pets/{slug}/...` directory
 * segment (e.g. `winter-workshop-wick-openpets`), whereas Motion pets or direct
 * entries may use their pet id.
 */
export function extractCatalogInsightsSlug(pet: {
  readonly id: string;
  readonly zip?: string;
  readonly preview?: string;
}): string {
  for (const candidate of [pet.zip, pet.preview]) {
    if (!candidate) continue;
    try {
      const parsed = new URL(candidate);
      const match = /^\/pets\/([a-zA-Z0-9_-]+)\//.exec(parsed.pathname);
      if (match?.[1] && match[1] !== "motion" && match[1] !== "catalog.v3") {
        return match[1];
      }
    } catch {
      // Ignore malformed URLs and try the next candidate or fall back to the pet id.
      continue;
    }
  }
  return pet.id;
}

/** Build the safe `openpets.dev` creator profile URL for an insights creator id. */
export function buildCreatorProfileUrl(creatorId: string): string {
  if (!allowedCreatorIdPattern.test(creatorId)) {
    throw new Error("Invalid creator id.");
  }
  return `https://openpets.dev/creators/${encodeURIComponent(creatorId)}`;
}

export function createPetCatalogInsightsClient(options: {
  readonly origin?: () => string;
  readonly fetchImpl?: typeof globalThis.fetch;
  readonly now?: () => number;
  readonly sessionId?: string;
} = {}): PetCatalogInsightsClient {
  const resolveOrigin = options.origin ?? marketplaceOrigin;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const sessionId = options.sessionId ?? randomUUID();

  let cached: { readonly snapshot: CatalogInsightsSnapshot; readonly expiresAt: number } | null = null;
  let inflight: Promise<CatalogInsightsSnapshot> | null = null;
  const recordedViews = new Set<string>();

  async function fetchSummary(): Promise<CatalogInsightsSnapshot> {
    let lease: Awaited<ReturnType<typeof fetchBoundedResponse>> | null = null;
    try {
      const origin = resolveOrigin();
      const requestUrl = new URL("/api/insights/summary?period=all", origin);
      lease = await fetchBoundedResponse(requestUrl, {
        fetchImpl,
        timeoutMs: summaryTimeoutMs,
        maxBytes: maxSummaryBytes,
        redirect: "error",
        credentials: "omit",
        unrefTimeout: true,
        headers: { Accept: "application/json" },
        oversizedMessage: "Insights summary response is too large.",
      });
      if (!lease.response.ok) {
        return { available: false, items: {} };
      }
      const raw = await lease.readJson();
      const snapshot = parseInsightsSummary(raw);
      if (snapshot.available) {
        cached = { snapshot, expiresAt: now() + cacheTtlMs };
      }
      return snapshot;
    } catch {
      return { available: false, items: {} };
    } finally {
      await lease?.release();
    }
  }

  return {
    async getSummary(requestOptions = {}): Promise<CatalogInsightsSnapshot> {
      if (!requestOptions.refresh && cached && cached.expiresAt > now()) {
        return cached.snapshot;
      }
      if (!inflight) {
        const pending = fetchSummary().finally(() => {
          if (inflight === pending) {
            inflight = null;
          }
        });
        inflight = pending;
      }
      return await inflight;
    },

    async recordView(slug: string): Promise<boolean> {
      const trimmed = slug.trim();
      if (!trimmed || trimmed.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
        return false;
      }
      if (recordedViews.has(trimmed)) {
        return false;
      }
      recordedViews.add(trimmed);

      let lease: Awaited<ReturnType<typeof fetchBoundedResponse>> | null = null;
      try {
        const origin = resolveOrigin();
        lease = await fetchBoundedResponse(new URL("/api/insights/views", origin), {
          fetchImpl,
          method: "POST",
          timeoutMs: viewTimeoutMs,
          maxBytes: 4_096,
          redirect: "error",
          credentials: "omit",
          unrefTimeout: true,
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            source: "catalog",
            petId: trimmed,
            sessionId,
          }),
        });
        return lease.response.ok;
      } catch {
        return false;
      } finally {
        await lease?.release();
      }
    },

    async setDeviceHeart(slug: string, deviceId: string, on: boolean): Promise<DeviceHeartResult> {
      const trimmedSlug = slug.trim();
      const trimmedDeviceId = deviceId.trim();
      if (
        !trimmedSlug
        || trimmedSlug.length > 128
        || !/^[a-zA-Z0-9_-]+$/.test(trimmedSlug)
        || trimmedDeviceId.length < 16
        || trimmedDeviceId.length > 128
      ) {
        return { synced: false };
      }

      let lease: Awaited<ReturnType<typeof fetchBoundedResponse>> | null = null;
      try {
        const origin = resolveOrigin();
        const url = new URL(`/api/insights/pets/catalog/${encodeURIComponent(trimmedSlug)}/device-heart`, origin);
        lease = await fetchBoundedResponse(url, {
          fetchImpl,
          method: "PUT",
          timeoutMs: viewTimeoutMs,
          maxBytes: 8_192,
          redirect: "error",
          credentials: "omit",
          unrefTimeout: true,
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ deviceId: trimmedDeviceId, on }),
          oversizedMessage: "Insights summary response is too large.",
        });
        if (!lease.response.ok) {
          return { synced: false };
        }
        const raw = await lease.readJson();
        const hearts = isRecord(raw) && typeof raw.hearts === "number" && Number.isFinite(raw.hearts) && raw.hearts >= 0
          ? Math.floor(raw.hearts)
          : undefined;
        if (hearts !== undefined && cached?.snapshot.available) {
          const existing = cached.snapshot.items[trimmedSlug];
          if (existing) {
            cached = {
              ...cached,
              snapshot: {
                ...cached.snapshot,
                items: {
                  ...cached.snapshot.items,
                  [trimmedSlug]: { ...existing, hearts },
                },
              },
            };
          }
        }
        return { synced: true, ...(hearts === undefined ? {} : { hearts }) };
      } catch {
        return { synced: false };
      } finally {
        await lease?.release();
      }
    },

    async setDeviceRating(
      slug: string,
      deviceId: string,
      paws: number | null,
      tags: readonly PetRatingTagId[] = [],
    ): Promise<DeviceRatingResult> {
      const trimmedSlug = slug.trim();
      const trimmedDeviceId = deviceId.trim();
      const validPaws = paws === null || (typeof paws === "number" && Number.isInteger(paws) && paws >= 1 && paws <= 5);
      if (
        !trimmedSlug
        || trimmedSlug.length > 128
        || !/^[a-zA-Z0-9_-]+$/.test(trimmedSlug)
        || trimmedDeviceId.length < 16
        || trimmedDeviceId.length > 128
        || !validPaws
      ) {
        return { synced: false };
      }

      const cleanTags = paws === null ? [] : normalizePetRatingTags(tags);
      let lease: Awaited<ReturnType<typeof fetchBoundedResponse>> | null = null;
      try {
        const origin = resolveOrigin();
        const url = new URL(`/api/insights/pets/catalog/${encodeURIComponent(trimmedSlug)}/device-rating`, origin);
        lease = await fetchBoundedResponse(url, {
          fetchImpl,
          method: "PUT",
          timeoutMs: viewTimeoutMs,
          maxBytes: 16_384,
          redirect: "error",
          credentials: "omit",
          unrefTimeout: true,
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            deviceId: trimmedDeviceId,
            paws,
            tags: cleanTags,
          }),
          oversizedMessage: "Insights rating response is too large.",
        });
        if (!lease.response.ok) {
          return { synced: false };
        }
        const raw = await lease.readJson();
        const summary = isRecord(raw) ? parseRatingSummary(raw.summary) : undefined;
        if (summary && cached?.snapshot.available) {
          const existing = cached.snapshot.items[trimmedSlug];
          const updatedItem: CatalogPetInsights = existing
            ? {
                ...existing,
                ratingAverage: summary.average,
                ratingCount: summary.count,
                ratingDistribution: summary.distribution,
                topTags: summary.topTags,
              }
            : {
                downloads: 0,
                views: 0,
                hearts: 0,
                creator: null,
                ratingAverage: summary.average,
                ratingCount: summary.count,
                ratingDistribution: summary.distribution,
                topTags: summary.topTags,
              };
          cached = {
            ...cached,
            snapshot: {
              ...cached.snapshot,
              items: {
                ...cached.snapshot.items,
                [trimmedSlug]: updatedItem,
              },
            },
          };
        }
        return { synced: true, ...(summary ? { summary } : {}) };
      } catch {
        return { synced: false };
      } finally {
        await lease?.release();
      }
    },

    resetCache(): void {
      cached = null;
      inflight = null;
      recordedViews.clear();
    },
  };
}

export function parseInsightsSummary(value: unknown): CatalogInsightsSnapshot {
  if (!isRecord(value) || value.available !== true || !Array.isArray(value.items)) {
    return { available: false, items: {} };
  }

  const items: Record<string, CatalogPetInsights> = Object.create(null) as Record<string, CatalogPetInsights>;
  for (const rawItem of value.items) {
    if (!isRecord(rawItem) || rawItem.source !== "catalog") continue;
    const petId = typeof rawItem.petId === "string" ? rawItem.petId.trim() : "";
    if (!petId || petId.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(petId)) continue;

    const downloads = parseNonNegativeInt(rawItem.downloads);
    const views = parseNonNegativeInt(rawItem.views);
    const hearts = parseNonNegativeInt(rawItem.hearts);
    const ratingAverage = parseRatingAverage(rawItem.ratingAverage);
    const ratingCount = parseNonNegativeInt(rawItem.ratingCount);
    const ratingDistribution = parseRatingDistribution(rawItem.ratingDistribution);
    const topTags = parseTopTags(rawItem.topTags);
    const creator = parseCreator(rawItem.creator);
    items[petId] = {
      downloads,
      views,
      hearts,
      ratingAverage,
      ratingCount,
      ratingDistribution,
      topTags,
      creator,
    };
  }

  return { available: true, items };
}

function parseRatingAverage(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1 || value > 5) {
    return null;
  }
  return Math.round(value * 100) / 100;
}

function parseRatingDistribution(value: unknown): PetRatingDistribution {
  if (!Array.isArray(value) || value.length !== 5) {
    return [0, 0, 0, 0, 0];
  }
  return [
    parseNonNegativeInt(value[0]),
    parseNonNegativeInt(value[1]),
    parseNonNegativeInt(value[2]),
    parseNonNegativeInt(value[3]),
    parseNonNegativeInt(value[4]),
  ];
}

function parseTopTags(value: unknown): readonly PetRatingTagCount[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const result: PetRatingTagCount[] = [];
  const seen = new Set<PetRatingTagId>();
  for (const item of value) {
    if (!isRecord(item) || !isPetRatingTagId(item.id) || seen.has(item.id)) continue;
    const count = parseNonNegativeInt(item.count);
    if (count <= 0) continue;
    seen.add(item.id);
    result.push({ id: item.id, count });
  }
  return result;
}

function parseRatingSummary(value: unknown): PetRatingSummary | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const count = parseNonNegativeInt(value.count);
  return {
    average: count > 0 ? parseRatingAverage(value.average) : null,
    count,
    distribution: parseRatingDistribution(value.distribution),
    topTags: parseTopTags(value.topTags),
  };
}

function parseCreator(value: unknown): CatalogPetCreator | null {
  if (!isRecord(value)) return null;
  const id = typeof value.id === "string" ? value.id.trim() : "";
  const name = typeof value.name === "string" ? value.name.trim() : "";
  const url = typeof value.url === "string" ? value.url.trim() : "";
  if (!id || !name || !allowedCreatorIdPattern.test(id) || name.length > 128 || url.length > 2048) {
    return null;
  }
  return { id, name, url };
}

function parseNonNegativeInt(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const defaultClient = createPetCatalogInsightsClient();

export function getCatalogInsightsSummary(options?: { readonly refresh?: boolean }): Promise<CatalogInsightsSnapshot> {
  return defaultClient.getSummary(options);
}

export function recordCatalogPetView(slug: string): Promise<boolean> {
  return defaultClient.recordView(slug);
}

export function setCatalogPetDeviceHeart(
  slug: string,
  deviceId: string,
  on: boolean,
): Promise<DeviceHeartResult> {
  return defaultClient.setDeviceHeart(slug, deviceId, on);
}

export function setCatalogPetDeviceRating(
  slug: string,
  deviceId: string,
  paws: number | null,
  tags?: readonly PetRatingTagId[],
): Promise<DeviceRatingResult> {
  return defaultClient.setDeviceRating(slug, deviceId, paws, tags);
}

export function resetCatalogInsightsCache(): void {
  defaultClient.resetCache();
}
