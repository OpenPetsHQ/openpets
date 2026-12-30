import assert from "node:assert/strict";

import { centeredCrop, cropRect, panCrop, zoomCrop } from "../../src/renderer/src/feed/image-crop.js";

const portrait = { width: 600, height: 1200 };
const banner = 3;

// A fresh crop is the largest banner that fits, in the middle.
const start = centeredCrop(portrait);
assert.deepEqual(cropRect(portrait, banner, start), { left: 0, top: 500, width: 600, height: 200 });

// Dragging far past an edge stops at it, so a saved picture never has an empty strip.
const top = panCrop(portrait, banner, start, { x: 5, y: 50 });
assert.deepEqual(cropRect(portrait, banner, top), { left: 0, top: 0, width: 600, height: 200 });

// Zooming in on a corner keeps that corner in place.
const zoomed = zoomCrop(portrait, banner, start, 2, { x: 0, y: 0 });
assert.deepEqual(cropRect(portrait, banner, zoomed), { left: 0, top: 500, width: 300, height: 100 });

// Zooming back out at an edge moves the frame inside again.
const corner = panCrop(portrait, banner, zoomed, { x: 0, y: 50 });
const zoomedOut = cropRect(portrait, banner, zoomCrop(portrait, banner, corner, 0.1));
assert.deepEqual(zoomedOut, { left: 0, top: 0, width: 600, height: 200 });

console.log("Image crop checks passed.");
