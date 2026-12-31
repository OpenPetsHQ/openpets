import assert from "node:assert/strict";

import type { CatalogPetV2 } from "@open-pets/pet-format/catalog-validation";
import {
  emptyMotionLocalProgress,
  motionOutfitUnlockKey,
  motionPetUnlockKey,
  type MotionLocalProgress,
} from "@open-pets/pet-format/motion-unlocks";

import type { CachedMotionCatalogMeta, InstalledPetState, PersistedMotionUnlockedRecord } from "../../src/state/app-state-types.js";
import { normalizeInstalledPetCatalogMeta, normalizeMotionProgress } from "../../src/state/motion-progress-core.js";
import { createMotionUnlocksService, type MotionUnlocksChangeEvent } from "../../src/studio/motion-unlocks-service.js";
import { createStudioClient } from "../../src/studio/studio-client.js";
import { parseFeedMoment, parseStudioMotionUnlocksSnapshot } from "../../src/studio/studio-contract.js";
import type { StudioSessionStore } from "../../src/studio/studio-session.js";

function createFakeSession(initial: { readonly token: string | null; readonly userId: string | null }): {
  readonly store: StudioSessionStore;
  setAccount: (token: string | null, userId: string | null) => void;
} {
  let token = initial.token;
  let userId = initial.userId;
  const listeners = new Set<() => void>();
  const store: StudioSessionStore = {
    isEncryptionAvailable: () => true,
    getToken: () => token,
    getCachedUser: () => (userId
      ? { id: userId, username: userId, displayName: userId, avatarUrl: null, admin: false }
      : null),
    save: () => {},
    updateUser: () => {},
    updateUserIfTokenMatches: () => false,
    clear: () => {
      token = null;
      userId = null;
    },
    clearIfTokenMatches: () => false,
    beginDesktopOAuth: () => ({
      codeVerifier: "v",
      codeChallenge: "c",
      nonce: "n",
      expiresAt: Date.now() + 60_000,
    }),
    consumeDesktopOAuth: () => null,
    clearDesktopOAuth: () => {},
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
  return {
    store,
    setAccount(nextToken, nextUserId) {
      token = nextToken;
      userId = nextUserId;
    },
  };
}

function makeHarness(options: {
  readonly catalog: readonly CatalogPetV2[];
  readonly installed?: readonly InstalledPetState[];
  readonly nowMs?: number;
  readonly studioToken?: string | null;
  readonly studioUserId?: string | null;
  readonly studioResponses?: {
    getUnlocks?: () => Response;
    claimUnlock?: (targetKey: string) => Response;
    purchaseUnlock?: (targetKey: string) => Response;
  };
}) {
  let fetchRounds = 0;
  const localRecords: Record<string, PersistedMotionUnlockedRecord> = {};
  const accountRecords: Record<string, Record<string, PersistedMotionUnlockedRecord>> = {};
  const cachedMeta = new Map<string, CachedMotionCatalogMeta>();
  const events: MotionUnlocksChangeEvent[] = [];
  let celebrated = 0;
  let nowMs = options.nowMs ?? Date.parse("2026-12-16T10:00:00Z");

  const session = createFakeSession({
    token: options.studioToken ?? null,
    userId: options.studioUserId ?? null,
  });

  const client = createStudioClient({
    origin: () => "https://studio-api.openpets.dev",
    fetchImpl: async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/api/motion-unlocks") && (init?.method ?? "GET") === "GET") {
        return options.studioResponses?.getUnlocks?.() ?? new Response(JSON.stringify({
          signedIn: true,
          votedRoundIds: [],
          voteCount: 0,
          challengeWonSlugs: [],
          claimedKeys: {},
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.endsWith("/api/motion-unlocks/claim") && init?.method === "POST") {
        const body = JSON.parse(String(init.body ?? "{}")) as { targetKey: string };
        return options.studioResponses?.claimUnlock?.(body.targetKey) ?? new Response(JSON.stringify({
          signedIn: true,
          votedRoundIds: [],
          voteCount: 0,
          challengeWonSlugs: [],
          claimedKeys: { [body.targetKey]: new Date(nowMs).toISOString() },
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.endsWith("/api/motion-unlocks/purchase") && init?.method === "POST") {
        const body = JSON.parse(String(init.body ?? "{}")) as { targetKey: string };
        return options.studioResponses?.purchaseUnlock?.(body.targetKey) ?? new Response(JSON.stringify({
          unlocks: {
            signedIn: true,
            votedRoundIds: [],
            voteCount: 0,
            challengeWonSlugs: [],
            claimedKeys: { [body.targetKey]: new Date(nowMs).toISOString() },
            claimedReasons: { [body.targetKey]: "credit_unlock" },
          },
          credits: { balance: 75 },
          alreadyOwned: false,
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({ detail: "not found" }), { status: 404 });
    },
  });

  const getLocalProgress = (activeAccountId?: string | null): MotionLocalProgress => {
    const filtered: Record<string, { readonly targetKey: string; readonly unlockedAt: string; readonly reason: PersistedMotionUnlockedRecord["reason"] }> = {};
    for (const [key, rec] of Object.entries(localRecords)) {
      filtered[key] = { targetKey: rec.targetKey, unlockedAt: rec.unlockedAt, reason: rec.reason };
    }
    if (activeAccountId) {
      for (const [key, rec] of Object.entries(accountRecords[activeAccountId] ?? {})) {
        filtered[key] = { targetKey: rec.targetKey, unlockedAt: rec.unlockedAt, reason: rec.reason };
      }
    }
    return { fetchRounds, unlockedRecords: filtered };
  };

  const service = createMotionUnlocksService({
    getMotionCatalog: async () => options.catalog,
    getInstalledPets: () => options.installed ?? [],
    getMotionLocalProgress: getLocalProgress,
    incrementMotionFetchRounds: () => { fetchRounds += 1; },
    recordUnlockedMotionRecords: (next) => {
      for (const rec of next) {
        if (rec.reason === "fetch_count") {
          if (!localRecords[rec.targetKey]) localRecords[rec.targetKey] = rec;
        } else if (rec.accountId) {
          const bucket = accountRecords[rec.accountId] ?? {};
          if (!bucket[rec.targetKey]) bucket[rec.targetKey] = rec;
          accountRecords[rec.accountId] = bucket;
        }
      }
    },
    getInstalledPetCatalogMeta: (petId) => cachedMeta.get(petId),
    setInstalledPetCatalogMeta: (petId, meta) => {
      if (meta) cachedMeta.set(petId, meta);
      else cachedMeta.delete(petId);
    },
    getStudioSession: () => session.store,
    getStudioClient: () => client,
    celebrateActiveCompanion: () => { celebrated += 1; },
    now: () => nowMs,
  });

  service.subscribe((event) => events.push(event));

  return {
    service,
    session,
    events,
    cachedMeta,
    accountRecords,
    get celebrated() { return celebrated; },
    setNow(value: number) { nowMs = value; },
  };
}

async function testFetchUnlocksAndCelebration(): Promise<void> {
  const fetchPet: CatalogPetV2 = {
    id: "fetch-pup-motion",
    displayName: "Fetch Pup",
    description: "Loves playing fetch.",
    preview: "https://openpets.dev/pets/fetch-pup-motion/thumb.webp",
    zip: "https://zip.openpets.dev/pets/fetch-pup-motion/fetch-pup-motion.zip",
    format: "motion",
    rarity: "rare",
    unlock: { kind: "fetch_count", target: 2 },
  };
  const hoodieCat: CatalogPetV2 = {
    id: "hoodie-cat-motion",
    displayName: "Hoodie Cat",
    description: "Cozy cat.",
    preview: "https://openpets.dev/pets/hoodie-cat-motion/thumb.webp",
    zip: "https://zip.openpets.dev/pets/hoodie-cat-motion/hoodie-cat-motion.zip",
    format: "motion",
    outfits: [
      { id: "star-coat", rarity: "rare", unlock: { kind: "fetch_count", target: 2 } },
    ],
  };

  const harness = makeHarness({
    catalog: [fetchPet, hoodieCat],
    installed: [{
      id: "hoodie-cat-motion",
      displayName: "Hoodie Cat",
      builtIn: true,
      protected: true,
      installed: true,
    }],
  });

  await harness.service.getSnapshot();
  assert.equal(harness.service.isOutfitUnlocked("hoodie-cat-motion", "default"), true);
  assert.equal(harness.service.isOutfitUnlocked("hoodie-cat-motion", "star-coat"), false);
  await assert.rejects(() => harness.service.assertMotionPetUnlocked(fetchPet), /unlock requirement/);

  const afterOne = await harness.service.recordFetchRoundCompleted();
  assert.equal(afterOne.localProgress.fetchRounds, 1);
  assert.equal(afterOne.targets[motionPetUnlockKey("fetch-pup-motion")]?.unlocked, false);
  assert.equal(harness.celebrated, 0);

  const afterTwo = await harness.service.recordFetchRoundCompleted();
  assert.equal(afterTwo.localProgress.fetchRounds, 2);
  assert.equal(afterTwo.targets[motionPetUnlockKey("fetch-pup-motion")]?.unlocked, true);
  assert.equal(afterTwo.targets[motionPetUnlockKey("fetch-pup-motion")]?.provenance?.reason, "fetch_count");
  assert.equal(afterTwo.newlyUnlocked.length, 2);
  assert.equal(harness.celebrated, 1);
  assert.equal(harness.service.isOutfitUnlocked("hoodie-cat-motion", "star-coat"), true);
  assert.deepEqual(harness.events.at(-1)?.affectedInstalledPetIds, ["hoodie-cat-motion"]);
  await harness.service.assertMotionPetUnlocked(fetchPet);
}

async function testStudioClaimAndAccountIsolation(): Promise<void> {
  const dropPet: CatalogPetV2 = {
    id: "launch-fox-motion",
    displayName: "Launch Fox",
    description: "v5 Launch Edition.",
    preview: "https://openpets.dev/pets/launch-fox-motion/thumb.webp",
    zip: "https://zip.openpets.dev/pets/launch-fox-motion/launch-fox-motion.zip",
    format: "motion",
    rarity: "epic",
    edition: "v5 Launch",
    unlock: { kind: "limited_claim", endsAt: "2026-12-31T23:59:59Z" },
  };
  const claimKey = motionPetUnlockKey(dropPet.id);
  const claimsByUser = new Map<string, Record<string, string>>();

  const harness = makeHarness({
    catalog: [dropPet],
    studioToken: "tok-a",
    studioUserId: "user-a",
    studioResponses: {
      getUnlocks: () => {
        const currentUser = harness.session.store.getCachedUser()?.id ?? "";
        return new Response(JSON.stringify({
          signedIn: true,
          votedRoundIds: [],
          voteCount: 0,
          challengeWonSlugs: [],
          claimedKeys: claimsByUser.get(currentUser) ?? {},
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      },
      claimUnlock: (targetKey) => {
        const currentUser = harness.session.store.getCachedUser()?.id ?? "";
        const next = { ...(claimsByUser.get(currentUser) ?? {}), [targetKey]: "2026-12-16T10:00:00Z" };
        claimsByUser.set(currentUser, next);
        return new Response(JSON.stringify({
          signedIn: true,
          votedRoundIds: [],
          voteCount: 0,
          challengeWonSlugs: [],
          claimedKeys: next,
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      },
    },
  });

  const before = await harness.service.getSnapshot();
  assert.equal(before.targets[claimKey]?.status, "claimable");
  await assert.rejects(() => harness.service.assertMotionPetUnlocked(dropPet), /Claim Launch Fox/);

  const claimed = await harness.service.claimUnlock(claimKey);
  assert.equal(claimed.ok, true);
  if (claimed.ok) {
    assert.equal(claimed.data.targets[claimKey]?.unlocked, true);
    assert.equal(claimed.data.targets[claimKey]?.provenance?.reason, "limited_claim");
  }
  await harness.service.assertMotionPetUnlocked(dropPet);

  // Switching to another Studio account on the same machine must NOT inherit User A's claim.
  harness.session.setAccount("tok-b", "user-b");
  harness.service.onStudioSessionChanged();
  const userBSnap = await harness.service.getSnapshot({ refreshStudio: true });
  assert.equal(userBSnap.targets[claimKey]?.unlocked, false);
  assert.equal(userBSnap.targets[claimKey]?.status, "claimable");

  // User B claiming the same target must NOT overwrite User A's offline saved record.
  const userBClaim = await harness.service.claimUnlock(claimKey);
  assert.equal(userBClaim.ok, true);

  // Returning to User A offline still remembers User A's saved unlock.
  harness.session.setAccount("tok-a", "user-a");
  harness.service.onStudioSessionChanged();
  assert.equal(harness.service.isOutfitUnlocked("launch-fox-motion", "default"), true);
  const userASnap = await harness.service.getSnapshot({ refreshStudio: false });
  assert.equal(userASnap.targets[claimKey]?.unlocked, true);
}

async function testStaleGetCannotOverwriteConfirmedClaimAndWarmupEnforcesLocks(): Promise<void> {
  const dropPet: CatalogPetV2 = {
    id: "drop-cat-motion",
    displayName: "Drop Cat",
    description: "Timed drop.",
    preview: "https://openpets.dev/pets/drop-cat-motion/thumb.webp",
    zip: "https://zip.openpets.dev/pets/drop-cat-motion/drop-cat-motion.zip",
    format: "motion",
    rarity: "epic",
    unlock: { kind: "limited_claim", endsAt: "2026-12-31T23:59:59Z" },
    outfits: [
      { id: "secret-cape", rarity: "legendary", unlock: { kind: "limited_claim", endsAt: "2026-12-31T23:59:59Z" } },
    ],
  };
  const claimKey = motionPetUnlockKey(dropPet.id);
  const staleGetGate: { resolve?: (res: Response) => void } = {};
  let getCount = 0;

  let fetchRounds = 0;
  const localRecords: Record<string, PersistedMotionUnlockedRecord> = {};
  const byAccount: Record<string, Record<string, PersistedMotionUnlockedRecord>> = {};
  const cachedMeta = new Map<string, CachedMotionCatalogMeta>();
  const events: MotionUnlocksChangeEvent[] = [];
  const session = createFakeSession({ token: "tok-a", userId: "user-a" });

  const client = createStudioClient({
    origin: () => "https://studio-api.openpets.dev",
    fetchImpl: async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/api/motion-unlocks") && (init?.method ?? "GET") === "GET") {
        getCount += 1;
        if (getCount === 1) {
          return await new Promise<Response>((resolve) => { staleGetGate.resolve = resolve; });
        }
        return new Response(JSON.stringify({
          signedIn: true,
          votedRoundIds: [],
          voteCount: 0,
          challengeWonSlugs: [],
          claimedKeys: { [claimKey]: "2026-12-16T10:00:00Z" },
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.endsWith("/api/motion-unlocks/claim") && init?.method === "POST") {
        const body = JSON.parse(String(init.body ?? "{}")) as { targetKey: string };
        return new Response(JSON.stringify({
          signedIn: true,
          votedRoundIds: [],
          voteCount: 0,
          challengeWonSlugs: [],
          claimedKeys: { [body.targetKey]: "2026-12-16T10:00:00Z" },
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({ detail: "not found" }), { status: 404 });
    },
  });

  let catalogPets: CatalogPetV2[] = [dropPet];
  const service = createMotionUnlocksService({
    getMotionCatalog: async () => catalogPets,
    getInstalledPets: () => [{
      id: "drop-cat-motion",
      displayName: "Drop Cat",
      builtIn: false,
      protected: false,
      installed: true,
      source: { kind: "catalog", catalogVersion: 2, zip: dropPet.zip, preview: dropPet.preview },
    }],
    getMotionLocalProgress: (accountId) => ({
      fetchRounds,
      unlockedRecords: {
        ...localRecords,
        ...(accountId ? (byAccount[accountId] ?? {}) : {}),
      },
    }),
    incrementMotionFetchRounds: () => { fetchRounds += 1; },
    recordUnlockedMotionRecords: (recs) => {
      for (const rec of recs) {
        if (rec.reason === "fetch_count") localRecords[rec.targetKey] = rec;
        else if (rec.accountId) {
          byAccount[rec.accountId] = { ...(byAccount[rec.accountId] ?? {}), [rec.targetKey]: rec };
        }
      }
    },
    getInstalledPetCatalogMeta: (petId) => cachedMeta.get(petId),
    setInstalledPetCatalogMeta: (petId, meta) => {
      if (meta) cachedMeta.set(petId, meta);
      else cachedMeta.delete(petId);
    },
    getStudioSession: () => session.store,
    getStudioClient: () => client,
    now: () => Date.parse("2026-12-16T10:00:00Z"),
  });
  service.subscribe((event) => events.push(event));

  // Start a slow pre-claim GET, then claim two targets concurrently before it finishes.
  const outfitClaimKey = motionOutfitUnlockKey(dropPet.id, "secret-cape");
  const slowGet = service.getSnapshot({ refreshStudio: true });
  const claimPetPromise = service.claimUnlock(claimKey);
  const claimOutfitPromise = service.claimUnlock(outfitClaimKey);
  await new Promise((resolve) => setTimeout(resolve, 10));
  staleGetGate.resolve?.(new Response(JSON.stringify({
    signedIn: true,
    votedRoundIds: [],
    voteCount: 0,
    challengeWonSlugs: [],
    claimedKeys: {},
  }), { status: 200, headers: { "Content-Type": "application/json" } }));

  const [claimedPet, claimedOutfit] = await Promise.all([claimPetPromise, claimOutfitPromise, slowGet]);
  assert.equal(claimedPet.ok, true);
  assert.equal(claimedOutfit.ok, true);
  if (claimedPet.ok) {
    assert.equal(claimedPet.data.targets[claimKey]?.unlocked, true);
  }
  if (claimedOutfit.ok) {
    assert.equal(claimedOutfit.data.targets[outfitClaimKey]?.unlocked, true);
  }
  assert.equal(service.isOutfitUnlocked("drop-cat-motion", "secret-cape"), true);
  // Warmup populates catalog outfit locks for upgraded pets without cached meta.
  await service.warmUp();
  assert.ok(events.some((event) => event.affectedInstalledPetIds.includes("drop-cat-motion")));

  // Updating an installed pet's catalog metadata refreshes outfit locks immediately
  // (e.g., when a pet update removes an outfit's unlock rule).
  const updatedPet: CatalogPetV2 = {
    ...dropPet,
    revision: 2,
    outfits: [
      { id: "secret-cape", rarity: "legendary" },
      { id: "new-locked-hat", rarity: "epic", unlock: { kind: "fetch_count", target: 9 } },
    ],
  };
  service.syncCatalogPet(updatedPet);
  assert.equal(service.isOutfitUnlocked("drop-cat-motion", "secret-cape"), true);
  assert.equal(service.isOutfitUnlocked("drop-cat-motion", "new-locked-hat"), false);

  // A subsequent snapshot reading a stale lower-revision catalog must NOT overwrite
  // the freshly synced pet's updated outfit rules.
  await service.getSnapshot({ refreshStudio: false });
  assert.equal(service.isOutfitUnlocked("drop-cat-motion", "secret-cape"), true);
  assert.equal(service.isOutfitUnlocked("drop-cat-motion", "new-locked-hat"), false);

  // Once the live catalog catches up to the same revision (e.g., after a metadata-only
  // rule change), drop the install-time override so refreshed unlock rules apply.
  catalogPets = [{
    ...updatedPet,
    outfits: [
      { id: "secret-cape", rarity: "legendary" },
      { id: "new-locked-hat", rarity: "epic" },
    ],
  }];
  await service.getSnapshot({ refreshStudio: false });
  assert.equal(service.isOutfitUnlocked("drop-cat-motion", "new-locked-hat"), true);
}

async function testCustomPetsNeverLockedAndContractParsing(): Promise<void> {
  const customPet: InstalledPetState = {
    id: "my-local-cat",
    displayName: "Local Cat",
    builtIn: false,
    protected: false,
    installed: true,
    source: { kind: "codex", path: "/tmp/local-cat" },
  };
  const harness = makeHarness({
    catalog: [{
      id: "my-local-cat",
      displayName: "Local Cat",
      description: "Catalog entry with same id",
      preview: "https://openpets.dev/pets/my-local-cat/thumb.webp",
      zip: "https://zip.openpets.dev/pets/my-local-cat/my-local-cat.zip",
      format: "motion",
      outfits: [{ id: "coat", rarity: "epic", unlock: { kind: "fetch_count", target: 99 } }],
    }],
    installed: [customPet],
  });
  await harness.service.getSnapshot();
  assert.equal(harness.service.isOutfitUnlocked("my-local-cat", "coat"), true);
  assert.deepEqual(harness.service.getOutfitDisplayMeta("my-local-cat", "coat"), {});

  const parsedUnlocks = parseStudioMotionUnlocksSnapshot({
    signedIn: true,
    votedRoundIds: ["2026-12-14"],
    voteCount: 1,
    challengeWonSlugs: ["winter-desk"],
    claimedKeys: { "pet:launch-fox-motion": "2026-12-16T10:00:00Z" },
    serverTime: "2026-12-16T10:00:00Z",
  });
  assert.deepEqual(parsedUnlocks.votedRoundIds, ["2026-12-14"]);
  assert.deepEqual(parsedUnlocks.challengeWonSlugs, ["winter-desk"]);

  const parsedMoment = parseFeedMoment({
    id: "mom_1",
    author: { username: "alvin", name: "Alvin", avatarPath: null },
    caption: "Check out Launch Fox",
    scene: null,
    pets: [{
      source: "catalog",
      id: "launch-fox-motion",
      name: "Launch Fox",
      format: "motion",
      atlasUrl: "https://openpets.dev/pets/motion/launch-fox-motion/thumb.webp",
      previewClip: "https://openpets.dev/pets/motion/launch-fox-motion/idle.webp",
      rarity: "epic",
      edition: "v5 Launch",
      rows: 9,
      row: "idle",
      x: 0.5,
      flip: false,
    }],
    images: [],
    hearts: 0,
    hearted: false,
    comments: 0,
    createdAt: 1700000200,
    mine: true,
    playdate: false,
    challenge: null,
  }, "https://studio-api.openpets.dev");
  assert.equal(parsedMoment.pets[0]?.rarity, "epic");
  assert.equal(parsedMoment.pets[0]?.edition, "v5 Launch");
  assert.equal(emptyMotionLocalProgress.fetchRounds, 0);
}

async function testCachedCreditUnlockRulesPersistAndStayLockedOffline(): Promise<void> {
  const normalizedMeta = normalizeInstalledPetCatalogMeta({
    "gilded-fox-motion": {
      rarity: "epic",
      outfits: [
        { id: "default", rarity: "common" },
        { id: "gilded-cape", rarity: "legendary", unlock: { kind: "credit_unlock", credits: 25 } },
        { id: "invalid-extra", unlock: { kind: "credit_unlock", credits: 10, currency: "USD" } },
        { id: "invalid-range", unlock: { kind: "credit_unlock", credits: 0 } },
      ],
    },
  });
  const capeOutfit = normalizedMeta?.["gilded-fox-motion"]?.outfits?.find((o) => o.id === "gilded-cape");
  assert.deepEqual(capeOutfit?.unlock, { kind: "credit_unlock", credits: 25 });
  assert.equal(
    normalizedMeta?.["gilded-fox-motion"]?.outfits?.find((o) => o.id === "invalid-extra")?.unlock,
    undefined,
  );
  assert.equal(
    normalizedMeta?.["gilded-fox-motion"]?.outfits?.find((o) => o.id === "invalid-range")?.unlock,
    undefined,
  );

  const normalizedProgress = normalizeMotionProgress({
    fetchRounds: 0,
    accountUnlockedRecords: {
      "acct-1": {
        "outfit:gilded-fox-motion:gilded-cape": {
          targetKey: "outfit:gilded-fox-motion:gilded-cape",
          unlockedAt: "2026-12-19T10:00:00Z",
          reason: "credit_unlock",
        },
      },
    },
  });
  assert.equal(
    normalizedProgress?.accountUnlockedRecords?.["acct-1"]?.["outfit:gilded-fox-motion:gilded-cape"]?.reason,
    "credit_unlock",
  );

  const harness = makeHarness({
    catalog: [],
    installed: [{
      id: "gilded-fox-motion",
      displayName: "Gilded Fox",
      builtIn: false,
      protected: false,
      installed: true,
      source: {
        kind: "catalog",
        catalogVersion: 2,
        zip: "https://zip.openpets.dev/pets/gilded-fox-motion/gilded-fox-motion.zip",
        preview: "https://openpets.dev/pets/gilded-fox-motion/thumb.webp",
      },
    }],
  });
  harness.cachedMeta.set("gilded-fox-motion", normalizedMeta!["gilded-fox-motion"]!);
  assert.equal(harness.service.isOutfitUnlocked("gilded-fox-motion", "gilded-cape"), false);
  assert.equal(harness.service.isOutfitUnlocked("gilded-fox-motion", "default"), true);
}

async function testPurchaseUnlockLifecycleParentGuardAndInsufficientCredits(): Promise<void> {
  const paidPet: CatalogPetV2 = {
    id: "gilded-fox-motion",
    displayName: "Gilded Fox",
    description: "Paid Motion pet",
    preview: "https://openpets.dev/pets/gilded-fox-motion/thumb.webp",
    zip: "https://zip.openpets.dev/pets/gilded-fox-motion/gilded-fox-motion.zip",
    format: "motion",
    rarity: "epic",
    unlock: { kind: "credit_unlock", credits: 25 },
    outfits: [
      { id: "default" },
      { id: "royal-cape", rarity: "legendary", unlock: { kind: "credit_unlock", credits: 10 } },
    ],
  };
  const fetchParentPet: CatalogPetV2 = {
    id: "fetch-pup-motion",
    displayName: "Fetch Pup",
    description: "Local fetch pet",
    preview: "https://openpets.dev/pets/fetch-pup-motion/thumb.webp",
    zip: "https://zip.openpets.dev/pets/fetch-pup-motion/fetch-pup-motion.zip",
    format: "motion",
    unlock: { kind: "fetch_count", target: 2 },
    outfits: [
      { id: "default" },
      { id: "coach-vest", rarity: "rare", unlock: { kind: "credit_unlock", credits: 5 } },
    ],
  };

  // Insufficient credits maps cleanly to insufficient_credits and leaves pet locked.
  const shortHarness = makeHarness({
    catalog: [paidPet],
    studioToken: "tok-a",
    studioUserId: "acct-a",
    studioResponses: {
      purchaseUnlock: () => new Response(JSON.stringify({ detail: "not enough credits" }), {
        status: 402,
        headers: { "Content-Type": "application/json" },
      }),
    },
  });
  const shortRes = await shortHarness.service.purchaseUnlock(motionPetUnlockKey("gilded-fox-motion"));
  assert.equal(shortRes.ok, false);
  if (!shortRes.ok) assert.equal(shortRes.kind, "insufficient_credits");
  assert.equal(shortHarness.celebrated, 0);

  // Local fetch_count parent-pet prerequisite blocks outfit purchase before unlocking parent.
  let purchaseCalled = false;
  const harness = makeHarness({
    catalog: [paidPet, fetchParentPet],
    studioToken: "tok-a",
    studioUserId: "acct-a",
    studioResponses: {
      purchaseUnlock: (targetKey) => {
        purchaseCalled = true;
        return new Response(JSON.stringify({
          unlocks: {
            signedIn: true,
            votedRoundIds: [],
            voteCount: 0,
            challengeWonSlugs: [],
            claimedKeys: { [targetKey]: "2026-12-19T10:00:00Z" },
            claimedReasons: { [targetKey]: "credit_unlock" },
          },
          credits: { balance: 75 },
          alreadyOwned: false,
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      },
    },
  });
  const blockedOutfit = await harness.service.purchaseUnlock(motionOutfitUnlockKey("fetch-pup-motion", "coach-vest"));
  assert.equal(blockedOutfit.ok, false);
  if (!blockedOutfit.ok) assert.equal(blockedOutfit.kind, "conflict");
  assert.equal(purchaseCalled, false);

  // Happy path purchase unlocks, persists reason='credit_unlock', and celebrates once.
  const bought = await harness.service.purchaseUnlock(motionPetUnlockKey("gilded-fox-motion"));
  assert.equal(bought.ok, true);
  if (bought.ok) {
    assert.equal(bought.data.credits.balance, 75);
    assert.equal(bought.data.alreadyOwned, false);
    assert.equal(
      bought.data.snapshot.targets[motionPetUnlockKey("gilded-fox-motion")]?.provenance?.reason,
      "credit_unlock",
    );
  }
  assert.equal(harness.celebrated, 1);
  assert.equal(
    harness.accountRecords["acct-a"]?.[motionPetUnlockKey("gilded-fox-motion")]?.reason,
    "credit_unlock",
  );

  // Switching accounts while loading catalog for an outfit purchase aborts before charging.
  let switchedPurchaseCalled = false;
  let resolveCatalog!: (pets: readonly CatalogPetV2[]) => void;
  const switchingSession = createFakeSession({ token: "tok-old", userId: "acct-old" });
  const switchingClient = createStudioClient({
    origin: () => "https://studio-api.openpets.dev",
    fetchImpl: async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/api/motion-unlocks/purchase")) {
        switchedPurchaseCalled = true;
      }
      return new Response(JSON.stringify({ detail: "should not be called" }), { status: 500 });
    },
  });
  const switchingService = createMotionUnlocksService({
    getMotionCatalog: () => new Promise<readonly CatalogPetV2[]>((resolve) => {
      resolveCatalog = resolve;
    }),
    getInstalledPets: () => [],
    getMotionLocalProgress: () => emptyMotionLocalProgress,
    incrementMotionFetchRounds: () => {},
    recordUnlockedMotionRecords: () => {},
    getInstalledPetCatalogMeta: () => undefined,
    setInstalledPetCatalogMeta: () => {},
    getStudioSession: () => switchingSession.store,
    getStudioClient: () => switchingClient,
  });
  const pendingPurchase = switchingService.purchaseUnlock(motionOutfitUnlockKey("gilded-fox-motion", "royal-cape"));
  switchingSession.setAccount("tok-new", "acct-new");
  switchingService.onStudioSessionChanged();
  resolveCatalog([paidPet]);
  const switchedResult = await pendingPurchase;
  assert.equal(switchedResult.ok, false);
  if (!switchedResult.ok) assert.equal(switchedResult.kind, "unauthorized");
  assert.equal(switchedPurchaseCalled, false);
}

async function main(): Promise<void> {
  await testFetchUnlocksAndCelebration();
  await testStudioClaimAndAccountIsolation();
  await testStaleGetCannotOverwriteConfirmedClaimAndWarmupEnforcesLocks();
  await testCustomPetsNeverLockedAndContractParsing();
  await testCachedCreditUnlockRulesPersistAndStayLockedOffline();
  await testPurchaseUnlockLifecycleParentGuardAndInsufficientCredits();
  console.log("motion-unlocks-service tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
