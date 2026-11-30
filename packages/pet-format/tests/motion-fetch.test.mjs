import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { resolveCompanionAppearance } from "../dist/companion.js";
import { validatePetPackageMetadata } from "../dist/package.js";
import { validatePetPackageAssets } from "../dist/node/package-validation.js";

function fixture() {
  const fetch = {
    pickup: "once", carryLeft: "loop", carryRight: "loop", release: "once",
    ball: { file: "ball.webp", width: 4, height: 3, pickup: { x: 5, y: 8 }, release: { x: 6, y: 9 } },
  };
  return {
    format: "motion", version: 2, id: "cat", displayName: "Cat", description: "Cat",
    geometry: { width: 10, height: 12, pixelsPerUnit: 1, footAnchor: { x: 5, y: 12 } },
    clips: { idle: { file: "clips/idle.webp", frames: 2 } },
    animations: { loop: { play: "loop", loop: "idle" }, once: { play: "once", clip: "idle" } },
    bindings: { idle: [{ animation: "loop" }], movement: { left: "loop", right: "loop" }, fetch },
    wardrobe: { outfits: [{ id: "coat", displayName: "Coat", bindings: { idle: [{ animation: "loop" }], movement: { left: "loop", right: "loop" } } }], schedule: [] },
  };
}

test("fetch requires complete correctly-modeled v2 references and bounded geometry", () => {
  const mutations = [
    (v) => { v.version = 1; },
    (v) => { delete v.bindings.fetch.release; },
    (v) => { v.bindings.fetch.pickup = "loop"; },
    (v) => { v.bindings.fetch.carryLeft = "once"; },
    (v) => { v.bindings.fetch.carryRight = "missing"; },
    (v) => { v.bindings.fetch.ball.file = "../ball.webp"; },
    (v) => { v.bindings.fetch.ball.pickup.x = Infinity; },
    (v) => { v.bindings.fetch.ball.release.y = 13; },
  ];
  for (const mutate of mutations) {
    const input = fixture();
    mutate(input);
    assert.throws(() => validatePetPackageMetadata(input, "cat"));
  }
});

test("fetch resolves only the committed outfit without aliasing metadata", () => {
  const pet = validatePetPackageMetadata(fixture(), "cat");
  const resolve = (outfitId) => resolveCompanionAppearance({ package: pet, outfitId, companionId: "companion", appearanceRevision: "revision" });
  const base = resolve("default");
  assert.deepEqual(base.fetch, pet.metadata.bindings.fetch);
  assert.notEqual(base.fetch, pet.metadata.bindings.fetch);
  assert.equal(resolve("coat").fetch, undefined);
  assert.equal("fetch" in base.capabilities, false);
  const v1 = fixture();
  v1.version = 1;
  delete v1.bindings.fetch;
  assert.equal(resolveCompanionAppearance({ package: validatePetPackageMetadata(v1, "cat"), outfitId: "default", companionId: "c", appearanceRevision: "r" }).fetch, undefined);
});

test("static ball bytes are verified and copied into the immutable asset set", async () => {
  const root = await mkdtemp(join(tmpdir(), "motion-fetch-"));
  try {
    const source = join(root, "source");
    const copy = join(root, "copy");
    await mkdir(source); await mkdir(copy); await mkdir(join(source, "clips"));
    await writeFile(join(source, "pet.json"), "{}");
    await writeFile(join(source, "clips/idle.webp"), "clip");
    await writeFile(join(source, "ball.webp"), "ball");
    const pet = validatePetPackageMetadata(fixture(), "cat");
    let ballWidth = 4;
    const decoder = { open: (bytes) => ({
      metadata: async () => bytes.toString() === "ball"
        ? { format: "webp", width: ballWidth, height: 3, pages: 1, hasAlpha: true }
        : { format: "webp", width: 10, height: 24, pageHeight: 12, pages: 2, hasAlpha: true, delay: [100, 100] },
      decode: async () => {},
    }) };
    await validatePetPackageAssets(source, pet, decoder, { exactPackage: true, copyTo: copy });
    assert.equal(await readFile(join(copy, "ball.webp"), "utf8"), "ball");
    ballWidth = 5;
    await assert.rejects(validatePetPackageAssets(source, pet, decoder));
    await rm(join(source, "ball.webp"));
    await assert.rejects(validatePetPackageAssets(source, pet, decoder));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("held is a v2-only loop binding resolved per outfit and hidden from plugin capabilities", () => {
  const valid = fixture();
  valid.bindings.held = "loop";
  const pet = validatePetPackageMetadata(valid, "cat");
  const resolve = (outfitId) => resolveCompanionAppearance({ package: pet, outfitId, companionId: "c", appearanceRevision: "r" });
  assert.deepEqual(resolve("default").held, { format: "motion", variants: [{ animation: "loop" }] });
  assert.equal(resolve("coat").held, undefined);
  assert.equal(resolve("default").capabilities.states.includes("held"), false);
  for (const mutate of [(v) => { v.bindings.held = "once"; }, (v) => { v.bindings.held = "missing"; }, (v) => { v.version = 1; delete v.bindings.fetch; v.bindings.held = "loop"; }]) {
    const input = fixture();
    mutate(input);
    assert.throws(() => validatePetPackageMetadata(input, "cat"));
  }
});
