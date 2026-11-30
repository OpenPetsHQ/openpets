import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

import type { BrowserWindow } from "electron";

import { clampToTerminalBounds, getEffectiveConfinementBounds } from "./confinement-manager.js";
import { clampToNearestDisplayIfOffscreen, clampToVisibleWorkArea, defaultPetWindowSize, isCrossDisplayRoamingEnabled, type Point, type WindowSize } from "./display.js";
// isPetWindowDragging is lazily loaded via _setIsPetWindowDraggingForTesting seam

// ---------------------------------------------------------------------------
// Testability seams — allow unit tests to inject mock implementations without
// requiring a running Electron process.
// Same pattern as setConfinementEnabled() in confinement-manager.ts.
// ---------------------------------------------------------------------------

interface ScreenImpl {
  getCursorScreenPoint(): { x: number; y: number };
  getDisplayNearestPoint(point: { x: number; y: number }): { workArea: { x: number; y: number; width: number; height: number } };
}
type WindowStatePredicate = (win: BrowserWindow) => boolean;

// createRequire restores a working `require` in this ESM module so the lazy
// electron / pet-window loads below succeed at runtime (the production bundle
// runs as ESM where the CommonJS `require` global is not defined).
const require = createRequire(import.meta.url);

// Lazily loaded — avoids a hard electron import at module-load time so that
// unit tests can call _setScreenForTesting() without requiring Electron.
let _screen: ScreenImpl | null = null;
// Lazily loaded — same rationale as _screen above.
let _isPetWindowDragging: WindowStatePredicate | null = null;
// Lazily loaded — pet-throw.ts imports electron at module load.
let _isPetWindowThrown: WindowStatePredicate | null = null;

function getIsPetWindowDragging(): WindowStatePredicate {
  if (_isPetWindowDragging) return _isPetWindowDragging;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { isPetWindowDragging } = require("./pet-window.js") as { isPetWindowDragging: WindowStatePredicate };
  _isPetWindowDragging = isPetWindowDragging;
  return isPetWindowDragging;
}

function isPetWindowThrownLazy(win: BrowserWindow): boolean {
  let isPetWindowThrown = _isPetWindowThrown;
  if (!isPetWindowThrown) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const loaded = require("./pet-throw.js") as { isPetWindowThrown: WindowStatePredicate };
    isPetWindowThrown = loaded.isPetWindowThrown;
    _isPetWindowThrown = isPetWindowThrown;
  }
  return isPetWindowThrown(win);
}

function getScreen(): ScreenImpl {
  if (!_screen) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { screen } = require("electron") as { screen: ScreenImpl };
    _screen = screen;
  }
  return _screen;
}

/** ONLY call from unit tests. Pass null to restore the real electron screen. */
export function _setScreenForTesting(impl: ScreenImpl | null): void {
  _screen = impl;
}

/** ONLY call from unit tests. Pass null to restore the real implementation. */
export function _setIsPetWindowDraggingForTesting(fn: WindowStatePredicate | null): void {
  _isPetWindowDragging = fn;
  // Tests have no electron; a pet is never thrown unless a test says otherwise.
  _isPetWindowThrown = fn ? () => false : null;
}

/** ONLY call from unit tests. Pass null to restore the real throw-state check. */
export function _setIsPetWindowThrownForTesting(fn: WindowStatePredicate | null): void {
  _isPetWindowThrown = fn;
}

/** ONLY call from unit tests. Returns whether the shared ticker is currently running. */
export function _sharedTickerActiveForTesting(): boolean {
  return sharedTicker !== null;
}

/** ONLY call from unit tests. Advance the shared engine by one frame. */
export function _tickMotionForTesting(): void {
  tickAll();
}

/** ONLY call from unit tests. Resets the motionStates map (for test isolation). */
export function _resetMotionStatesForTesting(): void {
  motionStates.clear();
  stopSharedTicker();
  fullscreenStatus = "clear";
}

/** ONLY call from unit tests. Returns the pet's current physics state, or null if the pet is
 *  unknown or has no physics active (gravity false / motionSetPhysics({gravity:false})). */
export function _getPhysicsForTesting(petHandleId: string): { gravity: boolean; bounce: number; vy: number } | null {
  return motionStates.get(petHandleId)?.state.physics ?? null;
}

/**
 * Liveness motion primitives (§13.6): animated absolute moves, continuous
 * cursor following with lag, and lightweight gravity/bounce physics. Operates
 * on any pet window through an accessor (windows can be recreated), using one
 * shared ticker and yielding while hidden, dragged, or thrown.
 */

export type WindowAccessor = () => BrowserWindow | null;
export type MotionOwner = { readonly pluginId: string; readonly generation: number };
export type PlayOwner = { readonly sessionId: string; readonly generation: number };
export type PlayCancelReason = "drag" | "unregistered" | "fullscreen";
type PlayReservation = { owner: PlayOwner; onCancel: (reason: PlayCancelReason) => void };
type MovementClaim = {
  token: string;
  owner: MotionOwner;
  window: BrowserWindow;
  timer: NodeJS.Timeout;
  moveRequest: number;
  canContinue?: WindowStatePredicate;
};
type MoveKind = "plugin" | "play" | "claim" | "roam" | "explicit";
type FullscreenStatus = "clear" | "fullscreen" | "unknown" | "unsupported";
let fullscreenStatus: FullscreenStatus = "unknown";

/**
 * Automatic movement runs when detection reports clear, or when this desktop
 * cannot detect fullscreen at all (the user's opt-in then decides). A transient
 * unknown observation and confirmed fullscreen both pause it.
 */
function automaticMovementAllowed(): boolean {
  return fullscreenStatus === "clear" || fullscreenStatus === "unsupported";
}

type MotionState = {
  confinementPetId: string;
  follow: { lag: number; owner: MotionOwner | null } | null;
  physics: { gravity: boolean; bounce: number; vy: number; owner: MotionOwner | null } | null;
  loop: NodeJS.Timeout | null;
  moveGeneration: number;
  activeMoveGeneration: number | null;
  moveOwner: MotionOwner | null;
  automaticMovementOwners: Set<string>;
  play: PlayReservation | null;
  claim: MovementClaim | null;
  roaming: boolean;
  roamDelay: number;
  moveKind: MoveKind | null;
  moveResolve: (() => void) | null;
  sizeWindow: BrowserWindow | null;
  windowSize: WindowSize | null;
  /** Active move-to interpolation target. Null when idle. */
  moveTarget: { x: number; y: number; startX: number; startY: number; elapsed: number; durationMs: number; easing: string } | null;
  /** Sub-pixel fractional accumulator to prevent rounding-induced stall. */
  fracX: number;
  fracY: number;
};

const motionStates = new Map<string, { accessor: WindowAccessor; state: MotionState }>();
const loopIntervalMs = 16;

// Shared ticker — one interval for all pets
let sharedTicker: NodeJS.Timeout | null = null;

function startSharedTicker(): void {
  if (sharedTicker) return;
  sharedTicker = setInterval(tickAll, loopIntervalMs);
  sharedTicker.unref?.();
}

function stopSharedTicker(): void {
  if (sharedTicker) { clearInterval(sharedTicker); sharedTicker = null; }
}

function tickAll(): void {
  for (const [petHandleId, { accessor, state }] of motionStates) {
    if (state.follow === null && state.physics === null && state.moveTarget === null && !state.roaming) continue;
    tickPet(petHandleId, accessor, state);
  }
  // Stop ticker when no pet needs continuous motion
  if ([...motionStates.values()].every(e => !wantsTick(e.state))) {
    stopSharedTicker();
  } else if ([...motionStates.values()].some(e => e.state.moveTarget !== null)) {
    sharedTicker?.ref?.();
  } else {
    sharedTicker?.unref?.();
  }
}

function stateFor(petHandleId: string, accessor: WindowAccessor): MotionState {
  let entry = motionStates.get(petHandleId);
  if (!entry) {
    entry = {
      accessor,
      state: {
        confinementPetId: petHandleId,
        follow: null,
        physics: null,
        loop: null,
        moveGeneration: 0,
        activeMoveGeneration: null,
        moveOwner: null,
        automaticMovementOwners: new Set(),
        play: null,
        claim: null,
        roaming: false,
        roamDelay: 0,
        moveKind: null,
        moveResolve: null,
        sizeWindow: null,
        windowSize: null,
        moveTarget: null,
        fracX: 0,
        fracY: 0,
      },
    };
    motionStates.set(petHandleId, entry);
  }
  // Configuration requests can change future roaming without retargeting
  // the window that an admitted claim currently owns.
  if (!entry.state.claim) entry.accessor = accessor;
  return entry.state;
}

function easeProgress(t: number, easing: string): number {
  if (easing === "linear") return t;
  if (easing === "ease-in") return t * t;
  if (easing === "ease-out") return 1 - (1 - t) * (1 - t);
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; // ease-in-out
}

/**
 * Register a pet window accessor with the motion engine.
 * Call when a new pet window is shown/created (before starting motion).
 */
export function registerPet(petHandleId: string, accessor: WindowAccessor, confinementPetId = petHandleId): void {
  const previous = motionStates.get(petHandleId);
  if (previous?.state.claim && previous.state.claim.window !== accessor()) {
    clearMovementClaim(previous.state);
  }
  const state = stateFor(petHandleId, accessor);
  state.confinementPetId = confinementPetId;
  syncLoop(petHandleId, accessor, state);
}

/** Record a deliberate carrier geometry change from its surface owner. */
export function motionSetWindowSize(window: BrowserWindow, size: WindowSize): void {
  if (!isValidWindowSize(size)) return;
  for (const { accessor, state } of motionStates.values()) {
    if (accessor() !== window) continue;
    state.sizeWindow = window;
    state.windowSize = { width: size.width, height: size.height };
  }
}

/**
 * Unregister a pet and stop its motion. Call before destroying the pet window.
 * Safe to call if petHandleId is not registered.
 */
export function unregisterPet(petHandleId: string): void {
  const entry = motionStates.get(petHandleId);
  if (entry) cancelPlay(entry.state, "unregistered");
  motionStop(petHandleId);
  motionStates.delete(petHandleId);
  // Eagerly stop ticker if no remaining pets need motion
  if ([...motionStates.values()].every(e => !wantsTick(e.state))) {
    stopSharedTicker();
  }
}

/** Cancel position movement owned by the motion engine when the user starts dragging this window. */
export function motionCancelMoveForDrag(window: BrowserWindow): boolean {
  let interruptedMove = false;
  for (const entry of motionStates.values()) {
    if (entry.accessor() !== window) continue;
    interruptedMove ||= entry.state.play !== null || entry.state.claim !== null;
    cancelPlay(entry.state, "drag");
    clearMovementClaim(entry.state);
    interruptedMove ||= entry.state.activeMoveGeneration === entry.state.moveGeneration
      || entry.state.moveTarget !== null
      || entry.state.automaticMovementOwners.size > 0;
    clearPetMove(entry.state);
  }
  return interruptedMove;
}

/** Cancel this pet's active move while leaving cursor following and physics intact. */
export function motionCancelMove(petHandleId: string, owner?: MotionOwner): void {
  const entry = motionStates.get(petHandleId);
  if (!entry) return;
  if (entry.state.moveKind === "play" || entry.state.moveKind === "claim") return;
  if (owner && (entry.state.moveOwner?.pluginId !== owner.pluginId || entry.state.moveOwner.generation !== owner.generation)) return;
  clearPetMove(entry.state);
}

export function motionHasPlay(petHandleId: string): boolean {
  return Boolean(motionStates.get(petHandleId)?.state.play);
}

export function motionCancelExplicitMove(petHandleId: string): void {
  const state = motionStates.get(petHandleId)?.state;
  if (state?.moveKind === "explicit") clearPetMove(state);
}

export function motionClearOwner(owner: MotionOwner): void {
  for (const [id, entry] of motionStates) {
    motionCancelMove(id, owner);
    const matches = (candidate: MotionOwner | null | undefined) => candidate?.pluginId === owner.pluginId && candidate.generation === owner.generation;
    if (matches(entry.state.claim?.owner)) clearMovementClaim(entry.state);
    if (matches(entry.state.follow?.owner)) entry.state.follow = null;
    if (matches(entry.state.physics?.owner)) entry.state.physics = null;
    syncLoop(id, entry.accessor, entry.state);
  }
}

function clearPetMove(state: MotionState): void {
  state.moveGeneration += 1;
  state.activeMoveGeneration = null;
  state.moveOwner = null;
  state.moveTarget = null;
  state.moveKind = null;
  const resolve = state.moveResolve;
  state.moveResolve = null;
  resolve?.();
  state.fracX = 0;
  state.fracY = 0;
}

function cancelPlay(state: MotionState, reason: PlayCancelReason): void {
  const play = state.play;
  if (!play) return;
  state.play = null;
  if (state.moveKind === "play") clearPetMove(state);
  play.onCancel(reason);
}

function samePlay(a: PlayOwner, b: PlayOwner): boolean {
  return a.sessionId === b.sessionId && a.generation === b.generation;
}

function clearMovementClaim(state: MotionState): void {
  if (!state.claim) return;
  clearTimeout(state.claim.timer);
  state.claim = null;
  if (state.moveKind === "claim") clearPetMove(state);
}

export function motionCancelClaimForWindow(window: BrowserWindow): void {
  for (const [id, { state, accessor }] of motionStates) {
    if (state.claim?.window !== window) continue;
    clearMovementClaim(state);
    syncLoop(id, accessor, state);
  }
}

export function motionAcquireClaim(petHandleId: string, window: BrowserWindow, owner: MotionOwner): string | null {
  const entry = motionStates.get(petHandleId);
  if (!entry || entry.accessor() !== window || window.isDestroyed() || !window.isVisible()
    || !automaticMovementAllowed() || entry.state.claim || entry.state.play
    || entry.state.moveKind === "explicit" || entry.state.moveKind === "plugin"
    || getIsPetWindowDragging()(window) || isPetWindowThrownLazy(window)) return null;

  const { state, accessor } = entry;
  clearPetMove(state);
  const token = randomUUID();
  const timer = setTimeout(() => motionReleaseClaim(owner, token), 15_000);
  timer.unref();
  state.claim = { token, owner: { ...owner }, window, timer, moveRequest: 0 };
  syncLoop(petHandleId, accessor, state);
  return token;
}

function matchesClaim(claim: MovementClaim, owner: MotionOwner, token: unknown): boolean {
  return claim.token === token && claim.owner.pluginId === owner.pluginId && claim.owner.generation === owner.generation;
}

export function motionReleaseClaim(owner: MotionOwner, token: unknown): void {
  for (const [id, { state, accessor }] of motionStates) {
    if (!state.claim || !matchesClaim(state.claim, owner, token)) continue;
    clearMovementClaim(state);
    syncLoop(id, accessor, state);
    return;
  }
}

function positionTowardCursor(window: BrowserWindow, size: WindowSize): Point | null {
  const [x, y] = window.getPosition();
  const cursor = getScreen().getCursorScreenPoint();
  if (![x, y, cursor.x, cursor.y].every(Number.isFinite)) return null;

  const centerX = x + size.width / 2;
  const centerY = y + size.height / 2;
  const { workArea } = getScreen().getDisplayNearestPoint({
    x: Math.round(centerX),
    y: Math.round(centerY),
  });
  if (cursor.x < workArea.x || cursor.x >= workArea.x + workArea.width
    || cursor.y < workArea.y || cursor.y >= workArea.y + workArea.height) return null;

  const distance = cursor.x - centerX;
  const step = Math.min(480, Math.abs(distance) - size.width / 2 - 16);
  if (step < 12) return null;
  const nextX = x + Math.sign(distance) * step;
  return {
    x: Math.max(workArea.x, Math.min(nextX, workArea.x + workArea.width - size.width)),
    y,
  };
}

export async function motionMoveClaim(
  owner: MotionOwner,
  token: unknown,
  target: Point | { towardCursor: WindowStatePredicate },
  options: { durationMs?: number; easing?: string },
  onAdmitted: (companionId: string) => void,
): Promise<boolean> {
  for (const [id, { state, accessor }] of motionStates) {
    const claim = state.claim;
    if (!claim || !matchesClaim(claim, owner, token)) continue;
    const { window } = claim;
    if (accessor() !== window || window.isDestroyed() || !window.isVisible() || !automaticMovementAllowed()
      || getIsPetWindowDragging()(window) || isPetWindowThrownLazy(window)) {
      motionReleaseClaim(owner, token);
      return false;
    }
    const size = getWindowSize(state, window);
    const cursorMotion = "towardCursor" in target ? target.towardCursor : undefined;
    const point = "towardCursor" in target
      ? (target.towardCursor(window) ? positionTowardCursor(window, size) : null)
      : target;
    if (!point) return false;

    const destination = clampPosition(state.confinementPetId, point, size);
    let canContinue: WindowStatePredicate | undefined;
    if (cursorMotion) {
      const [startX, startY] = window.getPosition();
      const step = destination.x - startX;
      const requestedStep = point.x - startX;
      if (destination.y !== startY || Math.abs(step) < 12 || Math.abs(step) > Math.abs(requestedStep)
        || Math.sign(step) !== Math.sign(requestedStep)) {
        return false;
      }
      canContinue = (activeWindow) => {
        if (!cursorMotion(activeWindow)) return false;
        const activeSize = getWindowSize(state, activeWindow);
        const [x, y] = activeWindow.getPosition();
        const origin = clampPosition(state.confinementPetId, { x, y }, activeSize);
        const end = clampPosition(state.confinementPetId, destination, activeSize);
        // A work-area or confinement change must not turn this greeting into a jump.
        return origin.x === x && origin.y === y && end.x === destination.x && end.y === destination.y;
      };
      if (!canContinue(window)) return false;
    }
    onAdmitted(id);
    claim.canContinue = canContinue;
    const request = ++claim.moveRequest;
    await startMove(id, accessor, destination, options, "claim");
    if (request === claim.moveRequest) claim.canContinue = undefined;
    if (state.claim !== claim || request !== claim.moveRequest || accessor() !== window
      || window.isDestroyed() || !window.isVisible()) return false;
    const [x, y] = window.getPosition();
    return Math.hypot(x - destination.x, y - destination.y) <= 2;
  }
  return false;
}

export function motionAcquirePlay(petHandleId: string, accessor: WindowAccessor, owner: PlayOwner, onCancel: (reason: PlayCancelReason) => void): boolean {
  const window = accessor();
  if (!window || window.isDestroyed() || !window.isVisible()
    || motionStates.get(petHandleId)?.state.play || fullscreenStatus === "fullscreen"
    || getIsPetWindowDragging()(window) || isPetWindowThrownLazy(window)) return false;
  const state = stateFor(petHandleId, accessor);
  clearMovementClaim(state);
  clearPetMove(state);
  state.play = { owner: { ...owner }, onCancel };
  syncLoop(petHandleId, accessor, state);
  return true;
}

export function motionReleasePlay(petHandleId: string, owner: PlayOwner): void {
  const entry = motionStates.get(petHandleId);
  if (!entry?.state.play || !samePlay(entry.state.play.owner, owner)) return;
  entry.state.play = null;
  if (entry.state.moveKind === "play") clearPetMove(entry.state);
  syncLoop(petHandleId, entry.accessor, entry.state);
}

export function motionMovePlay(petHandleId: string, owner: PlayOwner, target: Point, opts: { durationMs?: number; easing?: string } = {}): Promise<void> {
  const entry = motionStates.get(petHandleId);
  if (!entry?.state.play || !samePlay(entry.state.play.owner, owner)) return Promise.resolve();
  return startMove(petHandleId, entry.accessor, target, opts, "play");
}

export function motionSetFullscreenStatus(status: FullscreenStatus): void {
  fullscreenStatus = status;
  for (const [id, entry] of motionStates) {
    if (!automaticMovementAllowed()) clearMovementClaim(entry.state);
    if (!automaticMovementAllowed() && (entry.state.moveKind === "plugin" || entry.state.moveKind === "roam")) clearPetMove(entry.state);
    if (status === "fullscreen") cancelPlay(entry.state, "fullscreen");
    syncLoop(id, entry.accessor, entry.state);
  }
}

export function motionSetRoaming(petHandleId: string, accessor: WindowAccessor, enabled: boolean): void {
  const state = stateFor(petHandleId, accessor);
  state.roaming = enabled;
  if (!enabled && state.moveKind === "roam") clearPetMove(state);
  syncLoop(petHandleId, accessor, state);
}

/** Track persistent plugin-owned movement across the idle gaps between move requests. */
export function motionSetAutomaticMovement(petHandleId: string, accessor: WindowAccessor, ownerId: string, active: boolean): void {
  const state = stateFor(petHandleId, accessor);
  if (active) state.automaticMovementOwners.add(ownerId);
  else state.automaticMovementOwners.delete(ownerId);
  if (active && state.moveKind === "roam") clearPetMove(state);
  syncLoop(petHandleId, accessor, state);
}

/** Clear a plugin's automatic movement ownership during teardown, even if its stop handler failed. */
export function motionClearAutomaticMovementForOwner(ownerId: string): void {
  for (const [id, { state, accessor }] of motionStates) {
    state.automaticMovementOwners.delete(ownerId);
    syncLoop(id, accessor, state);
  }
}

export function motionMoveTo(petHandleId: string, accessor: WindowAccessor, target: Point, opts: { durationMs?: number; easing?: string; owner?: MotionOwner } = {}): Promise<void> {
  const existing = motionStates.get(petHandleId)?.state;
  if (existing?.play || (opts.owner && (existing?.claim || !automaticMovementAllowed()))) return Promise.resolve();
  if (!opts.owner && existing) clearMovementClaim(existing);
  return startMove(petHandleId, accessor, target, opts, opts.owner ? "plugin" : "explicit");
}

function startMove(petHandleId: string, accessor: WindowAccessor, target: Point, opts: { durationMs?: number; easing?: string; owner?: MotionOwner }, kind: MoveKind): Promise<void> {
  const state = stateFor(petHandleId, accessor);
  const window = accessor();
  if (!window || window.isDestroyed()) return Promise.resolve();
  clearPetMove(state);
  const generation = ++state.moveGeneration;
  state.activeMoveGeneration = generation;
  state.moveOwner = opts.owner ? { ...opts.owner } : null;
  state.moveKind = kind;
  const [startX, startY] = window.getPosition();
  const clamped = clampPosition(state.confinementPetId, target, getWindowSize(state, window));
  state.moveTarget = { x: clamped.x, y: clamped.y, startX, startY, elapsed: 0, durationMs: Math.min(Math.max(opts.durationMs ?? 700, 100), 10_000), easing: opts.easing ?? "ease-in-out" };
  const result = new Promise<void>((resolve) => { state.moveResolve = resolve; });
  syncLoop(petHandleId, accessor, state);
  return result;
}

export function motionSetFollowCursor(petHandleId: string, accessor: WindowAccessor, opts: { enabled: boolean; lag?: number }, owner?: MotionOwner): void {
  const state = stateFor(petHandleId, accessor);
  if (!opts.enabled && owner && (state.follow?.owner?.pluginId !== owner.pluginId || state.follow.owner.generation !== owner.generation)) return;
  state.follow = opts.enabled ? { lag: Math.min(Math.max(opts.lag ?? 0.85, 0), 1), owner: owner ? { ...owner } : null } : null;
  if (opts.enabled && state.moveKind === "roam") clearPetMove(state);
  syncLoop(petHandleId, accessor, state);
}

export function motionSetPhysics(petHandleId: string, accessor: WindowAccessor, opts: { gravity?: boolean; bounce?: number }, owner?: MotionOwner): void {
  const state = stateFor(petHandleId, accessor);
  if (!opts.gravity && owner && (state.physics?.owner?.pluginId !== owner.pluginId || state.physics.owner.generation !== owner.generation)) return;
  state.physics = opts.gravity ? { gravity: true, bounce: Math.min(Math.max(opts.bounce ?? 0.4, 0), 1), vy: 0, owner: owner ? { ...owner } : null } : null;
  syncLoop(petHandleId, accessor, state);
}

export function motionStop(petHandleId: string): void {
  const entry = motionStates.get(petHandleId);
  if (!entry) return;
  clearMovementClaim(entry.state);
  entry.state.follow = null;
  entry.state.physics = null;
  if (entry.state.moveKind !== "play") clearPetMove(entry.state);
  if (entry.state.loop) { clearInterval(entry.state.loop); entry.state.loop = null; }
}

export function motionStopAll(): void {
  for (const petHandleId of motionStates.keys()) motionStop(petHandleId);
}

function wantsTick(state: MotionState): boolean {
  if (state.moveTarget) return true;
  return automaticMovementAllowed() && !state.play && !state.claim
    && (state.follow !== null || state.physics !== null || state.roaming);
}

function syncLoop(_petHandleId: string, _accessor: WindowAccessor, state: MotionState): void {
  const wantsLoop = wantsTick(state);
  if (!wantsLoop) {
    // stop.loop field can be removed from MotionState eventually; keep null for now
    if (state.loop) { clearInterval(state.loop); state.loop = null; }
    if ([...motionStates.values()].every(entry => !wantsTick(entry.state))) stopSharedTicker();
    return;
  }
  // If per-pet loop was somehow set (shouldn't happen), clear it
  if (state.loop) { clearInterval(state.loop); state.loop = null; }
  startSharedTicker();
  if (state.moveTarget) sharedTicker?.ref?.();
}

function tickPet(petHandleId: string, accessor: WindowAccessor, state: MotionState): void {
  const window = accessor();
  if (!window || window.isDestroyed()) { unregisterPet(petHandleId); return; }
  if (state.claim && (state.claim.window !== window || !window.isVisible()
    || state.claim.canContinue?.(window) === false || getIsPetWindowDragging()(window) || isPetWindowThrownLazy(window))) {
    clearMovementClaim(state);
  }
  // Settle the move-to clock even while hidden/dragging so an awaited
  // motionMoveTo() always completes (its promise resolves on moveGeneration
  // bump / moveTarget clear). We intentionally do NOT write position or apply
  // gravity here (a thrown pet is owned by pet-throw.ts), preserving the single-writer model and the gravity clamp.
  if (!window.isVisible() || getIsPetWindowDragging()(window) || isPetWindowThrownLazy(window)) {
    if (state.moveTarget) {
      state.moveTarget.elapsed += loopIntervalMs;
      if (state.moveTarget.elapsed >= state.moveTarget.durationMs) {
        clearPetMove(state);
      }
    }
    return;
  }
  const [x, y] = window.getPosition();
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    // Native position is unavailable/NaN (mid-destroy race or monitor disconnect).
    // We cannot write a position this tick, but we still settle the move-to clock
    // so an awaited motionMoveTo() resolves instead of hanging until coordinates
    // become finite again — mirroring the hidden/dragging guard above.
    if (state.moveTarget) {
      state.moveTarget.elapsed += loopIntervalMs;
      if (state.moveTarget.elapsed >= state.moveTarget.durationMs) {
        clearPetMove(state);
      }
    }
    return;
  }
  let rawX = x + state.fracX;
  let rawY = y + state.fracY;
  const windowSize = getWindowSize(state, window);

  const automatic = automaticMovementAllowed() && !state.play && !state.claim;
  if (automatic && state.roaming && !state.follow && state.automaticMovementOwners.size === 0 && !state.moveTarget) {
    state.roamDelay -= loopIntervalMs;
    if (state.roamDelay <= 0) {
      state.roamDelay = 3000 + Math.random() * 5000;
      const direction = Math.random() < 0.5 ? -1 : 1;
      void startMove(petHandleId, accessor, { x: x + direction * 120, y }, { durationMs: 500, easing: "linear" }, "roam");
    }
  }

  if (automatic && state.follow) {
    const cursor = getScreen().getCursorScreenPoint();
    const targetX = cursor.x - Math.round(windowSize.width / 2);
    const targetY = cursor.y - Math.round(windowSize.height * 0.7);
    const smoothing = 1 - state.follow.lag;
    const factor = Math.max(0.02, smoothing * 0.35);
    rawX += (targetX - rawX) * factor;
    rawY += (targetY - rawY) * factor;
  }

  // moveTarget overrides X (and Y when no physics) — single writer for wander/patrol
  if (state.moveTarget) {
    state.moveTarget.elapsed += loopIntervalMs;
    const progress = Math.min(state.moveTarget.elapsed / state.moveTarget.durationMs, 1);
    const t = easeProgress(progress, state.moveTarget.easing);
    rawX = state.moveTarget.startX + (state.moveTarget.x - state.moveTarget.startX) * t;
    if (!automatic || !state.physics) {
      rawY = state.moveTarget.startY + (state.moveTarget.y - state.moveTarget.startY) * t;
    }
    if (progress >= 1) {
      clearPetMove(state);
    }
  }

  if (automatic && state.physics?.gravity) {
    // Use the geometric center of the pet window for display lookup. This keeps the
    // anchor well inside the work area even when the pet is resting on the floor, so
    // getDisplayNearestPoint returns a stable display. The previous bottom-center anchor
    // (y + petHeight) landed exactly on workArea.y + workArea.height — 1px outside the
    // half-open work area — which triggered an unstable Euclidean nearest-display
    // tie-break at monitor seams and caused rapid floor oscillation between
    // mismatched-height displays. Using the geometric center also aligns with
    // clampToVisibleWorkArea, which already uses the center for display selection.
    const centerX = x + Math.round(windowSize.width / 2);
    const centerY = y + Math.round(windowSize.height / 2);
    const display = getScreen().getDisplayNearestPoint({ x: centerX, y: centerY });
    const confinementBounds = getEffectiveConfinementBounds(state.confinementPetId);
    const floor = computeGravityFloor(confinementBounds, display.workArea.y, display.workArea.height, windowSize.height);
    state.physics.vy = Math.min(state.physics.vy + 2.2, 48);
    rawY = y + state.physics.vy;
    if (rawY >= floor) {
      rawY = floor;
      if (Math.abs(state.physics.vy) > 6 && state.physics.bounce > 0) state.physics.vy = -state.physics.vy * state.physics.bounce;
      else state.physics.vy = 0;
    }
  }

  // Fractional accumulator: carry sub-pixel remainder to next tick
  const nextXFull = rawX;
  const nextYFull = rawY;
  const nextX = Math.round(nextXFull);
  const nextY = Math.round(nextYFull);
  state.fracX = nextXFull - nextX;
  state.fracY = nextYFull - nextY;

  if (nextX !== x || nextY !== y) {
    const clamped = clampPosition(state.confinementPetId, { x: nextX, y: nextY }, windowSize);
    if (!Number.isFinite(clamped.x) || !Number.isFinite(clamped.y)) return;  // skip write when clamp produces NaN (e.g. from NaN workArea on monitor disconnect)
    // Use the intended logical size, not a native size read back after each
    // write: XWayland fractional scaling can otherwise grow the carrier.
    window.setBounds({ x: clamped.x, y: clamped.y, width: windowSize.width, height: windowSize.height }, false);
  }
}

/**
 * Clamp a position to the appropriate bounds:
 * - If the pet has active terminal confinement, clamp to terminal bounds.
 * - Otherwise clamp to visible work area (free-roam).
 */
function clampPosition(confinementPetId: string, pos: Point, windowSize: WindowSize = defaultPetWindowSize): Point {
  const terminalBounds = getEffectiveConfinementBounds(confinementPetId);
  if (terminalBounds) return clampToTerminalBounds(pos, windowSize, terminalBounds);
  if (isCrossDisplayRoamingEnabled()) return clampToNearestDisplayIfOffscreen(pos, windowSize);
  return clampToVisibleWorkArea(pos, windowSize);
}

function isValidWindowSize(size: WindowSize): boolean {
  return Number.isFinite(size.width) && size.width > 0 && Number.isFinite(size.height) && size.height > 0;
}

function getWindowSize(state: MotionState, window: BrowserWindow): WindowSize {
  if (state.sizeWindow === window && state.windowSize) return state.windowSize;
  const candidate = window as BrowserWindow & { getBounds?: () => { width: number; height: number } };
  const bounds = typeof candidate.getBounds === "function" ? candidate.getBounds() : defaultPetWindowSize;
  const size = isValidWindowSize(bounds) ? bounds : defaultPetWindowSize;
  state.sizeWindow = window;
  state.windowSize = { width: size.width, height: size.height };
  return state.windowSize;
}

/** Exported for unit testing only — do not call from production code. */
export function _clampPositionForTesting(petHandleId: string, pos: Point): Point {
  return clampPosition(motionStates.get(petHandleId)?.state.confinementPetId ?? petHandleId, pos);
}

/**
 * Compute the gravity floor y-coordinate for a pet.
 *
 * When the pet is confined to a terminal window (confinementBounds != null), the
 * floor is the bottom interior edge of that terminal (terminal.y + terminal.height
 * - petHeight).  When unconfined the floor falls back to the display work-area
 * bottom (workAreaY + workAreaHeight - petHeight).
 *
 * Exported for unit testing.
 */
export function computeGravityFloor(
  confinementBounds: { y: number; height: number } | null,
  workAreaY: number,
  workAreaHeight: number,
  petHeight: number,
): number {
  if (confinementBounds) {
    return confinementBounds.y + confinementBounds.height - petHeight;
  }
  return workAreaY + workAreaHeight - petHeight;
}
