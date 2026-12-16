import assert from "node:assert/strict";

import { throttleRepeatedPluginFailures } from "../../src/plugins/plugin-failure-throttle-core.js";

type Entry = { readonly level: string; readonly message: string; readonly fields?: Record<string, unknown> };

// A plugin polling an offline service must not fill the bounded app log with
// the same failure, but new problems and recoveries have to stay visible.
const tenMinutes = 10 * 60_000;

function createHarness() {
  let now = 1_000;
  const entries: Entry[] = [];
  const log = throttleRepeatedPluginFailures((level, message, fields) => entries.push({ level, message, fields }), () => now);
  return {
    entries,
    log,
    advance: (ms: number) => { now += ms; },
    fail: (overrides: Record<string, unknown> = {}) => log("warn", "plugin network request", {
      pluginId: "buddy", route: "net.fetch", host: "127.0.0.1", phase: "fail", reason: "fetch failed", durationMs: entries.length, ...overrides,
    }),
    succeed: () => log("debug", "plugin network request", { pluginId: "buddy", route: "net.fetch", host: "127.0.0.1", phase: "success" }),
  };
}

{
  const { entries, fail, advance } = createHarness();
  fail();
  fail();
  fail();
  assert.equal(entries.length, 1, "repeats of the same failure should collapse");
  advance(tenMinutes);
  fail();
  assert.equal(entries.length, 2, "a lasting failure should still be reported now and then");
  assert.equal(entries[1]?.fields?.skippedLines, 2, "the report should say how many repeats were left out");
}

{
  const { entries, fail } = createHarness();
  fail();
  fail({ reason: "timed out" });
  fail({ host: "api.example.com" });
  fail({ pluginId: "other" });
  assert.equal(entries.length, 4, "different failures should each be logged at once");
}

{
  const { entries, fail, succeed } = createHarness();
  fail();
  succeed();
  fail();
  assert.deepEqual(entries.map((entry) => entry.level), ["warn", "debug", "warn"], "a failure after a recovery should be logged at once");
}

{
  const { entries, fail } = createHarness();
  for (let count = 0; count < 3; count++) fail({ phase: "denied", reason: "getaddrinfo ENOTFOUND" });
  assert.equal(entries.length, 1, "failures before dispatch, such as offline DNS, should collapse too");
  fail({ phase: "denied", reason: "getaddrinfo ENOTFOUND", method: "POST" });
  assert.equal(entries.length, 2, "a different method is a different failure");
}

{
  const { entries, log, succeed } = createHarness();
  for (let count = 0; count < 3; count++) {
    log("warn", "plugin sdk dispatch failed", { pluginId: "buddy", route: "net.fetch", host: "down.example.com", reason: "fetch failed" });
    succeed();
  }
  const dispatchFailures = entries.filter((entry) => entry.level === "warn");
  assert.equal(dispatchFailures.length, 1, "another host's success should not bring a failure back");
}

{
  const { entries, fail, succeed } = createHarness();
  fail();
  fail();
  succeed();
  assert.equal(entries[1]?.fields?.skippedLines, 1, "a recovery should say how many failures were left out");
}

{
  const { entries, fail, log } = createHarness();
  fail();
  log("debug", "plugin js host start", { pluginId: "buddy", phase: "begin" });
  fail();
  assert.equal(entries.filter((entry) => entry.level === "warn").length, 2, "a reloaded plugin should show its failures again");
}

{
  const { entries, log } = createHarness();
  for (let count = 0; count < 3; count++) log("warn", "plugin sdk dispatch failed", { pluginId: "buddy", route: "storage.set", reason: "quota exceeded" });
  assert.equal(entries.length, 3, "failures with no recovery signal should all be logged");
}

{
  const { entries, log } = createHarness();
  for (let count = 0; count < 3; count++) log("warn", "plugin log", { pluginId: "buddy", reason: "low battery" });
  assert.equal(entries.length, 3, "messages plugins write themselves should not be dropped");
}

{
  const { entries, fail } = createHarness();
  for (let count = 0; count < 2_000; count++) fail({ reason: `unique ${count}` });
  assert.equal(entries.length, 2_000);
  fail({ reason: "unique 0" });
  assert.equal(entries.length, 2_001, "old failures should be forgotten rather than kept forever");
}

console.log("Plugin failure throttle validation passed.");
