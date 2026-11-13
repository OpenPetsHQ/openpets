import assert from "node:assert/strict";
import { test } from "node:test";

import {
  _pollFullscreenForTesting,
  _setFullscreenObserverForTesting,
  _windowPollerActiveForTesting,
  classifyFullscreenObservation,
  getFullscreenStatus,
  subscribeFullscreenStatus,
} from "../src/window-tracker.js";

test("foreground classification fails closed on missing or invalid evidence", () => {
  const display = { x: 0, y: 0, width: 1920, height: 1080 };
  assert.equal(classifyFullscreenObservation(null, [display], 1), "unknown");
  // OpenPets itself in front (pet click, Control Center) means nothing else is fullscreen.
  assert.equal(classifyFullscreenObservation({ ownerPid: 1, bounds: display }, [display], 1), "clear");
  assert.equal(classifyFullscreenObservation({ ownerPid: 2, bounds: { ...display, width: NaN } }, [display], 1), "unknown");
  assert.equal(classifyFullscreenObservation({ ownerPid: 2, bounds: display }, [display], 1), "fullscreen");
  assert.equal(classifyFullscreenObservation({ ownerPid: 2, bounds: { ...display, height: 900 } }, [display], 1), "clear");
});

test("foreground failure and retired observations are unknown and last subscriber releases poller", async () => {
  _setFullscreenObserverForTesting(async () => "clear");
  const statuses: string[] = [];
  const unsubscribe = subscribeFullscreenStatus((status) => statuses.push(status));
  await _pollFullscreenForTesting();
  assert.equal(getFullscreenStatus(), "clear");
  _setFullscreenObserverForTesting(async () => { throw new Error("native failure"); });
  await _pollFullscreenForTesting();
  assert.equal(getFullscreenStatus(), "unknown");
  let finish: (value: "fullscreen") => void = () => {};
  _setFullscreenObserverForTesting(() => new Promise((resolve) => { finish = resolve; }));
  const stale = _pollFullscreenForTesting();
  await Promise.resolve();
  unsubscribe();
  assert.equal(_windowPollerActiveForTesting(), false);
  finish("fullscreen");
  await stale;
  assert.equal(getFullscreenStatus(), "unknown");
  assert.deepEqual(statuses.slice(0, 3), ["unknown", "clear", "unknown"]);
  _setFullscreenObserverForTesting(null);
});

test("timed-out native observations remain single-flight until they settle", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  let calls = 0;
  let finish: (status: "clear") => void = () => {};
  _setFullscreenObserverForTesting(async () => "clear");
  const unsubscribe = subscribeFullscreenStatus(() => {});
  await _pollFullscreenForTesting();
  assert.equal(getFullscreenStatus(), "clear");
  _setFullscreenObserverForTesting(() => {
    calls += 1;
    return new Promise((resolve) => { finish = resolve; });
  });
  const first = _pollFullscreenForTesting();
  await Promise.resolve();
  assert.equal(calls, 1);

  t.mock.timers.tick(500);
  await first;
  assert.equal(getFullscreenStatus(), "unknown");
  for (let i = 0; i < 5; i += 1) {
    t.mock.timers.tick(500);
    await _pollFullscreenForTesting();
  }
  assert.equal(calls, 1);

  unsubscribe();
  assert.equal(_windowPollerActiveForTesting(), false);
  const unsubscribeAgain = subscribeFullscreenStatus(() => {});
  await _pollFullscreenForTesting();
  assert.equal(calls, 1);

  finish("clear");
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(getFullscreenStatus(), "unknown");
  _setFullscreenObserverForTesting(async () => {
    calls += 1;
    return "clear";
  });
  await _pollFullscreenForTesting();
  assert.equal(calls, 2);
  assert.equal(getFullscreenStatus(), "clear");
  unsubscribeAgain();
  _setFullscreenObserverForTesting(null);
});
