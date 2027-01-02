import assert from "node:assert/strict";

import { defaultPetSprite } from "@open-pets/pet-format/animation";
import {
  buildPetSpritePreviewModel,
  buildReactionPreviewModel,
  defaultPetSpriteLayout,
  getCatalogPetSpriteLayout,
  installedPetArtwork,
  isSafePetImageUrl,
  isSafeStudioMediaUrl,
} from "../../src/renderer/src/pet-preview-state.js";

// Lightweight scheme checks trust main-validated URLs without duplicating host/path allowlists.
for (const allowed of [
  "https://openpets.dev/pets/hoodie-cat/atlas.webp",
  "https://zip.openpets.dev/pets/hoodie-cat/atlas.png",
  "https://staging-studio.example.test/api/v2/media/hero.webp",
  "openpets-codex://spritesheet/hoodie-cat",
  "openpets-installed://spritesheet/hoodie-cat/pajamas",
  "openpets-installed://clip/hoodie-cat/idle?poster=1",
  "openpets-installed://activity/activity-fixture/shared/default",
  "data:image/png;base64,iVBORw0KGgo=",
  "data:image/webp;base64,UklGRh4AAABXRUJQ",
]) {
  assert.equal(isSafePetImageUrl(allowed, false), true, allowed);
}

for (const rejected of [
  "openpets-pet-preview://spritesheet/default?v=builtin-1-1",
  "http://127.0.0.1:8787/api/uploads/a.webp",
  "http://evil.example/a.webp",
  "https://user:pass@openpets.dev/pets/a.webp",
  "javascript:alert(1)",
  "file:///etc/passwd",
  "data:text/html;base64,PHNjcmlwdD4=",
]) {
  assert.equal(isSafePetImageUrl(rejected, false), false, rejected);
}

assert.equal(isSafePetImageUrl("http://127.0.0.1:8787/api/uploads/a.webp", true), true);
assert.equal(isSafePetImageUrl("http://localhost:8787/api/uploads/a.webp", true), true);
assert.equal(isSafePetImageUrl("http://evil.example/api/uploads/a.webp", true), false);

assert.equal(isSafeStudioMediaUrl("https://staging-studio.example.test/api/v2/cover.webp", false), true);
assert.equal(isSafeStudioMediaUrl("http://127.0.0.1:8787/api/uploads/a.webp", true), true);
assert.equal(isSafeStudioMediaUrl("http://127.0.0.1:8787/api/uploads/a.webp", false), false);
assert.equal(isSafeStudioMediaUrl("data:image/png;base64,abc", true), false);
assert.equal(isSafeStudioMediaUrl("https://user:pass@studio-api.openpets.dev/api/uploads/a.webp", false), false);

assert.deepEqual(
  buildPetSpritePreviewModel(defaultPetSpriteLayout, { row: 0, frames: 6 }, true),
  {
    atlasColumns: 8,
    atlasRows: 9,
    row: 0,
    frameColumns: [0, 1, 2, 3, 4, 5],
    animated: true,
  },
  "V1 previews retain the existing six-frame idle animation on the 8x9 atlas",
);

const v2Layout = {
  version: 2,
  frameWidth: 192,
  frameHeight: 208,
  columns: 8,
  rows: 11,
  neutralPose: { row: 0, column: 6 },
} as const;

const reactionSettings = {
  previewSpriteUrl: "openpets-installed://spritesheet/test",
  sprite: { ...v2Layout, states: { idle: { row: 0, frames: 6, durationMs: 1650 }, waiting: { row: 7, frames: 4, durationMs: 2200 } } },
};
assert.deepEqual(buildReactionPreviewModel(reactionSettings, "waiting"), {
  format: "atlas", src: reactionSettings.previewSpriteUrl,
  frame: { width: 192, height: 208 }, x: -0, y: -1456,
  xValues: "0;-192;-384;-576", atlasWidth: 1536, atlasHeight: 2288,
  animated: true, durationMs: 2200,
}, "configured non-idle reaction uses its selected row, timing and V2 atlas");
assert.deepEqual(buildReactionPreviewModel({ ...reactionSettings, previewFormat: "image", previewWidth: 600, previewHeight: 641 }, "waiting"), {
  format: "image", src: reactionSettings.previewSpriteUrl, width: 600, height: 641,
}, "Motion reaction previews remain static images");

assert.deepEqual(getCatalogPetSpriteLayout(2), v2Layout, "catalog V2 entries resolve to the shared 8x11 preview layout");
assert.equal(getCatalogPetSpriteLayout(undefined), undefined, "legacy catalog entries retain implicit V1 layout behavior");

assert.deepEqual(
  buildPetSpritePreviewModel(defaultPetSprite, { row: 0, frames: 6 }, true),
  {
    atlasColumns: 8,
    atlasRows: 11,
    row: 0,
    frameColumns: [6],
    animated: false,
  },
  "the bundled Hoodie Cat preview uses the V2 neutral idle cell",
);

assert.deepEqual(
  buildPetSpritePreviewModel(v2Layout, { row: 0, frames: 6 }, true),
  {
    atlasColumns: 8,
    atlasRows: 11,
    row: 0,
    frameColumns: [6],
    animated: false,
  },
  "V2 idle previews show the static neutral frame at row 0, column 6",
);

assert.deepEqual(
  buildPetSpritePreviewModel(v2Layout, { row: 0, frames: 6 }, false),
  {
    atlasColumns: 8,
    atlasRows: 11,
    row: 0,
    frameColumns: [0, 1, 2, 3, 4, 5],
    animated: true,
  },
  "V2 idle previews animate through frames 0..5 when playing on hover",
);

assert.deepEqual(
  buildPetSpritePreviewModel(v2Layout, { row: 8, frames: 6 }, false),
  {
    atlasColumns: 8,
    atlasRows: 11,
    row: 8,
    frameColumns: [0, 1, 2, 3, 4, 5],
    animated: true,
  },
  "V2 reaction previews retain their normal animated frame range on the 8x11 atlas",
);

console.log("Control Center Codex V1/V2 preview behavior passed.");

// An installed pet's card must not swap pictures, or change clothes, when the online catalog arrives.
const catalogArtwork = {
  preview: "https://openpets.dev/pets/hoodie-cat/thumb.webp",
  spritesheet: "https://openpets.dev/pets/hoodie-cat/spritesheet.webp",
};
for (const outfitId of [undefined, "raincoat"]) {
  const pet = { id: "hoodie-cat", outfitId };
  assert.deepEqual(
    installedPetArtwork(pet, catalogArtwork),
    installedPetArtwork(pet, undefined),
    `the card picture stays the same with outfit ${outfitId ?? "unset"}`,
  );
}
assert.notEqual(
  installedPetArtwork({ id: "sir-bones", changedAt: 1 }, undefined).spritesheet,
  installedPetArtwork({ id: "sir-bones", changedAt: 2 }, undefined).spritesheet,
  "a pet that was installed again shows its new picture",
);
assert.equal(
  installedPetArtwork({ id: "hoodie-cat", broken: true }, catalogArtwork).spritesheet,
  catalogArtwork.spritesheet,
  "a pet whose files are broken can still be recognised by its catalog picture",
);
