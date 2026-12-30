import assert from "node:assert/strict";

import { challengesForPost } from "../../src/renderer/src/feed/post-challenges.js";

const now = 1_000;
const entry = {} as never;

function challenge(slug: string, overrides: object = {}) {
  return {
    slug,
    category: "community" as const,
    endsAt: now + 500,
    entryKinds: ["moment"],
    myEntry: null,
    ...overrides,
  };
}

const offered = challengesForPost([
  challenge("later", { endsAt: now + 900 }),
  challenge("pets-only", { entryKinds: ["pet"] }),
  challenge("over", { endsAt: now }),
  challenge("entered-before", { myEntry: entry }),
  challenge("photo", { category: "photo", entryKinds: ["photo"], endsAt: now + 100 }),
  challenge("photo-entered", { category: "photo", entryKinds: ["photo"], myEntry: entry }),
], now);

// Every challenge a post can enter is offered, soonest to end first. An entry in the photo contest
// is final, so that contest is not offered again.
assert.deepEqual(offered.map(({ slug }) => slug), ["photo", "entered-before", "later"]);
