import assert from "node:assert/strict";

import { resolvePreviewScene } from "../../src/renderer/src/pets/preview-scene.js";

const ownScene = "custom-mb2k9x1a-0a1b2c3d";
const motionPet = { petId: "mochi", isMotion: true, customSceneIds: [ownScene] };
const pixelPet = { petId: "pixel", isMotion: false, customSceneIds: [ownScene] };

// The saved scene wins, including the user's own image and the plain stage.
assert.equal(resolvePreviewScene({ ...motionPet, savedSceneId: "beach" }).id, "beach");
assert.equal(resolvePreviewScene({ ...motionPet, savedSceneId: "plain" }).imageUrl, null);
assert.equal(resolvePreviewScene({ ...pixelPet, savedSceneId: ownScene }).id, ownScene);

// Until one is picked, Motion pets get a scene of their own and pixel pets stay plain.
const defaultScene = resolvePreviewScene({ ...motionPet, savedSceneId: undefined });
assert.notEqual(defaultScene.imageUrl, null);
assert.equal(resolvePreviewScene({ ...pixelPet, savedSceneId: undefined }).imageUrl, null);

// A scene that no longer exists, retired or deleted, falls back to the pet's default.
assert.deepEqual(resolvePreviewScene({ ...motionPet, savedSceneId: "retired-scene" }), defaultScene);
assert.deepEqual(resolvePreviewScene({ ...motionPet, customSceneIds: [], savedSceneId: ownScene }), defaultScene);
