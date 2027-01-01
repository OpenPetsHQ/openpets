import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizePetAccessoryPreferences, resolveWornAccessoryIds } from "../dist/accessories.js";

const accessories = [{ id: "glasses", during: ["focusing"] }, { id: "scarf" }];

test("accessories follow their pet's moods until the user decides", () => {
  assert.deepEqual(resolveWornAccessoryIds(accessories, {}, "idle"), []);
  assert.deepEqual(resolveWornAccessoryIds(accessories, {}, "focusing"), ["glasses"]);
  assert.deepEqual(resolveWornAccessoryIds(accessories, { glasses: "off", scarf: "on" }, "focusing"), ["scarf"]);
  assert.deepEqual(resolveWornAccessoryIds(accessories, { glasses: "on", scarf: "auto" }, "idle"), ["glasses"]);
});

test("stored accessory choices keep only what is readable", () => {
  assert.deepEqual(
    normalizePetAccessoryPreferences({ toast: { glasses: "on", scarf: "sometimes", "../x": "on" }, other: {}, broken: 3 }),
    { toast: { glasses: "on" } },
  );
  assert.equal(normalizePetAccessoryPreferences([]), undefined);
});
