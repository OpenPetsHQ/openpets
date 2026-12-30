import assert from "node:assert/strict";
import test from "node:test";

import { badgeCollectionCount, nextBadgeGoals } from "../../src/renderer/src/feed/badge-families.js";

function goalOf(earned: readonly string[], progress: Readonly<Record<string, number>>, familyId: string) {
  return nextBadgeGoals(new Set(earned), progress).find((goal) => goal.family.id === familyId);
}

test("each family offers the badge after the highest one earned", () => {
  assert.equal(goalOf([], { votes: 0 }, "votes")?.badgeId, "votes_1");
  assert.equal(goalOf(["votes_1"], { votes: 3 }, "votes")?.badgeId, "votes_4");
  // An older account can miss the first badge and still have the second.
  assert.equal(goalOf(["votes_4"], { votes: 5 }, "votes")?.badgeId, "votes_12");
  assert.equal(goalOf(["votes_1", "votes_4", "votes_12"], { votes: 40 }, "votes"), undefined);
});

test("the closest badge comes first, but waiting is never the first goal", () => {
  const goals = nextBadgeGoals(new Set(["first_share"]), { pets: 1, hearts: 9, comments: 0 });
  assert.deepEqual(goals.slice(0, 2).map((goal) => goal.badgeId), ["hearts_10", "pets_3"]);

  const newcomer = nextBadgeGoals(new Set(), { days: 300 });
  assert.notEqual(newcomer[0]?.badgeId, "year_1");
});

test("progress never passes its goal, and stays unknown when Studio did not send it", () => {
  assert.equal(goalOf([], { hearts: 14 }, "hearts")?.count, 10);
  assert.equal(goalOf([], {}, "hearts")?.count, null);
});

test("badges that cannot be worked towards are not part of the collection", () => {
  const { earned, total } = badgeCollectionCount(new Set(["first_share", "early_member", "followers_10"]));
  assert.equal(earned, 1);
  assert.ok(total > earned);
});
