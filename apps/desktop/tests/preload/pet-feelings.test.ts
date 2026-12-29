import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { findBlinkFrame } from "../../src/preload/pet/classic-sleep-face.js";
import { locatePetHead } from "../../src/preload/pet/pet-head-anchor.js";
import { createHeadLine } from "../../src/preload/pet/pet-head-line.js";
import { createRubGesture } from "../../src/preload/pet/pet-rub-gesture.js";
import { selectStandingSign, type PetFeelingsInput } from "../../src/preload/pet/pet-sign-selection.js";

describe("standing sign", () => {
  const calm: PetFeelingsInput = { feelings: { needsYou: false }, paused: false, suspended: false };
  const needed: PetFeelingsInput = { ...calm, feelings: { needsYou: true } };

  it("shows one sign at a time, and an agent that needs the user beats a nap", () => {
    assert.equal(selectStandingSign(calm, false), null);
    assert.equal(selectStandingSign({ ...calm, semanticState: "resting" }, false), "sleep");
    assert.equal(selectStandingSign({ ...needed, semanticState: "resting" }, false), "needs-you");
  });

  it("steps aside while the pet is being petted or talked to", () => {
    assert.equal(selectStandingSign(needed, true), null);
    assert.equal(selectStandingSign({ ...needed, semanticState: "listening" }, false), null);
  });

  it("shows nothing when the effects are off or the pet is paused", () => {
    assert.equal(selectStandingSign({ ...calm, feelings: undefined, semanticState: "resting" }, false), null);
    assert.equal(selectStandingSign({ ...needed, paused: true }, false), null);
  });
});

describe("rub gesture", () => {
  const rubbedDistance = (xs: readonly number[], stepMs = 16): number => {
    const gesture = createRubGesture();
    return xs.reduce((total, x, index) => total + gesture.move({ x, y: 100 }, index * stepMs), 0);
  };

  it("ignores a cursor that only crosses the pet, even with a shaky hand", () => {
    assert.equal(rubbedDistance([0, 20, 40, 60, 80, 100]), 0);
    assert.equal(rubbedDistance([0, 20, 19, 40, 39, 60, 80]), 0);
  });

  it("counts back-and-forth strokes", () => {
    assert.ok(rubbedDistance([0, 20, 40, 20, 0, 20, 40]) >= 60, "rubbing counts from the first turn on");
  });

  it("starts over after a pause or after leaving the pet", () => {
    assert.equal(rubbedDistance([0, 20, 40, 20, 0], 2_000), 0);
    const gesture = createRubGesture();
    for (const [index, x] of [0, 20, 40, 20].entries()) gesture.move({ x, y: 0 }, index * 16);
    gesture.move(null, 80);
    gesture.move({ x: 0, y: 0 }, 96);
    assert.equal(gesture.move({ x: 20, y: 0 }, 112), 0);
  });
});

describe("head position", () => {
  const drawFrame = (flipped: boolean) => {
    const size = 100;
    const data = new Uint8ClampedArray(size * size * 4);
    const fill = (left: number, top: number, width: number, height: number): void => {
      for (let y = top; y < top + height; y += 1) {
        for (let x = left; x < left + width; x += 1) data[(y * size + x) * 4 + 3] = 255;
      }
    };
    // A wide body with a small head on its left side.
    fill(20, 60, 70, 40);
    fill(20, 40, 20, 20);
    return locatePetHead({
      data, imageWidth: size, flipped,
      region: { x: 0, y: 0, width: size, height: size },
      rect: { left: 10, top: 0, width: 200, height: 200 },
    });
  };

  it("finds the head rather than the middle of the body, also when mirrored", () => {
    const head = drawFrame(false)!;
    assert.ok(Math.abs(head.x - 70) < 4, `head at ${head.x}`);
    assert.ok(Math.abs(head.top - 80) < 4);
    assert.ok(Math.abs(drawFrame(true)!.x - 150) < 4);
  });

  it("has no head for an empty frame", () => {
    assert.equal(locatePetHead({
      data: new Uint8ClampedArray(400), imageWidth: 10, flipped: false,
      region: { x: 0, y: 0, width: 10, height: 10 },
      rect: { left: 0, top: 0, width: 10, height: 10 },
    }), null);
  });
});

describe("resting on the head", () => {
  const stepMs = 80;

  /** Follows a head that is at each of the given heights for one step. */
  const restingHeights = (headHeights: readonly number[], pushedByJumps = true): number[] => {
    const line = createHeadLine({ pushedByJumps, settleMs: 900 });
    return headHeights.map((headHeight, index) => line.follow({ headHeight, petHeight: 100, atMs: index * stepMs }));
  };
  const hold = (headHeight: number, durationMs: number): number[] => {
    return new Array<number>(Math.ceil(durationMs / stepMs)).fill(headHeight);
  };

  const jump = [100, 110, 125, 130, 125, 110];

  it("stays still while the pet breathes", () => {
    const breathing = [100, 98, 96, 95, 96, 98, 100];
    const heights = restingHeights([...breathing, ...breathing, ...hold(95, 3_000)]);
    assert.deepEqual([...new Set(heights)], [100]);
  });

  it("never lets a jumping pet run into a bubble, and comes back down after the landing", () => {
    const heights = restingHeights([...jump, ...hold(100, 2_000)]);
    jump.forEach((headHeight, index) => assert.ok(heights[index]! >= headHeight, `covered at ${headHeight}`));
    assert.equal(heights[jump.length], 130, "the bubble does not drop the moment the pet lands");
    assert.ok(heights.at(-1)! <= 106, `still at ${heights.at(-1)}`);
  });

  it("keeps a chat box still while the pet jumps", () => {
    const heights = restingHeights([...jump, ...hold(100, 2_000)], false);
    assert.deepEqual([...new Set(heights)], [100]);
  });

  it("follows a pet that lies down and gets up again", () => {
    for (const pushedByJumps of [true, false]) {
      const heights = restingHeights([...hold(100, 500), ...hold(60, 2_000), ...hold(100, 2_000)], pushedByJumps);
      assert.ok(heights.includes(60));
      assert.equal(heights.at(-1), 100);
    }
  });
});

describe("closed eyes of a Classic pet", () => {
  const layout = { frameWidth: 192, frameHeight: 208, row: 0, frames: 6 };

  /** A round face that bobs a little from frame to frame; `blink` frames have lids instead of eyes. */
  const drawSheet = (blink: number | null) => {
    const width = layout.frameWidth * layout.frames;
    const data = new Uint8ClampedArray(width * layout.frameHeight * 4);
    const fill = (left: number, top: number, w: number, h: number, value: number): void => {
      for (let y = top; y < top + h; y += 1) {
        for (let x = left; x < left + w; x += 1) data.set([value, value, value, 255], (y * width + x) * 4);
      }
    };
    for (let frame = 0; frame < layout.frames; frame += 1) {
      const left = frame * layout.frameWidth;
      const bob = frame % 2 ? 4 : 0;
      fill(left + 40, 30 + bob, 112, 160, 200);
      for (const eye of [66, 110]) {
        if (frame === blink) fill(left + eye, 82 + bob, 16, 4, 20);
        else fill(left + eye, 70 + bob, 16, 24, 20);
      }
    }
    return { width, height: layout.frameHeight, data };
  };

  it("picks the frame that blinks and none when no frame does", () => {
    assert.equal(findBlinkFrame(drawSheet(3), layout), 3);
    assert.equal(findBlinkFrame(drawSheet(null), layout), null);
  });
});
