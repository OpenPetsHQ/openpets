import assert from "node:assert/strict";
import { test } from "node:test";

import {
  applyPetWindowTopmost,
  type PetWindowTopmostLevel,
  type PetWindowTopmostTarget,
} from "../../src/pets/pet-window-topmost.js";

type Call =
  | { readonly kind: "alwaysOnTop"; readonly flag: boolean; readonly level: PetWindowTopmostLevel; readonly applied: boolean }
  | { readonly kind: "allWorkspaces"; readonly visible: boolean; readonly options: unknown };

function createWindowFake(initial: {
  readonly cachedAlwaysOnTop: boolean;
  readonly nativeLevel: PetWindowTopmostLevel;
  readonly resetNativeOnWorkspaces?: boolean;
} = { cachedAlwaysOnTop: true, nativeLevel: "normal" }) {
  let cachedAlwaysOnTop = initial.cachedAlwaysOnTop;
  let cachedLevel: PetWindowTopmostLevel | undefined = initial.cachedAlwaysOnTop ? "floating" : undefined;
  let nativeLevel = initial.nativeLevel;
  const calls: Call[] = [];
  const target: PetWindowTopmostTarget = {
    isDestroyed: () => false,
    isAlwaysOnTop: () => cachedAlwaysOnTop,
    setAlwaysOnTop(flag, level = "floating") {
      const applied = !(flag === cachedAlwaysOnTop && level === cachedLevel);
      calls.push({ kind: "alwaysOnTop", flag, level, applied });
      if (!applied) return;
      cachedAlwaysOnTop = flag;
      cachedLevel = level;
      nativeLevel = flag ? level : "normal";
    },
    setVisibleOnAllWorkspaces(visible, options) {
      calls.push({ kind: "allWorkspaces", visible, options });
      if (initial.resetNativeOnWorkspaces) nativeLevel = "normal";
    },
  };
  return {
    target,
    calls,
    get nativeLevel() {
      return nativeLevel;
    },
    resetNativeLevel() {
      nativeLevel = "normal";
    },
  };
}

test("macOS reassert busts Electron's cached always-on-top state", () => {
  const fake = createWindowFake();
  fake.resetNativeLevel();
  const outcome = applyPetWindowTopmost(fake.target, {
    platform: "darwin",
    layerShell: false,
    overlaySuppressed: false,
  });
  assert.equal(outcome, "applied");
  assert.deepEqual(fake.calls, [
    { kind: "alwaysOnTop", flag: false, level: "floating", applied: true },
    { kind: "alwaysOnTop", flag: true, level: "floating", applied: true },
  ]);
  assert.equal(fake.nativeLevel, "floating");
});

test("macOS workspace configuration is followed by a genuine native topmost application", () => {
  const fake = createWindowFake({
    cachedAlwaysOnTop: true,
    nativeLevel: "floating",
    resetNativeOnWorkspaces: true,
  });
  const outcome = applyPetWindowTopmost(fake.target, {
    platform: "darwin",
    layerShell: false,
    overlaySuppressed: false,
    configureMacWorkspaces: true,
  });
  assert.equal(outcome, "applied");
  assert.deepEqual(fake.calls, [
    {
      kind: "allWorkspaces",
      visible: true,
      options: { visibleOnFullScreen: true, skipTransformProcessType: true },
    },
    { kind: "alwaysOnTop", flag: false, level: "floating", applied: true },
    { kind: "alwaysOnTop", flag: true, level: "floating", applied: true },
  ]);
  assert.equal(fake.nativeLevel, "floating");
});

test("Windows keeps its cache-busting topmost path", () => {
  const fake = createWindowFake();
  const outcome = applyPetWindowTopmost(fake.target, {
    platform: "win32",
    layerShell: false,
    overlaySuppressed: false,
  });
  assert.equal(outcome, "applied");
  assert.deepEqual(fake.calls, [
    { kind: "alwaysOnTop", flag: false, level: "floating", applied: true },
    { kind: "alwaysOnTop", flag: true, level: "floating", applied: true },
  ]);
  assert.equal(fake.nativeLevel, "floating");
});

test("Linux keeps its screen-saver level and all-workspaces path", () => {
  const fake = createWindowFake({ cachedAlwaysOnTop: false, nativeLevel: "normal" });
  const outcome = applyPetWindowTopmost(fake.target, {
    platform: "linux",
    layerShell: false,
    overlaySuppressed: false,
  });
  assert.equal(outcome, "applied");
  assert.deepEqual(fake.calls, [
    { kind: "alwaysOnTop", flag: true, level: "screen-saver", applied: true },
    { kind: "allWorkspaces", visible: true, options: undefined },
  ]);
  assert.equal(fake.nativeLevel, "screen-saver");
});

test("Wayland layer-shell still delegates without calling Electron topmost APIs", () => {
  const fake = createWindowFake();
  const outcome = applyPetWindowTopmost(fake.target, {
    platform: "linux",
    layerShell: true,
    overlaySuppressed: false,
  });
  assert.equal(outcome, "delegated");
  assert.deepEqual(fake.calls, []);
  assert.equal(fake.nativeLevel, "normal");
});

test("Control Center overlay suppression still clears and restores macOS topmost", () => {
  const fake = createWindowFake({ cachedAlwaysOnTop: false, nativeLevel: "normal" });
  assert.equal(applyPetWindowTopmost(fake.target, {
    platform: "darwin",
    layerShell: false,
    overlaySuppressed: false,
  }), "applied");
  assert.equal(fake.nativeLevel, "floating");

  assert.equal(applyPetWindowTopmost(fake.target, {
    platform: "darwin",
    layerShell: false,
    overlaySuppressed: true,
  }), "suppressed");
  assert.equal(fake.nativeLevel, "normal");

  assert.equal(applyPetWindowTopmost(fake.target, {
    platform: "darwin",
    layerShell: false,
    overlaySuppressed: false,
  }), "applied");
  assert.equal(fake.nativeLevel, "floating");
  assert.equal(fake.calls.filter((call) => call.kind === "allWorkspaces").length, 0);
});
