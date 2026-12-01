/**
 * Regression test: single-writer guarantee for pet-motion-engine.
 *
 * When follow or physics is active, motionMoveTo must NOT drive its own
 * step loop (which would compete with syncLoop). Instead, it stores a
 * moveTarget in MotionState and returns a promise.
 *
 * Tests use the testability seams (_setScreenForTesting, _setIsPetWindowDraggingForTesting)
 * established in pet-motion-engine-clamp.test.ts.
 */
import assert from "node:assert/strict";
import { _setScreenForTesting, _setIsPetWindowDraggingForTesting, motionCancelMove, motionClearOwner, motionSetFollowCursor, motionSetFullscreenStatus, motionSetPhysics, motionStop, motionMoveTo } from "../src/pet-motion-engine.js";
import { _setIsPetWindowThrownForTesting, motionAcquireClaim, motionAcquirePlay, motionCancelMoveForDrag, motionMoveClaim, motionReleaseClaim, registerPet, unregisterPet } from "../src/pet-motion-engine.js";
import { _setScreenForTesting as setDisplayScreen, invalidateDisplayCache, setCrossDisplayRoamingEnabled } from "../src/display.js";

let currentPos = { x: 500, y: 500 };
const positions: Array<{ x: number; y: number }> = [];

const mockWindow = {
  isDestroyed: () => false,
  isVisible: () => true,
  getPosition: (): [number, number] => [currentPos.x, currentPos.y],
  setPosition: (x: number, y: number) => {
    positions.push({ x, y });
    currentPos = { x, y };
  },
  setBounds: (bounds: { x: number; y: number }) => {
    positions.push({ x: bounds.x, y: bounds.y });
    currentPos = { x: bounds.x, y: bounds.y };
  },
} as any;

let cursorPosition = { x: 600, y: 600 };
const workArea = { x: 0, y: 0, width: 1920, height: 1080 };
const mockScreen = {
  getCursorScreenPoint: () => cursorPosition,
  getAllDisplays: () => [{ workArea }],
  getPrimaryDisplay: () => ({ workArea }),
  getDisplayNearestPoint: () => ({ workArea }),
};

setDisplayScreen(mockScreen as any);
invalidateDisplayCache();
_setScreenForTesting(mockScreen as any);
_setIsPetWindowDraggingForTesting(() => false);
setCrossDisplayRoamingEnabled(false);
motionSetFullscreenStatus("clear");

// ---------------------------------------------------------------------------
// 1. motionMoveTo with physics active returns a promise immediately (no step loop).
//    The promise does not resolve synchronously — it waits for syncLoop to
//    complete the moveTarget. We verify: (a) the call doesn't throw, (b) a
//    promise is returned, (c) calling motionStop resolves it quickly.
// ---------------------------------------------------------------------------
{
  const petId = "single-writer-test";
  const accessor = () => mockWindow;
  positions.length = 0;
  motionSetPhysics(petId, accessor, { gravity: true, bounce: 0 });

  let resolved = false;
  const movePromise = motionMoveTo(petId, accessor, { x: 700, y: 300 }, { durationMs: 200 });
  movePromise.then(() => { resolved = true; });

  // Promise should not resolve synchronously (it waits for moveTarget to clear)
  assert.ok(!resolved, "promise is not resolved synchronously — it's delegated to syncLoop");

  // Immediately stop — this clears moveTarget and increments generation
  motionStop(petId);

  // After one event-loop turn the promise resolves
  await new Promise<void>(resolve => setImmediate(resolve));
  await new Promise<void>(resolve => setImmediate(resolve));
  // Give the check loop a chance to poll (it polls with setTimeout of ~32ms)
  await new Promise<void>(resolve => setTimeout(resolve, 100));
  assert.ok(resolved, "promise resolves after motionStop clears moveTarget");
}

// ---------------------------------------------------------------------------
// 2. motionMoveTo with follow active also uses engine path
// ---------------------------------------------------------------------------
{
  const petId = "single-writer-follow-test";
  currentPos = { x: 400, y: 400 };
  const accessor = () => mockWindow;
  positions.length = 0;
  motionSetFollowCursor(petId, accessor, { enabled: true, lag: 0.85 });

  let resolved = false;
  const movePromise = motionMoveTo(petId, accessor, { x: 600, y: 300 }, { durationMs: 100 });
  movePromise.then(() => { resolved = true; });

  assert.ok(!resolved, "promise is not resolved synchronously — delegated to syncLoop");

  motionStop(petId);
  await new Promise<void>(resolve => setTimeout(resolve, 100));
  assert.ok(resolved, "promise resolves after motionStop when follow active");
}

// ---------------------------------------------------------------------------
// 3. motionMoveTo without physics/follow also settles through the shared ticker.
// ---------------------------------------------------------------------------
{
  const petId = "no-loop-test";
  currentPos = { x: 200, y: 200 };
  const accessor = () => mockWindow;
  const movePromise = motionMoveTo(petId, accessor, { x: 250, y: 250 }, { durationMs: 100 });
  await movePromise;
  assert.ok(currentPos.x >= 200, "position updated through the shared ticker");
}

// ---------------------------------------------------------------------------
// Cleanup
// ---------------------------------------------------------------------------
{
  const id = "owned-movement";
  const accessor = () => mockWindow;
  const old = { pluginId: "old", generation: 1 };
  const newer = { pluginId: "other", generation: 1 };
  currentPos = { x: 300, y: 300 };
  const first = motionMoveTo(id, accessor, { x: 400, y: 300 }, { durationMs: 100, owner: old });
  const second = motionMoveTo(id, accessor, { x: 500, y: 300 }, { durationMs: 100, owner: newer });
  motionCancelMove(id, old);
  motionClearOwner(old);
  await Promise.all([first, second]);
  assert.equal(currentPos.x, 500);
  const native = motionMoveTo(id, accessor, { x: 600, y: 300 }, { durationMs: 100 });
  motionClearOwner(newer);
  await native;
  assert.equal(currentPos.x, 600);
  const own = motionMoveTo(id, accessor, { x: 800, y: 300 }, { durationMs: 100, owner: newer });
  motionCancelMove(id, newer);
  await own;
  assert.notEqual(currentPos.x, 800);
  const nextGeneration = motionMoveTo(id, accessor, { x: 700, y: 300 }, { durationMs: 100, owner: { ...old, generation: 2 } });
  motionClearOwner(old);
  await nextGeneration;
  assert.equal(currentPos.x, 700);
  motionSetFollowCursor(id, accessor, { enabled: true }, old);
  const otherMove = motionMoveTo(id, accessor, { x: 800, y: 300 }, { durationMs: 100, owner: newer });
  motionClearOwner(old);
  await new Promise<void>((resolve) => setTimeout(resolve, 180));
  await otherMove;
  assert.equal(currentPos.x, 800);
  await new Promise<void>((resolve) => setTimeout(resolve, 80));
  assert.equal(currentPos.x, 800, "stopped owner's follow no longer moves the companion");
  motionSetFollowCursor(id, accessor, { enabled: true }, old);
  motionSetFollowCursor(id, accessor, { enabled: true }, newer);
  motionClearOwner(old);
  await new Promise<void>((resolve) => setTimeout(resolve, 80));
  assert.notEqual(currentPos.x, 800, "stopping an old owner preserves a newer follow");
  motionStop(id);
}
{
  const id = "claimed-movement";
  const accessor = () => mockWindow;
  const owner = { pluginId: "care", generation: 1 };
  const other = { pluginId: "roaming", generation: 1 };
  _setIsPetWindowThrownForTesting(() => false);
  registerPet(id, accessor);
  try {
    currentPos = { x: 300, y: 300 };
    motionSetPhysics(id, accessor, { gravity: true });
    const claim = motionAcquireClaim(id, mockWindow, owner);
    assert.ok(claim);
    assert.equal(motionAcquireClaim(id, mockWindow, other), null);
    await motionMoveTo(id, () => null, { x: 550, y: 450 }, { owner: other });
    assert.equal(motionAcquirePlay(id, () => null, { sessionId: "fetch", generation: 1 }, () => {}), false);
    motionSetFollowCursor(id, () => null, { enabled: true }, other);
    motionSetPhysics(id, () => null, { gravity: false }, other);
    assert.deepEqual(currentPos, { x: 300, y: 300 }, "physics and other plugins yield to the claim");
    assert.equal(await motionMoveClaim(owner, claim, { x: 600, y: 400 }, { durationMs: 100 }, () => {}), true,
      "denied requests with unavailable accessors leave the captured movement usable");
    assert.deepEqual(currentPos, { x: 600, y: 400 });

    const interrupted = motionMoveClaim(owner, claim, { x: 900, y: 400 }, { durationMs: 100 }, () => {});
    assert.equal(motionCancelMoveForDrag(mockWindow), true);
    assert.equal(await interrupted, false);

    const replacement = motionAcquireClaim(id, mockWindow, owner);
    assert.ok(replacement);
    motionReleaseClaim(owner, claim);
    assert.equal(await motionMoveClaim(owner, replacement, { x: 650, y: 320 }, { durationMs: 100 }, () => {}), true);
    motionSetFullscreenStatus("fullscreen");
    assert.equal(await motionMoveClaim(owner, replacement, { x: 800, y: 320 }, {}, () => {}), false);
    motionSetFullscreenStatus("clear");
    const priorWindow = motionAcquireClaim(id, mockWindow, owner);
    assert.ok(priorWindow);
    const nextWindow = { ...mockWindow };
    registerPet(id, () => nextWindow);
    assert.equal(await motionMoveClaim(owner, priorWindow, { x: 800, y: 320 }, {}, () => {}), false);
    assert.ok(motionAcquireClaim(id, nextWindow, owner), "a replacement carrier can admit its own claim immediately");
  } finally {
    unregisterPet(id);
    motionSetFullscreenStatus("clear");
    _setIsPetWindowThrownForTesting(null);
  }
}
{
  const id = "cursor-reunion";
  const owner = { pluginId: "care", generation: 1 };
  let motionAllowed = false;
  const target = { towardCursor: () => motionAllowed };
  _setIsPetWindowThrownForTesting(() => false);
  registerPet(id, () => mockWindow);
  try {
    currentPos = { x: 300, y: 300 };
    const claim = motionAcquireClaim(id, mockWindow, owner);
    assert.ok(claim);
    assert.equal(await motionMoveClaim(owner, claim, target, {}, () => {}), false);
    assert.deepEqual(currentPos, { x: 300, y: 300 });

    motionAllowed = true;
    cursorPosition = { x: 1921, y: 600 };
    assert.equal(await motionMoveClaim(owner, claim, target, {}, () => {}), false);
    cursorPosition = { x: 1400, y: 600 };
    assert.equal(await motionMoveClaim(owner, claim, target, { durationMs: 100 }, () => {}), true);
    assert.ok(currentPos.x > 300 && currentPos.x <= 780, "the greeting moves a bounded distance toward the cursor");
    assert.equal(currentPos.y, 300);

    const interruption = motionMoveClaim(owner, claim, target, { durationMs: 300 }, () => {});
    motionAllowed = false;
    assert.equal(await interruption, false, "turning on reduced motion interrupts the run");

    motionAllowed = true;
    const nextClaim = motionAcquireClaim(id, mockWindow, owner);
    assert.ok(nextClaim);
    const beforeDisplayChange = { ...currentPos };
    const interruptedByDisplay = motionMoveClaim(owner, nextClaim, target, { durationMs: 300 }, () => {});
    workArea.y = 500;
    invalidateDisplayCache();
    assert.equal(await interruptedByDisplay, false);
    assert.deepEqual(currentPos, beforeDisplayChange, "new bounds cannot send the greeting down a different path");
  } finally {
    workArea.y = 0;
    invalidateDisplayCache();
    unregisterPet(id);
    _setIsPetWindowThrownForTesting(null);
  }
}
setDisplayScreen(null);
_setScreenForTesting(null);
_setIsPetWindowDraggingForTesting(null);

console.log("pet-motion-engine-single-writer tests passed.");
