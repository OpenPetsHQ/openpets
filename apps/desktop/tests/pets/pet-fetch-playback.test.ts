import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mock } from "node:test";
import type { BrowserWindow } from "electron";
import { createCompanionPresentation } from "../../src/pets/companion-presentation.js";

if (!process.execArgv.includes("--experimental-test-module-mocks")) {
  const result = spawnSync(process.execPath, ["--experimental-test-module-mocks", fileURLToPath(import.meta.url)], { stdio: "inherit" });
  assert.equal(result.status, 0);
} else {
  const callbacks = new Map<string, (value: "started" | "completed" | "cancelled" | "failed") => void>();
  const observers = new Set<() => void>();
  const blocked: boolean[] = [];
  const leases = new Set<symbol>();
  let starts = 0;
  const engine = createCompanionPresentation("cat", {
    capabilities: () => ({ available: true, companionId: "cat", appearanceRevision: "revision",
      states: ["idle"], actions: ["greet"], movement: { left: true, right: true } }),
    applyWinningState: () => {},
    startFiniteAction: () => { starts++; },
    cancelFiniteAction: () => {},
  }, { now: Date.now, setTimeout: (callback, delay) => setTimeout(callback, delay), clearTimeout: timer => clearTimeout(timer as NodeJS.Timeout) });
  type Rect = { x: number; y: number; width: number; height: number; flipped: boolean };
  const rect: Rect = { x: 40, y: 70, width: 300, height: 320, flipped: true };
  let measure: (signal: AbortSignal | undefined) => Promise<Rect> = async () => rect;
  const metadata = {
    format: "motion", version: 2, id: "cat", geometry: { width: 600, height: 640, pixelsPerUnit: 2, footAnchor: { x: 300, y: 640 } },
    animations: {
      left: { play: "loop", loop: "left" },
      right: { play: "loop", intro: "turn", loop: "right" },
    },
    clips: { left: {}, right: { playbackRate: 2 }, turn: {} },
    bindings: {
      idle: [{ animation: "idle" }], movement: { left: "left", right: "right" },
      fetch: { pickup: "pickup", release: "release", carryLeft: "left", carryRight: "right",
        ball: { file: "ball.webp", width: 40, height: 20, pickup: { x: 120, y: 300 }, release: { x: 400, y: 500 } } },
    },
  };
  const appearance = { presentationId: "revision", outfitId: "default", assets: {
    snapshotId: "snapshot", metadata, ballUrls: { "ball.webp": "file:///ball.webp" },
    verifiedClips: { left: { durationMs: 500 }, right: { durationMs: 800 }, turn: { durationMs: 600 } },
  } };
  mock.module(new URL("../../src/pets/pet-window.js", import.meta.url), { namedExports: {
    getPetFetchBody: () => appearance,
    measurePetFetchBody: (_window: unknown, signal: AbortSignal | undefined) => measure(signal),
    observePetFetchChanges: (_window: unknown, callback: () => void) => { observers.add(callback); return () => { observers.delete(callback); }; },
    acquirePetFetchBlocking: () => {
      const token = Symbol();
      leases.add(token);
      blocked.push(true);
      engine.setBlocked(true);
      return () => {
        if (!leases.delete(token)) return;
        blocked.push(leases.size > 0);
        engine.setBlocked(leases.size > 0);
      };
    },
    startPetFetchBodyStage: (_window: unknown, request: { id: string }, _revision: string, callback: (value: "started" | "completed" | "cancelled" | "failed") => void) => callbacks.set(request.id, callback),
    cancelPetFetchBodyStage: (_window: unknown, id: string) => callbacks.get(id)?.("cancelled"),
  } });
  const { createPetFetchPlayback, projectFetchGeometry } = await import("../../src/pets/pet-fetch-playback.js");
  const normal = projectFetchGeometry(metadata.geometry, metadata.bindings.fetch.ball, { x: 20, y: 30, width: 150, height: 160, flipped: false });
  assert.deepEqual(normal.pickupOffset, { x: 50, y: 105 });
  assert.deepEqual(normal.ballSize, { width: 10, height: 5 });
  class Window extends EventEmitter {
    webContents = new EventEmitter();
    getBounds() { return { x: 0, y: 0, width: 710, height: 510 }; }
  }
  const window = new Window();
  let invalidated = 0;
  const playback = await createPetFetchPlayback(window as unknown as BrowserWindow, () => { invalidated++; }, new AbortController().signal);
  assert.equal(playback.revision, "revision");
  assert.deepEqual(playback.pickupOffset, { x: 280, y: 220 });
  assert.deepEqual(playback.ballSize, { width: 20, height: 10 });
  // This pet is mirrored, so walking left shows its right-facing artwork.
  assert.deepEqual(playback.walkTiming("chaseLeft", 1), { introMs: 600, loopMs: 400, outroMs: 0 });
  assert.deepEqual(playback.walkTiming("chaseRight", 2), { introMs: 0, loopMs: 250, outroMs: 0 });
  const pending = playback.start("pickup");
  const first = [...callbacks.values()].at(-1)!;
  first("started");
  const receipt = await pending;
  first("completed");
  assert.equal(await receipt.finished, "completed");
  const next = playback.start("carryLeft");
  const nextCallback = [...callbacks.values()].at(-1)!;
  nextCallback("started");
  const nextReceipt = await next;
  first("failed");
  for (const observer of [...observers]) observer();
  assert.equal(await nextReceipt.finished, "cancelled");
  assert.equal(invalidated, 1);
  assert.deepEqual(blocked, [true, false]);
  assert.equal(window.listenerCount("resize"), 0);
  await assert.rejects(playback.start("release"));

  const timeoutPlayback = await createPetFetchPlayback(new Window() as unknown as BrowserWindow, () => {}, new AbortController().signal);
  mock.timers.enable({ apis: ["setTimeout"] });
  const timeout = timeoutPlayback.start("pickup");
  const rejected = assert.rejects(timeout);
  mock.timers.tick(30_000);
  await rejected;
  timeoutPlayback.dispose();
  mock.timers.reset();

  let resolveFirst!: (value: Rect) => void;
  let calls = 0;
  measure = () => ++calls === 1 ? new Promise<Rect>(resolve => { resolveFirst = resolve; }) : Promise.resolve(rect);
  const sharedWindow = new Window();
  const oldPending = createPetFetchPlayback(sharedWindow as unknown as BrowserWindow, () => {}, new AbortController().signal);
  const successor = await createPetFetchPlayback(sharedWindow as unknown as BrowserWindow, () => {}, new AbortController().signal);
  resolveFirst(rect);
  const old = await oldPending;
  old.dispose();
  old.dispose();
  const queued = engine.perform({ pluginId: "plugin", generation: 1 }, "greet");
  assert.equal(starts, 0, "retiring the old measurement must not unblock its live successor");
  successor.dispose();
  assert.equal(starts, 1);
  engine.invalidateCarrier();
  assert.equal((await queued).status, "cancelled");

  measure = async () => rect;
  const survivor = await createPetFetchPlayback(sharedWindow as unknown as BrowserWindow, () => {}, new AbortController().signal);
  let measurementAbort = false;
  measure = signal => new Promise((_resolve, reject) => {
    signal?.addEventListener("abort", () => { measurementAbort = true; reject(new Error("cancelled")); }, { once: true });
  });
  const controller = new AbortController();
  const pendingWindow = sharedWindow;
  const resizeListeners = pendingWindow.listenerCount("resize");
  const navigationListeners = pendingWindow.webContents.listenerCount("did-start-loading");
  const pendingAbort = createPetFetchPlayback(pendingWindow as unknown as BrowserWindow, () => {}, controller.signal);
  controller.abort();
  await assert.rejects(pendingAbort);
  assert.equal(measurementAbort, true);
  assert.equal(pendingWindow.listenerCount("resize"), resizeListeners);
  assert.equal(pendingWindow.webContents.listenerCount("did-start-loading"), navigationListeners);
  assert.equal(leases.size, 1);
  const waiting = engine.perform({ pluginId: "plugin", generation: 1 }, "greet");
  assert.equal(starts, 1, "aborting pending preparation must not unblock a live session");
  survivor.dispose();
  assert.equal(starts, 2);
  engine.invalidateCarrier();
  assert.equal((await waiting).status, "cancelled");
  assert.equal(leases.size, 0);
  assert.equal(observers.size, 0);
  engine.dispose();
}
