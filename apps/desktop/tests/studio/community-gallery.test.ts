import assert from "node:assert/strict";
import test from "node:test";

import { createCommunityGallery } from "../../src/studio/community-gallery.js";
import {
  parseFeedCommunityPet,
  studioProjectIdFromDownloadUrl,
  type FeedCommunityPet,
  type StudioCommunityPetsPage,
  type StudioResult,
} from "../../src/studio/studio-contract.js";

const origin = "https://studio-api.openpets.dev";
const logger = { debug: () => {}, warn: () => {} };

function sharedPet(id: string): FeedCommunityPet {
  return parseFeedCommunityPet({ id, name: `Pet ${id}` }, origin);
}

test("the community gallery joins every page and survives Studio going offline", async () => {
  const pages = new Map<number, StudioCommunityPetsPage>([
    [0, { pets: [sharedPet("aaa"), sharedPet("bbb")], next: 2 }],
    // A pet shared between the two requests pushes "bbb" onto the second page again.
    [2, { pets: [sharedPet("bbb"), sharedPet("ccc")], next: null }],
  ]);
  let online = true;
  let clock = 0;
  const gallery = createCommunityGallery({
    client: {
      async getCommunityPets({ offset = 0 } = {}): Promise<StudioResult<StudioCommunityPetsPage>> {
        const page = pages.get(offset);
        if (!online || !page) return { ok: false, kind: "offline", message: "offline" };
        return { ok: true, data: page };
      },
    },
    logger,
    now: () => clock,
  });

  const first = await gallery.list();
  assert.deepEqual(first.ok && first.data.map((pet) => pet.id), ["aaa", "bbb", "ccc"]);

  online = false;
  clock += 60 * 60_000;
  const later = await gallery.list();
  assert.deepEqual(later.ok && later.data.map((pet) => pet.id), ["aaa", "bbb", "ccc"]);
});

test("the community gallery reports a failure when it has nothing to show", async () => {
  const gallery = createCommunityGallery({
    client: { getCommunityPets: async () => ({ ok: false, kind: "offline", message: "offline" }) },
    logger,
  });
  assert.equal((await gallery.list()).ok, false);
});

test("only Studio's own download links name a Studio project", () => {
  assert.equal(studioProjectIdFromDownloadUrl(`${origin}/api/community/f9ca2c16cfe1/download`, origin), "f9ca2c16cfe1");
  assert.equal(studioProjectIdFromDownloadUrl(`${origin}/api/projects/f9ca2c16cfe1/download?sig=x`, origin), "f9ca2c16cfe1");
  assert.equal(studioProjectIdFromDownloadUrl("https://elsewhere.example/api/community/f9ca2c16cfe1/download", origin), null);
  assert.equal(studioProjectIdFromDownloadUrl(`${origin}/api/community/f9ca2c16cfe1/atlas.webp`, origin), null);
});
