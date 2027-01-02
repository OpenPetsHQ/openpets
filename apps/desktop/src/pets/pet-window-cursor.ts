import { screen, type BrowserWindow } from "electron";
import { isPixelArt, type MotionPetMetadata } from "@open-pets/pet-format/motion";

import { getAppStateSnapshot } from "../state/state-store.js";
import { getPetWindowRecord } from "./pet-window-registry.js";

/**
 * Tells 3D pets where the cursor is, so they can look at it from anywhere on
 * the screen. Classic pets have their own gaze in `pet-window-gaze.ts`.
 *
 * A 3D pet also swings and flies by how his window moves, and a Pixel pet looks
 * towards the middle of the screen. Their page knows where its own window is,
 * except on the Wayland layer-shell backend: there the window is hidden and
 * another surface shows the pet, so main tells the page where that one is.
 */

interface CursorPoint {
  readonly x: number;
  readonly y: number;
}

const tickMs = 50;
/** Often enough to tell a throw from a put-down. */
const placeTickMs = 16;
/** The last point each window was told; null after it was told there is none. */
const watchers = new Map<BrowserWindow, { last: CursorPoint | null }>();
const placeTickers = new Map<BrowserWindow, NodeJS.Timeout>();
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

function stopReportingPlace(window: BrowserWindow): void {
  clearInterval(placeTickers.get(window));
  placeTickers.delete(window);
}

function reportPlace(window: BrowserWindow): void {
  let last = "";
  const timer = setInterval(() => {
    if (window.isDestroyed() || window.webContents.isDestroyed()) return;
    const [x, y] = window.getPosition();
    if (last === `${x},${y}`) return;
    last = `${x},${y}`;
    const { workArea } = screen.getDisplayMatching(window.getBounds());
    window.webContents.send("openpets:pet-place", { x, y, screenCenterX: workArea.x + workArea.width / 2 });
  }, placeTickMs);
  timer.unref();
  placeTickers.set(window, timer);
}

function unwatchCursor(window: BrowserWindow): void {
  if (!watchers.delete(window) || watchers.size > 0 || !ticker) return;
  clearInterval(ticker);
  ticker = null;
}

const closeWatched = new WeakSet<BrowserWindow>();

/** Call with every rendered pet. Only pets that use the cursor or their place are kept informed. */
export function keepPetWindowInformed(window: BrowserWindow, metadata: MotionPetMetadata | undefined): void {
  // A reloaded document forgot everything, so it is told again.
  stopReportingPlace(window);
  if (window.isDestroyed()) return;
  const is3d = Boolean(metadata?.model);
  const usesPlace = is3d || (metadata !== undefined && isPixelArt(metadata));
  if (usesPlace && !closeWatched.has(window)) {
    closeWatched.add(window);
    window.once("closed", () => {
      unwatchCursor(window);
      stopReportingPlace(window);
    });
  }
  if (usesPlace && getPetWindowRecord(window)?.layerShellBackend) reportPlace(window);
  if (!is3d) {
    unwatchCursor(window);
    return;
  }
  watchers.set(window, { last: null });
  if (ticker) return;
  ticker = setInterval(tick, tickMs);
  ticker.unref();
}
