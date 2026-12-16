/**
 * Keeps pets off fullscreen apps (presentations, video, games).
 *
 * While the fullscreen observer reports another app fullscreen, every pet
 * window turns fully transparent and click-through. The windows stay shown,
 * so visibility owners (hide/show, agent activity, plugin bubbles) keep their
 * own state and cannot bring a pet back over the fullscreen app. Pets return
 * when the observer reports the desktop clear again, or after it has been
 * unable to observe the foreground for a few seconds.
 *
 * Only macOS hides pets. Windows reports its desktop and maximized windows as
 * covering the display, and Electron cannot change window opacity on Linux.
 */
import type { BrowserWindow } from "electron";

import { info } from "../shared/logger.js";
import { subscribeFullscreenStatus, type FullscreenStatus } from "../platform/window-tracker.js";

type RegisteredPetWindow = {
  readonly window: BrowserWindow;
  /** Restores the pet's normal pointer handling once it is shown again. */
  readonly restorePointer: () => void;
};

const registeredWindows = new Map<BrowserWindow, RegisteredPetWindow>();
/** How long a hidden pet waits through failed observations before coming back. */
const unknownRevealDelayMs = 3_000;

let hidden = false;
let stopObserving: (() => void) | null = null;
let unknownRevealTimer: ReturnType<typeof setTimeout> | null = null;

export function isPetHiddenForFullscreen(): boolean {
  return hidden;
}

export function registerPetWindowForFullscreenHiding(window: BrowserWindow, restorePointer: () => void): void {
  const entry: RegisteredPetWindow = { window, restorePointer };
  registeredWindows.set(window, entry);
  window.once("closed", () => {
    registeredWindows.delete(window);
  });
  if (hidden) applyHidden(entry);
}

export function startPetFullscreenHiding(platform: NodeJS.Platform = process.platform): void {
  if (stopObserving) return;
  if (platform !== "darwin") return;
  stopObserving = subscribeFullscreenStatus(handleFullscreenStatus);
}

/**
 * Called on quit. Windows are left as they are: restoring them would flash
 * the pets over a fullscreen app just before they close.
 */
export function stopPetFullscreenHiding(): void {
  stopObserving?.();
  stopObserving = null;
  clearUnknownRevealTimer();
  hidden = false;
}

function handleFullscreenStatus(status: FullscreenStatus): void {
  if (status === "unknown") {
    // Keep the current state so a failed poll never flashes a pet over
    // fullscreen content, but do not let pets stay hidden indefinitely.
    if (hidden && !unknownRevealTimer) {
      unknownRevealTimer = setTimeout(() => {
        unknownRevealTimer = null;
        setHidden(false);
      }, unknownRevealDelayMs);
      unknownRevealTimer.unref?.();
    }
    return;
  }
  clearUnknownRevealTimer();
  setHidden(status === "fullscreen");
}

function clearUnknownRevealTimer(): void {
  if (!unknownRevealTimer) return;
  clearTimeout(unknownRevealTimer);
  unknownRevealTimer = null;
}

function setHidden(next: boolean): void {
  if (next === hidden) return;
  hidden = next;
  info("pet.window", next ? "pets hidden for fullscreen app" : "pets shown after fullscreen app", {
    windowCount: registeredWindows.size,
  });
  for (const entry of [...registeredWindows.values()]) {
    if (entry.window.isDestroyed()) {
      registeredWindows.delete(entry.window);
      continue;
    }
    if (next) applyHidden(entry);
    else applyShown(entry);
  }
}

function applyHidden(entry: RegisteredPetWindow): void {
  if (entry.window.isDestroyed()) return;
  entry.window.setOpacity(0);
  entry.window.setIgnoreMouseEvents(true);
}

function applyShown(entry: RegisteredPetWindow): void {
  if (entry.window.isDestroyed()) return;
  entry.window.setOpacity(1);
  entry.restorePointer();
}
