import assert from "node:assert/strict";
import { test } from "node:test";

import type { BrowserWindow } from "electron";

import {
  isPetHiddenForFullscreen,
  registerPetWindowForFullscreenHiding,
  startPetFullscreenHiding,
  stopPetFullscreenHiding,
} from "../../src/pets/pet-fullscreen-hiding.js";
import { _pollFullscreenForTesting, _setFullscreenObserverForTesting, type FullscreenStatus } from "../../src/platform/window-tracker.js";

type FakePetWindow = {
  opacity: number;
  ignoringMouse: boolean;
  destroyed: boolean;
  closedListener: (() => void) | null;
};

function createFakePetWindow(): { readonly state: FakePetWindow; readonly window: BrowserWindow } {
  const state: FakePetWindow = { opacity: 1, ignoringMouse: false, destroyed: false, closedListener: null };
  const window = {
    isDestroyed: () => state.destroyed,
    setOpacity: (opacity: number) => {
      state.opacity = opacity;
    },
    setIgnoreMouseEvents: (ignore: boolean) => {
      state.ignoringMouse = ignore;
    },
    once: (event: string, listener: () => void) => {
      if (event === "closed") state.closedListener = listener;
    },
  };
  return { state, window: window as unknown as BrowserWindow };
}

async function observe(status: FullscreenStatus): Promise<void> {
  _setFullscreenObserverForTesting(async () => status);
  await _pollFullscreenForTesting();
}

test("pets disappear and ignore clicks while another app is fullscreen, then come back", async () => {
  const existing = createFakePetWindow();
  const reveals: string[] = [];
  registerPetWindowForFullscreenHiding(existing.window, () => reveals.push("existing"));
  _setFullscreenObserverForTesting(async () => "clear");
  startPetFullscreenHiding("darwin");

  await observe("clear");
  assert.equal(existing.state.opacity, 1);

  await observe("fullscreen");
  assert.equal(isPetHiddenForFullscreen(), true);
  assert.equal(existing.state.opacity, 0);
  assert.equal(existing.state.ignoringMouse, true);

  // A pet that appears during the presentation starts hidden too.
  const created = createFakePetWindow();
  registerPetWindowForFullscreenHiding(created.window, () => reveals.push("created"));
  assert.equal(created.state.opacity, 0);

  // A failed observation must not flash the pet over the presentation.
  await observe("unknown");
  assert.equal(existing.state.opacity, 0);

  await observe("clear");
  assert.equal(isPetHiddenForFullscreen(), false);
  assert.equal(existing.state.opacity, 1);
  assert.equal(created.state.opacity, 1);
  assert.deepEqual(reveals.sort(), ["created", "existing"]);

  stopPetFullscreenHiding();
  _setFullscreenObserverForTesting(null);
  existing.state.closedListener?.();
  created.state.closedListener?.();
});

test("pets come back when the desktop cannot be read for a while after fullscreen", async (t) => {
  // e.g. a slideshow closed with Cmd-W leaves its app frontmost with no window.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pet = createFakePetWindow();
  registerPetWindowForFullscreenHiding(pet.window, () => {});
  _setFullscreenObserverForTesting(async () => "fullscreen");
  startPetFullscreenHiding("darwin");
  await observe("fullscreen");
  assert.equal(pet.state.opacity, 0);

  await observe("unknown");
  t.mock.timers.tick(1_000);
  assert.equal(pet.state.opacity, 0);
  t.mock.timers.tick(2_000);
  assert.equal(pet.state.opacity, 1);

  stopPetFullscreenHiding();
  _setFullscreenObserverForTesting(null);
  pet.state.closedListener?.();
});

test("only macOS hides pets for fullscreen apps", async () => {
  for (const platform of ["win32", "linux"] as const) {
    const pet = createFakePetWindow();
    registerPetWindowForFullscreenHiding(pet.window, () => {});
    _setFullscreenObserverForTesting(async () => "fullscreen");
    startPetFullscreenHiding(platform);
    await observe("fullscreen");
    assert.equal(pet.state.opacity, 1, platform);
    assert.equal(isPetHiddenForFullscreen(), false, platform);
    stopPetFullscreenHiding();
    _setFullscreenObserverForTesting(null);
    pet.state.closedListener?.();
  }
});
