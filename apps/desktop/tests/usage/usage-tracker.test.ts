import assert from "node:assert/strict";
import { test } from "node:test";

import type { AtomicJsonStore } from "../../src/shared/atomic-json-store.js";
import { emptyUsageState, normalizeUsageState, type UsageState } from "../../src/usage/usage-badges-core.js";
import { createUsageTracker, type PetOnDesktop } from "../../src/usage/usage-tracker.js";

function memoryStore(): AtomicJsonStore<UsageState> {
  let state = emptyUsageState();
  const write = (next: UsageState): UsageState => {
    state = normalizeUsageState(JSON.parse(JSON.stringify(next)));
    return state;
  };
  return {
    read: () => state,
    write,
    update: (updater) => write(updater(state)),
    flushSync: () => {},
    reset: () => { state = emptyUsageState(); },
  };
}

function createHarness() {
  const world = {
    now: new Date(2026, 0, 1, 12),
    idleSeconds: 0,
    pets: [{ petId: "corgi", outfitId: null }] as PetOnDesktop[],
    focus: undefined as unknown,
    water: { drinksByDay: undefined as unknown, goal: 8 },
    canCelebrate: true,
    celebrated: [] as Array<readonly [string, string | null]>,
  };
  const tracker = createUsageTracker({
    store: memoryStore(),
    now: () => world.now,
    getIdleSeconds: () => world.idleSeconds,
    listPetsOnDesktop: () => world.pets,
    readFocusHistory: () => world.focus,
    readWaterHistory: () => world.water,
    celebrate: (badgeId, petId) => {
      if (world.canCelebrate) world.celebrated.push([badgeId, petId]);
      return world.canCelebrate;
    },
    log: () => {},
  });
  const nextDay = (days = 1) => {
    world.now = new Date(world.now.getFullYear(), world.now.getMonth(), world.now.getDate() + days, 12);
  };
  return { world, tracker, nextDay };
}

test("days with a pet add up over breaks, once a day, and only while someone is there", () => {
  const { world, tracker, nextDay } = createHarness();
  tracker.check();
  tracker.check();
  assert.equal(tracker.getProgress().petDays.corgi, 1);

  nextDay();
  world.idleSeconds = 60 * 60;
  tracker.check();
  assert.equal(tracker.getProgress().petDays.corgi, 1);

  world.idleSeconds = 0;
  nextDay(30);
  tracker.check();
  assert.equal(tracker.getProgress().petDays.corgi, 2);
});

test("a clock set back adds no days", () => {
  const { tracker, nextDay } = createHarness();
  tracker.check();
  nextDay(-1);
  tracker.check();
  assert.equal(tracker.getProgress().petDays.corgi, 1);
});

test("the pet with the most days celebrates, and waits until it can be seen", () => {
  const { world, tracker, nextDay } = createHarness();
  world.canCelebrate = false;
  for (let day = 0; day < 7; day += 1) {
    tracker.check();
    nextDay();
    world.pets = [{ petId: "cat", outfitId: null }, { petId: "corgi", outfitId: null }];
  }
  assert.ok(tracker.getProgress().earned.together_7);
  assert.deepEqual(world.celebrated, []);

  world.canCelebrate = true;
  world.pets = [];
  tracker.check();
  tracker.check();
  assert.deepEqual(world.celebrated, [["together_7", "corgi"]]);
});

test("focus sessions keep counting after the plugin forgets old days", () => {
  const { world, tracker } = createHarness();
  world.focus = { "2026-01-01": { sessions: 4 }, "2026-01-02": { sessions: 3 } };
  tracker.check();
  world.focus = { "2026-01-02": { sessions: 5 }, "2026-01-03": { sessions: 2 } };
  tracker.check();
  tracker.check();
  assert.equal(tracker.getProgress().counts.deep_work, 11);
  assert.ok(tracker.getProgress().earned.deep_work_10);
});

test("water counts days that reached the goal, not drinks", () => {
  const { world, tracker } = createHarness();
  world.water = { goal: 8, drinksByDay: { "2026-01-01": 8, "2026-01-02": 3 } };
  tracker.check();
  world.water = { goal: 8, drinksByDay: { "2026-01-01": 8, "2026-01-02": 9 } };
  tracker.check();
  tracker.check();
  assert.equal(tracker.getProgress().counts.well_watered, 2);
});

test("each outfit counts once, per pet", () => {
  const { world, tracker } = createHarness();
  world.pets = [{ petId: "corgi", outfitId: "scarf" }, { petId: "cat", outfitId: "scarf" }];
  tracker.check();
  tracker.check();
  assert.equal(tracker.getProgress().counts.well_dressed, 2);
});

test("several steps reached at once are celebrated as one", () => {
  const { world, tracker } = createHarness();
  world.focus = { "2026-01-01": { sessions: 60 } };
  tracker.check();
  tracker.check();
  assert.deepEqual(world.celebrated, [["deep_work_50", null]]);
  assert.ok(tracker.getProgress().earned.deep_work_10);
});

test("a day with an agent counts once", () => {
  const { tracker, nextDay } = createHarness();
  tracker.noteAgentActivity();
  tracker.noteAgentActivity();
  nextDay();
  tracker.noteAgentActivity();
  assert.equal(tracker.getProgress().counts.coworker, 2);
  assert.ok(tracker.getProgress().earned.coworker_1);
});

test("a damaged file keeps the counts that are still readable", () => {
  const state = normalizeUsageState({ petDays: { corgi: { days: 12, lastDay: "2026-01-01" } }, focus: "?", earned: { nope: 1 } });
  assert.equal(state.petDays.corgi?.days, 12);
  assert.equal(state.focus.total, 0);
  assert.deepEqual(state.earned, {});
});
