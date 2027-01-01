import { screen, type BrowserWindow } from "electron";

import { getAppStateSnapshot } from "../state/state-store.js";
import { getPetWindowRecord } from "./pet-window-registry.js";

/**
 * Tells 3D pets where the cursor is, so they can look at it from anywhere on
 * the screen. Classic pets have their own gaze in `pet-window-gaze.ts`.
 *
 * A pet also swings and flies by how his window moves. His page knows where its
 * own window is, except on the Wayland layer-shell backend: there the window is
 * hidden and another surface shows him, so main tells him where that one is.
 */

interface CursorPoint {
  readonly x: number;
  readonly y: number;
}

const tickMs = 50;
/** Often enough to tell a throw from a put-down. */
const placeTickMs = 16;
/** The last point each window was told; null after it was told there is none. */
const watchers = new Map<BrowserWindow, { last: CursorPoint | null; readonly placeTicker: NodeJS.Timeout | null }>();
let ticker: NodeJS.Timeout | null = null;

function send(window: BrowserWindow, watcher: { last: CursorPoint | null }, point: CursorPoint | null): void {
  if (watcher.last?.x === point?.x && watcher.last?.y === point?.y) return;
  watcher.last = point;
  window.webContents.send("openpets:pet-cursor", point);
}

function tick(): void {
  const isEnabled = getAppStateSnapshot().preferences.idleCursorGazeEnabled;
  const cursor = screen.getCursorScreenPoint();
  for (const [window, watcher] of watchers) {
    if (window.isDestroyed() || window.webContents.isDestroyed() || !window.isVisible()) continue;
    if (!isEnabled) {
      send(window, watcher, null);
      continue;
    }
    const bounds = window.getContentBounds();
    send(window, watcher, { x: cursor.x - bounds.x, y: cursor.y - bounds.y });
  }
}

function reportPlace(window: BrowserWindow): NodeJS.Timeout {
  let last = "";
  const timer = setInterval(() => {
    if (window.isDestroyed() || window.webContents.isDestroyed()) return;
    const [x, y] = window.getPosition();
    if (last === `${x},${y}`) return;
    last = `${x},${y}`;
    window.webContents.send("openpets:pet-place", { x, y });
  }, placeTickMs);
  timer.unref();
  return timer;
}

function unwatch(window: BrowserWindow): void {
  const placeTicker = watchers.get(window)?.placeTicker;
  if (placeTicker) clearInterval(placeTicker);
  if (!watchers.delete(window) || watchers.size > 0 || !ticker) return;
  clearInterval(ticker);
  ticker = null;
}

/** Call with every rendered pet; only windows showing a 3D pet are kept informed. */
export function setPetCursorWatching(window: BrowserWindow, isWatching: boolean): void {
  if (!isWatching) {
    unwatch(window);
    return;
  }
  if (window.isDestroyed()) return;
  const known = watchers.get(window);
  const isNew = !known;
  // A reloaded document forgot everything, so it is told again.
  if (known?.placeTicker) clearInterval(known.placeTicker);
  const placeTicker = getPetWindowRecord(window)?.layerShellBackend ? reportPlace(window) : null;
  watchers.set(window, { last: null, placeTicker });
  if (isNew) window.once("closed", () => unwatch(window));
  if (ticker) return;
  ticker = setInterval(tick, tickMs);
  ticker.unref();
}
