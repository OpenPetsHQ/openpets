import assert from "node:assert/strict";
import { test } from "node:test";

import type { CompanionState } from "@open-pets/plugin-sdk/companion";

import { createCompanionPresentation } from "../../src/pets/companion-presentation.js";
import { createPetAutoSleep, petSleepAfterIdleSeconds, type SleepyPet } from "../../src/pets/pet-auto-sleep.js";

function createHarness() {
  const world = { enabled: true, idleSeconds: 0, busy: false, claims: 0, welcomes: 0, pets: 1 };
  const pet: SleepyPet = {
    id: "cat",
    restState: () => {
      if (world.busy) return "busy";
      return world.claims > 0 ? "resting" : "free";
    },
    fallAsleep: async () => {
      world.claims += 1;
      return {
        companionId: "cat",
        token: "nap",
        update: async () => {
          if (world.claims === 0) throw new Error("State handle invalidated");
        },
        release: async () => { world.claims = 0; },
      };
    },
    welcomeBack: () => { world.welcomes += 1; },
    noteUserPresence: () => {},
  };
  const autoSleep = createPetAutoSleep({
    isEnabled: () => world.enabled,
    getIdleSeconds: () => world.idleSeconds,
    listPets: () => (world.pets > 0 ? [pet] : []),
    setTimeout: () => 0,
    clearTimeout: () => {},
    log: () => {},
  });
  return { world, autoSleep };
}

test("a pet dozes off when the user is away and is happy when they return", async () => {
  const { world, autoSleep } = createHarness();
  world.idleSeconds = petSleepAfterIdleSeconds - 1;
  await autoSleep.check();
  assert.equal(world.claims, 0);

  world.idleSeconds = petSleepAfterIdleSeconds;
  await autoSleep.check();
  await autoSleep.check();
  assert.equal(world.claims, 1);

  world.idleSeconds = 0;
  await autoSleep.check();
  assert.equal(world.claims, 0);
  assert.equal(world.welcomes, 1);
});

test("work for the pet wakes it without a welcome, and it dozes off again afterwards", async () => {
  const { world, autoSleep } = createHarness();
  world.idleSeconds = petSleepAfterIdleSeconds;
  await autoSleep.check();
  world.busy = true;
  await autoSleep.check();
  assert.equal(world.claims, 0);
  assert.equal(world.welcomes, 0);
  world.busy = false;
  await autoSleep.check();
  assert.equal(world.claims, 1);
});

test("a sleeping pet that lost its claim to an outfit change goes back to sleep", async () => {
  const { world, autoSleep } = createHarness();
  world.idleSeconds = petSleepAfterIdleSeconds;
  await autoSleep.check();
  world.claims = 0;
  await autoSleep.check();
  assert.equal(world.claims, 1);
});

test("turning cartoon effects off or quitting wakes the pet", async () => {
  const { world, autoSleep } = createHarness();
  world.idleSeconds = petSleepAfterIdleSeconds;
  await autoSleep.check();
  world.enabled = false;
  await autoSleep.check();
  assert.equal(world.claims, 0);

  world.enabled = true;
  await autoSleep.check();
  await autoSleep.stop();
  assert.equal(world.claims, 0);
});

test("a pet that was busy with an action when it should fall asleep still wakes up", async () => {
  let shown: CompanionState | null = null;
  let endAction = (): void => {};
  const engine = createCompanionPresentation("cat", {
    capabilities: () => ({
      available: true, companionId: "cat", appearanceRevision: "one",
      states: ["resting"], actions: ["celebrate"], movement: { left: true, right: true },
    }),
    applyWinningState: (state) => { shown = state; },
    startFiniteAction: (_id, _action, _revision, onTerminal) => { endAction = () => onTerminal("completed"); },
    cancelFiniteAction: () => {},
  }, { now: () => 0, setTimeout: () => 0, clearTimeout: () => {} });

  let idleSeconds = petSleepAfterIdleSeconds;
  const autoSleep = createPetAutoSleep({
    isEnabled: () => true,
    getIdleSeconds: () => idleSeconds,
    listPets: () => [{
      id: "cat",
      restState: () => (shown === "resting" ? "resting" : "free"),
      fallAsleep: () => engine.holdState({ pluginId: "sleep", generation: 1 }, "resting"),
      welcomeBack: () => {},
      noteUserPresence: () => {},
    }],
    setTimeout: () => 0,
    clearTimeout: () => {},
    log: () => {},
  });

  void engine.perform({ pluginId: "party", generation: 1 }, "celebrate");
  await autoSleep.check();
  await autoSleep.check();
  await autoSleep.check();
  endAction();
  assert.equal(shown, "resting");

  idleSeconds = 0;
  await autoSleep.check();
  assert.equal(shown, null);
});
