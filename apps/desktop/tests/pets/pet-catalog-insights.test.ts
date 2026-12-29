import assert from "node:assert/strict";
import test from "node:test";

import {
  buildCreatorProfileUrl,
  createPetCatalogInsightsClient,
  extractCatalogInsightsSlug,
  parseInsightsSummary,
} from "../../src/pets/pet-catalog-insights.js";
import {
  catalogClassicExploreAnimations,
  formatCompactCount,
  formatPackageSize,
  getInstallProgressForPet,
  lookupCatalogPetInsights,
  petAuthorName,
  shouldShowPackageSize,
  sortCatalogPets,
} from "../../src/renderer/src/pets/pet-browser-helpers.js";
import { normalizePetRatingTags } from "../../src/pets/pet-rating-contract.js";

test("parseInsightsSummary keeps valid catalog entries and degrades cleanly on malformed payloads", () => {
  assert.deepEqual(parseInsightsSummary(null), { available: false, items: {} });
  assert.deepEqual(parseInsightsSummary({ available: false, items: [] }), { available: false, items: {} });

  const parsed = parseInsightsSummary({
    available: true,
    items: [
      {
        source: "catalog",
        petId: "winter-workshop-wick-openpets",
        downloads: 1240,
        views: 8300,
        hearts: 94,
        creator: { id: "x:openpets", name: "openpets", url: "https://x.com/openpets" },
      },
      {
        source: "studio",
        petId: "community-only",
        downloads: 50,
        views: 200,
        hearts: 10,
        creator: null,
      },
      {
        source: "catalog",
        petId: "../bad-id",
        downloads: 99,
        views: 99,
        hearts: 99,
        creator: null,
      },
    ],
  });

  assert.equal(parsed.available, true);
  assert.deepEqual(Object.keys(parsed.items), ["winter-workshop-wick-openpets"]);
  assert.deepEqual(parsed.items["winter-workshop-wick-openpets"], {
    downloads: 1240,
    views: 8300,
    hearts: 94,
    ratingAverage: null,
    ratingCount: 0,
    ratingDistribution: [0, 0, 0, 0, 0],
    topTags: [],
    creator: { id: "x:openpets", name: "openpets", url: "https://x.com/openpets" },
  });
});

test("insights client caches summary, degrades offline, and deduplicates view pings per session", async () => {
  let summaryCalls = 0;
  let viewCalls = 0;
  let clock = 1_000;

  const client = createPetCatalogInsightsClient({
    origin: () => "https://studio-api.openpets.dev",
    now: () => clock,
    sessionId: "test-session",
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.endsWith("/api/insights/summary?period=all")) {
        summaryCalls += 1;
        return new Response(JSON.stringify({
          available: true,
          items: [
            { source: "catalog", petId: "fox-openpets", downloads: 42, views: 100, hearts: 7, creator: null },
          ],
        }), { status: 200 });
      }
      if (url.endsWith("/api/insights/views") && init?.method === "POST") {
        viewCalls += 1;
        return new Response(JSON.stringify({ counted: true }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    },
  });

  const first = await client.getSummary();
  const second = await client.getSummary();
  assert.equal(summaryCalls, 1);
  assert.equal(first.items["fox-openpets"]?.downloads, 42);
  assert.equal(second.items["fox-openpets"]?.hearts, 7);

  // Cache expires after 5 minutes.
  clock += 6 * 60_000;
  await client.getSummary();
  assert.equal(summaryCalls, 2);

  assert.equal(await client.recordView("fox-openpets"), true);
  assert.equal(await client.recordView("fox-openpets"), false);
  assert.equal(viewCalls, 1);

  const offlineClient = createPetCatalogInsightsClient({
    origin: () => "https://studio-api.openpets.dev",
    fetchImpl: async () => {
      throw new Error("network down");
    },
  });
  assert.deepEqual(await offlineClient.getSummary(), { available: false, items: {} });
  assert.equal(await offlineClient.recordView("fox-openpets"), false);
});

test("slug extraction, creator URLs, size visibility, sorting, and install progress behave as expected", () => {
  assert.equal(
    extractCatalogInsightsSlug({
      id: "winter-workshop-wick",
      zip: "https://zip.openpets.dev/pets/winter-workshop-wick-openpets/winter-workshop-wick.zip",
    }),
    "winter-workshop-wick-openpets",
  );
  assert.equal(extractCatalogInsightsSlug({ id: "cloud-fox-motion" }), "cloud-fox-motion");

  assert.equal(buildCreatorProfileUrl("github:alvin"), "https://openpets.dev/creators/github%3Aalvin");
  assert.throws(() => buildCreatorProfileUrl("https://evil.example"), /Invalid creator id/);

  assert.equal(formatCompactCount(95), "95");
  assert.equal(formatCompactCount(1250), "1.3k");
  assert.equal(formatCompactCount(14_400), "14k");
  assert.equal(formatPackageSize(140_509_184), "134 MB");
  assert.equal(formatPackageSize(8_500_000), "8.1 MB");
  assert.equal(shouldShowPackageSize({ format: "classic", zipBytes: 180_000 }), false);
  assert.equal(shouldShowPackageSize({ format: "motion", zipBytes: 4_000_000 }), true);
  assert.equal(shouldShowPackageSize({ format: "classic", zipBytes: 8_000_000 }), true);

  const insights = parseInsightsSummary({
    available: true,
    items: [
      { source: "catalog", petId: "alpha-openpets", downloads: 10, views: 50, hearts: 20, creator: null },
      { source: "catalog", petId: "beta-openpets", downloads: 500, views: 900, hearts: 2, creator: null },
    ],
  });
  const pets = [
    { id: "alpha", zip: "https://zip.openpets.dev/pets/alpha-openpets/alpha.zip", createdAt: "2026-10-01T00:00:00Z" },
    { id: "beta", zip: "https://zip.openpets.dev/pets/beta-openpets/beta.zip", createdAt: "2026-12-01T00:00:00Z" },
  ];

  assert.deepEqual(
    sortCatalogPets(pets, "downloads", (pet) => lookupCatalogPetInsights(pet, insights), (pet) => pet.createdAt).map((pet) => pet.id),
    ["beta", "alpha"],
  );
  assert.deepEqual(
    sortCatalogPets(pets, "popular", (pet) => lookupCatalogPetInsights(pet, insights), (pet) => pet.createdAt).map((pet) => pet.id),
    ["beta", "alpha"],
  );
  assert.deepEqual(
    sortCatalogPets(pets, "loved", (pet) => lookupCatalogPetInsights(pet, insights), (pet) => pet.createdAt).map((pet) => pet.id),
    ["alpha", "beta"],
  );
  assert.deepEqual(
    sortCatalogPets(pets, "newest", (pet) => lookupCatalogPetInsights(pet, insights), (pet) => pet.createdAt).map((pet) => pet.id),
    ["beta", "alpha"],
  );

  const progress = getInstallProgressForPet(
    { petId: "cloud-fox", phase: "downloading", receivedBytes: 50_000_000, totalBytes: 100_000_000 },
    "cloud-fox",
  );
  assert.equal(progress.active, true);
  assert.equal(progress.percent, 50);
  assert.equal(progress.receivedLabel, "48 MB");
  assert.equal(progress.totalLabel, "95 MB");
  assert.equal(getInstallProgressForPet({ petId: "other", phase: "downloading" }, "cloud-fox").active, false);
  assert.equal(catalogClassicExploreAnimations.length, 9);
});

test("insights client syncs device-keyed hearts and updates cached counts", async () => {
  const client = createPetCatalogInsightsClient({
    origin: () => "https://studio-api.openpets.dev",
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.endsWith("/api/insights/summary?period=all")) {
        return new Response(JSON.stringify({
          available: true,
          items: [{ source: "catalog", petId: "fox-openpets", downloads: 10, views: 20, hearts: 4, creator: null }],
        }), { status: 200 });
      }
      if (url.endsWith("/api/insights/pets/catalog/fox-openpets/device-heart") && init?.method === "PUT") {
        const body = JSON.parse(String(init.body));
        return new Response(JSON.stringify({ hearted: body.on, hearts: body.on ? 5 : 4 }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    },
  });

  await client.getSummary();
  const hearted = await client.setDeviceHeart("fox-openpets", "desktop-device-token-123456", true);
  assert.deepEqual(hearted, { synced: true, hearts: 5 });
  assert.equal((await client.getSummary()).items["fox-openpets"]?.hearts, 5);

  const rejectedShort = await client.setDeviceHeart("fox-openpets", "too-short", true);
  assert.deepEqual(rejectedShort, { synced: false });
});

test("paw ratings normalize tags, rank with Bayesian smoothing, and sync via device-rating", async () => {
  assert.deepEqual(
    normalizePetRatingTags(["smooth_motion", "cozy_vibe", "smooth_motion", "bogus", "expressive", "coding_buddy"]),
    ["smooth_motion", "cozy_vibe", "expressive"],
  );

  const insights = parseInsightsSummary({
    available: true,
    items: [
      {
        source: "catalog",
        petId: "steady-openpets",
        downloads: 100,
        views: 200,
        hearts: 10,
        ratingAverage: 4.8,
        ratingCount: 10,
        ratingDistribution: [0, 0, 0, 2, 8],
        topTags: [{ id: "smooth_motion", count: 6 }],
        creator: null,
      },
      {
        source: "catalog",
        petId: "onevote-openpets",
        downloads: 10,
        views: 20,
        hearts: 1,
        ratingAverage: 5,
        ratingCount: 1,
        ratingDistribution: [0, 0, 0, 0, 1],
        topTags: [{ id: "cozy_vibe", count: 1 }],
        creator: null,
      },
    ],
  });

  const pets = [
    { id: "onevote", zip: "https://zip.openpets.dev/pets/onevote-openpets/onevote.zip" },
    { id: "steady", zip: "https://zip.openpets.dev/pets/steady-openpets/steady.zip" },
  ];
  assert.deepEqual(
    sortCatalogPets(pets, "rated", (pet) => lookupCatalogPetInsights(pet, insights), () => undefined).map((pet) => pet.id),
    ["steady", "onevote"],
  );

  const client = createPetCatalogInsightsClient({
    origin: () => "https://studio-api.openpets.dev",
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.endsWith("/api/insights/summary?period=all")) {
        return new Response(JSON.stringify({
          available: true,
          items: [
            {
              source: "catalog",
              petId: "fox-openpets",
              downloads: 10,
              views: 20,
              hearts: 4,
              ratingAverage: null,
              ratingCount: 0,
              ratingDistribution: [0, 0, 0, 0, 0],
              topTags: [],
              creator: null,
            },
          ],
        }), { status: 200 });
      }
      if (url.endsWith("/api/insights/pets/catalog/fox-openpets/device-rating") && init?.method === "PUT") {
        const body = JSON.parse(String(init.body));
        const cleared = body.paws === null;
        return new Response(JSON.stringify({
          rating: cleared ? null : { paws: body.paws, tags: body.tags },
          summary: cleared
            ? { average: null, count: 0, distribution: [0, 0, 0, 0, 0], topTags: [] }
            : { average: body.paws, count: 1, distribution: [0, 0, 0, 0, 1], topTags: [{ id: "cozy_vibe", count: 1 }] },
        }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    },
  });

  await client.getSummary();
  const rated = await client.setDeviceRating("fox-openpets", "desktop-device-token-123456", 5, ["cozy_vibe"]);
  assert.equal(rated.synced, true);
  assert.equal(rated.summary?.average, 5);
  assert.equal((await client.getSummary()).items["fox-openpets"]?.ratingCount, 1);

  const cleared = await client.setDeviceRating("fox-openpets", "desktop-device-token-123456", null);
  assert.equal(cleared.synced, true);
  assert.equal((await client.getSummary()).items["fox-openpets"]?.ratingCount, 0);

  const rejectedInvalid = await client.setDeviceRating("fox-openpets", "desktop-device-token-123456", 6, []);
  assert.deepEqual(rejectedInvalid, { synced: false });
});

test("a pet card credits the known creator, then the catalog author, then OpenPets for its own pets", () => {
  const creator = { id: "ada", name: "Ada", url: "https://openpets.dev/creators/ada" };
  const stats = { downloads: 1, views: 1, hearts: 0, creator };
  assert.equal(petAuthorName({ stats, author: "some-owner", original: true }), "Ada");
  assert.equal(petAuthorName({ stats: { ...stats, creator: null }, author: "some-owner" }), "some-owner");
  assert.equal(petAuthorName({ original: true }), "OpenPets");
  assert.equal(petAuthorName({ builtIn: true }), "OpenPets");
  assert.equal(petAuthorName({}), null);
});
