import assert from "node:assert/strict";
import { test } from "node:test";

import { ownBadges } from "../../src/renderer/src/feed/usage-badges.js";

const usage = {
  petDays: { corgi: 40 },
  counts: { together: 40, coworker: 0, deep_work: 0, well_dressed: 0, well_watered: 0 },
  earned: { together_7: 1_000_000, together_30: 2_000_000 },
};

test("a counted badge is private until it is on the profile, and never listed twice", () => {
  const badges = ownBadges([{ id: "first_share", earnedAt: 500 }, { id: "together_7", earnedAt: 1_000 }], usage);
  assert.deepEqual(badges.map(({ id, shown }) => [id, shown]), [
    ["first_share", null],
    ["together_7", true],
    ["together_30", false],
  ]);
  assert.equal(badges.at(-1)?.earnedAt, 2_000);
});

test("a badge shown from another computer stays on the list", () => {
  assert.deepEqual(ownBadges([{ id: "coworker_10", earnedAt: 1 }], null), [
    { id: "coworker_10", earnedAt: 1, shown: true },
  ]);
});
