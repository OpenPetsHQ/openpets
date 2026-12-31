/**
 * Every pet shared in the Studio Community, newest first, for Get pets.
 * Studio serves them a page at a time; Get pets sorts and searches the whole
 * list together with the official catalog, so all pages are read up front.
 */

import type { StudioClient } from "./studio-client.js";
import type { FeedCommunityPet, StudioResult } from "./studio-contract.js";

const cacheTtlMs = 5 * 60_000;
/** Studio serves 24 pets a page, so this is far above today's few dozen pets. */
const maxPages = 40;

export interface CommunityGallery {
  /** `fresh` skips the cache, for a pet that was shared after the last read. */
  list(options?: { readonly fresh?: boolean }): Promise<StudioResult<readonly FeedCommunityPet[]>>;
  /** Reads from Studio again next time, after a change made here. The old list still helps out offline. */
  expire(): void;
}

export function createCommunityGallery(options: {
  readonly client: Pick<StudioClient, "getCommunityPets">;
  readonly logger: {
    readonly debug: (message: string, fields?: Record<string, unknown>) => void;
    readonly warn: (message: string, fields?: Record<string, unknown>) => void;
  };
  readonly now?: () => number;
}): CommunityGallery {
  const { client, logger } = options;
  const now = options.now ?? Date.now;
  let cached: { readonly pets: readonly FeedCommunityPet[]; readonly expiresAt: number } | null = null;
  let inflight: Promise<StudioResult<readonly FeedCommunityPet[]>> | null = null;

  async function loadAllPages(): Promise<StudioResult<readonly FeedCommunityPet[]>> {
    // By id: a pet shared while the pages are being read shifts the later ones by one.
    const pets = new Map<string, FeedCommunityPet>();
    let offset: number | null = 0;
    for (let page = 0; offset !== null && page < maxPages; page += 1) {
      const result: Awaited<ReturnType<typeof client.getCommunityPets>> = await client.getCommunityPets({ offset });
      if (!result.ok) {
        logger.warn("community gallery load failed", { page, kind: result.kind, message: result.message });
        return cached ? { ok: true, data: cached.pets } : result;
      }
      for (const pet of result.data.pets) {
        pets.set(pet.id, pet);
      }
      offset = result.data.next;
    }
    if (offset !== null) {
      logger.warn("community gallery is longer than the app reads", { shown: pets.size });
    }
    const list = [...pets.values()];
    cached = { pets: list, expiresAt: now() + cacheTtlMs };
    logger.debug("community gallery loaded", { pets: list.length });
    return { ok: true, data: list };
  }

  return {
    async list({ fresh = false } = {}) {
      if (!fresh && cached && cached.expiresAt > now()) {
        return { ok: true, data: cached.pets };
      }
      inflight ??= loadAllPages().finally(() => {
        inflight = null;
      });
      return await inflight;
    },
    expire() {
      if (cached) cached = { ...cached, expiresAt: 0 };
    },
  };
}
