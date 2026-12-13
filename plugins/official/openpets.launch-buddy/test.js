// Golden test for openpets.launch-buddy.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  cleanMessage,
  dayKey,
  deterministicIndex,
  normalizeConfig,
  parseMessageList,
  register,
  selectMessage,
  shouldGreet,
} from "./index.js";

let createTestHarness;
try {
  ({ createTestHarness } = await import("@open-pets/plugin-sdk/testing"));
} catch {
  ({ createTestHarness } = await import(new URL("../../../packages/sdk/dist/testing.js", import.meta.url)));
}

assert.equal(cleanMessage("  hi\nthere  "), "hi there");
assert.equal(cleanMessage("", "fallback"), "fallback");
assert.equal(cleanMessage("x".repeat(500)).length, 180);
assert.deepEqual(parseMessageList("One\n\nTwo"), ["One", "Two"]);
assert.equal(normalizeConfig({ delaySeconds: 999, awayHours: 0, action: "nope" }).delaySeconds, 60);
assert.equal(normalizeConfig({ delaySeconds: 999, awayHours: 0, action: "nope" }).awayHours, 1);
assert.equal(normalizeConfig({ action: "nope" }).action, "greet");
assert.equal(normalizeConfig({}).enabled, false);
assert.equal(normalizeConfig({}).soundEnabled, false);
assert.equal(normalizeConfig({}).greetingMode, "custom");
assert.equal(normalizeConfig({}).frequency, "everyLaunch");
assert.equal(normalizeConfig({}).delaySeconds, 3);
assert.equal(deterministicIndex(3, 180_000), 0);
assert.equal(shouldGreet({ enabled: false, frequency: "everyLaunch", awayHours: 6 }, {}, 0), false);
assert.equal(shouldGreet({ enabled: false, frequency: "everyLaunch", awayHours: 6 }, {}, 0, true), true);
assert.equal(shouldGreet({ enabled: true, frequency: "oncePerDay", awayHours: 6 }, { lastGreetingDate: "1970-01-01" }, 1_000), false);
assert.equal(shouldGreet({ enabled: true, frequency: "afterAwayHours", awayHours: 6 }, { lastGreetingAt: 0 }, 1_000), true);

const PERMISSIONS = ["pet:speak", "pet:reaction", "audio", "schedule", "storage", "commands"];
const LOCALES = { en: JSON.parse(await readFile(new URL("./locales/en.json", import.meta.url), "utf8")) };

// 1) Fresh defaults stay quiet, while a user-started greeting works.
{
  const h = createTestHarness(register, {
    permissions: PERMISSIONS,
    locales: LOCALES,
    nowMs: Date.UTC(2026, 0, 1, 9, 0, 0),
  });
  await h.start();
  assert.equal(h.calls.schedules.size, 0, "startup greeting requires opt-in");
  await h.clock.advance("4s");
  assert.equal(h.calls.speak.length, 0);
  await h.runCommand("greet-now");
  h.expectSpoke(/Welcome back! I’m ready when you are\./);
  assert.equal(h.calls.bubbles.at(-1)?.spec.indicator, undefined, "launch greeting should not show an indicator header");
  assert.equal(h.calls.sounds.length, 0);
  h.expectNoErrors();
}

// 2) Startup greeting can still use once-per-day smart mode and configured sound/action.
{
  const h = createTestHarness(register, {
    permissions: PERMISSIONS,
    config: { enabled: true, greetingMode: "smart", frequency: "oncePerDay", delaySeconds: 2, action: "celebrate", soundEnabled: true, soundChoice: "success" },
    locales: LOCALES,
    nowMs: Date.UTC(2026, 0, 1, 9, 0, 0),
  });
  await h.start();
  const actions = [];
  h.ctx.pet.perform = async (action) => { actions.push(action); return { status: "unsupported" }; };
  assert.equal(h.calls.schedules.size, 1, "expected delayed launch greeting");
  await h.clock.advance("3s");
  h.expectSpoke(/Good (morning|afternoon|evening)|late/);
  assert.deepEqual(actions, ["celebrate"]);
  assert.ok(h.calls.sounds.some((s) => s.sound === "success"), "expected selected sound");
  h.expectStored("lastGreetingDate", (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v));
  h.expectNoErrors();
}

// 3) Once-per-day suppresses normal startup but greet-now forces a greeting.
{
  const nowMs = Date.UTC(2026, 0, 2, 13, 0, 0);
  const h = createTestHarness(register, { permissions: PERMISSIONS, config: { enabled: true, greetingMode: "smart", frequency: "oncePerDay", delaySeconds: 0, soundEnabled: false }, locales: LOCALES, nowMs });
  await h.start();
  await h.ctx.storage.set("lastGreetingDate", dayKey(Date.now()));
  await h.clock.advance("1s");
  assert.equal(h.calls.speak.length, 0, "normal launch should be gated");
  await h.runCommand("greet-now");
  h.expectSpoke(/Good (morning|afternoon|evening)|late/);
  assert.equal(h.calls.sounds.length, 0, "sound disabled — no audio");
  h.expectNoErrors();
}

// 4) The assistant greeting capability immediately uses the configured message and returns success.
{
  const h = createTestHarness(register, {
    permissions: PERMISSIONS,
    config: { greetingMode: "custom", customMessage: "Assistant launch ready.", delaySeconds: 60, soundEnabled: false },
    locales: LOCALES,
    nowMs: 10_000,
  });
  await h.start();
  assert.deepEqual([...h.calls.assistantCapabilities.keys()], ["launch.greet"]);
  assert.deepEqual(await h.runCapability("launch.greet", {}), { ok: true, message: "Assistant launch ready." });
  h.expectSpoke(/Assistant launch ready\./);
  h.expectNoErrors();
}

// 5) Custom message mode and custom sound are honored.
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, config: { enabled: true, greetingMode: "custom", customMessage: "Welcome, Captain.", frequency: "everyLaunch", delaySeconds: 0, action: "none", soundEnabled: true, soundChoice: "custom", customSound: "soft-pop" }, locales: LOCALES, nowMs: 10_000 });
  await h.start();
  await h.clock.advance("1s");
  h.expectSpoke(/Welcome, Captain\./);
  h.expectBubble({ durationMs: 6500 });
  assert.ok(h.calls.sounds.some((s) => s.sound === "soft-pop"), "expected custom sound");
  h.expectNoErrors();
}

// 6) Random mode uses the configured list deterministically.
{
  const h = createTestHarness(register, { permissions: PERMISSIONS, config: { enabled: true, greetingMode: "random", messageList: "Alpha\nBeta\nGamma", frequency: "everyLaunch", delaySeconds: 0, soundEnabled: false }, locales: LOCALES, nowMs: 120_000 });
  await h.start();
  await h.clock.advance("1s");
  h.expectSpoke(/Alpha|Beta|Gamma/);
  h.expectNoErrors();
}

// A missing presenter or a stalled action cannot block the greeting and storage.
{
  for (const perform of [
    async () => ({ status: "unsupported" }),
    () => new Promise(() => {}),
    async () => { throw new Error("no presenter"); },
  ]) {
    const h = createTestHarness(register, { permissions: PERMISSIONS, config: { action: "greet" }, locales: LOCALES, nowMs: 10_000 });
    await h.start();
    h.ctx.pet.perform = perform;
    await h.runCommand("greet-now");
    h.expectSpoke(/Welcome back/);
    h.expectStored("lastGreetingAt", (value) => typeof value === "number");
    h.expectNoErrors();
  }
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs: 10_000 });
  await h.start();
  h.ctx.pet.speak = async () => { throw new Error("no presenter"); };
  assert.deepEqual(await h.runCapability("launch.greet", {}), { ok: true, message: "Welcome back! I’m ready when you are." });
  h.expectStored("lastGreetingAt", (value) => typeof value === "number");
}

// 7) Away-hours gate waits until enough time has passed, then reset clears state.
{
  const nowMs = 10 * 60 * 60_000;
  assert.equal(shouldGreet({ enabled: true, frequency: "afterAwayHours", awayHours: 6 }, { lastGreetingAt: nowMs - 5 * 60 * 60_000 }, nowMs), false);
  assert.equal(shouldGreet({ enabled: true, frequency: "afterAwayHours", awayHours: 6 }, { lastGreetingAt: nowMs - 7 * 60 * 60_000 }, nowMs), true);
  const h = createTestHarness(register, { permissions: PERMISSIONS, locales: LOCALES, nowMs });
  await h.start();
  await h.ctx.storage.set("lastGreetingAt", nowMs);
  await h.ctx.storage.set("lastGreetingDate", "1970-01-01");
  await h.runCommand("reset-launch-buddy");
  h.expectStored("lastGreetingAt", undefined);
  h.expectStored("lastGreetingDate", undefined);
  h.expectSpoke(/reset/i);
  h.expectNoErrors();
}

// Keep selectMessage covered without harness side effects.
assert.equal(selectMessage({ t: (k) => k }, normalizeConfig({ greetingMode: "smart" }), Date.UTC(2026, 0, 1, 23)), "message.smart.night");
