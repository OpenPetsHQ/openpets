import assert from "node:assert/strict";

import type { CatalogPetV2 } from "@open-pets/pet-format/catalog-validation";
import {
  emptyMotionLocalProgress,
  motionOutfitUnlockKey,
  motionPetUnlockKey,
  type MotionLocalProgress,
} from "@open-pets/pet-format/motion-unlocks";

import type { CachedMotionCatalogMeta, InstalledPetState, PersistedMotionUnlockedRecord } from "../src/app-state.js";
import { createMotionUnlocksService, type MotionUnlocksChangeEvent } from "../src/motion-unlocks-service.js";
import { createStudioClient } from "../src/studio-client.js";
import { parseFeedMoment, parseStudioMotionUnlocksSnapshot } from "../src/studio-contract.js";
import type { StudioSessionStore } from "../src/studio-session.js";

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
      ? { id: userId, username: userId, displayName: userId, avatarUrl: null }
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
  };
}) {
  let fetchRounds = 0;
  let records: Record<string, PersistedMotionUnlockedRecord> = {};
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
      return new Response(JSON.stringify({ detail: "not found" }), { status: 404 });
    },
  });

  const getLocalProgress = (activeAccountId?: string | null): MotionLocalProgress => {
    const filtered: MotionLocalProgress["unlockedRecords"] = Object.fromEntries(
      Object.entries(records)
        .filter(([, rec]) => rec.reason === "fetch_count" || (activeAccountId && rec.accountId === activeAccountId))
        .map(([key, rec]) => [key, { targetKey: rec.targetKey, unlockedAt: rec.unlockedAt, reason: rec.reason }]),
    );
    return { fetchRounds, unlockedRecords: filtered };
  };

  const service = createMotionUnlocksService({
    getMotionCatalog: async () => options.catalog,
    getInstalledPets: () => options.installed ?? [],
    getMotionLocalProgress: getLocalProgress,
    incrementMotionFetchRounds: () => { fetchRounds += 1; },
    recordUnlockedMotionRecords: (next) => {
      for (const rec of next) {
        records = { ...records, [rec.targetKey]: rec };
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

async function main(): Promise<void> {
  await testFetchUnlocksAndCelebration();
  await testStudioClaimAndAccountIsolation();
  await testCustomPetsNeverLockedAndContractParsing();
  console.log("motion-unlocks-service tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
