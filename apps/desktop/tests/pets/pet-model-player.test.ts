import assert from "node:assert/strict";
import { test } from "node:test";

import type { PetModelClipNotes, PetModelPose, PetModelView } from "../../src/pet-model/pet-model-view.js";
import { createPetModelPlayer } from "../../src/preload/pet/pet-model-player.js";
import { createPetPlayerRouter } from "../../src/preload/pet/pet-player-router.js";
import type { MotionAppearance, PetMotionPlayer } from "../../src/preload/pet/pet-motion-player.js";

const frameMs = 1000 / 60;
const plainNotes: PetModelClipNotes = { look: 1, resting: false, winds: false, calm: false, airborne: false, hand: null, parts: [] };

const appearance = {
  presentationId: "one",
  outfitId: "default",
  assets: {
    snapshotId: "toy-1",
    modelUrl: "openpets-pet://toy/model.glb",
    urls: {},
    metadata: {
      geometry: { width: 200, height: 200, pixelsPerUnit: 2 },
      model: {
        file: "model.glb",
        scale: 100,
        accessories: [
          { id: "glasses", displayName: "Glasses", parts: ["frames"], bones: [], during: ["focusing"] },
          { id: "scarf", displayName: "Scarf", parts: ["scarf"], bones: [] },
        ],
      },
      clips: {
        idle: { animation: "idle", yaw: 20 },
        held: { animation: "held", yaw: 20 },
      },
    },
    verifiedClips: { idle: { durationMs: 60_000 }, held: { durationMs: 60_000 } },
  },
} as unknown as MotionAppearance;

function createCanvas() {
  const canvas = {
    className: "",
    style: {},
    parentNode: null as unknown,
    isConnected: true,
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    remove() {
      canvas.parentNode = null;
    },
  };
  return canvas;
}

function createSetup(overrides: { readonly hasSpring?: boolean; readonly createView?: () => Promise<PetModelView> } = {}) {
  let clock = 0;
  let nextId = 0;
  const frames = new Map<number, () => void>();
  const timers = new Map<number, { readonly at: number; readonly run: () => void }>();
  const place = { x: 0, y: 0 };
  const state = { isThrown: false, landings: 0, reads: 0, disposed: 0 };
  const poses: PetModelPose[] = [];
  const steps: number[] = [];
  const springs: string[] = [];
  const hasSpring = overrides.hasSpring ?? false;
  let worn: readonly string[] = [];
  let isWornAtOnce = false;
  const canvas = createCanvas();
  const base = { style: {}, appendChild(child: ReturnType<typeof createCanvas>) { child.parentNode = base; } };
  const view: PetModelView = {
    resize() {},
    hasAnimation: (name) => hasSpring || !name.startsWith("w"),
    duration: () => 0.5,
    notes: (name) => ({ ...plainNotes, resting: name === "idle", hand: name === "held" ? "held" : null }),
    wear(ids, immediately = false) { worn = [...ids]; isWornAtOnce = immediately; },
    land() { state.landings += 1; },
    render(pose, seconds) { poses.push(pose); steps.push(seconds); },
    spin() {},
    readPixels(width, height) { state.reads += 1; return new Uint8ClampedArray(width * height * 4); },
    dispose() { state.disposed += 1; },
  };
  const player = createPetModelPlayer({
    document: {
      createElement: () => canvas,
      querySelector: () => base,
      documentElement: { dataset: {} },
    } as unknown as Document,
    loadBytes: async () => new Uint8Array([1]),
    createView: overrides.createView ?? (async () => view),
    senses: { cursor: () => null, windowPosition: () => ({ ...place }), isThrown: () => state.isThrown },
    now: () => clock,
    setTimeout(run, delayMs) { timers.set(++nextId, { at: clock + delayMs, run }); return nextId; },
    clearTimeout: (id) => { timers.delete(id); },
    requestFrame(run) { frames.set(++nextId, run); return nextId; },
    cancelFrame: (id) => { frames.delete(id); },
    pixelRatio: () => 2,
    onError() {},
    onWillPresent: () => true,
    onPresented() {},
    onClockworkChanged(next) { springs.push(next); },
  });
  /** Lets time pass while the window moves at this speed, in pixels per second. */
  function run(ms: number, velocity = { x: 0, y: 0 }): string[] {
    const first = poses.length;
    const end = clock + ms;
    while (clock < end) {
      clock += frameMs;
      place.x += (velocity.x * frameMs) / 1000;
      place.y += (velocity.y * frameMs) / 1000;
      const due = [...frames.values()];
      frames.clear();
      for (const callback of due) callback();
      for (const [id, timer] of timers) if (timer.at <= clock && timers.delete(id)) timer.run();
    }
    return [...new Set(poses.slice(first).map((pose) => pose.animation))];
  }
  return { player, run, state, springs, steps, worn: () => worn, isWornAtOnce: () => isWornAtOnce, lastPose: () => poses.at(-1) };
}

const silent = { onStarted() {}, onEnd() {}, onFailed(error: unknown) { throw error; } };

test("a thrown pet twists, falls, lands on his feet and carries on", async () => {
  const { player, run, state, lastPose } = createSetup();
  await player.play(appearance, "idle", silent);
  assert.deepEqual(run(200), ["idle"]);

  state.isThrown = true;
  const air = run(1200, { x: 1600, y: 0 });
  assert.ok(air.includes("twist"));
  assert.equal(lastPose()?.animation, "fall");

  state.isThrown = false;
  assert.ok(run(400).includes("land"));
  assert.equal(state.landings, 1);
  run(800);
  assert.equal(lastPose()?.animation, "idle");
});

test("a light toss makes him glide and land without a somersault", async () => {
  const { player, run, state } = createSetup();
  await player.play(appearance, "idle", silent);
  state.isThrown = true;
  assert.deepEqual(run(500, { x: 700, y: 0 }).filter((name) => name !== "idle"), ["fall"]);
  state.isThrown = false;
  assert.ok(run(400).includes("land"));
});

test("only a throw makes him tumble, not a walk or being put down quickly", async () => {
  const { player, run } = createSetup();
  await player.play(appearance, "idle", silent);
  assert.deepEqual(run(1000, { x: 900, y: 0 }), ["idle"]);
  assert.deepEqual(run(300, { x: 0, y: 1500 }), ["idle"]);
});

test("a pet in the user's hand hangs, however fast the hand moves", async () => {
  const { player, run } = createSetup();
  await player.play(appearance, "held", silent);
  assert.deepEqual(run(600, { x: 1500, y: 1500 }), ["held"]);
});

test("his live layer runs on through a change of clip", async () => {
  const { player, run, steps } = createSetup();
  await player.play(appearance, "idle", silent);
  run(200);
  await player.play(appearance, "held", silent);
  run(200);
  assert.ok(steps.every((seconds) => seconds > 0));
});

test("a cursor resting on him does not draw him twice for every frame", async () => {
  const { player, run, state } = createSetup();
  await player.play(appearance, "idle", silent);
  for (let index = 0; index < 60; index += 1) {
    run(16);
    player.hitTest(50, 50);
  }
  assert.ok(state.reads > 3 && state.reads < 12, `${state.reads} extra drawings in a second`);
});

test("he wears what his mood asks for and what the user picked", async () => {
  const { player, run, worn } = createSetup();
  await player.play(appearance, "idle", silent);
  run(50);
  assert.deepEqual(worn(), []);
  player.setMood("focusing");
  run(50);
  assert.deepEqual(worn(), ["glasses"]);
  player.setAccessories({ glasses: "off", scarf: "on" });
  run(50);
  assert.deepEqual(worn(), ["scarf"]);
});

test("a click winds a robot that has run down, and only then", async () => {
  const { player, run, springs, lastPose } = createSetup({ hasSpring: true });
  await player.play(appearance, "idle", silent);
  player.clicked();
  assert.deepEqual(run(200), ["idle"]);
  player.commandClockwork("wind-down");
  run(1200);
  assert.equal(lastPose()?.animation, "wound-down");
  player.clicked();
  assert.ok(run(300).includes("wind-up"));
  run(600);
  assert.equal(lastPose()?.animation, "idle");
  player.clear();
  assert.deepEqual(springs, ["running", "stopped", "running", "none"]);
});

test("with reduced motion, accessories and the spring still do what they are told", async () => {
  const { player, springs, worn, isWornAtOnce, lastPose } = createSetup({ hasSpring: true });
  await player.play(appearance, "idle", { ...silent, still: true });
  player.setAccessories({ scarf: "on" });
  assert.deepEqual(worn(), ["scarf"]);
  assert.ok(isWornAtOnce(), "a still picture has no time to put it on");

  player.commandClockwork("wind-down");
  assert.equal(lastPose()?.animation, "wound-down");
  player.clicked();
  assert.equal(lastPose()?.animation, "idle");
  assert.deepEqual(springs, ["running", "stopped", "running"]);
});

test("one wind-up pet replacing another leaves a running spring behind", async () => {
  const { player, springs } = createSetup({ hasSpring: true });
  await player.play(appearance, "idle", silent);
  await player.play({ ...appearance, assets: { ...appearance.assets, snapshotId: "toy-2" } }, "idle", silent);
  assert.equal(springs.at(-1), "running");
});

test("the end of a clip is announced once, and a paused one waits", async () => {
  const { player, run } = createSetup();
  let ends = 0;
  await player.play(appearance, "idle", { ...silent, onEnd() { ends += 1; } });
  run(30_000);
  player.setPaused(true);
  run(60_000);
  assert.equal(ends, 0);
  player.setPaused(false);
  run(30_100);
  assert.equal(ends, 1);
});

test("a computer that cannot draw 3D gets the still pictures", async () => {
  const played: string[] = [];
  const flat = {
    async play(_appearance: unknown, clipId: string, callbacks: { onStarted(): void }) {
      played.push(clipId);
      callbacks.onStarted();
    },
    stop() {},
    clear() {},
  } as unknown as PetMotionPlayer;
  const { player: model } = createSetup({ createView: async () => { throw new Error("no WebGL"); } });
  const router = createPetPlayerRouter(flat, model);
  let starts = 0;
  await router.play(appearance, "idle", { ...silent, onStarted() { starts += 1; } });
  await router.play(appearance, "held", { ...silent, onStarted() { starts += 1; } });
  assert.deepEqual(played, ["idle", "held"]);
  assert.equal(starts, 2);
});
