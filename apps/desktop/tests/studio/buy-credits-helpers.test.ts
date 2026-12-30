import assert from "node:assert/strict";

import {
  estimatePetsForPack,
  findBestValuePackId,
  formatMinorCurrency,
  packSavingPercent,
  recommendCreditPack,
} from "../../src/renderer/src/studio/buy-credits-helpers.js";
import type { StudioCreditPack } from "../../src/studio/studio-billing-contract.js";

const packs: readonly StudioCreditPack[] = [
  { id: "small", credits: 12, amount: 499, currency: "usd" },
  { id: "medium", credits: 36, amount: 1199, currency: "usd" },
  { id: "large", credits: 96, amount: 2499, currency: "usd" },
];

// The pack picked at first covers the shortfall; a plain top-up starts in the middle, not at the dearest.
assert.equal(recommendCreditPack(packs, 2, 12), "small");
assert.equal(recommendCreditPack(packs, 0, 25), "medium");
assert.equal(recommendCreditPack(packs, 0, 60), "large");
assert.equal(recommendCreditPack(packs, 0, 500), "large");
assert.equal(recommendCreditPack(packs, 0, null), "medium");
assert.equal(recommendCreditPack(packs, 50, 20), "medium");
assert.equal(recommendCreditPack([packs[0]!], 0, null), "small");
assert.equal(recommendCreditPack([], 0, 10), null);

// Best value pack chooses lowest price per credit.
assert.equal(findBestValuePackId(packs), "large");
assert.equal(findBestValuePackId([packs[0]!]), null);
assert.equal(findBestValuePackId([]), null);

// A saving is never overstated, and the dearest pack has none.
const livePacks: readonly StudioCreditPack[] = [
  { id: "a", credits: 30, amount: 500, currency: "usd" },
  { id: "b", credits: 80, amount: 1000, currency: "usd" },
  { id: "c", credits: 200, amount: 2000, currency: "usd" },
];
assert.deepEqual(livePacks.map((pack) => packSavingPercent(pack, livePacks)), [0, 25, 40]);
assert.equal(packSavingPercent(packs[1]!, packs), 19);

// Pet estimate rounds down with floor of 1.
assert.equal(estimatePetsForPack(12, 12), 1);
assert.equal(estimatePetsForPack(36, 12), 3);
assert.equal(estimatePetsForPack(5, 12), 1);
assert.equal(estimatePetsForPack(0, 12), null);
assert.equal(estimatePetsForPack(12, 0), null);

// Minor currency formatting handles USD and invalid currency codes gracefully.
assert.match(formatMinorCurrency(499, "usd", "en-US"), /4\.99/);
assert.match(formatMinorCurrency(1000, "invalid", "en-US"), /10\.00/);

console.log("buy-credits-helpers tests passed");
