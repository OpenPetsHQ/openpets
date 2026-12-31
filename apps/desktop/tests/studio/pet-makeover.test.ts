import assert from "node:assert/strict";
import test from "node:test";

import {
  describePetMakeover,
  describeRemix,
  findCreatedOutfit,
  type MakeoverPet,
} from "../../src/renderer/src/studio/pet-makeover.js";
import {
  parseStudioProjectSummary,
  STUDIO_PROJECT_LIMITS,
} from "../../src/studio/studio-billing-contract.js";

function project(overrides: Record<string, unknown> = {}) {
  return parseStudioProjectSummary({
    id: "proj_1",
    name: "Mochi",
    status: "ready",
    atlasVersion: 1,
    ...overrides,
  }, "https://studio-api.openpets.dev");
}

function wardrobe(...names: readonly string[]) {
  return {
    outfits: names.map((name, index) => ({ id: `outfit-${index}`, displayName: name, projectId: `proj_o${index}` })),
  };
}

const officialPet: MakeoverPet = { id: "nightly-fox", format: "classic", sourceKind: "catalog" };
const foxCopy = { id: "proj_fox", importedFrom: { source: "gallery", id: "nightly-fox" } };

test("an official pet can be remixed, and gets outfits through the user's own copy", () => {
  assert.deepEqual(describePetMakeover(officialPet, []), {
    project: null,
    outfitTarget: { kind: "gallery", id: "nightly-fox" },
    remixSource: { kind: "gallery", id: "nightly-fox" },
  });
  const withCopy = describePetMakeover(officialPet, [project(foxCopy)]);
  assert.deepEqual(withCopy.outfitTarget, { kind: "project", id: "proj_fox" });
});

test("the user's own pet gets outfits until it is full or while it is not finished", () => {
  const pet: MakeoverPet = { id: "mochi", format: "classic", communityId: "proj_1" };
  const targetOf = (overrides: Record<string, unknown>) =>
    describePetMakeover(pet, [project(overrides)]).outfitTarget;
  assert.deepEqual(targetOf({}), { kind: "project", id: "proj_1" });
  assert.equal(targetOf({ status: "generating" }), null);
  const full = Array.from({ length: STUDIO_PROJECT_LIMITS.maxOutfits }, (_, index) => `Outfit ${index}`);
  assert.equal(targetOf({ wardrobe: wardrobe(...full) }), null);
});

test("someone else's shared pet can only be remixed, one that is not shared cannot", () => {
  const shared = describePetMakeover({ id: "moss", communityId: "proj_9", stats: {} }, [project()]);
  assert.equal(shared.outfitTarget, null);
  assert.deepEqual(shared.remixSource, { kind: "community", id: "proj_9" });
  assert.equal(describePetMakeover({ id: "moss", communityId: "proj_9" }, []).remixSource, null);
});

test("Motion pets and pets from a file get neither", () => {
  const motion = describePetMakeover({ ...officialPet, format: "motion" }, []);
  const imported = describePetMakeover({ id: "my-file", format: "classic", sourceKind: "installed" }, []);
  for (const makeover of [motion, imported]) {
    assert.equal(makeover.outfitTarget, null);
    assert.equal(makeover.remixSource, null);
  }
});

test("a remix keeps describing the pet it starts from, and what is different always fits", () => {
  const text = describeRemix("A small green fox.", "a pirate hat");
  assert.match(text, /small green fox/);
  assert.match(text, /a pirate hat$/);
  const long = describeRemix("fox ".repeat(300), "a pirate hat");
  assert.ok(long.length <= STUDIO_PROJECT_LIMITS.maxConcept);
  assert.match(long, /a pirate hat$/);
});

test("a remix of a pet without a description still says it starts from that pet", () => {
  const text = describeRemix("", "a pirate hat");
  assert.match(text, /same pet/);
  assert.match(text, /a pirate hat$/);
  assert.equal(describeRemix("", ""), "");
});

test("an outfit started by an unanswered request is found, an older one with the same name is not", () => {
  const before = [project({ wardrobe: wardrobe("Pajamas") })];
  assert.equal(findCreatedOutfit(before, before, "Pajamas"), null);
  const after = [project({ wardrobe: wardrobe("Pajamas", "Pajamas") })];
  assert.equal(findCreatedOutfit(after, before, "Pajamas")?.outfitProjectId, "proj_o1");
});
