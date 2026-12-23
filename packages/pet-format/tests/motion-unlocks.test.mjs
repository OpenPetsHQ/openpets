import assert from "node:assert/strict";
import test from "node:test";

import {
  emptyMotionLocalProgress,
  emptyMotionStudioProgress,
  evaluateMotionUnlock,
  isExpiredUnclaimedDrop,
  motionOutfitUnlockKey,
  motionPetUnlockKey,
  parseMotionUnlockTargetKey,
  rarityRank,
  shouldShowRarityBadge,
} from "../dist/motion-unlocks.js";

test("target key helpers round-trip pet and non-default outfit keys", () => {
  assert.deepEqual(parseMotionUnlockTargetKey(motionPetUnlockKey("cloud-fox")), {
    kind: "pet",
    petId: "cloud-fox",
  });
  assert.deepEqual(parseMotionUnlockTargetKey(motionOutfitUnlockKey("hoodie-cat-motion", "amber-raincoat")), {
    kind: "outfit",
    petId: "hoodie-cat-motion",
    outfitId: "amber-raincoat",
  });
  assert.deepEqual(parseMotionUnlockTargetKey(motionOutfitUnlockKey("hoodie-cat-motion", "builtin")), {
    kind: "outfit",
    petId: "hoodie-cat-motion",
    outfitId: "builtin",
  });
  assert.equal(parseMotionUnlockTargetKey("outfit:hoodie-cat-motion:default"), null);
  assert.equal(parseMotionUnlockTargetKey("outfit:hoodie-cat-motion:auto"), null);
  assert.equal(parseMotionUnlockTargetKey(`outfit:hoodie-cat-motion:${"a".repeat(33)}`), null);
  assert.equal(parseMotionUnlockTargetKey("pet:builtin"), null);
  assert.equal(parseMotionUnlockTargetKey("pet:../bad"), null);
});

test("rarity helpers rank tiers and keep common visually quiet", () => {
  assert.ok(rarityRank("legendary") > rarityRank("epic"));
  assert.ok(rarityRank("epic") > rarityRank("rare"));
  assert.ok(rarityRank("rare") > rarityRank("common"));
  assert.equal(rarityRank(undefined), 0);

  assert.equal(shouldShowRarityBadge(undefined), false);
  assert.equal(shouldShowRarityBadge("common"), false);
  assert.equal(shouldShowRarityBadge("rare"), true);
  assert.equal(shouldShowRarityBadge("epic"), true);
  assert.equal(shouldShowRarityBadge("legendary"), true);
});

test("fetch_count tracks clamped progress and unlocks offline at target", () => {
  const key = motionPetUnlockKey("fetch-pup");
  const rule = { kind: "fetch_count", target: 3 };

  const locked = evaluateMotionUnlock(key, rule, {
    localProgress: { fetchRounds: 2, unlockedRecords: {} },
    studioProgress: emptyMotionStudioProgress,
  });
  assert.equal(locked.unlocked, false);
  assert.equal(locked.status, "locked");
  assert.deepEqual(locked.progress, { current: 2, target: 3 });

  const unlocked = evaluateMotionUnlock(key, rule, {
    localProgress: { fetchRounds: 7, unlockedRecords: {} },
    studioProgress: emptyMotionStudioProgress,
  });
  assert.equal(unlocked.unlocked, true);
  assert.equal(unlocked.status, "unlocked");
  assert.deepEqual(unlocked.progress, { current: 3, target: 3 });
});

test("Studio-gated rules distinguish signed-out, locked, and unlocked states", () => {
  const voteKey = motionOutfitUnlockKey("hoodie-cat-motion", "voter-scarf");
  const voteRule = { kind: "pet_choice_vote", roundId: "2026-12-14" };

  assert.equal(
    evaluateMotionUnlock(voteKey, voteRule, {
      localProgress: emptyMotionLocalProgress,
      studioProgress: emptyMotionStudioProgress,
    }).status,
    "sign_in_required",
  );

  assert.equal(
    evaluateMotionUnlock(voteKey, voteRule, {
      localProgress: emptyMotionLocalProgress,
      studioProgress: { ...emptyMotionStudioProgress, signedIn: true, votedRoundIds: ["2026-12-07"], voteCount: 1 },
    }).status,
    "locked",
  );

  assert.equal(
    evaluateMotionUnlock(voteKey, voteRule, {
      localProgress: emptyMotionLocalProgress,
      studioProgress: { ...emptyMotionStudioProgress, signedIn: true, votedRoundIds: ["2026-12-14"], voteCount: 1 },
    }).unlocked,
    true,
  );

  const trophyKey = motionPetUnlockKey("champion-dragon");
  const trophyRule = { kind: "challenge_won", challengeSlug: "winter-desk" };
  assert.equal(
    evaluateMotionUnlock(trophyKey, trophyRule, {
      localProgress: emptyMotionLocalProgress,
      studioProgress: { ...emptyMotionStudioProgress, signedIn: true, challengeWonSlugs: ["winter-desk"] },
    }).unlocked,
    true,
  );
});

test("limited_claim handles upcoming, active, expired, and permanent claimed provenance", () => {
  const key = motionPetUnlockKey("launch-fox");
  const rule = {
    kind: "limited_claim",
    startsAt: "2026-12-10T00:00:00Z",
    endsAt: "2026-12-20T00:00:00Z",
  };

  const upcoming = evaluateMotionUnlock(key, rule, {
    localProgress: emptyMotionLocalProgress,
    studioProgress: { ...emptyMotionStudioProgress, signedIn: true },
    nowMs: Date.parse("2026-12-05T00:00:00Z"),
  });
  assert.equal(upcoming.status, "upcoming");
  assert.equal(isExpiredUnclaimedDrop(upcoming), false);

  const needsAuth = evaluateMotionUnlock(key, rule, {
    localProgress: emptyMotionLocalProgress,
    studioProgress: emptyMotionStudioProgress,
    nowMs: Date.parse("2026-12-15T00:00:00Z"),
  });
  assert.equal(needsAuth.status, "sign_in_required");

  const claimable = evaluateMotionUnlock(key, rule, {
    localProgress: emptyMotionLocalProgress,
    studioProgress: { ...emptyMotionStudioProgress, signedIn: true },
    nowMs: Date.parse("2026-12-15T00:00:00Z"),
  });
  assert.equal(claimable.status, "claimable");

  const expired = evaluateMotionUnlock(key, rule, {
    localProgress: emptyMotionLocalProgress,
    studioProgress: { ...emptyMotionStudioProgress, signedIn: true },
    nowMs: Date.parse("2026-12-25T00:00:00Z"),
  });
  assert.equal(expired.status, "expired");
  assert.equal(isExpiredUnclaimedDrop(expired), true);

  // Claimed drops remain unlocked with provenance even after expiry and when offline.
  const claimedAfterExpiry = evaluateMotionUnlock(key, rule, {
    localProgress: emptyMotionLocalProgress,
    studioProgress: {
      ...emptyMotionStudioProgress,
      signedIn: true,
      claimedKeys: { [key]: "2026-12-15T12:00:00Z" },
    },
    nowMs: Date.parse("2026-12-25T00:00:00Z"),
  });
  assert.equal(claimedAfterExpiry.unlocked, true);
  assert.equal(claimedAfterExpiry.provenance?.reason, "limited_claim");
  assert.equal(isExpiredUnclaimedDrop(claimedAfterExpiry), false);

  const persistedOffline = evaluateMotionUnlock(key, rule, {
    localProgress: {
      fetchRounds: 0,
      unlockedRecords: {
        [key]: { targetKey: key, unlockedAt: "2026-12-15T12:00:00Z", reason: "limited_claim" },
      },
    },
    studioProgress: emptyMotionStudioProgress,
    nowMs: Date.parse("2026-12-25T00:00:00Z"),
  });
  assert.equal(persistedOffline.unlocked, true);
  assert.equal(persistedOffline.provenance?.unlockedAt, "2026-12-15T12:00:00Z");
});

test("credit_unlock handles signed-out, purchasable, claimed reason, fallback, and offline persistence", () => {
  const key = motionPetUnlockKey("gilded-fox-motion");
  const rule = { kind: "credit_unlock", credits: 25 };

  const signedOut = evaluateMotionUnlock(key, rule, {
    localProgress: emptyMotionLocalProgress,
    studioProgress: emptyMotionStudioProgress,
  });
  assert.equal(signedOut.unlocked, false);
  assert.equal(signedOut.status, "sign_in_required");
  assert.deepEqual(signedOut.rule, rule);

  const purchasable = evaluateMotionUnlock(key, rule, {
    localProgress: emptyMotionLocalProgress,
    studioProgress: { ...emptyMotionStudioProgress, signedIn: true },
  });
  assert.equal(purchasable.unlocked, false);
  assert.equal(purchasable.status, "purchasable");
  assert.deepEqual(purchasable.rule, rule);

  const ownedWithReason = evaluateMotionUnlock(key, rule, {
    localProgress: emptyMotionLocalProgress,
    studioProgress: {
      ...emptyMotionStudioProgress,
      signedIn: true,
      claimedKeys: { [key]: "2026-12-19T10:00:00Z" },
      claimedReasons: { [key]: "credit_unlock" },
    },
  });
  assert.equal(ownedWithReason.unlocked, true);
  assert.equal(ownedWithReason.status, "unlocked");
  assert.equal(ownedWithReason.provenance?.reason, "credit_unlock");
  assert.equal(ownedWithReason.provenance?.unlockedAt, "2026-12-19T10:00:00Z");

  // Backwards-compatible fallback when claimedReasons is omitted.
  const ownedFallback = evaluateMotionUnlock(key, rule, {
    localProgress: emptyMotionLocalProgress,
    studioProgress: {
      ...emptyMotionStudioProgress,
      signedIn: true,
      claimedKeys: { [key]: "2026-12-19T10:00:00Z" },
    },
  });
  assert.equal(ownedFallback.unlocked, true);
  assert.equal(ownedFallback.provenance?.reason, "credit_unlock");

  const offlineOwned = evaluateMotionUnlock(key, rule, {
    localProgress: {
      fetchRounds: 0,
      unlockedRecords: {
        [key]: { targetKey: key, unlockedAt: "2026-12-19T10:00:00Z", reason: "credit_unlock" },
      },
    },
    studioProgress: emptyMotionStudioProgress,
  });
  assert.equal(offlineOwned.unlocked, true);
  assert.equal(offlineOwned.provenance?.reason, "credit_unlock");
});
