import type { BrowserWindow } from "electron";
import { getAppStateSnapshot } from "../state/state-store.js";
import { getCompanionCarrier, listCompanionCarriers } from "../pets/companion-carriers.js";
import { defaultPetWindowSize, getDefaultPetInitialPosition, type Point } from "../platform/display.js";
import { motionCancelMove, motionClearOwner, motionClearAutomaticMovementForOwner, motionMoveTo, motionSetAutomaticMovement, motionSetFollowCursor, motionSetPhysics, type MotionOwner, type WindowAccessor } from "../pets/pet-motion-engine.js";
import { isPetWindowDragging, setPetWindowScale } from "../pets/pet-window.js";
import type { PluginPetState } from "./plugin-sdk-bridge.js";

type Carrier = NonNullable<ReturnType<typeof getCompanionCarrier>>;
type TickLoop = { window: BrowserWindow; timer: NodeJS.Timeout; subscribers: Set<(dtMs: number) => void>; onClosed: () => void; lastAt: number };
const tickLoops = new Map<string, TickLoop>();

function requireCarrier(id: string): Carrier {
  const carrier = getCompanionCarrier(id);
  if (!carrier) throw new Error(`Companion is not available: ${id}`);
  return carrier;
}
function windowAccessor(id: string): WindowAccessor {
  const carrier = requireCarrier(id);
  return () => getCompanionCarrier(id) === carrier ? carrier.getDefaultPetWindowForPlugins() : null;
}
function requireWindow(id: string): BrowserWindow {
  const window = windowAccessor(id)();
  if (!window || window.isDestroyed()) throw new Error(`Companion is not available: ${id}`);
  return window;
}
function refreshAfterMove(id: string): void {
  if (process.platform === "linux") getCompanionCarrier(id)?.refreshDefaultPetContent();
}

export function clearPluginPetsForPlugin(pluginId: string): void {
  for (const [, carrier] of listCompanionCarriers()) carrier.defaultPetBubbleArbiter.clearPlugin(pluginId);
}
function ownerKey(owner: MotionOwner): string { return JSON.stringify([owner.pluginId, owner.generation]); }
export function clearPluginMovementOwner(owner: MotionOwner): void {
  motionClearOwner(owner);
  motionClearAutomaticMovementForOwner(ownerKey(owner));
}
export function showPluginPet(id: string): void { requireCarrier(id).showDefaultPet(); }
export function hidePluginPet(id: string): void { requireCarrier(id).hideDefaultPet(); }
export function setPluginPetScale(id: string, scale: number): void { setPetWindowScale(requireWindow(id), scale); }
export async function movePluginPetBy(id: string, opts: { x: number; y: number; durationMs?: number }, owner: MotionOwner): Promise<void> {
  const [x, y] = requireWindow(id).getPosition();
  const distance = Math.min(Math.hypot(opts.x, opts.y), 160);
  const scale = distance > 0 ? distance / Math.hypot(opts.x, opts.y) : 0;
  await motionMoveTo(id, windowAccessor(id), { x: x + opts.x * scale, y: y + opts.y * scale }, { durationMs: opts.durationMs ?? 700, owner });
  refreshAfterMove(id);
}
export async function wanderPluginPet(id: string, opts: { distance?: number; durationMs?: number }, owner: MotionOwner): Promise<void> {
  const distance = Math.min(Math.max(opts.distance ?? 80, 0), 160);
  const angle = Math.random() * Math.PI * 2;
  await movePluginPetBy(id, { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance, durationMs: opts.durationMs }, owner);
}
export async function movePluginPetToHome(id: string, owner: MotionOwner): Promise<void> {
  requireWindow(id);
  await motionMoveTo(id, windowAccessor(id), getDefaultPetInitialPosition(defaultPetWindowSize), { durationMs: 1_200, owner });
  refreshAfterMove(id);
}
export async function movePluginPetTo(id: string, point: Point, opts: { durationMs?: number; easing?: string }, owner: MotionOwner): Promise<void> {
  requireWindow(id);
  await motionMoveTo(id, windowAccessor(id), point, { ...opts, owner });
  refreshAfterMove(id);
}
export function setPluginPetFollowCursor(id: string, opts: { enabled: boolean; lag?: number }, owner: MotionOwner): void {
  if (opts.enabled) requireWindow(id);
  motionSetFollowCursor(id, windowAccessor(id), opts, owner);
}
export function setPluginPetAutomaticMovement(id: string, owner: MotionOwner, active: boolean): void {
  if (active) requireWindow(id);
  motionSetAutomaticMovement(id, windowAccessor(id), ownerKey(owner), active);
}
export function cancelPluginPetMove(id: string, owner: MotionOwner): void { requireCarrier(id); motionCancelMove(id, owner); }
export function setPluginPetPhysics(id: string, opts: { gravity?: boolean; bounce?: number }, owner: MotionOwner): void {
  if (opts.gravity) requireWindow(id);
  motionSetPhysics(id, windowAccessor(id), opts, owner);
}
export function getPluginPetState(id: string): PluginPetState {
  const window = requireCarrier(id).getDefaultPetWindowForPlugins();
  const record = getAppStateSnapshot().companions.companions.find((item) => item.id === id);
  if (!record) throw new Error(`Companion is not available: ${id}`);
  const position = window && !window.isDestroyed() ? window.getPosition() : [record.position?.x ?? getDefaultPetInitialPosition(defaultPetWindowSize).x, record.position?.y ?? getDefaultPetInitialPosition(defaultPetWindowSize).y];
  const size = window && !window.isDestroyed() ? window.getSize() : [defaultPetWindowSize.width, defaultPetWindowSize.height];
  const [x, y] = position;
  const [width, height] = size;
  return { position: { x, y }, bounds: { x, y, width, height }, visible: record.visible, dragging: window && !window.isDestroyed() ? isPetWindowDragging(window) : false };
}

/** Each loop belongs to its subscriptions and is retired when its window closes. */
export function onPluginPetTick(id: string, handler: (dtMs: number) => void): () => void {
  let loop = tickLoops.get(id);
  if (!loop) {
    const window = requireWindow(id);
    const carrier = requireCarrier(id);
    const subscribers = new Set<(dtMs: number) => void>();
    const onClosed = () => stopTicker(id, loop);
    const entry: TickLoop = { window, subscribers, onClosed, lastAt: Date.now(), timer: setInterval(() => {
      const now = Date.now();
      const record = getAppStateSnapshot().companions.companions.find((item) => item.id === id);
      if (window.isDestroyed() || getCompanionCarrier(id) !== carrier || !record?.visible || carrier.getDefaultPetPaused() || isPetWindowDragging(window)) { entry.lastAt = now; return; }
      const dt = now - entry.lastAt;
      entry.lastAt = now;
      for (const subscriber of entry.subscribers) { try { subscriber(dt); } catch { continue; } }
    }, 100) };
    entry.timer.unref?.();
    loop = entry;
    tickLoops.set(id, entry);
    window.once("closed", onClosed);
  }
  const admitted = loop;
  admitted.subscribers.add(handler);
  return () => {
    admitted.subscribers.delete(handler);
    if (admitted.subscribers.size === 0) stopTicker(id, admitted);
  };
}
function stopTicker(id: string, loop: TickLoop | undefined): void {
  if (!loop || tickLoops.get(id) !== loop) return;
  tickLoops.delete(id);
  clearInterval(loop.timer);
  loop.window.removeListener("closed", loop.onClosed);
  loop.subscribers.clear();
}
