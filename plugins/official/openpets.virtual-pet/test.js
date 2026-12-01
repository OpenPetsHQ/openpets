// Behaviour tests for openpets.virtual-pet (care). See docs/care.md.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
// Electron evaluates the installed entry as a standalone data URL.
const entry = await readFile(new URL("./index.js", import.meta.url), "utf8");
const {
  HEART_THRESHOLDS,
  MAX_HEARTS,
  NEED_FLOOR,
  carePreferences,
  cleanBond,
  cleanCare,
  needsNow,
  reunionTier,
  scoreAction,
  CARE_KEY,
  LEGACY_KEY,
  SCHEDULE_ID,
  bondKey,
  register,
} = await import(`data:text/javascript;charset=utf-8,${encodeURIComponent(entry)}`);

let createTestHarness;
try {
  ({ createTestHarness } = await import("@open-pets/plugin-sdk/testing"));
} catch {
  ({ createTestHarness } = await import(new URL("../../../packages/sdk/dist/testing.js", import.meta.url)));
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// Noon local time, so day arithmetic never straddles midnight.
const START = new Date(2026, 0, 5, 12, 0, 0).getTime();

let activeHarness = null;
const originalDateNow = Date.now;
Object.defineProperty(Date, "now", {
  value: () => activeHarness?.clock ? activeHarness.clock.now() : START,
  configurable: true,
});

const PERMISSIONS = ["pet:speak", "pet:interact", "pet:pin", "pet:reaction", "pet:animate", "pet:move", "pets:read", "schedule", "storage", "commands", "audio", "events", "bus"];
const LOCALES = { en: JSON.parse(await readFile(new URL("./locales/en.json", import.meta.url), "utf8")) };

function harness(options = {}) {
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: START, ...options });
  activeHarness = h;
  return h;
}

async function pantry(h) {
  await h.runCommand("feed");
  const bubble = h.calls.bubbles.findLast((entry) => entry.spec.actions?.some(({ id }) => id === "cookie"));
  assert.ok(bubble && !bubble.dismissed, "the pantry presents treat buttons");
  return bubble;
}

async function feed(h, treat = "cookie") {
  const bubble = await pantry(h);
  await h.fireBubbleAction(bubble.handle.id, treat);
}

function stroke(h, companionId = "default", point = { x: 0.5, y: 0.5 }) {
  return h.emit("pet:stroke", { companionId, ...point });
}

// A logged drink animates the assigned companion, leaves stats alone and respects quiet policy.
{
  const h = harness();
  await h.start();
  const topic = "openpets/self-care.water-logged";
  const before = await h.ctx.storage.get(CARE_KEY);
  h.system.set({ ambientPresentationAllowed: false });
  await h.emitBus(topic, null);
  assert.equal(h.calls.petActions.length, 0);
  h.system.set({ ambientPresentationAllowed: true });
  await h.emitBus(topic, null);
  assert.ok(h.calls.petActions.some(({ args }) => args?.overlays?.some(({ kind }) => kind === "water")));
  assert.deepEqual(await h.ctx.storage.get(CARE_KEY), before);
  assert.equal(await h.ctx.storage.get(bondKey("default")), undefined);
  await h.stop();
}

// Focus stocks a gift below six hearts, even while quiet. A replay cannot award twice or overfill the pantry.
{
  const h = harness();
  await h.start();
  const topic = "openpets/self-care.focus-completed";
  h.system.set({ ambientPresentationAllowed: false });
  await Promise.all([h.emitBus(topic, "session-one"), h.emitBus(topic, "session-one")]);
  h.expectStored(CARE_KEY, (care) => care.pantryGifts === 1);
  assert.equal(h.calls.petActions.length, 0);
  const saved = await h.ctx.storage.get(CARE_KEY);
  await h.stop();

  const restarted = harness();
  await restarted.ctx.storage.set(CARE_KEY, { ...saved, pantryGifts: 6 });
  await restarted.start();
  await restarted.emitBus(topic, "session-one");
  restarted.expectStored(CARE_KEY, (care) => care.pantryGifts === 6);
  await restarted.emitBus(topic, "session-two");
  const celebration = restarted.calls.petActions.findLast(({ method }) => method === "showEffect");
  assert.deepEqual(celebration?.args.overlays.map(({ kind }) => kind), ["hearts", "gift"]);
  await restarted.emitBus(topic, "session-three");
  restarted.expectStored(CARE_KEY, (care) => care.pantryGifts === 7);
  assert.ok((await pantry(restarted)).spec.actions.some(({ id }) => id === "gift"));
  await restarted.stop();
}

// Completing focus while the pantry is open updates its buttons without changing its companion.
{
  const h = harness({ initialPets: [
    { companionId: "first", petId: "cat", name: "Cat", visible: true },
    { companionId: "second", petId: "dog", name: "Dog", visible: true },
  ] });
  h.companions.setTarget(null, "first");
  await h.start();
  const open = await pantry(h);
  assert.ok(!open.spec.actions.some(({ id }) => id === "gift"));
  h.companions.setTarget("second", "first");
  await h.emitBus("openpets/self-care.focus-completed", "open-pantry-reward");
  assert.ok(open.spec.actions.some(({ id }) => id === "gift"));
  await h.fireBubbleAction(open.handle.id, "gift");
  h.expectStored(CARE_KEY, (care) => care.pantryGifts === 0);
  h.expectStored(bondKey("first"), (bond) => bond.points === 4);
  assert.equal(await h.ctx.storage.get(bondKey("second")), undefined);
  await h.stop();
}

function simulate(daysCount, kindsPerDay, everyNthDay = 1) {
  let bond = cleanBond(null, START);
  const heartsByDay = [];
  for (let day = 0; day < daysCount; day += 1) {
    if (day % everyNthDay === 0) {
      for (const kind of kindsPerDay) {
        bond = scoreAction(bond, kind, START + day * DAY).bond;
      }
    }
    heartsByDay.push(bond.hearts);
  }
  return heartsByDay;
}

// Pacing: casual care reaches the first heart on day one, 4 hearts within two
// weeks and all 10 in about 6–8 weeks; nobody can rush it by spamming.
{
  const casual = simulate(70, ["feed", "pet"]);
  assert.equal(casual[0], 1, "first heart on day one");
  assert.ok(casual[13] >= 4, "4 hearts within two weeks");
  const tenAt = casual.indexOf(MAX_HEARTS) + 1;
  assert.ok(tenAt >= 42 && tenAt <= 56, `10 hearts in 6–8 weeks of casual care, got day ${tenAt}`);

  const engaged = simulate(70, ["feed", "pet", "play", "nap"]);
  assert.ok(engaged.indexOf(MAX_HEARTS) + 1 >= 21, "even daily full care takes weeks");

  const weekly = simulate(70, ["feed", "pet"], 7);
  assert.ok(weekly.at(-1) >= 2, "an occasional visitor still makes progress");
}

// Spamming one action earns nothing beyond the first time that day.
{
  let bond = cleanBond(null, START);
  const first = scoreAction(bond, "pet", START);
  bond = first.bond;
  for (let i = 1; i <= 50; i += 1) {
    const again = scoreAction(bond, "pet", START + i * 1000);
    assert.equal(again.earned, 0);
    bond = again.bond;
  }
  assert.equal(bond.points, first.bond.points);
}

// Returning an already-scored date after a clock rollback cannot score twice.
{
  const firstDay = scoreAction(cleanBond(null, START), "pet", START).bond;
  const secondDay = scoreAction(firstDay, "pet", START + DAY).bond;
  const rollback = scoreAction(secondDay, "pet", START);
  assert.equal(rollback.earned, 0);
  assert.equal(scoreAction(rollback.bond, "pet", START + DAY).earned, 0);
}

// A malformed saved day must not lock the user out of future progress.
{
  const bond = cleanBond({ points: 14, today: { day: "damaged", kinds: ["pet"] } }, START);
  const result = scoreAction(bond, "pet", START);
  assert.equal(result.earned, 4);
  assert.equal(result.bond.hearts, 2);
}

// Hearts never decrease, whatever happens.
{
  let bond = cleanBond({ points: HEART_THRESHOLDS[4] }, START);
  let previous = bond.hearts;
  for (let i = 0; i < 200; i += 1) {
    const kind = ["feed", "pet", "play", "nap"][i % 4];
    bond = scoreAction(bond, kind, START + Math.floor(i / 3) * 40 * DAY).bond;
    assert.ok(bond.hearts >= previous);
    previous = bond.hearts;
  }
}

// Needs never fall below the soft floor, however long you are away.
{
  const care = cleanCare({ food: { value: 30, at: START }, energy: { value: 30, at: START } }, START);
  const needs = needsNow(care, START + 365 * DAY);
  assert.equal(needs.food, NEED_FLOOR);
  assert.equal(needs.energy, NEED_FLOOR);
}

// Reunion tier follows the length of the absence; the short greeting is a
// 2-heart unlock and nothing repeats inside the cooldown.
{
  const at = (absentMs, hearts = 0, lastReunionAt = 0) => reunionTier({ absentMs, hearts, lastReunionAt, now: START });
  assert.equal(at(1 * HOUR), null);
  assert.equal(at(5 * HOUR, 0), null);
  assert.equal(at(5 * HOUR, 2), "hours");
  assert.equal(at(2 * DAY), "day");
  assert.equal(at(10 * DAY), "week");
  assert.equal(at(10 * DAY, 0, START - 5 * 60_000), null);
}

// A fresh install stays quiet: no stats panel, no speech, a scheduled tick.
{
  const h = harness();
  await h.start();
  assert.equal(h.calls.bubbles.length, 0, "stats panel is opt-in");
  assert.equal(h.calls.speak.length, 0);
  assert.ok(h.calls.schedules.has(SCHEDULE_ID));
  h.expectNoErrors();
  await h.stop();
}

// Opting into the stats panel shows food, energy and hearts.
{
  const h = harness({ config: { showStats: true } });
  await h.start();
  await feed(h);
  const items = h.calls.bubbles[0].updates.at(-1)?.hud?.items ?? h.calls.bubbles[0].spec.hud.items;
  assert.deepEqual(items.map((item) => item.icon), ["food", "zap", "heart"]);
  assert.equal(items[2].label, "Hearts 1/10");
  await h.stop();
}

// The HUD follows the current presenter when refreshed and closes when disabled.
{
  const pets = [
    { companionId: "first", petId: "cat", name: "Cat", visible: true },
    { companionId: "second", petId: "dog", name: "Dog", visible: true },
  ];
  const h = harness({ initialPets: pets, config: { showStats: true } });
  await h.ctx.storage.set(bondKey("second"), cleanBond({ points: HEART_THRESHOLDS[3] }, START));
  await h.start();
  const firstHud = h.calls.bubbles.find((bubble) => bubble.pinned);
  assert.equal(firstHud.petId, "first");
  h.companions.setTarget("second", "first");
  await h.runCapability("virtual-pet.status", {});
  const activeHud = h.calls.bubbles.find((bubble) => bubble.pinned && !bubble.dismissed);
  assert.equal(firstHud.dismissed, true);
  assert.equal(activeHud.petId, "second");
  assert.equal(activeHud.spec.hud.items[2].label, "Hearts 4/10");
  await h.setConfig({ showStats: false });
  assert.equal(activeHud.dismissed, true);
  await h.stop();
}

// Feeding saves care and bond progress for the presenting companion, and a
// pet without eat artwork still completes the feed.
{
  const h = harness();
  await h.start();
  await feed(h);
  h.expectStored(bondKey("default"), (bond) => bond.points === 4 && bond.hearts === 1);
  h.expectStored(CARE_KEY, (care) => care.food.value === 100);
  h.expectSpoke(/I think\.\.\. I like you/);
  h.expectNoErrors();
  await h.stop();
}

// The first heart still lets a pet play its declared eating animation.
{
  const h = harness();
  h.companions.setCapabilities({
    available: true, companionId: "default", appearanceRevision: "eating",
    states: ["idle"], actions: ["eat"], movement: { left: false, right: false },
  });
  await h.start();
  await feed(h);
  h.companions.complete("default", "completed");
  h.expectSpoke(/I think\.\.\. I like you/);
  await h.stop();
}

// A full pet declines politely and earns nothing for it.
{
  const h = harness();
  await h.start();
  await feed(h);
  const points = (await h.ctx.storage.get(bondKey("default"))).points;
  await feed(h);
  h.expectSpoke(/full|another bite/i);
  assert.equal((await h.ctx.storage.get(bondKey("default"))).points, points);
  await h.stop();
}

// Stroking a specific companion earns its bond progress. A click earns no progress.
{
  const pets = [
    { companionId: "first", petId: "cat", name: "Cat", visible: true },
    { companionId: "second", petId: "dog", name: "Dog", visible: true },
  ];
  const h = harness({ initialPets: pets });
  await h.start();
  await h.emit("pet:clicked", { petId: "second" });
  assert.equal(await h.ctx.storage.get(bondKey("second")), undefined);
  await stroke(h, "second");
  assert.ok(await h.ctx.storage.get(bondKey("second")));
  assert.equal(await h.ctx.storage.get(bondKey("first")), undefined);
  await h.stop();
}

// Rapid stroking cannot farm bond and speaks at most once per cooldown.
{
  const h = harness();
  await h.start();
  for (let i = 0; i < 10; i += 1) await stroke(h);
  assert.equal((await h.ctx.storage.get(bondKey("default"))).points, 4);
  assert.equal(h.calls.speak.length, 1);
  await h.stop();
}

// Needs are shared: caring for one pet feeds them all.
{
  const pets = [
    { companionId: "first", petId: "cat", name: "Cat", visible: true },
    { companionId: "second", petId: "dog", name: "Dog", visible: true },
  ];
  const h = harness({ initialPets: pets });
  await h.start();
  await h.ctx.storage.set(CARE_KEY, cleanCare({ food: { value: 40, at: START } }, START));
  await stroke(h, "second");
  h.companions.setTarget(null, "first");
  const status = await h.runCapability("virtual-pet.feed", {});
  assert.equal(status.needs.food, 70);
  await h.stop();
}

// A nap holds the resting state until it ends; other care wakes the pet.
{
  const h = harness();
  await h.start();
  await h.runCommand("nap");
  assert.equal(h.companions.state("default"), "resting");
  await h.emit("pet:fetchCompleted", { companionId: "default" });
  assert.equal(h.companions.state("default"), "idle");
  await h.runCommand("nap");
  await h.clock.advance("16m");
  assert.equal(h.companions.state("default"), "idle");
  await h.stop();
}

// The nap restores its visual slot after a host interruption and releases it when woken.
{
  const h = harness();
  await h.start();
  await h.runCommand("nap");
  await h.ctx.pet.showEffect({ durationMs: 1500, transform: "hop" });
  await h.clock.advance("15s");
  const restored = h.calls.petActions.findLast(({ method }) => method === "showEffect");
  assert.ok(restored.args.overlays.some(({ kind }) => kind === "sleep"));
  await h.runCommand("pet");
  assert.equal(h.companions.state("default"), "idle");
  assert.ok(h.calls.petActions.some(({ method }) => method === "releaseEffect"));
  await h.stop();
}

// A nap continues on the same companion when its renderer comes back.
{
  const pet = { companionId: "default", petId: "cat", name: "Cat", visible: true };
  const h = harness({ initialPets: [pet] });
  await h.start();
  await h.runCommand("nap");
  h.setPets([{ ...pet, visible: false }]);
  await h.clock.advance("20s");
  h.setPets([pet]);
  await h.clock.advance("20s");
  assert.equal(h.companions.state("default"), "resting");
  await h.clock.advance("15m");
  assert.equal(h.companions.state("default"), "idle");
  await h.stop();
}

// A restart after a long absence preserves levels at the last active checkpoint.
{
  const h = harness({ nowMs: START + 2 * DAY });
  await h.ctx.storage.set(CARE_KEY, cleanCare({
    food: { value: 80, at: START - HOUR }, energy: { value: 65, at: START },
    lastSeenAt: START,
  }, START));
  await h.start();
  const status = await h.runCapability("virtual-pet.status", {});
  assert.deepEqual(status.needs, { food: 78, energy: 65 });
  await h.stop();
}

// Restarting after an interrupted first launch keeps both saved need levels.
{
  const h = harness({ nowMs: START + 2 * DAY });
  await h.ctx.storage.set(CARE_KEY, cleanCare({
    food: { value: 80, at: START - HOUR },
    energy: { value: 65, at: START },
  }, START));
  await h.start();
  const status = await h.runCapability("virtual-pet.status", {});
  assert.deepEqual(status.needs, { food: 80, energy: 65 });
  await h.stop();
}

// Background ticks during a lock cannot make a restart forget how long the user was away.
{
  const before = harness();
  await before.start();
  await before.clock.advance("1h");
  await before.emit("screen:locked", {});
  await before.clock.advance("2d");
  const saved = await before.ctx.storage.get(CARE_KEY);
  await before.stop();

  const after = harness({ nowMs: before.clock.now() });
  await after.ctx.storage.set(CARE_KEY, saved);
  await after.start();
  after.expectSpoke(/missed you|You're back|Today just got better/);
  await after.clock.advance("1h");
  const status = await after.runCapability("virtual-pet.status", {});
  assert.deepEqual(status.needs, { food: 76, energy: 76 });
  await after.stop();
}

// Lock and idle may overlap. Only the final return resumes decay and greets.
{
  const h = harness();
  await h.start();
  await h.clock.advance("1h");
  await h.emit("idle:enter", { idleSeconds: 120 });
  await h.clock.advance("1d");
  await h.emit("screen:locked", {});
  await h.emit("idle:exit", { idleSeconds: 24 * 3600 + 120 });
  assert.equal(h.calls.speak.length, 0, "wait for unlock before greeting");
  await h.emit("screen:unlocked", {});
  const returned = await h.runCapability("virtual-pet.status", {});
  assert.deepEqual(returned.needs, { food: 78, energy: 78 });
  h.expectSpoke(/missed you|You're back|Today just got better/);
  await h.clock.advance("1h");
  const active = await h.runCapability("virtual-pet.status", {});
  assert.deepEqual(active.needs, { food: 76, energy: 76 });
  await h.stop();
}

// Coming back after days away gets a happy welcome; it can be switched off.
{
  const away = harness();
  await away.ctx.storage.set(CARE_KEY, cleanCare({ lastSeenAt: START - 2 * DAY }, START));
  await away.start();
  away.expectSpoke(/missed you|You're back|Today just got better/);
  await away.stop();

  const quiet = harness({ config: { greetings: false } });
  await quiet.ctx.storage.set(CARE_KEY, cleanCare({ lastSeenAt: START - 2 * DAY }, START));
  await quiet.start();
  assert.equal(quiet.calls.speak.length, 0);
  await quiet.stop();
}

// Quiet policy suppresses unsolicited feedback without consuming its cooldown
// or blocking a requested interaction.
{
  const h = harness({ config: { nudges: true } });
  h.system.set({ ambientPresentationAllowed: false });
  await h.ctx.storage.set(CARE_KEY, cleanCare({
    lastSeenAt: START - 2 * DAY,
    food: { value: 35, at: START },
  }, START));
  await h.start();
  assert.equal(h.calls.speak.length, 0);

  await h.runCommand("status");
  assert.equal(h.calls.speak.length, 1);
  h.system.set({ ambientPresentationAllowed: true });
  await h.emit("power:resumed", { suspendedMs: 2 * DAY });
  h.expectSpoke(/missed you|You're back|Today just got better/);
  await h.clock.advance("30m");
  assert.equal(h.calls.speak.length, 3);
  await h.stop();
}

// Reunions and opt-in nudges share a daily budget across resume events.
{
  const h = harness({ config: { nudges: true } });
  await h.ctx.storage.set(CARE_KEY, cleanCare({ food: { value: 35, at: START } }, START));
  await h.start();
  assert.equal(h.calls.speak.length, 1);
  for (let i = 0; i < 3; i += 1) {
    await h.clock.advance("1h");
    await h.emit("power:resumed", { suspendedMs: 2 * DAY });
  }
  assert.equal(h.calls.speak.length, 3);
  await h.setConfig({ nudges: false });
  await h.clock.advance("1d");
  await h.emit("power:resumed", { suspendedMs: 2 * DAY });
  assert.equal(h.calls.speak.length, 4);
  await h.stop();
}

// An opted-in reminder must not immediately overwrite the startup reunion.
{
  const h = harness({ config: { nudges: true } });
  await h.ctx.storage.set(CARE_KEY, cleanCare({
    lastSeenAt: START - 2 * DAY,
    food: { value: 35, at: START },
  }, START));
  await h.start();
  assert.equal(h.calls.speak.length, 1);
  h.expectSpoke(/missed you|You're back|Today just got better/);
  await h.clock.advance("30m");
  assert.equal(h.calls.speak.length, 2);
  await h.stop();
}

// A transient storage failure does not permanently stop the one-shot care refresh.
{
  const h = harness();
  await h.start();
  const read = h.ctx.storage.get;
  let failNextRead = true;
  h.ctx.storage.get = async (key) => {
    if (key === CARE_KEY && failNextRead) {
      failNextRead = false;
      throw new Error("Temporary storage failure");
    }
    return read(key);
  };
  await h.clock.advance("15m");
  await h.clock.advance("30s");
  h.expectStored(CARE_KEY, (care) => care.lastSeenAt > START);
  h.expectScheduled(SCHEDULE_ID);
  await h.stop();
}

// Unlocking after a long lock welcomes the player back.
{
  const h = harness();
  await h.start();
  await h.emit("screen:locked", {});
  await h.clock.advance("2d");
  await h.emit("screen:unlocked", {});
  h.expectSpoke(/missed you|You're back|Today just got better/);
  await h.stop();
}

// A wake and unlock for the same absence produce one welcome.
{
  const h = harness();
  await h.start();
  await h.emit("screen:locked", {});
  await h.clock.advance("2d");
  await Promise.all([h.emit("power:resumed", { suspendedMs: 2 * DAY }), h.emit("screen:unlocked", {})]);
  assert.equal(h.calls.speak.length, 1);
  h.expectSpoke(/missed you|You're back|Today just got better/);
  await h.stop();
}

// Concurrent menu and assistant care both count, including the shared needs change.
{
  const h = harness();
  await h.start();
  const bubble = await pantry(h);
  await Promise.all([
    h.fireBubbleAction(bubble.handle.id, "cookie"),
    h.emit("pet:fetchCompleted", { companionId: "default" }),
  ]);
  h.expectStored(bondKey("default"), (bond) => bond.points === 6);
  h.expectStored(CARE_KEY, (care) => care.food.value === 100 && care.energy.value === 70);
  await h.stop();
}

// Petting inside the stroke feedback cooldown still wakes a companion from its nap.
{
  const h = harness();
  await h.start();
  await stroke(h);
  await h.runCommand("nap");
  await stroke(h);
  assert.equal(h.companions.state("default"), "idle");
  await h.stop();
}

// Close companions share a memory instead of a generic welcome.
{
  const h = harness();
  await h.ctx.storage.set(CARE_KEY, cleanCare({ lastSeenAt: START - 2 * DAY }, START));
  await h.ctx.storage.set(bondKey("default"), { points: HEART_THRESHOLDS[7], firstMetAt: START - 30 * DAY });
  await h.start();
  h.expectSpoke(/31 days together/);
  await h.stop();
}

// v2.0.0 stats migrate once: needs carry over, bond seeds starting hearts on
// the first companion cared for, and the old record is removed.
{
  const h = harness();
  await h.ctx.storage.set(LEGACY_KEY, { hunger: 55, energy: 60, happiness: 90, affection: 70, level: 4, xp: 12, lastSeenAt: START });
  await h.start();
  assert.equal(await h.ctx.storage.get(LEGACY_KEY), undefined);
  h.expectStored(CARE_KEY, (care) => care.food.value === 55 && care.energy.value === 60);
  await h.runCommand("pet");
  h.expectStored(bondKey("default"), (bond) => bond.hearts >= 2);
  h.expectStored(CARE_KEY, (care) => care.legacySeedPoints === 0);
  await h.stop();
}

// An interrupted migration keeps the seed tied to the first companion on restart.
{
  const h = harness({
    initialPets: [
      { companionId: "default", petId: "cat", name: "Cat", visible: true },
      { companionId: "second", petId: "dog", name: "Dog", visible: true },
    ],
  });
  const migratedPoints = HEART_THRESHOLDS[1];
  const existing = cleanCare({ legacySeedPoints: migratedPoints, legacySeedCompanionId: "default" }, START);
  await h.ctx.storage.set(LEGACY_KEY, { affection: 70 });
  await h.ctx.storage.set(CARE_KEY, existing);
  await h.ctx.storage.set(bondKey("default"), cleanBond({ points: migratedPoints }, START));
  await h.start();
  await stroke(h, "second");
  await h.runCommand("pet");
  assert.equal(await h.ctx.storage.get(LEGACY_KEY), undefined);
  h.expectStored(bondKey("second"), (bond) => bond.hearts === 1);
  h.expectStored(bondKey("default"), (bond) => bond.points === migratedPoints + 4);
  await h.stop();
}

// Assistant actions reuse care and report hearts without chatter.
{
  const h = harness({ config: { sound: "care-chime" } });
  await h.start();
  await feed(h);
  const speechBefore = h.calls.speak.length;
  const played = await h.runCapability("virtual-pet.play", {});
  assert.equal(played.ok, true);
  assert.equal(played.hearts, 1);
  assert.equal(played.maxHearts, MAX_HEARTS);
  assert.equal(played.declined, false);
  assert.equal(h.calls.speak.length, speechBefore, "starting a game does not deliver care praise");
  h.expectStored(bondKey("default"), (bond) => bond.points === 4);
  await h.emit("pet:fetchCompleted", { companionId: "default" });
  h.expectStored(bondKey("default"), (bond) => bond.points === 6);
  assert.ok(h.calls.petActions.some((action) => action.method === "startFetch"));
  const status = await h.runCapability("virtual-pet.status", {});
  assert.equal(status.action, "status");
  await h.stop();
}

// Care outcomes are saved even when no companion can present them.
{
  const h = harness({ initialPets: [] });
  await h.start();
  const unavailable = await h.runCapability("virtual-pet.play", {});
  assert.equal(unavailable.declined, true);
  const fed = await h.runCapability("virtual-pet.feed", {});
  assert.equal(fed.hearts, null);
  h.expectStored(CARE_KEY, (care) => care.food.value === 100);
  await h.stop();
}

// A pantry choice is pinned to the companion that opened it and is used once.
{
  const h = harness({ initialPets: [
    { companionId: "first", petId: "cat", name: "Cat", visible: true },
    { companionId: "second", petId: "dog", name: "Dog", visible: true },
  ] });
  await h.start();
  const bubble = await pantry(h);
  h.companions.setTarget("second", "first");
  await Promise.all([
    h.fireBubbleAction(bubble.handle.id, "berry"),
    h.fireBubbleAction(bubble.handle.id, "berry"),
  ]);
  h.expectStored(bondKey("first"), (bond) => bond.points === 4);
  assert.equal(await h.ctx.storage.get(bondKey("second")), undefined);
  assert.equal(h.calls.petActions.filter((call) => call.args?.overlays?.some(({ kind }) => kind === "berry")).length, 1);
  await h.stop();
}

// Four hearts reveal the favourite, and strokes over the hidden spot yield a stronger reaction.
{
  const h = harness();
  await h.ctx.storage.set(bondKey("default"), { points: HEART_THRESHOLDS[3] - 4 });
  await h.start();
  const { favorite, sweetSpot } = carePreferences("default");
  await stroke(h, "default", sweetSpot);
  h.expectSpoke(/My favourite\?/);
  const bubble = await pantry(h);
  assert.match(bubble.spec.actions.find(({ id }) => id === favorite).label, /♥/);
  await h.clock.advance("3m");
  await stroke(h, "default", sweetSpot);
  h.expectSpoke(/right there/);
  await h.stop();
}

// Stroking one companion does not suppress another companion's response.
{
  const h = harness({ initialPets: [
    { companionId: "first", petId: "cat", name: "Cat", visible: true },
    { companionId: "second", petId: "dog", name: "Dog", visible: true },
  ] });
  await h.start();
  await stroke(h, "first");
  await stroke(h, "second");
  await h.clock.advance("3m");
  const firstNewAction = h.calls.petActions.length;
  await stroke(h, "first");
  await stroke(h, "second");
  const effects = h.calls.petActions.slice(firstNewAction).filter(({ method }) => method === "showEffect");
  assert.deepEqual(effects.map(({ petId }) => petId), ["first", "second"]);
  await h.stop();
}

// A gift is earned at six hearts, survives a full-pet decline, and can be spent once.
{
  const h = harness();
  await h.ctx.storage.set(bondKey("default"), { points: HEART_THRESHOLDS[5] - 4 });
  await h.start();
  await h.runCommand("pet");
  h.expectStored(CARE_KEY, (care) => care.pantryGifts === 1);
  await feed(h, "cookie");
  await feed(h, "gift");
  h.expectStored(CARE_KEY, (care) => care.pantryGifts === 1);
  await h.clock.advance("6h");
  await feed(h, "gift");
  h.expectStored(CARE_KEY, (care) => care.pantryGifts === 0);
  assert.ok(!(await pantry(h)).spec.actions.some(({ id }) => id === "gift"));
  await h.clock.advance("24h");
  await h.runCommand("pet");
  h.expectStored(CARE_KEY, (care) => care.pantryGifts === 1);
  await h.stop();
}

// A long reunion reserves and releases host movement and keeps the welcome feedback.
{
  const h = harness();
  await h.ctx.storage.set(CARE_KEY, cleanCare({ lastSeenAt: START - 7 * DAY }, START));
  await h.start();
  assert.ok(h.calls.petActions.some((call) => call.method === "moveClaimToCursor"));
  assert.ok(h.calls.petActions.some((call) => call.method === "releaseClaim"));
  assert.ok(h.calls.petActions.some((call) => call.args?.overlays?.some(({ kind }) => kind === "hearts")));
  assert.ok(h.calls.speak.length > 0);
  await h.stop();
}

// A companion already busy with another movement still welcomes the player.
{
  const h = harness();
  assert.ok(await h.ctx.pet.claimMovement());
  await h.ctx.storage.set(CARE_KEY, cleanCare({ lastSeenAt: START - 7 * DAY }, START));
  await h.start();
  assert.ok(h.calls.speak.length > 0);
  assert.ok(h.calls.petActions.some((call) => call.args?.overlays?.some(({ kind }) => kind === "hearts")));
  assert.ok(!h.calls.petActions.some((call) => call.method === "moveClaimToCursor"));
  await h.stop();
}

// A new journal records real interaction and discovery dates. A repeated stroke preserves them.
{
  const h = harness();
  await h.start();
  const { favorite, favoriteTime, sweetSpot } = carePreferences("default");
  const hour = { morning: 9, afternoon: 14, evening: 19, night: 23 }[favoriteTime];
  const next = new Date(START);
  next.setDate(next.getDate() + 1);
  next.setHours(hour, 0, 0, 0);
  await h.clock.advance(next.getTime() - START);
  await feed(h, favorite);
  await stroke(h, "default", sweetSpot);
  const initial = await h.ctx.storage.get(bondKey("default"));
  assert.equal(initial.favoriteTime, favoriteTime);
  assert.equal(initial.favoriteTreat, favorite);
  assert.deepEqual(initial.sweetSpot, sweetSpot);
  for (const id of ["first:feed", "first:pet", "favorite", "treat-time", "sweet-spot", "heart:1"]) {
    assert.equal(initial.memories[id], next.getTime());
  }
  await h.clock.advance("3m");
  await stroke(h, "default", sweetSpot);
  const repeat = await h.ctx.storage.get(bondKey("default"));
  assert.deepEqual(repeat.memories, initial.memories);
  assert.equal(repeat.fallbackTrait, initial.fallbackTrait);
  await h.stop();
}

// Existing records retain progress and known preferences without guessed milestone dates.
{
  const h = harness();
  await h.ctx.storage.set(bondKey("default"), {
    points: HEART_THRESHOLDS[3],
    firstMetAt: START - 5 * DAY,
    favoriteKnown: true,
    firsts: ["nap"],
  });
  await h.start();
  const migrated = await h.ctx.storage.get(bondKey("default"));
  assert.equal(migrated.hearts, 4);
  assert.equal(migrated.favoriteTreat, carePreferences("default").favorite);
  assert.deepEqual(migrated.memories, {});
  await h.runCommand("nap");
  assert.equal((await h.ctx.storage.get(bondKey("default"))).memories["first:nap"], undefined);
  await h.stop();
}

// Normalizing a saved bond without a meeting date must not add a false journal entry.
{
  const h = harness();
  await h.ctx.storage.set(bondKey("default"), { points: HEART_THRESHOLDS[3], firsts: ["pet"] });
  await h.start();
  h.expectStored(bondKey("default"), (bond) => bond.firstMetAt === null);
  await h.runCommand("nap");
  const updated = await h.ctx.storage.get(bondKey("default"));
  assert.equal(updated.firstMetAt, null);
  assert.equal(updated.memories["first:nap"], START);
  await h.stop();
}

// A close companion recalls a recorded moment by its actual age.
{
  const h = harness();
  await h.ctx.storage.set(CARE_KEY, cleanCare({ lastSeenAt: START - 2 * DAY }, START));
  await h.ctx.storage.set(bondKey("default"), {
    points: HEART_THRESHOLDS[7], firstMetAt: START - 10 * DAY, memories: { "first:nap": START - 3 * DAY },
  });
  await h.start();
  h.expectSpoke(/first nap 3 days ago/);
  await h.stop();
}

// Personality comes from the companion setting and changes its reaction without rewriting the bond.
{
  const pet = { companionId: "default", petId: "cat", name: "Cat", visible: true, careTrait: "cuddly" };
  const h = harness({ initialPets: [pet] });
  await h.ctx.storage.set(bondKey("default"), { points: HEART_THRESHOLDS[3], firsts: ["pet"] });
  await h.start();
  await h.runCommand("pet");
  h.expectSpoke(/my tail agrees/);
  const before = await h.ctx.storage.get(bondKey("default"));
  assert.equal(before.fallbackTrait, null, "an authored trait does not need a fallback");
  h.setPets([{ ...pet, careTrait: "independent" }]);
  await h.runCommand("pet");
  h.expectSpoke(/just enough/);
  await h.stop();
}

// Ten hearts earn the bandana, and taking it off preserves the unlocked reward.
{
  const h = harness();
  await h.ctx.storage.set(bondKey("default"), { points: HEART_THRESHOLDS.at(-1) - 4 });
  await h.start();
  assert.ok(!h.calls.petActions.some(({ method }) => method === "setAccessory"));
  await h.runCommand("pet");
  h.expectStored(bondKey("default"), (bond) => bond.hearts === 10 && bond.memories["heart:10"] === START);
  assert.ok(h.calls.petActions.some(({ method, args }) => method === "setAccessory" && args === "heart-bandana"));
  await h.runCommand("bandana");
  h.expectStored(bondKey("default"), (bond) => bond.hearts === 10 && bond.bandanaHidden);
  assert.equal(h.calls.petActions.findLast(({ method }) => method === "setAccessory").args, null);
  await h.stop();
}

// A previously earned bandana is restored while its companion is hidden.
{
  const h = harness({
    initialPets: [{ companionId: "second", petId: "cat", name: "Cat", visible: false }],
  });
  await h.ctx.storage.set(bondKey("second"), {
    points: HEART_THRESHOLDS.at(-1),
    firstMetAt: START - 10 * DAY,
  });
  await h.start();
  assert.ok(h.calls.petActions.some(({ petId, method, args }) =>
    petId === "second" && method === "setAccessory" && args === "heart-bandana"));
  await h.stop();
}

Object.defineProperty(Date, "now", { value: originalDateNow, configurable: true });
console.log("openpets.virtual-pet: all checks passed.");
