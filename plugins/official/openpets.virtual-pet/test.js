// Golden test for openpets.virtual-pet.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  cleanState,
  getMood,
  addXp,
  applyDecay,
  register,
  SCHEDULE_ID,
} from "./index.js";

let createTestHarness;
try {
  ({ createTestHarness } = await import("@open-pets/plugin-sdk/testing"));
} catch {
  ({ createTestHarness } = await import(new URL("../../../packages/sdk/dist/testing.js", import.meta.url)));
}

let activeHarness = null;
const originalDateNow = Date.now;
Object.defineProperty(Date, "now", {
  value: () => {
    if (activeHarness && activeHarness.clock) {
      return activeHarness.clock.now();
    }
    return 1000000;
  },
  configurable: true,
});

// 1) Test Pure Helpers
{
  // cleanState
  const defaultState = cleanState(null);
  assert.equal(defaultState.hunger, 80);
  assert.equal(defaultState.energy, 80);
  assert.equal(defaultState.happiness, 80);
  assert.equal(defaultState.affection, 50);
  assert.equal(defaultState.level, 1);
  assert.equal(defaultState.xp, 0);

  const customState = cleanState({ hunger: 20, level: 3, careCounts: { fed: 5 } });
  assert.equal(customState.hunger, 20);
  assert.equal(customState.level, 3);
  assert.equal(customState.careCounts.fed, 5);

  // getMood
  assert.equal(getMood({ hunger: 80, energy: 80, happiness: 80, affection: 80, sleptUntil: 0 }, 1000), "happy");
  assert.equal(getMood({ hunger: 80, energy: 80, happiness: 80, affection: 80, sleptUntil: 5000 }, 1000), "sleeping");
  assert.equal(getMood({ hunger: 20, energy: 80, happiness: 80, affection: 50, sleptUntil: 0 }, 1000), "hungry");
  assert.equal(getMood({ hunger: 80, energy: 10, happiness: 80, affection: 50, sleptUntil: 0 }, 1000), "tired");
  assert.equal(getMood({ hunger: 80, energy: 80, happiness: 15, affection: 50, sleptUntil: 0 }, 1000), "bored");

  // addXp
  const levelUp = addXp({ xp: 45, level: 1 }, 10);
  assert.equal(levelUp.xp, 5);
  assert.equal(levelUp.level, 2);
  assert.equal(levelUp.leveledUp, true);

  const normalXp = addXp({ xp: 10, level: 1 }, 10);
  assert.equal(normalXp.xp, 20);
  assert.equal(normalXp.level, 1);
  assert.equal(normalXp.leveledUp, false);

  // applyDecay
  // 2 hours awake decay: hunger -4, energy -6, happiness -4, affection -2
  const stateDecayed = applyDecay({ hunger: 80, energy: 80, happiness: 80, affection: 50, sleptUntil: 0, lastSeenAt: 1000 }, 2 * 3600_000, 1000 + 2 * 3600_000);
  assert.equal(stateDecayed.hunger, 76);
  assert.equal(stateDecayed.energy, 74);
  assert.equal(stateDecayed.happiness, 76);
  assert.equal(stateDecayed.affection, 48);

  // 1 hour sleep decay: hunger -2, energy +15, happiness -0.5, affection same
  const stateSlept = applyDecay({ hunger: 80, energy: 50, happiness: 80, affection: 50, sleptUntil: 1000 + 3600_000, lastSeenAt: 1000 }, 3600_000, 1000 + 3600_000);
  assert.equal(stateSlept.hunger, 78);
  assert.equal(stateSlept.energy, 65);
  assert.equal(stateSlept.happiness, 79.5);
  assert.equal(stateSlept.affection, 50);
}

const PERMISSIONS = ["pet:speak", "pet:interact", "pet:pin", "pet:reaction", "schedule", "storage", "commands", "audio", "events"];
const LOCALES = { en: JSON.parse(await readFile(new URL("./locales/en.json", import.meta.url), "utf8")) };

// 2) Start / Reconcile logic
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: 100_000_000_000 });
  activeHarness = h;
  await h.start();
  // Expect state to be initialized is storage
  h.expectStored("state", (s) => s.lastSeenAt === 100_000_000_000 && s.hunger === 80);
  // Expect schedules to contain tick schedule
  assert.ok(h.calls.schedules.has(SCHEDULE_ID));
  // Expect pinned status bubble to show HUD
  h.expectBubble({ sticky: true, pin: true });
  assert.deepEqual(h.calls.bubbles[0].spec.dismissOn, [], "HUD must not dismiss when clicked or when the pet is clicked");
  
  // Verify that the bubble contains the correct HUD items/values rather than text
  const lastBubble = h.calls.bubbles[h.calls.bubbles.length - 1];
  assert.ok(lastBubble, "Should have a bubble");
  assert.ok(lastBubble.spec.hud, "Bubble should have a HUD spec");
  assert.equal(lastBubble.spec.hud.items.length, 4);
  
  const [food, energy, play, bond] = lastBubble.spec.hud.items;
  assert.equal(food.icon, "food");
  assert.equal(food.value, 80);
  assert.equal(food.tone, "amber");
  assert.equal(food.label, "Food");
  
  assert.equal(energy.icon, "zap");
  assert.equal(energy.value, 80);
  assert.equal(energy.tone, "blue");
  assert.equal(energy.label, "Energy");
  
  assert.equal(play.icon, "play");
  assert.equal(play.value, 80);
  assert.equal(play.tone, "green");
  assert.equal(play.label, "Play");
  
  assert.equal(bond.icon, "heart");
  assert.equal(bond.value, 50);
  assert.equal(bond.tone, "pink");
  assert.equal(bond.label, "Bond");

  h.expectNoErrors();
}

// 2b) With showStats disabled, no HUD bubble is pinned
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: 100_000_000_000, config: { showStats: false } });
  activeHarness = h;
  await h.start();
  // No pinned status bubble should be created when stats are hidden
  assert.equal(h.calls.bubbles.length, 0, "Should not create a HUD bubble when showStats is false");
  h.expectNoErrors();
}

// 3) Reconcile with wall-clock decay catch-up
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: 101_000_000_000 });
  activeHarness = h;
  // Set old state manually in storage. Last seen 2 hours ago.
  const oldState = cleanState({ hunger: 100, energy: 100, happiness: 100, affection: 100, lastSeenAt: 101_000_000_000 - 2 * 3600_000 });
  await h.ctx.storage.set("state", oldState);
  await h.start();
  
  // 2 hours elapsed = hunger -4 (96), energy -6 (94), happiness -4 (96), affection -2 (98)
  h.expectStored("state", (s) => s.hunger === 96 && s.energy === 94 && s.happiness === 96 && s.affection === 98);
  h.expectNoErrors();
}

// 4) Commands / actions mutate stats
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: 102_000_000_000 });
  activeHarness = h;
  await h.start();
  
  // Feed command: hunger +25, xp +5
  await h.runCommand("feed");
  h.expectStored("state", (s) => s.hunger === 100 && s.xp === 5 && s.careCounts.fed === 1);
  h.expectSpoke(/food|munch|tasty|delicious/);


  // Play command: happiness +25, energy -15, xp +5
  await h.runCommand("play");
  h.expectStored("state", (s) => s.happiness === 100 && s.energy === 65 && s.xp === 10 && s.careCounts.played === 1);
  h.expectSpoke(/fun|Yay|games|Again/);

  // Pet command: affection +15, happiness +10, xp +3
  await h.runCommand("pet");
  h.expectStored("state", (s) => s.affection === 65 && s.happiness === 100 && s.xp === 13 && s.careCounts.petted === 1);
  h.expectSpoke(/Purr|nuzzles|Warm|soft/);

  // Nap command: energy +40, sleptUntil is set
  await h.runCommand("nap");
  h.expectStored("state", (s) => s.energy === 100 && s.sleptUntil === 102_000_000_000 + 15 * 60_000 && s.careCounts.napped === 1);
  h.expectSpoke(/Zzz|curls|Sleepy|Resting/);
  assert.equal(h.companions.state("default"), "resting");

  // Show status command
  await h.runCommand("status");
  h.expectSpoke(/resting|hungry|sleepy|play|great|content/);

  h.expectNoErrors();
}

// 5) Play wakes up pet if sleeping
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: 103_000_000_000 });
  activeHarness = h;
  await h.start();
  await h.runCommand("nap"); // sleeping until 103B + 15M
  h.expectStored("state", (s) => s.sleptUntil > 0);
  
  // Running play should wake up pet
  await h.runCommand("play");
  h.expectStored("state", (s) => s.sleptUntil === 0);
  h.expectNoErrors();
}

// 5b) Assistant capabilities reuse care mutations without command speech.
{
  const now = 103_500_000_000;
  const h = createTestHarness(register, {
    permissions: PERMISSIONS,
    locales: LOCALES,
    config: { sound: "care-chime" },
    nowMs: now,
  });
  activeHarness = h;
  await h.start();

  assert.deepEqual(
    [...h.calls.assistantCapabilities.keys()],
    [
      "virtual-pet.status",
      "virtual-pet.feed",
      "virtual-pet.play",
      "virtual-pet.pet",
      "virtual-pet.nap",
    ],
  );

  const updatesBeforeStatus = h.calls.bubbles[0].updates.length;
  const status = await h.runCapability("virtual-pet.status", {});
  assert.equal(status.ok, true);
  assert.equal(status.action, "status");
  assert.equal(status.isSleeping, false);
  assert.equal(status.state.hunger, 80);
  assert.equal(status.mood, "content");
  assert.equal(h.calls.bubbles[0].updates.length, updatesBeforeStatus, "assistant status check must stay read-only and not mutate the HUD");

  const fed = await h.runCapability("virtual-pet.feed", {});
  assert.equal(fed.state.hunger, 100);
  assert.equal(fed.state.careCounts.fed, 1);
  h.expectStored("state", (state) => state.hunger === 100 && state.careCounts.fed === 1);

  const played = await h.runCapability("virtual-pet.play", {});
  assert.equal(played.state.happiness, 100);
  assert.equal(played.state.energy, 65);
  assert.equal(played.state.careCounts.played, 1);

  const petted = await h.runCapability("virtual-pet.pet", {});
  assert.equal(petted.state.affection, 65);
  assert.equal(petted.state.careCounts.petted, 1);

  const napped = await h.runCapability("virtual-pet.nap", {});
  assert.equal(napped.state.energy, 100);
  assert.equal(napped.state.careCounts.napped, 1);
  assert.equal(napped.state.sleptUntil, now + 15 * 60_000);

  assert.equal(napped.isSleeping, true);
  assert.equal(h.calls.speak.length, 0, "assistant care actions must not use command speech");
  assert.equal(h.companions.state("default"), "resting");
  assert.equal(h.calls.sounds.length, 4, "assistant care actions must preserve action sounds");
  assert.ok(h.calls.bubbles[0].updates.length >= 4, "assistant care actions must update the pinned HUD");
  h.expectNoErrors();
}

// 6) Click event triggers petting
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: 104_000_000_000 });
  activeHarness = h;
  await h.start();
  
  // Emit click event
  await h.emit("pet:clicked", {});
  h.expectStored("state", (s) => s.affection === 65 && s.careCounts.petted === 1);
  h.expectSpoke(/Purr|nuzzles|Warm|soft/);
  h.expectNoErrors();
}

// 7) Nudge neglected
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: 105_000_000_000 });
  activeHarness = h;
  // Set neglected state
  const neglectedState = cleanState({ hunger: 10, lastSeenAt: 105_000_000_000 - 15 * 60_000 });
  await h.ctx.storage.set("state", neglectedState);
  await h.start();
  
  assert.equal(h.calls.speak.length, 0);
  h.expectStored("state", (s) => s.lastNudgeAt === 0);

  // If we advance clock by 5 mins, nudge should NOT fire again (cooldown)
  const previousSpeakCount = h.calls.speak.length;
  await h.clock.advance("5m");
  assert.equal(h.calls.speak.length, previousSpeakCount, "nudge should not spam");
  
  h.expectNoErrors();
}

// The saved global care state survives a restart and a different presenter.
{
  const now = 106_000_000_000;
  const saved = cleanState({ hunger: 41, energy: 63, lastSeenAt: now, sleptUntil: now + 60_000, careCounts: { fed: 7 } });
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: now });
  activeHarness = h;
  await h.ctx.storage.set("state", saved);
  await h.start();
  assert.equal(h.companions.state("default"), "resting");
  h.expectStored("state", (state) => state.hunger === 41 && state.careCounts.fed === 7);
  await h.clock.advance("1m");
  assert.equal(h.companions.state("default"), "idle");
  await h.stop();
}

// Retargeting changes presentation, not the global care data.
{
  const pets = [
    { companionId: "first", petId: "cat", name: "Cat", visible: true },
    { companionId: "second", petId: "dog", name: "Dog", visible: true },
  ];
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: 106_500_000_000, initialPets: pets });
  activeHarness = h;
  await h.start();
  await h.runCapability("virtual-pet.feed", {});
  h.companions.setTarget("second", "first");
  const result = await h.runCapability("virtual-pet.nap", {});
  assert.equal(result.state.careCounts.fed, 1);
  assert.equal(h.companions.state("second"), "resting");
  assert.equal(h.companions.state("first"), "idle");
  await h.stop();
}

// Unsupported or absent presentation cannot prevent authoritative care outcomes.
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: 107_000_000_000, initialPets: [] });
  activeHarness = h;
  await h.start();
  assert.equal((await h.runCapability("virtual-pet.feed", {})).state.careCounts.fed, 1);
  assert.equal((await h.runCapability("virtual-pet.nap", {})).state.careCounts.napped, 1);
  h.expectStored("state", (state) => state.careCounts.fed === 1 && state.careCounts.napped === 1);
  await h.stop();
}

// Supported playback is decorative and may remain unfinished without blocking care.
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: 108_000_000_000 });
  activeHarness = h;
  h.companions.setCapabilities({ available: true, companionId: "default", appearanceRevision: "care", states: ["idle", "resting"], actions: ["celebrate", "acknowledge"], movement: { left: false, right: false } });
  await h.start();
  assert.equal((await h.runCapability("virtual-pet.feed", {})).state.careCounts.fed, 1);
  await h.runCapability("virtual-pet.nap", {});
  assert.equal(h.companions.state("default"), "resting");
  await h.runCapability("virtual-pet.play", {});
  assert.equal(h.companions.state("default"), "idle");
  await h.runCapability("virtual-pet.nap", {});
  assert.equal(h.companions.state("default"), "resting");
  await h.stop();
  assert.equal(h.companions.state("default"), "idle");
}

// A delayed old acquisition cannot replace or release a newer nap.
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: 108_500_000_000 });
  activeHarness = h;
  const holdState = h.ctx.pet.holdState.bind(h.ctx.pet);
  let finishOld;
  let first = true;
  h.ctx.pet.holdState = async (state) => {
    const handle = await holdState(state);
    if (first) {
      first = false;
      await new Promise((resolve) => { finishOld = resolve; });
    }
    return handle;
  };
  await h.start();
  await h.runCapability("virtual-pet.nap", {});
  await h.runCapability("virtual-pet.feed", {});
  await h.runCapability("virtual-pet.nap", {});
  finishOld();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(h.companions.state("default"), "resting");
  await h.stop();
}

// Nudges remain available only after explicit opt-in.
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, config: { nudges: true }, nowMs: 109_000_000_000 });
  activeHarness = h;
  await h.ctx.storage.set("state", cleanState({ hunger: 10 }));
  await h.start();
  h.expectSpoke(/hungry/);
  await h.stop();
}

// Feed and pet prefer eat/petted when supported and fall back to celebrate/acknowledge otherwise.
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: 109_500_000_000 });
  activeHarness = h;
  const performed = [];
  const originalPerform = h.ctx.pet.perform.bind(h.ctx.pet);
  h.ctx.pet.perform = async (action, opts) => {
    performed.push(action);
    return originalPerform(action, opts);
  };
  h.companions.setCapabilities({
    available: true,
    companionId: "default",
    appearanceRevision: "motion-v2",
    states: ["idle", "resting"],
    actions: ["greet", "acknowledge", "celebrate", "eat", "petted"],
    movement: { left: true, right: true },
  });
  await h.start();
  await h.runCommand("feed");
  await h.runCommand("pet");
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(performed, ["eat", "petted"]);

  performed.length = 0;
  h.companions.setCapabilities({
    available: true,
    companionId: "default",
    appearanceRevision: "motion-v1",
    states: ["idle"],
    actions: ["greet", "acknowledge", "celebrate"],
    movement: { left: true, right: true },
  });
  await h.runCommand("feed");
  await h.runCommand("pet");
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(performed, ["eat", "celebrate", "petted", "acknowledge"]);
  await h.stop();
}

// Declarative overview exposes care meters and handles feed/nap/wake actions.
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: 110_000_000_000 });
  activeHarness = h;
  await h.start();
  assert.ok(h.calls.overview, "expected initial virtual pet overview");
  const careProgress = h.calls.overview.blocks.find((b) => b.type === "progress");
  assert.equal(careProgress?.items.length, 4, "expected 4 care meters");

  await h.fireOverviewAction("feed");
  h.expectStored("state", (state) => state.careCounts.fed === 1);
  const metricsAfterFeed = h.calls.overview.blocks.find((b) => b.type === "metrics");
  assert.equal(metricsAfterFeed?.items[2]?.value, "5 / 50", "XP metric must match addXp's level * 50 threshold");

  await h.fireOverviewAction("nap");
  const actionsWhileSleeping = h.calls.overview.blocks.find((b) => b.type === "actions");
  assert.ok(actionsWhileSleeping?.items.some((item) => item.id === "wake"), "expected wake action while resting");

  await h.fireOverviewAction("wake");
  const actionsAfterWake = h.calls.overview.blocks.find((b) => b.type === "actions");
  assert.ok(actionsAfterWake?.items.some((item) => item.id === "nap"), "expected nap action after waking");
  await h.stop();
}

Object.defineProperty(Date, "now", {
  value: originalDateNow,
  configurable: true,
});

console.log("openpets.virtual-pet: all checks passed.");
