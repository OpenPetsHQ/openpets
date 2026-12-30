import assert from "node:assert/strict";

import { voteSeason } from "../../src/renderer/src/feed/vote-season.js";

function seasonOn(date: string): string {
  return voteSeason(Date.parse(`${date}T12:00:00Z`) / 1000);
}

// Celebrations win over the season around them, including across the turn of the year.
assert.equal(seasonOn("2026-12-25"), "winter");
assert.equal(seasonOn("2026-12-28"), "new-year");
assert.equal(seasonOn("2027-01-04"), "new-year");
assert.equal(seasonOn("2027-01-08"), "winter");
assert.equal(seasonOn("2027-02-08"), "love");
assert.equal(seasonOn("2027-10-19"), "halloween");
assert.equal(seasonOn("2027-11-02"), "autumn");

console.log("vote-season tests passed");
