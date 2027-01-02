import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import test from "node:test";
import { createCatalogV3Client, getCuratedCatalogPage } from "../dist/catalog-v3.js";
import {
  toCatalogPetV2Compat,
  toMotionCatalogPetCompat,
  validateCatalogMotionV1,
  validateCatalogV3Page,
} from "../dist/catalog-validation.js";

test("curated virtual pages hydrate source pages in search order and coalesce requests", async () => {
  const base = "https://openpets.dev/pets/catalog.v3/";
  const indexUrl = "https://openpets.dev/pets/catalog.v3.json";
  const date = "2026-01-01T00:00:00Z";
  const index = { version: 3, generatedAt: date, total: 4, pageSize: 2, search: `${base}search.json`, filters: { categories: [] }, pages: [`${base}page-000.json`, `${base}page-001.json`] };
  const searchPet = (id, catalogPage, original) => ({ id, displayName: id, searchText: id, category: "western", catalogPage, original });
  const pet = (id, original) => ({ id, displayName: id, description: id, thumbnail: `https://openpets.dev/pets/${id}/thumb.webp`, spritesheet: `https://openpets.dev/pets/${id}/spritesheet.webp`, zip: `https://zip.openpets.dev/pets/${id}/${id}.zip`, category: "western", original });
  const payloads = new Map([
    [indexUrl, index],
    [index.search, { version: 3, generatedAt: date, total: 4, pageSize: 4, pages: [`${base}search-page-000.json`] }],
    [`${base}search-page-000.json`, { version: 3, page: 0, pageSize: 4, pets: [searchPet("b", 1, true), searchPet("hidden", 0, false), searchPet("a", 0, true), searchPet("c", 1, true)] }],
    [index.pages[0], { version: 3, page: 0, pageSize: 2, pets: [pet("a", true), pet("hidden", false)] }],
    [index.pages[1], { version: 3, page: 1, pageSize: 2, pets: [pet("c", true), pet("b", true)] }],
  ]);
  const calls = new Map();
  const fetchImpl = async (input) => {
    const url = String(input);
    calls.set(url, (calls.get(url) ?? 0) + 1);
    const response = new Response(JSON.stringify(payloads.get(url)));
    Object.defineProperty(response, "url", { value: url });
    return response;
  };
  const client = createCatalogV3Client({ fetchImpl });
  const loaded = await client.getIndex();
  const [first, concurrent] = await Promise.all([getCuratedCatalogPage(client, 0, loaded), getCuratedCatalogPage(client, 0, loaded)]);
  assert.deepEqual(first.map((item) => item.id), ["b", "a"]);
  assert.deepEqual(concurrent.map((item) => item.id), ["b", "a"]);
  assert.deepEqual((await getCuratedCatalogPage(client, 1, loaded)).map((item) => item.id), ["c"]);
  assert.equal(calls.get(index.pages[0]), 1);
  assert.equal(calls.get(index.pages[1]), 1);
});

test("failed streaming responses are stopped and a later index request can succeed", async () => {
  const url = "https://openpets.dev/pets/catalog.v3.json";
  const caller = new AbortController();
  let failedSignal;
  let successfulSignal;
  let cancelled = false;
  let calls = 0;
  const fetchImpl = async (_input, options) => {
    calls++;
    if (calls === 1) {
      failedSignal = options.signal;
      const body = new ReadableStream({ cancel() { cancelled = true; } });
      const response = new Response(body, { status: 503 });
      Object.defineProperty(response, "url", { value: url });
      return response;
    }
    successfulSignal = options.signal;
    const response = new Response(JSON.stringify({
      version: 3, generatedAt: "2026-01-01T00:00:00Z", total: 0, pageSize: 1,
      search: "https://openpets.dev/pets/catalog.v3/search.json", filters: { categories: [] }, pages: [],
    }));
    Object.defineProperty(response, "url", { value: url });
    return response;
  };
  const client = createCatalogV3Client({ fetchImpl, signal: caller.signal });
  await assert.rejects(client.getIndex(), /HTTP 503/);
  assert.equal(failedSignal.aborted, true);
  assert.equal(cancelled, true);
  assert.equal(getEventListeners(caller.signal, "abort").length, 0);
  assert.equal((await client.getIndex()).total, 0);
  assert.equal(successfulSignal.aborted, false);
  assert.equal(getEventListeners(caller.signal, "abort").length, 0);
  assert.equal(calls, 2);
});

test("a rejected final URL stops the unread response", async () => {
  let requestSignal;
  let cancelled = false;
  const fetchImpl = async (_input, options) => {
    requestSignal = options.signal;
    const response = new Response(new ReadableStream({ cancel() { cancelled = true; } }));
    Object.defineProperty(response, "url", { value: "https://openpets.dev/pets/other.json" });
    return response;
  };
  await assert.rejects(createCatalogV3Client({ fetchImpl }).getIndex(), /final URL/);
  assert.equal(requestSignal.aborted, true);
  assert.equal(cancelled, true);
});

test("catalog v3 accepts optional revision and SHA-256 package metadata and propagates it to V2 compat", () => {
  const digestA = "a".repeat(64);
  const digestB = "b".repeat(64);
  const basePet = {
    id: "mochi",
    displayName: "Mochi",
    description: "Cat",
    thumbnail: "https://openpets.dev/pets/mochi/thumb.webp",
    spritesheet: "https://openpets.dev/pets/mochi/spritesheet.webp",
    zip: "https://zip.openpets.dev/pets/mochi/mochi.zip",
    wardrobeZip: "https://zip.openpets.dev/pets/mochi/mochi-wardrobe.zip",
    category: "asian",
    revision: 3,
    zipSha256: digestA,
    wardrobeZipSha256: digestB,
  };
  const page = validateCatalogV3Page({ version: 3, page: 0, pageSize: 10, pets: [basePet] }, 0);
  const compat = toCatalogPetV2Compat(page.pets[0]);
  assert.equal(compat.revision, 3);
  assert.equal(compat.zipSha256, digestA);
  assert.equal(compat.wardrobeZipSha256, digestB);

  assert.throws(
    () => validateCatalogV3Page({ version: 3, page: 0, pageSize: 10, pets: [{ ...basePet, revision: 0 }] }, 0),
    /revision/,
  );
  assert.throws(
    () => validateCatalogV3Page({ version: 3, page: 0, pageSize: 10, pets: [{ ...basePet, zipSha256: "ABCD".repeat(16) }] }, 0),
    /zipSha256/,
  );
  assert.throws(
    () => validateCatalogV3Page({ version: 3, page: 0, pageSize: 10, pets: [{ ...basePet, wardrobeZipSha256: "not-hex" }] }, 0),
    /wardrobeZipSha256/,
  );
});

test("motion catalog v1 validates required size/URLs and converts into compat catalog entries", () => {
  const sha = "c".repeat(64);
  const validPet = {
    id: "cloud-fox-motion",
    displayName: "Cloud Fox",
    description: "Animated Motion companion.",
    thumbnail: "https://openpets.dev/pets/cloud-fox-motion/thumb.webp",
    previewClip: "https://openpets.dev/pets/cloud-fox-motion/idle-preview.webp",
    previewClips: [
      { id: "idle", label: "Idle", group: "idle", url: "https://openpets.dev/pets/cloud-fox-motion/idle-preview.webp" },
      { id: "stretch", label: "Stretch", group: "tricks", url: "https://openpets.dev/pets/cloud-fox-motion/stretch-preview.webp" },
    ],
    is3d: true,
    isPixel: false,
    previewWidth: 600,
    previewHeight: 641,
    zip: "https://zip.openpets.dev/pets/cloud-fox-motion/cloud-fox-motion.zip",
    zipBytes: 84_500_000,
    zipSha256: sha,
    revision: 2,
    minOpenPetsVersion: "5.0.0",
    original: true,
    featured: true,
    createdAt: "2026-12-01T00:00:00Z",
    capabilities: { outfitsCount: 2, fetch: true, tricksCount: 3, care: true },
  };

  const catalog = validateCatalogMotionV1({
    version: 1,
    generatedAt: "2026-12-01T00:00:00Z",
    pets: [validPet],
  });
  assert.equal(catalog.pets.length, 1);

  const compat = toMotionCatalogPetCompat(catalog.pets[0]);
  assert.equal(compat.format, "motion");
  assert.equal(compat.previewFormat, "image");
  assert.equal(compat.preview, validPet.thumbnail);
  assert.equal(compat.previewClip, validPet.previewClip);
  assert.equal(compat.previewClips?.length, 2);
  assert.equal(compat.is3d, true);
  assert.equal(compat.isPixel, false);
  assert.equal(compat.zipBytes, 84_500_000);
  assert.equal(compat.revision, 2);
  assert.equal(compat.zipSha256, sha);
  assert.deepEqual(compat.motionCapabilities, validPet.capabilities);

  assert.throws(
    () => validateCatalogMotionV1({ version: 1, generatedAt: "2026-12-01T00:00:00Z", pets: [{ ...validPet, zipBytes: 0 }] }),
    /zipBytes/,
  );
  assert.throws(
    () => validateCatalogMotionV1({ version: 1, generatedAt: "2026-12-01T00:00:00Z", pets: [{ ...validPet, previewClip: "https://evil.example/pets/x.webp" }] }),
    /Preview URL host/,
  );
  assert.throws(
    () => validateCatalogMotionV1({ version: 1, generatedAt: "2026-12-01T00:00:00Z", pets: [validPet, validPet] }),
    /Duplicate motion catalog pet id/,
  );
});

test("motion catalog v1 validates rarity, edition, unlock rules, and outfit unlock metadata", () => {
  const basePet = {
    id: "aurora-fox-motion",
    displayName: "Aurora Fox",
    description: "Animated Motion companion.",
    thumbnail: "https://openpets.dev/pets/aurora-fox-motion/thumb.webp",
    zip: "https://zip.openpets.dev/pets/aurora-fox-motion/aurora-fox-motion.zip",
    zipBytes: 64_000_000,
    rarity: "epic",
    edition: " v5 Launch ",
    unlock: {
      kind: "limited_claim",
      startsAt: "2026-12-01T00:00:00Z",
      endsAt: "2026-12-31T23:59:59Z",
    },
    outfits: [
      { id: "default", rarity: "common" },
      {
        id: "starlight-coat",
        rarity: "legendary",
        edition: "Drop #01",
        unlock: { kind: "fetch_count", target: 5 },
      },
      {
        id: "voter-scarf",
        rarity: "rare",
        unlock: { kind: "pet_choice_vote", roundId: "2026-12-14" },
      },
      {
        id: "crown-cloak",
        rarity: "legendary",
        unlock: { kind: "challenge_won", challengeSlug: "winter-desk" },
      },
      {
        id: "gilded-cape",
        rarity: "epic",
        unlock: { kind: "credit_unlock", credits: 25 },
      },
    ],
  };

  const catalog = validateCatalogMotionV1({
    version: 1,
    generatedAt: "2026-12-01T00:00:00Z",
    pets: [basePet],
  });
  const compat = toMotionCatalogPetCompat(catalog.pets[0]);
  assert.equal(compat.rarity, "epic");
  assert.equal(compat.edition, "v5 Launch");
  assert.deepEqual(compat.unlock, basePet.unlock);
  assert.equal(compat.outfits?.length, 5);
  assert.deepEqual(compat.outfits?.[1], basePet.outfits[1]);
  assert.deepEqual(compat.outfits?.[4], basePet.outfits[4]);

  // credit_unlock bounds: accept 1..10000, reject invalid values, extra keys, and default outfits.
  const creditBoundsCatalog = validateCatalogMotionV1({
    version: 1,
    generatedAt: "2026-12-01T00:00:00Z",
    pets: [
      { ...basePet, id: "min-credit-pet", unlock: { kind: "credit_unlock", credits: 1 } },
      { ...basePet, id: "max-credit-pet", unlock: { kind: "credit_unlock", credits: 10000 } },
    ],
  });
  assert.deepEqual(creditBoundsCatalog.pets[0].unlock, { kind: "credit_unlock", credits: 1 });
  assert.deepEqual(creditBoundsCatalog.pets[1].unlock, { kind: "credit_unlock", credits: 10000 });

  for (const invalidCredits of [0, -5, 1.5, 10001, "10", true]) {
    assert.throws(
      () => validateCatalogMotionV1({
        version: 1,
        generatedAt: "2026-12-01T00:00:00Z",
        pets: [{ ...basePet, unlock: { kind: "credit_unlock", credits: invalidCredits } }],
      }),
      /credits/,
    );
  }
  assert.throws(
    () => validateCatalogMotionV1({
      version: 1,
      generatedAt: "2026-12-01T00:00:00Z",
      pets: [{ ...basePet, unlock: { kind: "credit_unlock", credits: 10, currency: "USD" } }],
    }),
    /unexpected fields/,
  );
  assert.throws(
    () => validateCatalogMotionV1({
      version: 1,
      generatedAt: "2026-12-01T00:00:00Z",
      pets: [{ ...basePet, outfits: [{ id: "default", unlock: { kind: "credit_unlock", credits: 10 } }] }],
    }),
    /default outfit cannot declare an unlock/,
  );

  assert.throws(
    () => validateCatalogMotionV1({ version: 1, generatedAt: "2026-12-01T00:00:00Z", pets: [{ ...basePet, rarity: "mythic" }] }),
    /rarity/,
  );
  assert.throws(
    () => validateCatalogMotionV1({ version: 1, generatedAt: "2026-12-01T00:00:00Z", pets: [{ ...basePet, edition: "   " }] }),
    /edition/,
  );
  assert.throws(
    () => validateCatalogMotionV1({
      version: 1,
      generatedAt: "2026-12-01T00:00:00Z",
      pets: [{ ...basePet, unlock: { kind: "fetch_count", target: 0 } }],
    }),
    /target/,
  );
  assert.throws(
    () => validateCatalogMotionV1({
      version: 1,
      generatedAt: "2026-12-01T00:00:00Z",
      pets: [{
        ...basePet,
        unlock: { kind: "limited_claim", startsAt: "2026-12-31T00:00:00Z", endsAt: "2026-12-01T00:00:00Z" },
      }],
    }),
    /startsAt/,
  );
  assert.throws(
    () => validateCatalogMotionV1({
      version: 1,
      generatedAt: "2026-12-01T00:00:00Z",
      pets: [{
        ...basePet,
        outfits: [{ id: "default", unlock: { kind: "fetch_count", target: 3 } }],
      }],
    }),
    /default outfit cannot declare an unlock/,
  );
  assert.throws(
    () => validateCatalogMotionV1({
      version: 1,
      generatedAt: "2026-12-01T00:00:00Z",
      pets: [{
        ...basePet,
        outfits: [{ id: "coat" }, { id: "coat" }],
      }],
    }),
    /Duplicate motion catalog outfit id/,
  );

  // Claim windows must specify an explicit timezone (Z or +/-HH:MM).
  assert.throws(
    () => validateCatalogMotionV1({
      version: 1,
      generatedAt: "2026-12-01T00:00:00Z",
      pets: [{
        ...basePet,
        unlock: { kind: "limited_claim", endsAt: "2026-12-31T23:59:59" },
      }],
    }),
    /explicit timezone/,
  );
  assert.throws(
    () => validateCatalogMotionV1({
      version: 1,
      generatedAt: "2026-12-01T00:00:00Z",
      pets: [{
        ...basePet,
        unlock: { kind: "limited_claim", startsAt: "2026-12-01T00:00:00", endsAt: "2026-12-31T23:59:59Z" },
      }],
    }),
    /explicit timezone/,
  );

  // Outfit IDs follow wardrobe rules: allow "builtin", reject "auto" and >32-char IDs.
  const fullWardrobeOutfits = [
    { id: "default", rarity: "common" },
    { id: "builtin", rarity: "rare" },
    ...Array.from({ length: 15 }, (_, index) => ({ id: `outfit_${index + 1}`, rarity: "rare" })),
  ];
  const fullCatalog = validateCatalogMotionV1({
    version: 1,
    generatedAt: "2026-12-01T00:00:00Z",
    pets: [{ ...basePet, outfits: fullWardrobeOutfits }],
  });
  assert.equal(fullCatalog.pets[0].outfits?.length, 17);

  assert.throws(
    () => validateCatalogMotionV1({
      version: 1,
      generatedAt: "2026-12-01T00:00:00Z",
      pets: [{
        ...basePet,
        outfits: Array.from({ length: 17 }, (_, index) => ({ id: `outfit_${index + 1}` })),
      }],
    }),
    /at most 16 named outfits/,
  );
  assert.throws(
    () => validateCatalogMotionV1({
      version: 1,
      generatedAt: "2026-12-01T00:00:00Z",
      pets: [{ ...basePet, outfits: [{ id: "auto" }] }],
    }),
    /reserved/,
  );
  assert.throws(
    () => validateCatalogMotionV1({
      version: 1,
      generatedAt: "2026-12-01T00:00:00Z",
      pets: [{ ...basePet, outfits: [{ id: "a".repeat(33) }] }],
    }),
    /Invalid motion catalog outfit id/,
  );
});
