import assert from "node:assert/strict";
import test from "node:test";

import {
  clampPercent,
  frameCell,
  matchingPercent,
  measureFrame,
  resizedRect,
  type FrameShape,
} from "../../src/renderer/src/studio/frame-size.js";

function frameWith(left: number, top: number, width: number, height: number): FrameShape {
  const rgba = new Uint8ClampedArray(frameCell.width * frameCell.height * 4);
  for (let y = top; y < top + height; y += 1) {
    for (let x = left; x < left + width; x += 1) {
      rgba[(y * frameCell.width + x) * 4 + 3] = 255;
    }
  }
  const shape = measureFrame(rgba, frameCell.width, frameCell.height);
  assert.ok(shape);
  return shape;
}

test("resizing keeps the feet where they are and stays inside the frame", () => {
  const shape = frameWith(60, 100, 60, 80);
  const percent = clampPercent(shape, 500);
  const rect = resizedRect(shape, percent);
  assert.equal(rect.top + rect.height, 180);
  assert.equal(rect.left + rect.width / 2, 90);
  assert.ok(rect.left >= 0 && rect.top >= 0);
  assert.ok(rect.left + rect.width <= frameCell.width);
});

test("a frame that is too small is suggested the size of the others", () => {
  const normal = frameWith(56, 60, 80, 120);
  const small = frameWith(76, 120, 40, 60);
  assert.equal(matchingPercent([normal, small, normal, normal], 1), 200);
  assert.equal(matchingPercent([normal, small, normal, normal], 0), 100);
});

test("an empty frame has no size to change", () => {
  const empty = new Uint8ClampedArray(4 * 4 * 4);
  assert.equal(measureFrame(empty, 4, 4), null);
  assert.equal(matchingPercent([null, frameWith(0, 0, 10, 10)], 0), 100);
});
