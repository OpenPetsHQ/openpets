import assert from "node:assert/strict";
import { test } from "node:test";

import type { PetClockworkState } from "../../src/pets/pet-clockwork-types.js";
import { createPetClockwork, springLastsMs, type ClockworkClip } from "../../src/preload/pet/pet-clockwork.js";

const idle: ClockworkClip = { resting: true, winds: false, calm: false, held: false };
const busy: ClockworkClip = { ...idle, resting: false };
const asleep: ClockworkClip = { ...busy, calm: true };
const petted: ClockworkClip = { ...busy, winds: true };
const held: ClockworkClip = { ...busy, held: true };

function createSetup() {
  const reports: PetClockworkState[] = [];
  const clockwork = createPetClockwork({ durationMs: () => 3000, onStateChanged: (state) => { reports.push(state); } });
  const run = (milliseconds: number, clip = idle): void => {
    for (let left = milliseconds; left > 0; left -= 50) clockwork.advance(Math.min(50, left), clip);
  };
  const shown = (clip = idle): string | null => clockwork.pose(clip)?.animation ?? null;
  return { clockwork, run, shown, reports };
}

test("he runs for most of an hour, slows to a stop and waits", () => {
  const { clockwork, run, shown, reports } = createSetup();
  run(springLastsMs - 1000);
  assert.equal(shown(), null);
  run(1100);
  assert.equal(shown(), "wind-down");
  run(3000);
  assert.equal(shown(), "wound-down");
  run(600_000);
  assert.equal(shown(), "wound-down");
  assert.equal(clockwork.level(), 0);
  assert.deepEqual(reports, ["stopped"]);
});

test("winding fills his spring while the key turns", () => {
  const { clockwork, run, shown, reports } = createSetup();
  clockwork.windDown();
  run(3200);
  clockwork.windUp();
  assert.equal(shown(), "wind-up");
  run(900);
  assert.ok(clockwork.level() > 0.3 && clockwork.level() < 0.7);
  run(2100);
  assert.equal(shown(), null);
  assert.equal(clockwork.level(), 1);
  assert.deepEqual(reports, ["stopped", "running"]);
});

test("stroking a stopped robot winds him too", () => {
  const { clockwork, run, shown } = createSetup();
  clockwork.windDown();
  run(3200);
  run(50, petted);
  assert.equal(shown(petted), "wind-up");
});

test("he never runs down in the middle of something, and still does what he is asked when he has", () => {
  const { clockwork, run, shown } = createSetup();
  clockwork.windDown();
  run(10_000, busy);
  assert.equal(shown(busy), null);
  run(3200);
  assert.equal(shown(), "wound-down");
  assert.equal(shown(busy), null);
  assert.equal(shown(held), "wound-down", "he hangs limp from the hand");
});

test("sleeping costs no spring", () => {
  const { clockwork, run } = createSetup();
  run(springLastsMs, asleep);
  assert.equal(clockwork.level(), 1);
});

test("a picture that stands still runs down and is wound at once", () => {
  const { clockwork, shown, reports } = createSetup();
  clockwork.windDown();
  clockwork.settle(busy);
  assert.equal(shown(busy), null);
  clockwork.settle(idle);
  assert.equal(shown(), "wound-down");
  clockwork.windUp();
  clockwork.settle(idle);
  assert.equal(shown(), null);
  assert.equal(clockwork.level(), 1);
  assert.deepEqual(reports, ["stopped", "running"]);
});
