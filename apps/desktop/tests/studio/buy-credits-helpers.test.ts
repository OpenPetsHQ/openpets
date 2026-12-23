import assert from "node:assert/strict";

import {
  estimatePetsForPack,
  findBestValuePackId,
  formatMinorCurrency,
  selectDefaultCreditPack,
} from "../../src/renderer/src/studio/buy-credits-helpers.js";
import type { StudioCreditPack } from "../../src/studio/studio-billing-contract.js";

const packs: readonly StudioCreditPack[] = [
  { id: "small", credits: 12, amount: 499, currency: "usd" },
  { id: "medium", credits: 36, amount: 1199, currency: "usd" },
  { id: "large", credits: 96, amount: 2499, currency: "usd" },
];

// Default pack picks smallest covering shortfall when need > balance, else middle pack.
assert.equal(selectDefaultCreditPack(packs, 2, 12), "small");
assert.equal(selectDefaultCreditPack(packs, 0, 25), "medium");
assert.equal(selectDefaultCreditPack(packs, 0, 60), "large");
assert.equal(selectDefaultCreditPack(packs, 0, undefined), "medium");
assert.equal(selectDefaultCreditPack(packs, 50, 20), "medium");
assert.equal(selectDefaultCreditPack([], 0, 10), null);

// Best value pack chooses lowest price per credit.
assert.equal(findBestValuePackId(packs), "large");
assert.equal(findBestValuePackId([packs[0]!]), null);
assert.equal(findBestValuePackId([]), null);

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
