import assert from "node:assert/strict";
import { createFetchSession, clampWindow, intersectFetchArea, type FetchPoint } from "../../src/pets/pet-fetch-session.js";
import type { FetchPlayback, FetchStage } from "../../src/pets/pet-fetch-playback.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function fixture(deferCarry = false, blockArrival = false, area = { x: -1000, y: 0, width: 1000, height: 800 }, deferChase = false) {
  let now = 0;
  let tick: (() => void) | undefined;
  let cursor: FetchPoint = { x: -300, y: 500 };
  let position: FetchPoint = { x: -400, y: 350 };
  const events: string[] = [];
  const stages: FetchStage[] = [];
  const finite: Array<ReturnType<typeof deferred<"completed" | "cancelled" | "failed">>> = [];
  const loops: Array<ReturnType<typeof deferred<"completed" | "cancelled" | "failed">>> = [];
  let releaseCount = 0;
  let moveCount = 0;
  let ballCenter: FetchPoint = { x: 0, y: 0 };
  const carryMove = deferred<void>();
  const chaseMove = deferred<void>();
  const playback: FetchPlayback = {
    revision: "r", ballUrl: "file:///ball.webp", ballSize: { width: 20, height: 20 },
    pickupOffset: { x: 80, y: 150 }, releaseOffset: { x: 282, y: 150 },
    walkTiming: () => ({ introMs: 1000, loopMs: 500, outroMs: 1000 }),
    async start(stage) {
      stages.push(stage);
      events.push(stage);
      const result = deferred<"completed" | "cancelled" | "failed">();
      if (stage === "pickup" || stage === "release") finite.push(result);
      else loops.push(result);
      return { finished: result.promise, cancel: () => result.resolve("cancelled") };
    },
    dispose() { events.push("playback-disposed"); },
  };
  const session = createFetchSession({
    playback,
    ball: {
      show(point) { ballCenter = point; events.push(`show:${Math.round(point.x)},${Math.round(point.y)}`); },
      hide() { events.push("hide"); },
      move(point) { ballCenter = point; },
      dispose() { events.push("ball-disposed"); },
    },
    origin: position,
    windowSize: { width: 100, height: 200 },
    position: () => position,
    cursor: () => cursor,
    area,
    motionSpeed: () => 1,
    wait: async (delayMs) => { if (delayMs > 0) events.push("standing"); },
    move: async (target) => {
      moveCount += 1;
      events.push("glide");
      if (deferChase && moveCount === 1) await chaseMove.promise;
      if (deferCarry && moveCount === 2) await carryMove.promise;
      if (!blockArrival) position = target;
    },
    release: () => { releaseCount += 1; },
    onEnd: (reason) => events.push(`end:${reason}`),
    onStage: (stage, result) => events.push(`${stage}:${result}`),
    onRoundComplete: () => events.push("round-completed"),
    now: () => now,
    setTimer: (callback) => { tick = callback; return 1 as unknown as ReturnType<typeof setInterval>; },
    clearTimer: () => { tick = undefined; },
  });
  return {
    session, events, stages, finite, loops,
    sample(point: FetchPoint) { cursor = point; now += 16; tick?.(); },
    advance() { now += 16; tick?.(); },
    hasTimer: () => tick !== undefined,
    releases: () => releaseCount,
    finishCarry: () => carryMove.resolve(),
    finishChase: () => chaseMove.resolve(),
    contact: () => ({ ball: ballCenter, pet: { x: position.x + 80, y: position.y + 150 } }),
  };
}

async function flush() {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

assert.deepEqual(clampWindow({ x: -1200, y: 900 }, { x: -1000, y: 0, width: 1000, height: 800 }, { width: 100, height: 200 }), { x: -1000, y: 600 });
assert.deepEqual(
  intersectFetchArea({ x: -1600, y: -200, width: 1600, height: 1000 }, { x: -800, y: 50, width: 500, height: 500 }, { width: 100, height: 200 }, { width: 20, height: 20 }),
  { x: -800, y: 50, width: 500, height: 500 },
);
assert.throws(() => intersectFetchArea({ x: -1600, y: 0, width: 1600, height: 900 }, { x: -500, y: 0, width: 40, height: 100 }, { width: 100, height: 200 }, { width: 20, height: 20 }), /Not enough space/);

const game = fixture();
game.session.beginDrag();
game.sample({ x: -250, y: 450 });
game.session.endDrag();
for (let i = 0; i < 1000 && game.hasTimer(); i += 1) game.advance();
await flush();
assert.ok(game.stages[0] === "chaseRight" || game.stages[0] === "chaseLeft");
assert.ok(game.events.indexOf("standing") < game.events.indexOf("glide"), "the pet turns before the window moves");
assert.equal(game.stages.includes("pickup"), false, "pickup waits until the pet has slowed down and turned back");
game.loops[0]!.resolve("completed");
await flush();
assert.ok(game.events.indexOf("hide") < game.events.indexOf("pickup"));
assert.equal(game.events.filter((event) => event.startsWith("show:")).length, 1);
assert.equal(game.releases(), 0);
game.finite[0]!.resolve("completed");
await flush();
assert.ok(game.stages[2] === "carryLeft" || game.stages[2] === "carryRight");
assert.equal(game.stages.includes("release"), false);
game.loops[1]!.resolve("completed");
await flush();
assert.equal(game.stages[3], "release");
assert.equal(game.events.filter((event) => event.startsWith("show:")).length, 1);
assert.equal(game.releases(), 0);
game.finite[1]!.resolve("completed");
await flush();
assert.equal(game.events.filter((event) => event.startsWith("show:")).length, 2);
assert.ok(game.events.includes("pickup:started"));
assert.ok(game.events.includes("pickup:completed"));
assert.ok(game.events.includes("round-completed"));
game.session.beginDrag();
assert.equal(game.hasTimer(), true);
game.session.endDrag();
for (let i = 0; i < 1000 && game.hasTimer(); i += 1) game.advance();
await flush();
game.loops[2]!.resolve("completed");
await flush();
assert.equal(game.stages.filter((stage) => stage === "pickup").length, 2);
game.finite[2]!.resolve("completed");
await flush();
game.loops[3]!.resolve("completed");
await flush();
game.finite[3]!.resolve("completed");
await flush();
assert.equal(game.events.filter((event) => event.startsWith("show:")).length, 3);
game.session.beginDrag();
game.session.cancelDrag();
assert.equal(game.hasTimer(), false);
game.session.end("done");
game.session.end("again");
assert.equal(game.releases(), 1);
assert.equal(game.events.filter((event) => event === "ball-disposed").length, 1);

const cancelled = fixture();
cancelled.session.beginDrag();
cancelled.session.endDrag();
for (let i = 0; i < 1000 && cancelled.hasTimer(); i += 1) cancelled.advance();
await flush();
cancelled.loops[0]!.resolve("completed");
await flush();
assert.equal(cancelled.stages.at(-1), "pickup");
cancelled.session.end("cancelled");
cancelled.finite[0]!.resolve("completed");
await flush();
assert.equal(cancelled.stages.includes("carryLeft"), false);
assert.equal(cancelled.releases(), 1);

const interruptedCarry = fixture(true);
interruptedCarry.session.beginDrag();
interruptedCarry.session.endDrag();
for (let i = 0; i < 1000 && interruptedCarry.hasTimer(); i += 1) interruptedCarry.advance();
await flush();
interruptedCarry.loops[0]!.resolve("completed");
await flush();
interruptedCarry.finite[0]!.resolve("completed");
await flush();
assert.ok(interruptedCarry.stages.some((stage) => stage === "carryLeft" || stage === "carryRight"));
interruptedCarry.session.end("drag");
interruptedCarry.finishCarry();
await flush();
assert.equal(interruptedCarry.stages.includes("release"), false);
assert.equal(interruptedCarry.releases(), 1);

for (const outcome of ["failed", "cancelled"] as const) {
  const chase = fixture(false, false, undefined, true);
  chase.session.beginDrag();
  chase.session.endDrag();
  for (let i = 0; i < 1000 && chase.hasTimer(); i += 1) chase.advance();
  await flush();
  assert.ok(chase.stages[0]?.startsWith("chase"));
  chase.loops[0]!.resolve(outcome);
  await flush();
  assert.equal(chase.releases(), 1);
  chase.finishChase();
  await flush();
  assert.equal(chase.stages.includes("pickup"), false);
  assert.equal(chase.events.includes("hide"), false);
  assert.equal(chase.events.filter((event) => event.startsWith("show:")).length, 1);
  assert.equal(chase.events.filter((event) => event === "ball-disposed").length, 1);
  assert.equal(chase.events.filter((event) => event === "playback-disposed").length, 1);

  const carry = fixture(true);
  carry.session.beginDrag();
  carry.session.endDrag();
  for (let i = 0; i < 1000 && carry.hasTimer(); i += 1) carry.advance();
  await flush();
  carry.loops[0]!.resolve("completed");
  await flush();
  carry.finite[0]!.resolve("completed");
  await flush();
  carry.loops[1]!.resolve(outcome);
  await flush();
  assert.equal(carry.releases(), 1);
  carry.finishCarry();
  await flush();
  assert.equal(carry.stages.includes("release"), false);
  assert.equal(carry.events.filter((event) => event.startsWith("show:")).length, 1);
  assert.equal(carry.events.filter((event) => event === "ball-disposed").length, 1);
  assert.equal(carry.events.filter((event) => event === "playback-disposed").length, 1);
}

const shutdownReady = fixture();
shutdownReady.session.end("shutdown");
shutdownReady.session.beginDrag();
assert.equal(shutdownReady.hasTimer(), false);
assert.equal(shutdownReady.releases(), 1);

const shutdownFlight = fixture();
shutdownFlight.session.beginDrag();
shutdownFlight.session.endDrag();
assert.equal(shutdownFlight.hasTimer(), true);
shutdownFlight.session.end("shutdown");
assert.equal(shutdownFlight.hasTimer(), false);
shutdownFlight.advance();
await flush();
assert.equal(shutdownFlight.stages.length, 0);
assert.equal(shutdownFlight.releases(), 1);

const blocked = fixture(false, true);
blocked.session.beginDrag();
blocked.sample({ x: -250, y: 450 });
blocked.session.endDrag();
for (let i = 0; i < 1000 && blocked.hasTimer(); i += 1) blocked.advance();
await flush();
blocked.loops[0]!.resolve("completed");
await flush();
assert.equal(blocked.stages.includes("pickup"), false);
assert.equal(blocked.events.includes("hide"), false);
assert.equal(blocked.releases(), 1);

// Throw toward another display while the captured terminal bounds remain authoritative.
const confined = fixture(false, false, { x: -500, y: 300, width: 200, height: 300 });
confined.session.beginDrag();
confined.sample({ x: 800, y: 450 });
confined.session.endDrag();
for (let i = 0; i < 1000 && confined.hasTimer(); i += 1) confined.advance();
await flush();
confined.loops[0]?.resolve("completed");
await flush();
assert.equal(confined.stages.includes("pickup"), true);
const contact = confined.contact();
assert.ok(contact.ball.x <= -320 && contact.ball.x >= -420);
assert.ok(Math.hypot(contact.pet.x - contact.ball.x, contact.pet.y - contact.ball.y) <= 2);
confined.session.end("done");

const pendingStart = deferred<{ finished: Promise<"completed" | "cancelled" | "failed">; cancel(): void }>();
let pendingTick: (() => void) | undefined;
let clock = 0;
let lateCancelled = 0;
let moves = 0;
const waiting = createFetchSession({
  playback: {
    revision: "r", ballUrl: "file:///ball.webp", ballSize: { width: 20, height: 20 },
    pickupOffset: { x: 50, y: 100 }, releaseOffset: { x: 250, y: 100 },
    walkTiming: () => ({ introMs: 0, loopMs: 500, outroMs: 0 }),
    start: () => pendingStart.promise,
    dispose() {},
  },
  ball: { show() {}, hide() {}, move() {}, dispose() {} },
  origin: { x: 0, y: 0 }, windowSize: { width: 100, height: 100 },
  position: () => ({ x: 0, y: 0 }), cursor: () => ({ x: 50, y: 100 }),
  area: { x: 0, y: 0, width: 1000, height: 800 },
  motionSpeed: () => 1,
  move: async () => { moves += 1; }, release() {}, onEnd() {}, onStage() {}, onRoundComplete() {},
  now: () => clock,
  setTimer: (callback) => { pendingTick = callback; return 1 as unknown as ReturnType<typeof setInterval>; },
  clearTimer: () => { pendingTick = undefined; },
});
waiting.beginDrag();
waiting.endDrag();
for (let i = 0; i < 1000 && pendingTick; i += 1) { clock += 16; pendingTick(); }
await flush();
waiting.end("replaced");
pendingStart.resolve({ finished: Promise.resolve("cancelled"), cancel: () => { lateCancelled += 1; } });
await flush();
assert.equal(lateCancelled, 1);
assert.equal(moves, 0);

// A game left waiting for a throw ends by itself, but never mid-throw.
{
  const idle: { fire?: () => void } = {};
  const ended: string[] = [];
  const idleSession = createFetchSession({
    playback: {
      revision: "r", ballUrl: "file:///ball.webp", ballSize: { width: 20, height: 20 },
      pickupOffset: { x: 50, y: 100 }, releaseOffset: { x: 50, y: 100 },
      walkTiming: () => ({ introMs: 0, loopMs: 500, outroMs: 0 }),
      start: () => new Promise(() => {}),
      dispose() {},
    },
    ball: { show() {}, hide() {}, move() {}, dispose() {} },
    origin: { x: 0, y: 0 }, windowSize: { width: 100, height: 100 },
    position: () => ({ x: 0, y: 0 }), cursor: () => ({ x: 50, y: 100 }),
    area: { x: 0, y: 0, width: 1000, height: 800 },
    motionSpeed: () => 1,
    move: async () => {}, release() {}, onEnd: (reason) => ended.push(reason), onStage() {}, onRoundComplete() {},
    now: () => 0,
    setTimer: () => 1 as unknown as ReturnType<typeof setInterval>,
    clearTimer: () => {},
    setIdleTimer: (callback) => { idle.fire = callback; return 2 as unknown as ReturnType<typeof setTimeout>; },
    clearIdleTimer: () => { idle.fire = undefined; },
  });
  idleSession.beginDrag();
  assert.equal(idle.fire, undefined, "picking up the ball disarms the idle timeout");
  idleSession.cancelDrag();
  (idle.fire as (() => void) | undefined)?.();
  assert.deepEqual(ended, ["idle"]);
}
