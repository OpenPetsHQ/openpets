import assert from "node:assert/strict";
import { test } from "node:test";

import type { MotionBindings } from "@open-pets/pet-format/motion";
import { readPetPlace, shouldMirrorClip } from "../../src/preload/pet/pet-facing.js";
import type { MotionPetBodyMetadata } from "../../src/preload/pet/pet-motion-player.js";

const bindings: MotionBindings = { idle: [{ animation: "idle" }], movement: { left: "walk-left", right: "walk-right" } };
const metadata: MotionPetBodyMetadata = {
  geometry: { width: 25, height: 22, pixelsPerUnit: 1 / 12 },
  clips: {},
  animations: {
    idle: { play: "loop", loop: "idle" },
    "walk-left": { play: "loop", intro: "turn-left", loop: "walk-left" },
    "walk-right": { play: "loop", loop: "walk-right" },
  },
  bindings,
};
const onTheLeft = { metadata, bindings, petCenterX: 100, screenCenterX: 800 };

test("a pixel pet looks towards the middle of the screen", () => {
  assert.equal(shouldMirrorClip({ ...onTheLeft, clipId: "idle" }), true);
  assert.equal(shouldMirrorClip({ ...onTheLeft, clipId: "idle", petCenterX: 1500 }), false);
  // On a second screen to the left every position is negative.
  assert.equal(shouldMirrorClip({ ...onTheLeft, clipId: "idle", petCenterX: -1500, screenCenterX: -800 }), true);
  assert.equal(shouldMirrorClip({ ...onTheLeft, clipId: "idle", petCenterX: -100, screenCenterX: -800 }), false);
});

test("clips that already go left or right are never turned around", () => {
  for (const clipId of ["walk-left", "turn-left", "walk-right"]) assert.equal(shouldMirrorClip({ ...onTheLeft, clipId }), false);
});

test("other Motion and 3D pets keep facing the way they were drawn", () => {
  const smooth = { ...metadata, geometry: { ...metadata.geometry, pixelsPerUnit: 2 } };
  const model = { ...metadata, model: { file: "model.glb", scale: 100 } };
  assert.equal(shouldMirrorClip({ ...onTheLeft, metadata: smooth, clipId: "idle" }), false);
  assert.equal(shouldMirrorClip({ ...onTheLeft, metadata: model, clipId: "idle" }), false);
});

test("the place told by the main process wins on a second screen, and a broken one is ignored", () => {
  const place = readPetPlace({ x: 2000, y: 40, screenCenterX: 2880 });
  assert.ok(place);
  assert.equal(shouldMirrorClip({ ...onTheLeft, clipId: "idle", petCenterX: place.x + 130, screenCenterX: place.screenCenterX }), true);
  assert.equal(readPetPlace({ x: 2000, y: 40 }), null);
  assert.equal(readPetPlace(null), null);
});
