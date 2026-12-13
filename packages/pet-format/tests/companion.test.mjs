import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveCompanionAppearance } from "../dist/companion.js";
import { validatePetPackageMetadata } from "../dist/package.js";

function fixture(version = 1) {
  return {
    format: "motion", version, id: "cat", displayName: "Cat", description: "Pet",
    geometry: { width: 10, height: 12, pixelsPerUnit: 1, footAnchor: { x: 5, y: 12 } },
    clips: { body: { file: "clips/body.webp", frames: 2 } },
    animations: { idle: { play: "loop", loop: "body" }, wave: { play: "once", clip: "body" } },
    bindings: {
      idle: [{ animation: "idle" }], movement: { left: "idle", right: "idle" },
      ...(version === 1 ? {
        contexts: { thinking: [{ animation: "idle" }] }, events: { waving: [{ animation: "wave" }], error: [{ animation: "wave" }] },
      } : {}),
    },
    wardrobe: {
      outfits: [{ id: "coat", displayName: "Coat", bindings: { idle: [{ animation: "idle" }], movement: { left: "idle", right: "idle" } } }],
      schedule: [],
    },
  };
}

function resolve(raw, outfitId = "default", revision = "committed") {
  return resolveCompanionAppearance({
    package: validatePetPackageMetadata(raw, "cat"), outfitId,
    companionId: "companion", appearanceRevision: revision,
  });
}

test("v1 preserves authored event semantics without inventing conversational states", () => {
  const appearance = resolve(fixture());
  assert.deepEqual(appearance.capabilities.states, ["idle"]);
  assert.deepEqual(appearance.capabilities.actions, ["greet", "error"]);
  assert.equal(appearance.actions.greet.variants[0].animation, "wave");
  assert.equal(appearance.actions.error.variants[0].animation, "wave");
  assert.deepEqual(resolve(fixture(), "coat").capabilities.actions, []);
  const invalid = fixture();
  invalid.bindings.states = { listening: [{ animation: "idle" }] };
  assert.throws(() => resolve(invalid));
});

test("v2 creator bindings are scoped to the committed outfit and revision", () => {
  const raw = fixture(2);
  raw.bindings.states = { listening: [{ animation: "idle" }] };
  raw.bindings.actions = { greet: [{ animation: "wave" }], error: [{ animation: "wave" }], "pet:cat:trick": [{ animation: "wave" }] };
  const base = resolve(raw);
  assert.deepEqual(base.capabilities.states, ["idle", "listening"]);
  assert.deepEqual(base.capabilities.actions, ["greet", "error", "pet:cat:trick"]);
  const coat = resolve(raw, "coat", "retained-revision");
  assert.deepEqual(coat.capabilities.states, ["idle"]);
  assert.deepEqual(coat.capabilities.actions, []);
  assert.equal(coat.capabilities.appearanceRevision, "retained-revision");
  assert.throws(() => resolve(raw, "missing"));
});

test("semantic actions reject loops, unknown references, foreign package ids and fetch", () => {
  for (const [id, animation] of [["greet", "idle"], ["celebrate", "missing"], ["pet:dog:trick", "wave"], ["pet:cat:Bad", "wave"], ["fetch", "wave"]]) {
    const raw = fixture(2);
    raw.bindings.actions = { [id]: [{ animation }] };
    assert.throws(() => resolve(raw));
  }
  const raw = fixture(2);
  raw.bindings.states = { speaking: [{ animation: "wave" }] };
  assert.throws(() => resolve(raw));
  raw.bindings = { ...fixture(2).bindings, fetch: {} };
  assert.throws(() => resolve(raw));
});

test("v2 rejects legacy context and event bindings rather than ignoring them", () => {
  for (const [field, value] of [
    ["contexts", { thinking: [{ animation: "idle" }] }],
    ["events", { waving: [{ animation: "wave" }] }],
  ]) {
    const raw = fixture(2);
    raw.bindings[field] = value;
    assert.throws(() => resolve(raw), new RegExp(`unsupported field: ${field}`));
  }
});

test("Classic activities are finite and only available in their declared outfit", () => {
  const raw = {
    id: "cat", displayName: "Cat", description: "Pet", spritesheetPath: "spritesheet.webp",
    wardrobe: { outfits: [{ id: "coat", displayName: "Coat", spritesheetPath: "outfits/coat.webp" }], schedule: [] },
    activities: [{ id: "dance", displayName: "Dance", outfitId: "coat", spritesheetPath: "activities/dance.webp", frameCount: 4, fps: 4 }],
  };
  assert.deepEqual(resolve(raw).capabilities.actions, []);
  const coat = resolve(raw, "coat");
  assert.deepEqual(coat.capabilities.actions, ["pet:cat:dance"]);
  assert.equal(coat.actions["pet:cat:dance"].activity.frameCount, 4);
});
