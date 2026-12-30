import { createVelocityTracker, gravityAcceleration, stepThrow, type ThrowState } from "./pet-throw-core.js";
import type { FetchPlayback, FetchStage } from "./pet-fetch-playback.js";
import { planPetWalk } from "./pet-walk.js";

export interface FetchPoint { readonly x: number; readonly y: number }
export interface FetchArea { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface FetchBall {
  show(center: FetchPoint): void;
  hide(): void;
  move(center: FetchPoint): void;
  dispose(): void;
}
export interface FetchSessionPorts {
  readonly playback: FetchPlayback;
  readonly ball: FetchBall;
  readonly origin: FetchPoint;
  readonly windowSize: { readonly width: number; readonly height: number };
  readonly position: () => FetchPoint;
  readonly cursor: () => FetchPoint;
  readonly area: FetchArea;
  /** The user's Motion speed, which the walking clips play at. */
  readonly motionSpeed: () => number;
  readonly move: (target: FetchPoint, durationMs: number) => Promise<void>;
  readonly release: () => void;
  readonly onEnd: (reason: string) => void;
  readonly onStage: (stage: FetchStage, result: "started" | "completed" | "cancelled" | "failed") => void;
  readonly onRoundComplete: () => void;
  readonly now?: () => number;
  readonly setTimer?: (callback: () => void, delay: number) => ReturnType<typeof setInterval>;
  readonly clearTimer?: (timer: ReturnType<typeof setInterval>) => void;
  readonly wait?: (delayMs: number) => Promise<void>;
  /** A game left waiting for a throw this long ends by itself. */
  readonly idleTimeoutMs?: number;
  readonly setIdleTimer?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  readonly clearIdleTimer?: (timer: ReturnType<typeof setTimeout>) => void;
}

const defaultIdleTimeoutMs = 90_000;
/** Closer than this the pet just shifts over; turning around for it would look silly. */
const shortestWalkPx = 24;
const runMsPerPixel = 4;
const shuffleMs = 150;

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(value, Math.max(low, high)));
}

export function clampWindow(point: FetchPoint, area: FetchArea, size: { width: number; height: number }): FetchPoint {
  return {
    x: clamp(point.x, area.x, area.x + area.width - size.width),
    y: clamp(point.y, area.y, area.y + area.height - size.height),
  };
}

export function intersectFetchArea(workArea: FetchArea, confinement: FetchArea | null, size: { width: number; height: number }, ballSize: { width: number; height: number }): FetchArea {
  const left = Math.max(workArea.x, confinement?.x ?? workArea.x);
  const top = Math.max(workArea.y, confinement?.y ?? workArea.y);
  const right = Math.min(workArea.x + workArea.width, confinement ? confinement.x + confinement.width : workArea.x + workArea.width);
  const bottom = Math.min(workArea.y + workArea.height, confinement ? confinement.y + confinement.height : workArea.y + workArea.height);
  const area = { x: left, y: top, width: right - left, height: bottom - top };
  if (![area.x, area.y, area.width, area.height, size.width, size.height, ballSize.width, ballSize.height].every(Number.isFinite)
    || area.width < Math.max(size.width, ballSize.width) || area.height < Math.max(size.height, ballSize.height)) {
    throw new Error("Not enough space to play fetch within the companion's current bounds.");
  }
  return area;
}

/** One game owns one ball, gesture clock, movement lease and body playback. */
export function createFetchSession(ports: FetchSessionPorts) {
  const halfWidth = ports.playback.ballSize.width / 2;
  const halfHeight = ports.playback.ballSize.height / 2;
  const pickup = ports.playback.pickupOffset;
  const minReachX = Math.max(ports.area.x + halfWidth, ports.area.x + pickup.x);
  const maxReachX = Math.min(ports.area.x + ports.area.width - halfWidth, ports.area.x + ports.area.width - ports.windowSize.width + pickup.x);
  const minReachY = Math.max(ports.area.y + halfHeight, ports.area.y + pickup.y);
  const maxReachY = Math.min(ports.area.y + ports.area.height - halfHeight, ports.area.y + ports.area.height - ports.windowSize.height + pickup.y);
  if (![minReachX, maxReachX, minReachY, maxReachY].every(Number.isFinite) || minReachX > maxReachX || minReachY > maxReachY) {
    throw new Error("Not enough reachable space to play fetch within the companion's current bounds.");
  }
  const now = ports.now ?? Date.now;
  const setTimer = ports.setTimer ?? setInterval;
  const clearTimer = ports.clearTimer ?? clearInterval;
  const wait = ports.wait ?? ((delayMs: number) => new Promise<void>((resolve) => { setTimeout(resolve, delayMs); }));
  const setIdleTimer = ports.setIdleTimer ?? ((callback: () => void, delay: number) => {
    const handle = setTimeout(callback, delay);
    handle.unref?.();
    return handle;
  });
  const clearIdleTimer = ports.clearIdleTimer ?? clearTimeout;
  const idleTimeoutMs = ports.idleTimeoutMs ?? defaultIdleTimeoutMs;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const velocity = createVelocityTracker();
  const initial = ports.position();
  let center: FetchPoint = { x: initial.x + ports.playback.releaseOffset.x, y: initial.y + ports.playback.releaseOffset.y };
  let phase: "ready" | "drag" | "flight" | "round" | "ended" = "ready";
  let timer: ReturnType<typeof setInterval> | undefined;
  let flight: ThrowState | undefined;
  let dragOffset: FetchPoint = { x: 0, y: 0 };
  let lastTick = 0;
  let dragStarted = 0;

  function disarmIdle(): void {
    if (idleTimer !== undefined) clearIdleTimer(idleTimer);
    idleTimer = undefined;
  }
  /** Only a game waiting in `ready` can time out; any throw re-arms it afterwards. */
  function armIdle(): void {
    disarmIdle();
    idleTimer = setIdleTimer(() => {
      idleTimer = undefined;
      if (phase === "ready") end("idle");
    }, idleTimeoutMs);
  }
  function clearClock(): void {
    if (timer !== undefined) clearTimer(timer);
    timer = undefined;
  }
  function end(reason: string): void {
    if (phase === "ended") return;
    phase = "ended";
    disarmIdle();
    clearClock();
    velocity.reset();
    ports.playback.dispose();
    ports.ball.dispose();
    ports.release();
    ports.onEnd(reason);
  }
  function live(): boolean { return phase !== "ended"; }
  async function startStage(stage: FetchStage, passes?: number) {
    let started: Awaited<ReturnType<FetchPlayback["start"]>>;
    try {
      started = await ports.playback.start(stage, passes);
    } catch (error) {
      ports.onStage(stage, "failed");
      throw error;
    }
    ports.onStage(stage, "started");
    const terminal = (outcome: "completed" | "cancelled" | "failed") => {
      ports.onStage(stage, outcome);
      if (outcome !== "completed") end(`fetch ${stage} ended unexpectedly: ${outcome}`);
    };
    void started.finished.then(terminal, () => terminal("failed"));
    if (!live()) {
      started.cancel();
      throw new Error("Fetch ended.");
    }
    return started;
  }
  async function finite(stage: "pickup" | "release"): Promise<void> {
    const started = await startStage(stage);
    if (await started.finished !== "completed" || !live()) throw new Error(`Fetch ${stage} did not complete.`);
  }
  /** Glides only while the feet are walking, and returns once the pet stands facing the user again. */
  async function walk(kind: "chase" | "carry", target: FetchPoint): Promise<void> {
    const from = ports.position();
    const distance = Math.hypot(target.x - from.x, target.y - from.y);
    if (distance < shortestWalkPx) {
      await ports.move(target, shuffleMs);
      return;
    }
    const stage = target.x < from.x ? `${kind}Left` as const : `${kind}Right` as const;
    const plan = planPetWalk(distance * runMsPerPixel, ports.playback.walkTiming(stage, ports.motionSpeed()));
    const started = await startStage(stage, plan.passes);
    await wait(plan.delayMs);
    if (!live()) return;
    await ports.move(target, plan.moveMs);
    await started.finished;
  }
  async function round(): Promise<void> {
    phase = "round";
    const target = clampWindow({ x: center.x - ports.playback.pickupOffset.x, y: center.y - ports.playback.pickupOffset.y }, ports.area, ports.windowSize);
    await walk("chase", target);
    if (!live()) return;
    const arrived = ports.position();
    if (Math.hypot(arrived.x + ports.playback.pickupOffset.x - center.x, arrived.y + ports.playback.pickupOffset.y - center.y) > 2) {
      throw new Error("The companion could not reach the ball within its current movement bounds.");
    }
    // The first pickup frame already contains the ball.
    ports.ball.hide();
    await finite("pickup");
    const home = clampWindow(ports.origin, ports.area, ports.windowSize);
    await walk("carry", home);
    if (!live()) return;
    const actualHome = ports.position();
    if (Math.hypot(actualHome.x - home.x, actualHome.y - home.y) > 2) {
      throw new Error("The companion could not return within its current movement bounds.");
    }
    await finite("release");
    const endPosition = ports.position();
    center = { x: endPosition.x + ports.playback.releaseOffset.x, y: endPosition.y + ports.playback.releaseOffset.y };
    phase = "ready";
    ports.ball.show(center);
    armIdle();
    ports.onRoundComplete();
  }
  function bounds() {
    const area = ports.area;
    const halfWidth = ports.playback.ballSize.width / 2;
    const halfHeight = ports.playback.ballSize.height / 2;
    const home = clampWindow(ports.origin, area, ports.windowSize);
    const ground = clamp(home.y + ports.playback.pickupOffset.y, minReachY, maxReachY);
    const minX = Math.max(area.x + halfWidth, area.x + ports.playback.pickupOffset.x);
    const maxX = Math.min(area.x + area.width - halfWidth, area.x + area.width - ports.windowSize.width + ports.playback.pickupOffset.x);
    return { minX, maxX: Math.max(minX, maxX), minY: area.y + halfHeight, maxY: ground };
  }
  function tick(): void {
    const time = now();
    if (phase === "drag") {
      if (time - dragStarted > 30_000) {
        cancelDrag();
        return;
      }
      const cursor = ports.cursor();
      velocity.addSample(time, cursor.x, cursor.y);
      const limits = bounds();
      center = { x: clamp(cursor.x + dragOffset.x, limits.minX, limits.maxX), y: clamp(cursor.y + dragOffset.y, limits.minY, limits.maxY) };
      ports.ball.move(center);
      return;
    }
    if (phase !== "flight" || !flight) return;
    const limits = bounds();
    const next = stepThrow(flight, Math.min(Math.max((time - lastTick) / 1000, 0), 0.05), limits, { gravity: gravityAcceleration });
    lastTick = time;
    if (!next) {
      center = { x: clamp(flight.x, limits.minX, limits.maxX), y: limits.maxY };
      ports.ball.move(center);
      clearClock();
      void round().catch((error: unknown) => end(`round: ${String(error)}`));
      return;
    }
    flight = next;
    center = { x: next.x, y: next.y };
    ports.ball.move(center);
  }
  function beginDrag(): void {
    if (phase !== "ready") return;
    disarmIdle();
    phase = "drag";
    dragStarted = now();
    const cursor = ports.cursor();
    dragOffset = { x: center.x - cursor.x, y: center.y - cursor.y };
    velocity.reset();
    velocity.addSample(now(), cursor.x, cursor.y);
    timer = setTimer(tick, 16);
  }
  function endDrag(): void {
    if (phase !== "drag") return;
    tick();
    const speed = velocity.release(now()) ?? { x: 0, y: 0 };
    velocity.reset();
    phase = "flight";
    flight = { ...center, vx: speed.x, vy: speed.y };
    lastTick = now();
  }
  function cancelDrag(): void {
    if (phase !== "drag") return;
    clearClock();
    velocity.reset();
    phase = "ready";
    armIdle();
  }
  ports.ball.show(center);
  armIdle();
  return { beginDrag, endDrag, cancelDrag, end };
}
