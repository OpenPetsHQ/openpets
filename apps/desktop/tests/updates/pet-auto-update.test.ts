import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { CatalogPetV2, CatalogV3Index } from "@open-pets/pet-format/catalog-validation";

import type { InstalledPetState } from "../../src/state/app-state-types.js";
import { checkAndApplyPetUpdates } from "../../src/updates/pet-auto-updater.js";
import {
  createDeferredPetRefreshQueue,
  evaluateCatalogPetUpdate,
  verifyBufferSha256,
} from "../../src/updates/pet-update-policy.js";
import type { LaneCheckContext } from "../../src/updates/update-coordinator.js";
import { UpdateStateStore } from "../../src/updates/update-state-store.js";

const sha1 = "1".repeat(64);
const sha2 = "2".repeat(64);

const makeCatalogPet = (overrides: Partial<CatalogPetV2> = {}): CatalogPetV2 => ({
  id: "mochi",
  displayName: "Mochi",
  description: "Cat",
  preview: "https://openpets.dev/pets/mochi/thumb.webp",
  zip: "https://zip.openpets.dev/pets/mochi/mochi.zip",
  revision: 1,
  zipSha256: sha1,
  ...overrides,
});

const makeInstalled = (overrides: Partial<InstalledPetState> = {}): InstalledPetState => ({
  id: "mochi",
  displayName: "Mochi",
  builtIn: false,
  protected: false,
  installed: true,
  source: {
    kind: "catalog",
    catalogVersion: 2,
    zip: "https://zip.openpets.dev/pets/mochi/mochi.zip",
    preview: "https://openpets.dev/pets/mochi/thumb.webp",
    revision: 1,
    zipSha256: sha1,
  },
  ...overrides,
});

// 1. Pure update evaluation & source-lane isolation.
{
  assert.equal(
    evaluateCatalogPetUpdate({ installed: makeInstalled({ builtIn: true }), catalogPet: makeCatalogPet(), currentAppVersion: "5.0.0" }).status,
    "ineligible",
  );
  assert.equal(
    evaluateCatalogPetUpdate({ installed: makeInstalled({ source: undefined }), catalogPet: makeCatalogPet(), currentAppVersion: "5.0.0" }).status,
    "ineligible",
  );
  assert.equal(
    evaluateCatalogPetUpdate({ installed: makeInstalled({ source: { kind: "codex", path: "/tmp/mochi" } }), catalogPet: makeCatalogPet(), currentAppVersion: "5.0.0" }).status,
    "ineligible",
  );
  assert.equal(
    evaluateCatalogPetUpdate({
      installed: makeInstalled({ source: { kind: "team", organizationId: "o", itemId: "i", artifactVersionId: "a", releaseId: "r" } }),
      catalogPet: makeCatalogPet(),
      currentAppVersion: "5.0.0",
    }).status,
    "ineligible",
  );

  // Incompatible minOpenPetsVersion is skipped cleanly.
  const incompatible = evaluateCatalogPetUpdate({
    installed: makeInstalled(),
    catalogPet: makeCatalogPet({ revision: 2, zipSha256: sha2, minOpenPetsVersion: "5.2.0" }),
    currentAppVersion: "5.0.0",
  });
  assert.equal(incompatible.status, "incompatible");

  // Matching URL, SHA, and revision -> current.
  assert.equal(
    evaluateCatalogPetUpdate({ installed: makeInstalled(), catalogPet: makeCatalogPet(), currentAppVersion: "5.0.0" }).status,
    "current",
  );

  // Changed SHA-256 -> update-available.
  const bySha = evaluateCatalogPetUpdate({
    installed: makeInstalled(),
    catalogPet: makeCatalogPet({ zipSha256: sha2 }),
    currentAppVersion: "5.0.0",
  });
  assert.equal(bySha.status, "update-available");
  if (bySha.status === "update-available") {
    assert.equal(bySha.expectedSha256, sha2);
  }

  // Advanced revision without SHA -> update-available.
  const byRev = evaluateCatalogPetUpdate({
    installed: makeInstalled(),
    catalogPet: makeCatalogPet({ revision: 2, zipSha256: undefined }),
    currentAppVersion: "5.0.0",
  });
  assert.equal(byRev.status, "update-available");

  // Wardrobe full-package URL added -> update-available using wardrobeZipSha256.
  const byWardrobe = evaluateCatalogPetUpdate({
    installed: makeInstalled(),
    catalogPet: makeCatalogPet({
      wardrobeZip: "https://zip.openpets.dev/pets/mochi/mochi-wardrobe.zip",
      wardrobeZipSha256: sha2,
    }),
    currentAppVersion: "5.0.0",
  });
  assert.equal(byWardrobe.status, "update-available");
  if (byWardrobe.status === "update-available") {
    assert.equal(byWardrobe.zipUrl, "https://zip.openpets.dev/pets/mochi/mochi-wardrobe.zip");
    assert.equal(byWardrobe.expectedSha256, sha2);
  }
}

// 2. SHA-256 verification.
{
  const payload = Buffer.from("fake-pet-zip-bytes");
  const digest = createHash("sha256").update(payload).digest("hex");
  verifyBufferSha256(payload, undefined);
  verifyBufferSha256(payload, digest);
  assert.throws(() => verifyBufferSha256(payload, "f".repeat(64)), /SHA-256/);
}

// 3. Deferred visual refresh queue.
{
  let busy = true;
  const refreshed: string[] = [];
  const queue = createDeferredPetRefreshQueue({
    isPetBusy: (petId) => busy && petId === "mochi",
    onRefresh: (petId) => refreshed.push(petId),
  });

  assert.equal(queue.requestRefresh("mochi", "background-update"), "deferred");
  assert.equal(queue.hasPending("mochi"), true);
  assert.deepEqual(refreshed, []);

  assert.deepEqual(queue.flushIfIdle(), []);
  busy = false;
  assert.deepEqual(queue.flushIfIdle(), ["mochi"]);
  assert.equal(queue.hasPending("mochi"), false);
  assert.deepEqual(refreshed, ["mochi"]);

  // Explicit user install refreshes immediately even when busy.
  busy = true;
  assert.equal(queue.requestRefresh("mochi", "install"), "refreshed");
  assert.deepEqual(refreshed, ["mochi", "mochi"]);
}

// 4. End-to-end checkAndApplyPetUpdates: generatedAt short-circuit, backoff, autoUpdatePets=false, incompatible skip.
const tempDir = mkdtempSync(join(tmpdir(), "openpets-pet-auto-update-"));
try {
  const store = new UpdateStateStore({ domainRootPath: tempDir });
  const makeContext = (
    overrides: { readonly manual?: boolean; readonly autoUpdatePets?: boolean; readonly recordFailure?: (id: string, target: string, err: string) => void } = {},
  ): LaneCheckContext => ({
    manual: overrides.manual ?? false,
    preferences: {
      autoUpdateApp: true,
      autoUpdatePlugins: true,
      autoUpdatePets: overrides.autoUpdatePets ?? true,
      appUpdateChannel: "stable",
    },
    stateStore: store,
    now: () => 50_000,
    shouldSkipBackoff: () => false,
    recordFailure: overrides.recordFailure ?? (() => undefined),
    clearFailure: () => undefined,
  });

  const makeIndex = (generatedAt: string): CatalogV3Index => ({
    version: 3,
    generatedAt,
    total: 2,
    pageSize: 20,
    search: "https://openpets.dev/pets/catalog.v3/search.json",
    filters: { categories: [] },
    pages: ["https://openpets.dev/pets/catalog.v3/page-000.json"],
  });

  let lookupCalls = 0;
  const appliedIds: string[] = [];
  const recordedFailures: string[] = [];

  const installedPets: InstalledPetState[] = [
    makeInstalled({ id: "hoodie-cat-motion", builtIn: true, protected: true, source: undefined }),
    makeInstalled({ id: "local-pet", source: undefined }),
    makeInstalled({ id: "codex-pet", source: { kind: "codex", path: "/tmp/codex" } }),
    makeInstalled({ id: "mochi" }),
    makeInstalled({
      id: "future-pet",
      source: {
        kind: "catalog",
        catalogVersion: 2,
        zip: "https://zip.openpets.dev/pets/future-pet/future-pet.zip",
        preview: "https://openpets.dev/pets/future-pet/thumb.webp",
        revision: 1,
      },
    }),
  ];

  const catalogMap = new Map<string, CatalogPetV2>([
    ["mochi", makeCatalogPet({ id: "mochi", revision: 2, zipSha256: sha2 })],
    [
      "future-pet",
      makeCatalogPet({
        id: "future-pet",
        zip: "https://zip.openpets.dev/pets/future-pet/future-pet.zip",
        revision: 2,
        minOpenPetsVersion: "5.5.0",
      }),
    ],
  ]);

  // autoUpdatePets=false reports available without applying or caching generatedAt.
  const notifyOnly = await checkAndApplyPetUpdates(makeContext({ autoUpdatePets: false }), {
    currentAppVersion: "5.0.0",
    getInstalledPets: () => installedPets,
    fetchFreshCatalogIndex: async () => makeIndex("2026-12-11T10:00:00Z"),
    lookupCatalogPetsByIds: async (ids) => {
      lookupCalls += 1;
      assert.deepEqual(ids, ["mochi", "future-pet"], "must only look up catalog-installed pets");
      return catalogMap;
    },
    applyPetUpdate: async (petId) => {
      appliedIds.push(petId);
    },
  });
  assert.equal(notifyOnly.state, "available");
  assert.deepEqual(notifyOnly.availableIds, ["mochi"]);
  assert.equal(appliedIds.length, 0);
  assert.equal(store.read().lastPetCatalogGeneratedAt, undefined, "must not stamp generatedAt while updates remain pending");

  // Explicit manual "Update pets" (forceApply: true) applies available updates even while autoUpdatePets is off!
  const forcedApplyIds: string[] = [];
  const forcedResult = await checkAndApplyPetUpdates(
    makeContext({ autoUpdatePets: false, manual: true }),
    {
      currentAppVersion: "5.0.0",
      getInstalledPets: () => installedPets,
      fetchFreshCatalogIndex: async () => makeIndex("2026-12-11T10:00:00Z"),
      lookupCatalogPetsByIds: async () => catalogMap,
      applyPetUpdate: async (petId) => {
        forcedApplyIds.push(petId);
      },
    },
    { forceApply: true },
  );
  assert.equal(forcedResult.state, "updated");
  assert.deepEqual(forcedApplyIds, ["mochi"]);
  const failedApply = await checkAndApplyPetUpdates(
    makeContext({ autoUpdatePets: false, manual: true }),
    {
      currentAppVersion: "5.0.0",
      getInstalledPets: () => installedPets,
      fetchFreshCatalogIndex: async () => makeIndex("2026-12-11T10:00:00Z"),
      lookupCatalogPetsByIds: async () => catalogMap,
      applyPetUpdate: async () => {
        throw new Error("Checksum verification failed.");
      },
    },
    { forceApply: true },
  );
  assert.deepEqual(failedApply.availableIds, ["mochi"]);
  assert.deepEqual(failedApply.failures, [{ petId: "mochi", reason: "Checksum verification failed." }]);
  recordedFailures.length = 0;
  // Reset cached generatedAt so the subsequent autoUpdatePets=true test exercises normal flow cleanly.
  store.write({ version: 1, backoff: {} });

  // autoUpdatePets=true applies mochi (deferred refresh), skips incompatible future-pet with 0 failures, and stamps generatedAt.
  const applied = await checkAndApplyPetUpdates(
    makeContext({
      autoUpdatePets: true,
      recordFailure: (id) => recordedFailures.push(id),
    }),
    {
      currentAppVersion: "5.0.0",
      getInstalledPets: () => installedPets,
      fetchFreshCatalogIndex: async () => makeIndex("2026-12-11T10:00:00Z"),
      lookupCatalogPetsByIds: async () => {
        lookupCalls += 1;
        return catalogMap;
      },
      applyPetUpdate: async (petId) => {
        appliedIds.push(petId);
        return { deferred: true };
      },
    },
  );
  assert.equal(applied.state, "updated");
  assert.deepEqual(applied.updatedIds, ["mochi"]);
  assert.deepEqual(applied.deferredIds, ["mochi"]);
  assert.deepEqual(recordedFailures, [], "incompatible minOpenPetsVersion must not record failure backoff");
  assert.ok(store.read().lastPetCatalogGeneratedAt?.startsWith("2026-12-11T10:00:00Z|5.0.0|"));

  // Next background check with same generatedAt AND same app version short-circuits BEFORE lookupCatalogPetsByIds!
  const beforeCalls = lookupCalls;
  const shortCircuited = await checkAndApplyPetUpdates(makeContext({ manual: false }), {
    currentAppVersion: "5.0.0",
    getInstalledPets: () => installedPets,
    fetchFreshCatalogIndex: async () => makeIndex("2026-12-11T10:00:00Z"),
    lookupCatalogPetsByIds: async () => {
      lookupCalls += 1;
      return catalogMap;
    },
    applyPetUpdate: async () => undefined,
  });
  assert.equal(shortCircuited.state, "current");
  assert.equal(lookupCalls, beforeCalls, "unchanged generatedAt and app version must short-circuit page fetches");

  // After OpenPets upgrades to 5.5.0, the same generatedAt MUST re-check so future-pet becomes eligible!
  const afterUpgrade = await checkAndApplyPetUpdates(makeContext({ manual: false }), {
    currentAppVersion: "5.5.0",
    getInstalledPets: () => installedPets,
    fetchFreshCatalogIndex: async () => makeIndex("2026-12-11T10:00:00Z"),
    lookupCatalogPetsByIds: async () => {
      lookupCalls += 1;
      return catalogMap;
    },
    applyPetUpdate: async (petId) => {
      appliedIds.push(petId);
    },
  });
  assert.ok(afterUpgrade.updatedIds.includes("future-pet"), "app upgrade must invalidate cached generatedAt so newly compatible pets update");

  // Manual check bypasses generatedAt short-circuit!
  const beforeManualCalls = lookupCalls;
  await checkAndApplyPetUpdates(makeContext({ manual: true }), {
    currentAppVersion: "5.5.0",
    getInstalledPets: () => installedPets,
    fetchFreshCatalogIndex: async () => makeIndex("2026-12-11T10:00:00Z"),
    lookupCatalogPetsByIds: async () => {
      lookupCalls += 1;
      return new Map();
    },
    applyPetUpdate: async () => undefined,
  });
  assert.equal(lookupCalls, beforeManualCalls + 1, "manual check must bypass generatedAt short-circuit");
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

console.log("Pet auto-update Phase 4 behavior verified.");
