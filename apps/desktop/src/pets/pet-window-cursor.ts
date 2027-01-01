import { screen, type BrowserWindow } from "electron";

import { getAppStateSnapshot } from "../state/state-store.js";

/**
 * Tells 3D pets where the cursor is, so they can look at it from anywhere on
 * the screen. Classic pets have their own gaze in `pet-window-gaze.ts`.
 */

interface CursorPoint {
  readonly x: number;
  readonly y: number;
}

const tickMs = 50;
/** The last point each window was told; null after it was told there is none. */
const watchers = new Map<BrowserWindow, { last: CursorPoint | null }>();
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

function unwatch(window: BrowserWindow): void {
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
  const isNew = !watchers.has(window);
  // A reloaded document forgot the point, so it is told again.
  watchers.set(window, { last: null });
  if (isNew) window.once("closed", () => unwatch(window));
  if (ticker) return;
  ticker = setInterval(tick, tickMs);
  ticker.unref();
}
