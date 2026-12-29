/**
 * Clicking a pet is its built-in response: one greet per click burst, never a
 * queued stack of waves, and a click with no presentable pet doesn't use up
 * the cooldown.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { createCompanionPresentation } from "../../src/pets/companion-presentation.js";
import { createClickGreeter, type ClickGreetingTarget } from "../../src/pets/pet-click-greeting.js";

function recordingTarget(calls: string[]): ClickGreetingTarget {
  return {
    perform: async (_owner, actionId) => {
      calls.push(actionId);
      return { requestId: "r", companionId: "c", actionId, status: "completed" };
    },
  };
}

test("a burst of clicks greets once until the cooldown passes", async () => {
  let now = 1_000;
  const calls: string[] = [];
  const greeter = createClickGreeter(() => now);
  await greeter.greet(() => recordingTarget(calls));
  now += 500;
  assert.equal(await greeter.greet(() => recordingTarget(calls)), null);
  now += 4_000;
  await greeter.greet(() => recordingTarget(calls));
  assert.deepEqual(calls, ["greet", "greet"]);
});

test("a click without a presentable pet does not consume the cooldown", async () => {
  const calls: string[] = [];
  const greeter = createClickGreeter(() => 1_000);
  assert.equal(await greeter.greet(() => null), null);
  await greeter.greet(() => recordingTarget(calls));
  assert.deepEqual(calls, ["greet"]);
});

test("a clicked pet finishes its wave", async () => {
  let now = 1_000;
  let endWave = (): void => {};
  const presentation = createCompanionPresentation("cat", {
    capabilities: () => ({
      available: true, companionId: "cat", appearanceRevision: "one",
      states: [], actions: ["greet"], movement: { left: true, right: true },
    }),
    applyWinningState: () => {},
    startFiniteAction: (_id, _action, _revision, onTerminal) => { endWave = () => onTerminal("completed"); },
    cancelFiniteAction: () => {},
  }, { now: () => now, setTimeout: () => 0, clearTimeout: () => {} });

  const greeting = createClickGreeter(() => now).greet(() => presentation);
  // The built-in pet's longest greeting plays for four seconds.
  now += 4_000;
  endWave();
  assert.equal((await greeting)?.status, "completed");
});
