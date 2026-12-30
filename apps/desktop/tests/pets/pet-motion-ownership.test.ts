import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { BrowserWindow } from "electron";

import {
  _resetMotionStatesForTesting,
  _setIsPetWindowDraggingForTesting,
  _setScreenForTesting,
  _sharedTickerActiveForTesting,
  _tickMotionForTesting,
  motionAcquirePlay,
  motionCancelMoveForDrag,
  motionClearOwner,
  motionMovePlay,
  motionMoveTo,
  motionReleasePlay,
  motionSetFollowCursor,
  motionSetFullscreenStatus,
  motionSetRoaming,
  motionHoldWindowRoaming,
  setMotionWindowHooks,
  type PetStrollRequest,
} from "../../src/pets/pet-motion-engine.js";
import { _setScreenForTesting as setDisplayScreen, invalidateDisplayCache } from "../../src/platform/display.js";

const display = { bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1080 } };
const screen = {
  getCursorScreenPoint: () => ({ x: 900, y: 200 }),
  getAllDisplays: () => [display],
  getPrimaryDisplay: () => display,
  getDisplayNearestPoint: () => display,
};

function setup() {
  _resetMotionStatesForTesting();
  _setScreenForTesting(screen);
  setDisplayScreen(screen);
  invalidateDisplayCache();
  _setIsPetWindowDraggingForTesting(() => false);
  let position = { x: 100, y: 100 };
  let visible = true;
  const window = {
    isDestroyed: () => false,
    isVisible: () => visible,
    getPosition: () => [position.x, position.y],
    getBounds: () => ({ ...position, width: 192, height: 208 }),
    setBounds: (bounds: { x: number; y: number }) => { position = { x: bounds.x, y: bounds.y }; },
  } as unknown as BrowserWindow;
  return {
    window,
    accessor: () => window,
    position: () => position,
    hide: () => { visible = false; },
  };
}

afterEach(() => {
  _resetMotionStatesForTesting();
  _setScreenForTesting(null);
  setDisplayScreen(null);
  _setIsPetWindowDraggingForTesting(null);
});

test("roaming is per companion and hidden windows do not move", () => {
  const first = setup();
  const second = setup();
  motionSetRoaming("first", first.accessor, true);
  motionSetRoaming("second", second.accessor, false);
  for (let i = 0; i < 20; i++) _tickMotionForTesting();
  assert.notDeepEqual(first.position(), { x: 100, y: 100 });
  assert.deepEqual(second.position(), { x: 100, y: 100 });
  first.hide();
  const previous = first.position();
  for (let i = 0; i < 40; i++) _tickMotionForTesting();
  assert.deepEqual(first.position(), previous);
});

test("play owns movement against plugin follow and drag cancels its reservation", async () => {
  const pet = setup();
  const plugin = { pluginId: "plugin", generation: 1 };
  const owner = { sessionId: "game", generation: 1 };
  let cancelled = "";
  motionSetFollowCursor("pet", pet.accessor, { enabled: true, lag: 0 }, plugin);
  assert.equal(motionAcquirePlay("pet", pet.accessor, owner, (reason) => { cancelled = reason; }), true);
  const moving = motionMovePlay("pet", owner, { x: 300, y: 100 }, { durationMs: 100 });
  motionClearOwner(plugin);
  await motionMoveTo("pet", pet.accessor, { x: 800, y: 100 }, { owner: plugin });
  for (let i = 0; i < 8; i++) _tickMotionForTesting();
  await moving;
  assert.equal(pet.position().x, 300);
  motionCancelMoveForDrag(pet.window);
  assert.equal(cancelled, "drag");
  motionReleasePlay("pet", owner);
});

test("unknown and fullscreen suspend automatic motion, but permit explicit motion", async () => {
  const pet = setup();
  motionSetRoaming("pet", pet.accessor, true);
  motionSetFullscreenStatus("unknown");
  assert.equal(_sharedTickerActiveForTesting(), false);
  const explicit = motionMoveTo("pet", pet.accessor, { x: 250, y: 100 }, { durationMs: 100 });
  for (let i = 0; i < 8; i++) _tickMotionForTesting();
  await explicit;
  assert.equal(pet.position().x, 250);
  motionSetFullscreenStatus("fullscreen");
  assert.equal(motionAcquirePlay("pet", pet.accessor, { sessionId: "x", generation: 1 }, () => {}), false);
  motionSetFullscreenStatus("clear");
  assert.equal(_sharedTickerActiveForTesting(), true);
});

test("a desktop that cannot detect fullscreen still lets an opted-in pet roam", () => {
  const pet = setup();
  motionSetRoaming("pet", pet.accessor, true);
  motionSetFullscreenStatus("unsupported");
  assert.equal(_sharedTickerActiveForTesting(), true);
  motionSetFullscreenStatus("clear");
});

test("plugin movement supersedes roaming and interrupted targets do not resume after fullscreen", async () => {
  const pet = setup();
  const plugin = { pluginId: "plugin", generation: 1 };
  motionSetRoaming("pet", pet.accessor, true);
  _tickMotionForTesting();
  const move = motionMoveTo("pet", pet.accessor, { x: 700, y: 100 }, { durationMs: 1000, owner: plugin });
  _tickMotionForTesting();
  const interruptedAt = pet.position();
  motionSetFullscreenStatus("fullscreen");
  await move;
  motionSetRoaming("pet", pet.accessor, false);
  motionSetFullscreenStatus("clear");
  for (let i = 0; i < 80; i++) _tickMotionForTesting();
  assert.deepEqual(pet.position(), interruptedAt);
});

test("follow resumes after play releases, without replaying an old finite move", async () => {
  const pet = setup();
  const plugin = { pluginId: "plugin", generation: 2 };
  const owner = { sessionId: "game", generation: 2 };
  motionSetFollowCursor("pet", pet.accessor, { enabled: true, lag: 0 }, plugin);
  const oldMove = motionMoveTo("pet", pet.accessor, { x: 1700, y: 100 }, { durationMs: 1000, owner: plugin });
  assert.equal(motionAcquirePlay("pet", pet.accessor, owner, () => {}), true);
  await oldMove;
  const gameMove = motionMovePlay("pet", owner, { x: 200, y: 100 }, { durationMs: 100 });
  for (let i = 0; i < 8; i++) _tickMotionForTesting();
  await gameMove;
  motionReleasePlay("pet", owner);
  _tickMotionForTesting();
  assert.ok(pet.position().x > 200 && pet.position().x < 1700);
});

test("resting pauses automatic roaming and cancels an active roam stroll", () => {
  const pet = setup();
  motionSetRoaming("pet", pet.accessor, true);
  _tickMotionForTesting();
  _tickMotionForTesting();
  const beforeRest = pet.position();
  motionHoldWindowRoaming(pet.window, "resting", true);
  assert.equal(_sharedTickerActiveForTesting(), false);
  for (let i = 0; i < 40; i++) _tickMotionForTesting();
  assert.deepEqual(pet.position(), beforeRest);
  motionHoldWindowRoaming(pet.window, "trick", true);
  motionHoldWindowRoaming(pet.window, "resting", false);
  assert.equal(_sharedTickerActiveForTesting(), false, "a trick still holds the pet in place");
  motionHoldWindowRoaming(pet.window, "trick", false);
  assert.equal(_sharedTickerActiveForTesting(), true);
});

test("a stroll stays put during the turn, heads for open space and ends once", async () => {
  const pet = setup();
  // The left edge leaves no room, so the pet must choose the other side.
  pet.window.setBounds({ x: 10, y: 100, width: 192, height: 208 });
  const requests: PetStrollRequest[] = [];
  let ended = 0;
  const removeHooks = setMotionWindowHooks({
    isDragging: () => false,
    isThrown: () => false,
    beginStroll: (_window, request) => {
      requests.push(request);
      return { delayMs: 160, moveMs: 320, end: () => { ended += 1; } };
    },
  });
  motionSetFullscreenStatus("clear");
  motionSetRoaming("pet", pet.accessor, true);
  for (let i = 0; i < 9; i++) _tickMotionForTesting();
  assert.equal(pet.position().x, 10);
  for (let i = 0; i < 25; i++) _tickMotionForTesting();
  await Promise.resolve();
  assert.equal(requests[0].direction, "right");
  assert.ok(pet.position().x >= 190);
  assert.equal(ended, 1);
  removeHooks();
});

test("an interrupted stroll also ends its walk", async () => {
  const pet = setup();
  let ended = 0;
  const removeHooks = setMotionWindowHooks({
    isDragging: () => false,
    isThrown: () => false,
    beginStroll: () => ({ delayMs: 160, moveMs: 320, end: () => { ended += 1; } }),
  });
  motionSetFullscreenStatus("clear");
  motionSetRoaming("pet", pet.accessor, true);
  _tickMotionForTesting();
  motionHoldWindowRoaming(pet.window, "resting", true);
  await Promise.resolve();
  assert.equal(ended, 1);
  removeHooks();
});
