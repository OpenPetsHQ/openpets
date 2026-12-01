import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";

type Stroke = { x: number; y: number };
const require = createRequire(import.meta.url);
const root = process.env.OPENPETS_DESKTOP_ROOT ?? process.cwd();
const { createPetStrokeRecognizer } = require(join(root, "src/pet-stroke.cjs")) as {
  createPetStrokeRecognizer(): {
    reset(): void;
    sample(point: Stroke & { pointerX: number; at: number }): Stroke | null;
  };
};

const stroke = createPetStrokeRecognizer();
const sample = (x: number, at: number, pointerX = x * 100, y = 0.5) => stroke.sample({ x, y, pointerX, at });

assert.equal(sample(0.2, 0), null);
assert.equal(sample(0.4, 50), null);
assert.equal(sample(0.6, 100), null, "passing over a pet is not a stroke");
const gesture = sample(0.4, 150);
assert.ok(gesture && Math.abs(gesture.x - 0.4) < 0.001 && gesture.y === 0.5);

sample(0.2, 200, 200);
sample(0.6, 250, 200);
assert.equal(sample(0.4, 300, 200), null, "pet movement under a stationary cursor is not a stroke");

stroke.reset();
sample(0.2, 310, 20);
sample(0.6, 320, 60);
assert.equal(sample(0.35, 330, 65), null, "pet movement cannot supply the return leg of a one-way cursor pass");
assert.ok(sample(0.3, 340, 50), "a real cursor reversal finishes the stroke");

stroke.reset();
sample(0.2, 350);
sample(0.6, 400);
stroke.reset();
assert.equal(sample(0.4, 450), null, "leaving the pet cancels a partial stroke");

stroke.reset();
sample(0.2, 500);
sample(0.6, 550);
assert.equal(sample(0.4, 1_550), null, "a pause expires a partial stroke");
