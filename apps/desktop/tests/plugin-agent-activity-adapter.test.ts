import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mock } from "node:test";
import { pathToFileURL } from "node:url";
import { createTestHarness } from "@open-pets/plugin-sdk/testing";

const globals = globalThis as typeof globalThis & { __activityUserData?: string; __activityIdleSeconds?: number };
const electronMock = `data:text/javascript,${encodeURIComponent(`
  import { EventEmitter } from "node:events";
  export const app = { getVersion: () => "5.0.0", getPath: () => globalThis.__activityUserData, isReady: () => true };
  export const net = {};
  export const powerMonitor = Object.assign(new EventEmitter(), { getSystemIdleTime: () => globalThis.__activityIdleSeconds ?? 0 });
  export const screen = Object.assign(new EventEmitter(), { getAllDisplays: () => [] });
  export const shell = { openPath: async () => "" };
  export default { app, net, powerMonitor, screen, shell };
`)}`;
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

const state = await import("../src/app-state.js");
const { builtInPet } = await import("../src/built-in-pet.js");
const { isDesktopAwayForPluginEvents, startPluginEventSources, stopPluginEventSources, subscribePluginEvent } = await import("../src/plugin-events-source.js");
const walkabout = await import(pathToFileURL(resolve("../../plugins/community/openpets.walkabout/index.js")).href);
const directory = realpathSync(mkdtempSync(join(tmpdir(), "openpets-activity-adapter-")));
globals.__activityUserData = directory;

try {
  writeFileSync(join(directory, "openpets-state.json"), JSON.stringify({
    version: 1,
    preferences: { defaultPetId: builtInPet.id },
    pets: { installed: [
      { id: builtInPet.id, displayName: "Hoodie Cat", builtIn: true, protected: true, installed: true },
      { id: "fox", displayName: "Fox", builtIn: false, protected: false, installed: true },
    ] },
  }));
  state.initializeAppState();
  const snapshot = state.getCompanionSnapshot();
  const cat = snapshot.companions.find((pet) => pet.petId === builtInPet.id)!;
  const fox = snapshot.companions.find((pet) => pet.petId === "fox")!;
  assert.notEqual(cat.id, cat.petId);
  assert.notEqual(fox.id, fox.petId);
  const h = createTestHarness(walkabout.register, {
    permissions: ["pet:move", "events", "pets:read", "status", "commands", "storage"],
    initialPets: [
      { companionId: cat.id, petId: cat.petId, name: cat.displayName, visible: true },
      { companionId: fox.id, petId: fox.petId, name: fox.displayName, visible: true },
    ],
    config: { mode: "wander", interval: "10", pauseWhenBusy: true },
  });
  await h.ctx.storage.set("enabled-companions", [cat.id, fox.id]);
  await h.start();
  const events: Record<string, unknown>[] = [];
  const pending: Promise<void>[] = [];
  const unsubscribe = subscribePluginEvent("agent:activity", (event) => {
    events.push(event);
    pending.push(h.emit("agent:activity", event));
  });
  try {
    state.recordOpenPetsActivity({ kind: "say", petId: "fox", surface: "agent" });
    await Promise.all(pending.splice(0));
    assert.equal(events.at(-1)?.petId, fox.id);
    const cancellations = h.calls.petActions.filter((action) => action.method === "cancelMove");
    assert.deepEqual(cancellations.map((action) => action.petId), [fox.id]);
    assert.equal(state.getAppStateSnapshot().activity.perPetActivityCounts.fox, 1);

    state.recordOpenPetsActivity({ kind: "say" });
    await Promise.all(pending.splice(0));
    assert.equal(events.at(-1)?.petId, cat.id);

    state.recordOpenPetsActivity({ kind: "say", petId: "missing", surface: "agent" });
    await Promise.all(pending.splice(0));
    assert.equal(Object.hasOwn(events.at(-1)!, "petId"), false);
    assert.equal(state.getAppStateSnapshot().activity.perPetActivityCounts.missing, 1);
  } finally {
    unsubscribe();
    await h.stop();
  }
} finally {
  state.releaseStartupInstallLock();
  rmSync(directory, { recursive: true, force: true });
}

// A plugin that starts after a lock or suspend can still read the current host policy.
{
  const { powerMonitor } = await import("electron");
  startPluginEventSources();
  try {
    assert.equal(isDesktopAwayForPluginEvents(), false);
    powerMonitor.emit("lock-screen");
    powerMonitor.emit("suspend");
    powerMonitor.emit("resume");
    assert.equal(isDesktopAwayForPluginEvents(), true);
    powerMonitor.emit("unlock-screen");
    assert.equal(isDesktopAwayForPluginEvents(), false);
  } finally {
    stopPluginEventSources();
  }
}

// A return from desktop idle alone can greet after hours away, even when
// Electron already reports just a few seconds since the latest input.
{
  const carePath = resolve("../../plugins/official/openpets.virtual-pet");
  const care = await import(pathToFileURL(join(carePath, "index.js")).href);
  const locales = { en: JSON.parse(readFileSync(join(carePath, "locales", "en.json"), "utf8")) };
  const start = new Date(2026, 10, 30, 12).getTime();
  mock.timers.enable({ apis: ["Date", "setInterval"], now: start });
  const h = createTestHarness(care.register, { locales });
  const deliveries: Promise<void>[] = [];
  const idleDurations: unknown[] = [];
  const stopEnter = subscribePluginEvent("idle:enter", (payload) => {
    deliveries.push(h.emit("idle:enter", payload));
  });
  const stopExit = subscribePluginEvent("idle:exit", (payload) => {
    idleDurations.push(payload.idleSeconds);
    deliveries.push(h.emit("idle:exit", payload));
  });
  try {
    await h.start();
    startPluginEventSources();
    globals.__activityIdleSeconds = 120;
    mock.timers.tick(15_000);
    await Promise.all(deliveries.splice(0));
    assert.equal(h.calls.speak.length, 0);

    globals.__activityIdleSeconds = 5;
    mock.timers.setTime(start + 24 * 60 * 60_000);
    mock.timers.tick(15_000);
    await Promise.all(deliveries.splice(0));
    assert.equal(idleDurations.length, 1);
    const [duration] = idleDurations;
    assert.ok(typeof duration === "number" && duration >= 20 * 3600);
    assert.equal(h.calls.speak.length, 1);
  } finally {
    stopPluginEventSources();
    stopEnter();
    stopExit();
    mock.timers.reset();
    delete globals.__activityIdleSeconds;
    await h.stop();
  }
}

// Restarting event sources should still deliver each Electron event once.
{
  const { powerMonitor, screen } = await import("electron");
  const events: string[] = [];
  const stopLock = subscribePluginEvent("screen:locked", () => events.push("lock"));
  const stopDisplay = subscribePluginEvent("display:changed", () => events.push("display"));
  try {
    startPluginEventSources();
    powerMonitor.emit("lock-screen");
    screen.emit("display-added");
    stopPluginEventSources();
    powerMonitor.emit("lock-screen");
    screen.emit("display-added");
    assert.deepEqual(events, ["lock", "display"]);

    startPluginEventSources();
    powerMonitor.emit("lock-screen");
    screen.emit("display-added");
    assert.deepEqual(events, ["lock", "display", "lock", "display"]);
  } finally {
    stopPluginEventSources();
    stopLock();
    stopDisplay();
  }
}
