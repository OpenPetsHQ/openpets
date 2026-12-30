import assert from "node:assert/strict";
import test from "node:test";

import { planPetWalk } from "../../src/pets/pet-walk.js";

const timing = { introMs: 1000, loopMs: 500, outroMs: 1000 };

test("the glide stops before the pet stands still again, at any length", () => {
  for (const wantedMs of [120, 800, 2900, 6000, 24_000]) {
    const plan = planPetWalk(wantedMs, timing);
    const animationMs = timing.introMs + plan.passes * timing.loopMs + timing.outroMs;
    assert.ok(plan.delayMs > 0 && plan.delayMs < timing.introMs);
    assert.ok(plan.delayMs + plan.moveMs < animationMs);
    assert.ok(plan.moveMs <= 10_000);
  }
});

test("a longer walk takes more strides", () => {
  assert.ok(planPetWalk(6000, timing).passes > planPetWalk(1600, timing).passes);
});

test("a walk without turning clips still takes a step", () => {
  assert.equal(planPetWalk(120, { introMs: 0, loopMs: 500, outroMs: 0 }).passes, 1);
});
