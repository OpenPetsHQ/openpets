/**
 * Fetches public pet stats (downloads, views, hearts, creator attribution) from
 * the OpenPets Studio insights API and records best-effort catalog detail views.
 *
 * All network failures degrade cleanly to `{ available: false, items: {} }` so
 * Get Pets remains fast and usable offline.
 */

import { randomUUID } from "node:crypto";

import { marketplaceOrigin } from "./plugin-marketplace.js";

export interface CatalogPetCreator {
  readonly id: string;
  readonly name: string;
  readonly url: string;
}

export interface CatalogPetInsights {
  readonly downloads: number;
  readonly views: number;
  readonly hearts: number;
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

export interface PetCatalogInsightsClient {
  getSummary(options?: { readonly refresh?: boolean }): Promise<CatalogInsightsSnapshot>;
  recordView(slug: string): Promise<boolean>;
  setDeviceHeart(slug: string, deviceId: string, on: boolean): Promise<DeviceHeartResult>;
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
    const origin = resolveOrigin();
    const requestUrl = new URL("/api/insights/summary?period=all", origin);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), summaryTimeoutMs);
    timeout.unref?.();

    try {
      const response = await fetchImpl(requestUrl, {
        signal: controller.signal,
        redirect: "error",
        credentials: "omit",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        return { available: false, items: {} };
      }
      const raw = await readBoundedJson(response, maxSummaryBytes);
      const snapshot = parseInsightsSummary(raw);
      if (snapshot.available) {
        cached = { snapshot, expiresAt: now() + cacheTtlMs };
      }
      return snapshot;
    } catch {
      return { available: false, items: {} };
    } finally {
      clearTimeout(timeout);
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

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), viewTimeoutMs);
      timeout.unref?.();

      try {
        const origin = resolveOrigin();
        const response = await fetchImpl(new URL("/api/insights/views", origin), {
          method: "POST",
          signal: controller.signal,
          redirect: "error",
          credentials: "omit",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            source: "catalog",
            petId: trimmed,
            sessionId,
          }),
        });
        await response.body?.cancel().catch(() => {});
        return response.ok;
      } catch {
        return false;
      } finally {
        clearTimeout(timeout);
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

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), viewTimeoutMs);
      timeout.unref?.();

      try {
        const origin = resolveOrigin();
        const url = new URL(`/api/insights/pets/catalog/${encodeURIComponent(trimmedSlug)}/device-heart`, origin);
        const response = await fetchImpl(url, {
          method: "PUT",
          signal: controller.signal,
          redirect: "error",
          credentials: "omit",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ deviceId: trimmedDeviceId, on }),
        });
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          return { synced: false };
        }
        const raw = await readBoundedJson(response, 8_192);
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
        clearTimeout(timeout);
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
    const creator = parseCreator(rawItem.creator);
    items[petId] = { downloads, views, hearts, creator };
  }

  return { available: true, items };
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

async function readBoundedJson(response: Response, maxBytes: number): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) {
    return await response.json();
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        throw new Error("Insights summary response is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const text = Buffer.concat(chunks, total).toString("utf8");
  return JSON.parse(text) as unknown;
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

export function resetCatalogInsightsCache(): void {
  defaultClient.resetCache();
}
