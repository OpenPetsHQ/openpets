import assert from "node:assert/strict";
import { test } from "node:test";

import {
  _pollFullscreenForTesting,
  _setFullscreenObserverForTesting,
  _windowPollerActiveForTesting,
  classifyFullscreenObservation,
  createMacFullscreenClassifier,
  getFullscreenStatus,
  subscribeFullscreenStatus,
} from "../../src/platform/window-tracker.js";

test("foreground classification fails closed on missing or invalid evidence", () => {
  const display = { x: 0, y: 0, width: 1920, height: 1080 };
  assert.equal(classifyFullscreenObservation(null, [display], 1), "unknown");
  // OpenPets itself in front (pet click, Control Center) means nothing else is fullscreen.
  assert.equal(classifyFullscreenObservation({ ownerPid: 1, bounds: display }, [display], 1), "clear");
  assert.equal(classifyFullscreenObservation({ ownerPid: 2, bounds: { ...display, width: NaN } }, [display], 1), "unknown");
  assert.equal(classifyFullscreenObservation({ ownerPid: 2, bounds: display }, [display], 1), "fullscreen");
  assert.equal(classifyFullscreenObservation({ ownerPid: 2, bounds: { ...display, height: 900 } }, [display], 1), "clear");
});

test("a window below the notch is fullscreen only when its display shows no desktop", () => {
  // macOS on a notched MacBook places fullscreen windows below the menu bar,
  // so their bounds match a maximized or "Fill" window. Only an ordinary Space
  // draws Finder's desktop behind its windows; a fullscreen Space does not.
  const laptop = { x: 0, y: 0, width: 1728, height: 1117 };
  const external = { x: -3440, y: 0, width: 3440, height: 1440 };
  const presentation = { ownerPid: 2, bounds: { x: 0, y: 33, width: 1728, height: 1084 } };
  const evidence = (desktopWindows: readonly (typeof laptop)[]) => ({ maxTopInset: 48, desktopWindows });

  assert.equal(classifyFullscreenObservation(presentation, [laptop, external], 1), "clear");
  // Fullscreen Space on the laptop; the external monitor still shows its desktop.
  assert.equal(classifyFullscreenObservation(presentation, [laptop, external], 1, evidence([external])), "fullscreen");
  // Same bounds on an ordinary desktop: a maximized window, even with no other app around.
  assert.equal(classifyFullscreenObservation(presentation, [laptop, external], 1, evidence([laptop, external])), "clear");

  const zoomedOnExternal = { ownerPid: 2, bounds: { x: -3440, y: 25, width: 3440, height: 1415 } };
  assert.equal(classifyFullscreenObservation(zoomedOnExternal, [laptop, external], 1, evidence([laptop, external])), "clear");

  const belowInset = { ownerPid: 2, bounds: { x: 0, y: 60, width: 1728, height: 1057 } };
  assert.equal(classifyFullscreenObservation(belowInset, [laptop], 1, evidence([])), "clear");
});

test("an unchanged macOS window frame is reclassified after a Space change", async () => {
  const display = { x: 0, y: 0, width: 1728, height: 1117 };
  const window = { id: 8, ownerPid: 2, bounds: { x: 0, y: 33, width: 1728, height: 1084 } };
  let now = 0;
  let desktopVisible = true;
  const classify = createMacFullscreenClassifier(1, async () => desktopVisible ? [display] : [], () => now);
  assert.equal(await classify(window, [display]), "clear");

  desktopVisible = false;
  now += 3_500;
  assert.equal(await classify(window, [display]), "fullscreen");

  desktopVisible = true;
  now += 3_500;
  assert.equal(await classify(window, [display]), "clear");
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
