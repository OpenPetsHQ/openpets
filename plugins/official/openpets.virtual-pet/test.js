// Behaviour tests for openpets.virtual-pet (care). See docs/care.md.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  HEART_THRESHOLDS,
  MAX_HEARTS,
  NEED_FLOOR,
  cleanBond,
  cleanCare,
  needsNow,
  reunionTier,
  scoreAction,
} from "./care-core.js";
import { CARE_KEY, LEGACY_KEY, SCHEDULE_ID, bondKey, register } from "./index.js";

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

const PERMISSIONS = ["pet:speak", "pet:interact", "pet:pin", "pet:reaction", "pets:read", "schedule", "storage", "commands", "audio", "events"];
const LOCALES = { en: JSON.parse(await readFile(new URL("./locales/en.json", import.meta.url), "utf8")) };

function harness(options = {}) {
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: START, ...options });
  activeHarness = h;
  return h;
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
  await h.runCommand("feed");
  const items = h.calls.bubbles[0].updates.at(-1)?.hud?.items ?? h.calls.bubbles[0].spec.hud.items;
  assert.deepEqual(items.map((item) => item.icon), ["food", "zap", "heart"]);
  assert.equal(items[2].label, "Hearts 1/10");
  await h.stop();
}

// Feeding saves care and bond progress for the presenting companion, and a
// pet without eat artwork still completes the feed.
{
  const h = harness();
  await h.start();
  await h.runCommand("feed");
  h.expectStored(bondKey("default"), (bond) => bond.points === 4 && bond.hearts === 1);
  h.expectStored(CARE_KEY, (care) => care.food.value === 100);
  h.expectSpoke(/I think\.\.\. I like you/);
  h.expectNoErrors();
  await h.stop();
}

// A full pet declines politely and earns nothing for it.
{
  const h = harness();
  await h.start();
  await h.runCommand("feed");
  const points = (await h.ctx.storage.get(bondKey("default"))).points;
  await h.runCommand("feed");
  h.expectSpoke(/full|another bite/i);
  assert.equal((await h.ctx.storage.get(bondKey("default"))).points, points);
  await h.stop();
}

// Clicking a specific companion pets that companion, not the primary.
{
  const pets = [
    { companionId: "first", petId: "cat", name: "Cat", visible: true },
    { companionId: "second", petId: "dog", name: "Dog", visible: true },
  ];
  const h = harness({ initialPets: pets });
  await h.start();
  await h.emit("pet:clicked", { petId: "second" });
  assert.ok(await h.ctx.storage.get(bondKey("second")));
  assert.equal(await h.ctx.storage.get(bondKey("first")), undefined);
  await h.stop();
}

// Rapid clicking cannot farm bond and speaks at most once per cooldown.
{
  const h = harness();
  await h.start();
  for (let i = 0; i < 10; i += 1) await h.emit("pet:clicked", { petId: "default" });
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
  await h.emit("pet:clicked", { petId: "second" });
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
  await h.runCommand("play");
  assert.equal(h.companions.state("default"), "idle");
  await h.runCommand("nap");
  await h.clock.advance("16m");
  assert.equal(h.companions.state("default"), "idle");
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

// Assistant actions reuse care and report hearts without chatter.
{
  const h = harness({ config: { sound: "care-chime" } });
  await h.start();
  await h.runCommand("feed");
  const speechBefore = h.calls.speak.length;
  const played = await h.runCapability("virtual-pet.play", {});
  assert.equal(played.ok, true);
  assert.equal(played.hearts, 1);
  assert.equal(played.maxHearts, MAX_HEARTS);
  assert.equal(h.calls.speak.length, speechBefore, "assistant care is silent unless a heart is earned");
  const status = await h.runCapability("virtual-pet.status", {});
  assert.equal(status.action, "status");
  await h.stop();
}

// Care outcomes are saved even when no companion can present them.
{
  const h = harness({ initialPets: [] });
  await h.start();
  const fed = await h.runCapability("virtual-pet.feed", {});
  assert.equal(fed.hearts, null);
  h.expectStored(CARE_KEY, (care) => care.food.value === 100);
  await h.stop();
}

Object.defineProperty(Date, "now", { value: originalDateNow, configurable: true });
console.log("openpets.virtual-pet: all checks passed.");
