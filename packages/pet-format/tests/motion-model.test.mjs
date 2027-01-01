import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { resolveCompanionAppearance } from "../dist/companion.js";
import { readPetModelFacts } from "../dist/node/model-facts.js";
import { validatePetPackageAssets } from "../dist/node/package-validation.js";
import { validateZipEntryName } from "../dist/node/paths.js";
import { validatePetPackageMetadata } from "../dist/package.js";

function manifest() {
  return {
    format: "motion", version: 3, id: "toy", displayName: "Toy", description: "A 3D pet",
    geometry: { width: 10, height: 12, pixelsPerUnit: 2, footAnchor: { x: 5, y: 12 } },
    clips: {
      idle: { file: "clips/idle.webp", frames: 1, animation: "Sit", yaw: -26 },
      left: { file: "clips/left.webp", frames: 1, animation: "Walk", yaw: -72 },
      right: { file: "clips/right.webp", frames: 1, animation: "Walk", yaw: 72 },
    },
    animations: { idle: { play: "loop", loop: "idle" }, left: { play: "loop", loop: "left" }, right: { play: "loop", loop: "right" } },
    bindings: { idle: [{ animation: "idle" }], movement: { left: "left", right: "right" }, held: "idle" },
    model: { file: "model.glb", scale: 115, accessories: [{ id: "glasses", displayName: "Glasses", parts: ["glasses"], bones: ["brow"], during: ["focusing"] }] },
  };
}

function glb(change = () => {}) {
  const document = {
    asset: { version: "2.0" },
    buffers: [{ byteLength: 4 }],
    accessors: [{ count: 3 }, { count: 2, max: [1.5] }, { count: 2, max: [0.6] }],
    meshes: [{ primitives: [{ indices: 0, attributes: {} }] }],
    nodes: [{ name: "brow" }, { name: "lidL" }, { name: "lidR" }, { name: "part-glasses", mesh: 0 }],
    bufferViews: [{ byteLength: 4 }],
    images: ["colour", "normal", "data"].map((name) => ({ name, mimeType: "image/png", bufferView: 0 })),
    animations: [
      { name: "Sit", samplers: [{ input: 1 }] },
      { name: "Walk", samplers: [{ input: 2 }] },
    ],
  };
  change(document);
  const text = Buffer.from(JSON.stringify(document));
  const json = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, " ")]);
  const header = Buffer.alloc(20);
  header.write("glTF", 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + json.length + 8 + 4, 8);
  header.writeUInt32LE(json.length, 12);
  header.write("JSON", 16);
  const binary = Buffer.alloc(12);
  binary.writeUInt32LE(4, 0);
  binary.write("BIN\0", 4);
  return Buffer.concat([header, json, binary]);
}

const stills = {
  open: () => ({
    metadata: async () => ({ format: "webp", width: 10, height: 12, hasAlpha: true }),
    decode: async () => {},
  }),
};

async function withPackage(files, run) {
  const directory = await mkdtemp(join(tmpdir(), "toy-"));
  try {
    await mkdir(join(directory, "clips"));
    for (const [name, bytes] of Object.entries({ "pet.json": "{}", "clips/idle.webp": "x", "clips/left.webp": "x", "clips/right.webp": "x", ...files })) {
      await writeFile(join(directory, name), bytes);
    }
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("a 3D pet takes its clip timing from the model, and one animation can serve both directions", async () => {
  const pet = validatePetPackageMetadata(manifest(), "toy");
  await withPackage({ "model.glb": glb() }, async (directory) => {
    const { verifiedClips } = await validatePetPackageAssets(directory, pet, stills, { exactPackage: true });
    assert.equal(verifiedClips.idle.durationMs, 1500);
    assert.equal(verifiedClips.left.durationMs, 600);
    assert.equal(verifiedClips.right.durationMs, 600);
  });
});

test("a 3D pet offers the same companion abilities as a version 2 pet", () => {
  const appearance = resolveCompanionAppearance({
    package: validatePetPackageMetadata(manifest(), "toy"), outfitId: "default", companionId: "c", appearanceRevision: "r",
  });
  assert.ok(appearance.held);
});

test("a manifest cannot name things its model does not have", async () => {
  const missingAnimation = manifest();
  missingAnimation.clips.idle.animation = "Fly";
  const missingPart = manifest();
  missingPart.model.accessories[0].parts = ["hat"];
  for (const value of [missingAnimation, missingPart]) {
    await withPackage({ "model.glb": glb() }, async (directory) => {
      await assert.rejects(validatePetPackageAssets(directory, validatePetPackageMetadata(value, "toy"), stills), /no (animation|part)/);
    });
  }
});

test("a model the live player could not draw is refused at install", async () => {
  const withoutPictures = glb((document) => { document.images.pop(); });
  const withoutLids = glb((document) => { document.nodes = document.nodes.filter(({ name }) => name !== "lidR"); });
  for (const [model, missing] of [[withoutPictures, /picture named data/], [withoutLids, /joint named lidR/]]) {
    await withPackage({ "model.glb": model }, async (directory) => {
      await assert.rejects(validatePetPackageAssets(directory, validatePetPackageMetadata(manifest(), "toy"), stills), missing);
    });
  }
});

test("only version 3 may carry a model, and it must", () => {
  const without = manifest();
  delete without.model;
  assert.throws(() => validatePetPackageMetadata(without, "toy"));
  assert.throws(() => validatePetPackageMetadata({ ...manifest(), version: 2 }, "toy"));
  const elsewhere = manifest();
  elsewhere.model.file = "../model.glb";
  assert.throws(() => validatePetPackageMetadata(elsewhere, "toy"));
});

test("a model that reaches outside itself is refused", () => {
  assert.doesNotThrow(() => readPetModelFacts(glb()));
  assert.throws(() => readPetModelFacts(glb((document) => { document.buffers[0].uri = "https://example.com/a.bin"; })), /own data/);
  const withPicture = (image, view = { byteOffset: 0, byteLength: 4 }) => glb((document) => {
    document.images = [image];
    document.bufferViews = [view];
  });
  assert.equal(readPetModelFacts(withPicture({ mimeType: "image/webp", bufferView: 0 })).pictures[0].bytes.length, 4);
  assert.throws(() => readPetModelFacts(withPicture({ uri: "a.png" })), /picture/);
  assert.throws(() => readPetModelFacts(withPicture({ mimeType: "image/svg+xml", bufferView: 0 })), /picture/);
  assert.throws(() => readPetModelFacts(withPicture({ mimeType: "image/webp", bufferView: 0 }, { byteOffset: 2, byteLength: 4 })), /picture/);
  assert.throws(() => readPetModelFacts(glb((document) => { document.extensionsRequired = ["KHR_draco_mesh_compression"]; })), /extension/);
  assert.throws(() => readPetModelFacts(glb().subarray(0, 60)));
});

test("a picture that unpacks to an enormous size is refused", async () => {
  const model = glb();
  const huge = { open: (bytes) => (bytes.length === 4 ? { metadata: async () => ({ width: 20_000, height: 20_000 }), decode: async () => {} } : stills.open()) };
  await withPackage({ "model.glb": model }, async (directory) => {
    await assert.rejects(validatePetPackageAssets(directory, validatePetPackageMetadata(manifest(), "toy"), huge), /too large/);
  });
});

test("zip files accept a model only at the package root", () => {
  assert.equal(validateZipEntryName("toy/model.glb", "motion").relativeOutputPath, "model.glb");
  assert.throws(() => validateZipEntryName("toy/clips/model.glb", "motion"));
  assert.throws(() => validateZipEntryName("model.glb", "classic"));
});
