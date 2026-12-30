import assert from "node:assert/strict";
import test from "node:test";

import { petTone } from "../../src/renderer/src/pets/pet-tone.js";

test("a Studio pet keeps its color when installing gives it an id of its own", () => {
  const inStudio = petTone({ id: "proj_123" });
  for (const installedId of ["louie", "louie-2", "biscuit", "nori"]) {
    assert.equal(petTone({ id: installedId, communityId: "proj_123" }), inStudio);
  }
});
