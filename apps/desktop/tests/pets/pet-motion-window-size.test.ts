import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { BrowserWindow } from "electron";

import {
  _resetMotionStatesForTesting,
  _setIsPetWindowDraggingForTesting,
  _setScreenForTesting,
  _tickMotionForTesting,
  motionAcquirePlay,
  motionMovePlay,
  motionMoveTo,
  motionReleasePlay,
  motionSetFollowCursor,
  motionSetPhysics,
  motionSetWindowSize,
} from "../../src/pets/pet-motion-engine.js";
import { _setScreenForTesting as setDisplayScreen, invalidateDisplayCache } from "../../src/platform/display.js";

const display = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1080 },
};
const screen = {
  getCursorScreenPoint: () => ({ x: 900, y: 200 }),
  getAllDisplays: () => [display],
  getPrimaryDisplay: () => display,
  getDisplayNearestPoint: () => display,
};

function makeWindow(initial: { width: number; height: number }) {
  let bounds = { x: 100, y: 100, ...initial };
  let nativeSizeDrift = false;
  let resizeCount = 0;
  const writes: Array<{ width: number; height: number }> = [];
  const window = {
    isDestroyed: () => false,
    isVisible: () => true,
    getPosition: (): [number, number] => [bounds.x, bounds.y],
    getBounds: () => ({
      ...bounds,
      width: bounds.width + (nativeSizeDrift ? 1 : 0),
      height: bounds.height + (nativeSizeDrift ? 1 : 0),
    }),
    setBounds: (next: typeof bounds) => {
      writes.push({ width: next.width, height: next.height });
      if (next.width !== bounds.width || next.height !== bounds.height) resizeCount += 1;
      bounds = next;
      nativeSizeDrift = true;
    },
  } as unknown as BrowserWindow;
  return {
    window,
    accessor: () => window,
    writes,
    resizeCount: () => resizeCount,
    position: () => ({ x: bounds.x, y: bounds.y }),
    resize: (size: { width: number; height: number }) => {
      bounds = { ...bounds, ...size };
      nativeSizeDrift = false;
      motionSetWindowSize(window, size);
    },
  };
}

function setup(): void {
  _resetMotionStatesForTesting();
  _setScreenForTesting(screen);
  setDisplayScreen(screen);
  invalidateDisplayCache();
  _setIsPetWindowDraggingForTesting(() => false);
}

afterEach(() => {
  _resetMotionStatesForTesting();
  _setScreenForTesting(null);
  setDisplayScreen(null);
  _setIsPetWindowDraggingForTesting(null);
});

test("play and explicit movement preserve nondefault size despite fractional native readback drift", async () => {
  setup();
  const pet = makeWindow({ width: 240, height: 300 });
  const owner = { sessionId: "game", generation: 1 };
  assert.equal(motionAcquirePlay("pet", pet.accessor, owner, () => {}), true);
  const game = motionMovePlay("pet", owner, { x: 400, y: 100 }, { durationMs: 100 });
  for (let i = 0; i < 8; i += 1) _tickMotionForTesting();
  await game;
  motionReleasePlay("pet", owner);
  const move = motionMoveTo("pet", pet.accessor, { x: 500, y: 100 }, { durationMs: 100 });
  for (let i = 0; i < 8; i += 1) _tickMotionForTesting();
  await move;
  assert.ok(pet.writes.length > 1);
  assert.ok(pet.writes.every((size) => size.width === 240 && size.height === 300));
  assert.equal(pet.resizeCount(), 0);
  pet.resize({ width: 420, height: 640 });
  const expandedStart = pet.writes.length;
  assert.equal(motionAcquirePlay("pet", pet.accessor, owner, () => {}), true);
  const expandedGame = motionMovePlay("pet", owner, { x: 600, y: 100 }, { durationMs: 100 });
  for (let i = 0; i < 8; i += 1) _tickMotionForTesting();
  await expandedGame;
  motionReleasePlay("pet", owner);
  assert.ok(pet.writes.slice(expandedStart).every((size) => size.width === 420 && size.height === 640));
  assert.equal(pet.resizeCount(), 0);
});

test("follow uses current carrier dimensions and accepts intentional expanded geometry", () => {
  setup();
  const pet = makeWindow({ width: 240, height: 300 });
  motionSetFollowCursor("pet", pet.accessor, { enabled: true, lag: 0 });
  _tickMotionForTesting();
  assert.deepEqual(pet.position(), { x: 338, y: 62 });
  pet.resize({ width: 420, height: 640 });
  for (let i = 0; i < 10; i += 1) _tickMotionForTesting();
  assert.deepEqual(pet.writes.at(-1), { width: 420, height: 640 });
  assert.equal(pet.resizeCount(), 0);
});

test("gravity preserves the default carrier dimensions", () => {
  setup();
  const pet = makeWindow({ width: 340, height: 420 });
  motionSetPhysics("pet", pet.accessor, { gravity: true, bounce: 0 });
  for (let i = 0; i < 10; i += 1) _tickMotionForTesting();
  assert.ok(pet.writes.length > 1);
  assert.ok(pet.writes.every((size) => size.width === 340 && size.height === 420));
  assert.equal(pet.resizeCount(), 0);
});
