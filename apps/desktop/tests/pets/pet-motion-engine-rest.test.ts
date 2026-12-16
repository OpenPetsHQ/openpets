/**
 * Gravity runs for the whole life of the app, so a settled pet must not be
 * polled at frame rate, while anything that moves it must still look smooth.
 */
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import type { BrowserWindow } from "electron";

import { clearConfinementState, setConfinementEnabled, setConfinementState } from "../../src/platform/confinement-manager.js";
import { _setScreenForTesting as setDisplayScreen, defaultPetWindowSize, invalidateDisplayCache, setCrossDisplayRoamingEnabled } from "../../src/platform/display.js";
import {
  _resetMotionStatesForTesting,
  _setIsPetWindowDraggingForTesting,
  _setScreenForTesting,
  motionMoveTo,
  motionSetFullscreenStatus,
  motionSetPhysics,
  motionSetRoaming,
  motionStop,
} from "../../src/pets/pet-motion-engine.js";

const petId = "resting-pet";
const workArea = { x: 0, y: 0, width: 1920, height: 1080 };
const floorY = workArea.height - defaultPetWindowSize.height;
const display = { bounds: workArea, workArea };
const screenMock = {
  getCursorScreenPoint: () => ({ x: 0, y: 0 }),
  getAllDisplays: () => [display],
  getPrimaryDisplay: () => display,
  getDisplayNearestPoint: () => display,
};

let position = { x: 100, y: floorY };
let positionReads = 0;
let dragging = false;

const petWindow = {
  isDestroyed: () => false,
  isVisible: () => true,
  getPosition: (): [number, number] => {
    positionReads += 1;
    return [position.x, position.y];
  },
  getBounds: () => ({ ...position, ...defaultPetWindowSize }),
  setBounds: (bounds: { x: number; y: number }) => {
    position = { x: bounds.x, y: bounds.y };
  },
} as unknown as BrowserWindow;
const accessor = (): BrowserWindow => petWindow;

/** Steps in 1 ms so intervals re-timed along the way fire when they should. */
function advance(context: TestContext, ms: number): void {
  for (let elapsed = 0; elapsed < ms; elapsed++) context.mock.timers.tick(1);
}

/** Runs the engine's timer without real waiting, so rates can be checked exactly. */
function settle(context: TestContext): void {
  context.mock.timers.enable({ apis: ["setInterval"] });
  motionSetPhysics(petId, accessor, { gravity: true, bounce: 0.4 });
  advance(context, 500);
  positionReads = 0;
}

describe("pet motion at rest", () => {
  before(() => {
    setDisplayScreen(screenMock as never);
    _setScreenForTesting(screenMock);
    _setIsPetWindowDraggingForTesting(() => dragging);
    invalidateDisplayCache();
    setCrossDisplayRoamingEnabled(false);
  });

  beforeEach(() => {
    position = { x: 100, y: floorY };
    dragging = false;
    motionSetFullscreenStatus("clear");
  });

  afterEach(() => {
    _resetMotionStatesForTesting();
    clearConfinementState(petId);
  });

  after(() => {
    setDisplayScreen(null);
    _setScreenForTesting(null);
    _setIsPetWindowDraggingForTesting(null);
  });

  it("does not poll a settled pet at frame rate", (context) => {
    settle(context);
    advance(context, 1_000);
    assert.ok(positionReads > 0, "the pet must still be watched so it can fall later");
    assert.ok(positionReads <= 12, `a settled pet was polled ${positionReads} times in a second`);
  });

  it("rests in a terminal shorter than the pet", (context) => {
    position = { x: 100, y: 100 };
    setConfinementEnabled(true);
    setConfinementState(petId, {
      terminalBounds: { x: 0, y: 100, width: 800, height: 350 },
      terminalMinimized: false,
      terminalOccluded: false,
      terminalOwnerPid: 9999,
      appName: "TestTerminal",
    });
    settle(context);
    advance(context, 1_000);
    assert.ok(positionReads <= 12, `a settled pet was polled ${positionReads} times in a second`);
  });

  it("falls at frame rate after something lifts a settled pet", (context) => {
    settle(context);
    position = { x: 100, y: 100 };
    advance(context, 1_200);
    assert.equal(position.y, floorY, "the pet should have landed within the time a smooth fall takes");
  });

  it("bounces without pausing in the air", (context) => {
    for (let drop = 20; drop <= 600; drop += 5) {
      position = { x: 100, y: floorY - drop };
      motionStop(petId);
      if (drop === 20) context.mock.timers.enable({ apis: ["setInterval"] });
      motionSetPhysics(petId, accessor, { gravity: true, bounce: 1 });
      for (let frame = 0; frame < 120; frame++) {
        const readsBefore = positionReads;
        const airborne = position.y < floorY;
        advance(context, 16);
        if (airborne) assert.ok(positionReads > readsBefore, `pet dropped from ${drop}px paused in the air`);
      }
      motionStop(petId);
      advance(context, 100);
    }
  });

  it("falls as soon as a drag ends", (context) => {
    settle(context);
    dragging = true;
    position = { x: 100, y: 100 };
    // Long enough to slow down, and ending between resting ticks (every 100 ms from 16 ms).
    advance(context, 430);
    assert.equal(position.y, 100, "gravity must not fight a drag");
    dragging = false;
    advance(context, 16);
    assert.ok(position.y > 100, "the fall should start on the next frame");
  });

  it("moves a settled pet for the requested duration", async () => {
    motionSetPhysics(petId, accessor, { gravity: true, bounce: 0.4 });
    await delay(250);
    const started = Date.now();
    await motionMoveTo(petId, accessor, { x: 400, y: floorY }, { durationMs: 300 });
    const elapsed = Date.now() - started;
    assert.equal(position.x, 400);
    assert.ok(elapsed < 900, `a 300 ms move took ${elapsed} ms`);
  });

  it("keeps the roaming pause in real time while resting", (context) => {
    position = { x: 800, y: floorY };
    context.mock.method(Math, "random", () => 0.5);
    context.mock.timers.enable({ apis: ["setInterval"] });
    motionSetRoaming(petId, accessor, true);
    advance(context, 3_000);
    const afterFirstStroll = position.x;
    assert.notEqual(afterFirstStroll, 800, "the first stroll starts right away");
    positionReads = 0;
    advance(context, 8_000);
    assert.equal(position.x, afterFirstStroll, "the pause lasts several seconds");
    assert.ok(positionReads <= 85, `a pausing pet was polled ${positionReads} times in eight seconds`);
    advance(context, 6_000);
    assert.notEqual(position.x, afterFirstStroll, "the next stroll must not be delayed by the resting rate");
  });

  it("resumes a fall at frame rate when fullscreen ends", (context) => {
    context.mock.timers.enable({ apis: ["setInterval"] });
    motionSetPhysics(petId, accessor, { gravity: true, bounce: 0.4 });
    position = { x: 100, y: 100 };
    advance(context, 100);
    motionSetFullscreenStatus("fullscreen");
    const pausedY = position.y;
    advance(context, 500);
    assert.equal(position.y, pausedY);
    motionSetFullscreenStatus("clear");
    advance(context, 32);
    assert.ok(position.y > pausedY, "the fall should resume on the next frame");
  });
});
