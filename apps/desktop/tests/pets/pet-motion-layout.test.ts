import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateMotionLayout, type MotionLayoutInput } from "../../src/pets/pet-motion-layout.js";
import { calculatePetInteractiveShape } from "../../src/pets/pet-window-shape.js";

function input(width: number, height: number, x: number, y: number, requestedScale = 0.75): MotionLayoutInput {
  return { geometry: { width, height, pixelsPerUnit: 1, footAnchor: { x, y } }, requestedScale, windowWidth: 340, windowHeight: 420, hitboxBottomInset: 0, hitPadding: 8, groundInset: 28, flipped: false };
}
function close(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
}

test("Motion fitting preserves the foot and contains extreme artwork in either direction", () => {
  for (const [base, expected] of [
    [input(1280, 1280, 640, 1280), 0.253125],
    [input(4096, 4096, 2048, 4096), 0.0791015625],
    [input(4096, 4096, 512, 4096), 0.04743303571428571],
    [input(1280, 1280, 640, 640), 0.253125],
  ] as const) {
    for (const flipped of [false, true]) {
      const layout = calculateMotionLayout({ ...base, flipped });
      close(layout.effectiveScale, expected);
      close(layout.foot.x, 170);
      const body = layout.bodyBounds;
      assert.ok(body.x >= -1e-9 && body.y >= 8 - 1e-9 && body.x + body.width <= 340 + 1e-9 && body.y + body.height <= 412 + 1e-9);
      const anchor = flipped ? base.geometry.width - base.geometry.footAnchor.x : base.geometry.footAnchor.x;
      close(body.x + anchor * layout.effectiveScale, layout.foot.x);
      close(body.y + base.geometry.footAnchor.y * layout.effectiveScale, layout.foot.y);
    }
  }
  assert.ok(Number.isFinite(calculateMotionLayout(input(1280, 1280, 0, 0)).effectiveScale));
  assert.ok(Number.isFinite(calculateMotionLayout(input(1280, 1280, 1280, 1280)).effectiveScale));
  assert.ok(calculateMotionLayout({ ...input(640, 1280, 320, 1280), hitboxBottomInset: 35 }).effectiveScale < calculateMotionLayout(input(640, 1280, 320, 1280)).effectiveScale);
});

test("reference geometry retains fitting requested scales and caps larger scales", () => {
  const base = input(600, 641, 320, 617);
  const geometry = { ...base.geometry, pixelsPerUnit: 2.4639 };
  for (const requestedScale of [0.35, 0.5, 0.75, 1, 1.25]) close(calculateMotionLayout({ ...base, geometry, requestedScale }).effectiveScale, requestedScale);
  const capped = calculateMotionLayout({ ...base, geometry, requestedScale: 2 });
  assert.ok(capped.effectiveScale < 2);
  assert.ok(capped.bodyBounds.x >= -1e-9 && capped.bodyBounds.y >= 8 - 1e-9);
  assert.ok(capped.bodyBounds.x + capped.bodyBounds.width <= 340 + 1e-9);
  assert.ok(capped.bodyBounds.y + capped.bodyBounds.height <= 412 + 1e-9);
});

test("Motion feet stand level with a Classic pet's, so gravity rests both on one line", () => {
  const base = input(600, 641, 320, 617);
  const geometry = { ...base.geometry, pixelsPerUnit: 2.4639 };
  for (const scale of [0.35, 0.5, 0.75, 1, 1.25]) {
    const { foot } = calculateMotionLayout({ ...base, geometry, requestedScale: scale });
    const classicFeet = 420 - 28 - 6 * scale;
    assert.ok(Math.abs(foot.y - classicFeet) <= 2, `scale ${scale}: ${foot.y} is not level with ${classicFeet}`);
  }
});

test("STARK geometry with transparent space below the foot honors Large scale and stays contained", () => {
  const layout = calculateMotionLayout({
    geometry: { width: 627, height: 627, pixelsPerUnit: 2.5, footAnchor: { x: 311, y: 510 } },
    requestedScale: 1,
    windowWidth: 340,
    windowHeight: 420,
    hitboxBottomInset: 0,
    hitPadding: 8,
    groundInset: 28,
    flipped: false,
  });
  close(layout.effectiveScale, 1);
  close(layout.bodyBounds.width, 250.8);
  close(layout.bodyBounds.height, 250.8);
  close(layout.bodyBounds.x, 45.6);
  close(layout.bodyBounds.y, 161.2);
  close(layout.foot.x, 170);
  close(layout.foot.y, 365.2);
  close(layout.bodyBounds.x + 124.4, layout.foot.x);
  close(layout.bodyBounds.y + 204, layout.foot.y);
  assert.ok(layout.bodyBounds.x >= 0 && layout.bodyBounds.y >= 8 - 1e-9);
  assert.ok(layout.bodyBounds.x + layout.bodyBounds.width <= 340 + 1e-9);
  assert.ok(layout.bodyBounds.y + layout.bodyBounds.height <= 412 + 1e-9);
  assert.ok(layout.hitboxBounds.x >= 0 && layout.hitboxBounds.y >= 0);
  assert.ok(layout.hitboxBounds.x + layout.hitboxBounds.width <= 340 + 1e-9);
  assert.ok(layout.hitboxBounds.y + layout.hitboxBounds.height <= 420 + 1e-9);
  assert.ok(layout.hitboxBounds.x + layout.hitboxBounds.width <= 340 + 1e-9);
  assert.ok(layout.hitboxBounds.y + layout.hitboxBounds.height <= 420 + 1e-9);
});

test("native input shape covers both fitted hitbox and shifted body after expansion", () => {
  const layout = calculateMotionLayout(input(4096, 4096, 512, 4096));
  const shape = calculatePetInteractiveShape({ windowWidth: 420, windowHeight: 640, spriteWidth: 4096, spriteHeight: 4096, scale: 0.75, hasBubble: false, isExpanded: true, motionLayout: layout });
  for (const [index, rect] of [layout.hitboxBounds, layout.bodyBounds].entries()) {
    const actual = shape.shape[index]!;
    assert.ok(actual.x <= rect.x + 40 && actual.y <= rect.y + 220);
    assert.ok(actual.x + actual.width >= rect.x + 40 + rect.width && actual.y + actual.height >= rect.y + 220 + rect.height);
  }
});

test("Motion bubble and compact composer masks follow the committed document layout", () => {
  const base = input(600, 641, 320, 617, 0.5);
  const layout = calculateMotionLayout({ ...base, geometry: { ...base.geometry, pixelsPerUnit: 2.4639 } });
  const common = {
    windowWidth: 340, windowHeight: 420, spriteWidth: 600, spriteHeight: 641,
    scale: 0.5, motionDocumentBodyHeight: layout.bodyBounds.height, motionLayout: layout,
  };
  const overlayHeight = Math.ceil(layout.bodyBounds.height);
  const bubble = calculatePetInteractiveShape({ ...common, hasBubble: true }).shape.at(-1)!;
  assert.equal(bubble.y, 420 - (22 + overlayHeight + 8) - 156);

  const composer = calculatePetInteractiveShape({ ...common, hasBubble: false, isCompactOpen: true }).compactComposer!;
  assert.equal(composer.y, 420 - (22 + overlayHeight + 18) - 152);
});

test("live Motion scale overrides change body bounds but not document overlay masks", () => {
  const base = input(600, 641, 320, 617, 0.35);
  const geometry = { ...base.geometry, pixelsPerUnit: 2.4639 };
  const committed = calculateMotionLayout({ ...base, geometry });
  const overridden = calculateMotionLayout({ ...base, geometry, requestedScale: 2 });
  const common = {
    windowWidth: 340, windowHeight: 420, spriteWidth: 600, spriteHeight: 641,
    scale: 0.35, motionDocumentBodyHeight: committed.bodyBounds.height,
  };
  assert.notEqual(committed.bodyBounds.height, overridden.bodyBounds.height);
  for (const overlay of [{ hasBubble: true }, { hasBubble: false, isCompactOpen: true }, { hasBubble: false, isExpanded: true }]) {
    const before = calculatePetInteractiveShape({ ...common, ...overlay, motionLayout: committed });
    const after = calculatePetInteractiveShape({ ...common, ...overlay, motionLayout: overridden });
    assert.deepEqual(before.shape.at(-1), after.shape.at(-1));
  }
});
