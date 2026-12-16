/**
 * Window Tracker — cross-platform on-screen window enumeration and occlusion
 * detection for pet window confinement.
 *
 * Supported platforms:
 *   - macOS  : get-windows wraps CGWindowListCopyWindowInfo; Screen Recording
 *              permission required. PPID chain via `ps`.
 *   - Windows: get-windows wraps EnumWindows; no special permission needed.
 *              Minimized-window filter applied in software (IsIconic not exposed
 *              by get-windows). PPID chain via one PowerShell call.
 *   - Linux  : best-effort; get-windows enumerates X11 windows; PPID via
 *              /proc/<pid>/status.
 *   - Other  : safe defaults — listWindows → [], findTerminalWindowForPid → null,
 *              isTerminalOnScreen → true (assume visible).
 *
 * Screen Recording permission is macOS-specific; on other platforms window
 * enumeration works without it.
 */

import { debug, info, warn } from "../shared/logger.js";
import { isWindowOccluded as _isWindowOccluded } from "./window-occlusion.js";
import { findTerminalPidInChain as _findTerminalPidInChain } from "./window-chain.js";
import {
  getParentPid,
  isWin32MinimizedBounds,
} from "./window-tracker-ppid.js";
import { createLatchedTick } from "./window-tracker-latch.js";

// Re-export for consumers that already import these through window-tracker.
export {
  getParentPid,
  isWin32MinimizedBounds,
} from "./window-tracker-ppid.js";

export { createLatchedTick } from "./window-tracker-latch.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface WindowBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface TrackedWindow {
  readonly id: number;
  readonly ownerPid: number;
  readonly ownerName: string;
  readonly bounds: WindowBounds;
}

export interface TerminalWindowInfo {
  /** The on-screen window hosting the terminal. null if minimized/off-screen. */
  readonly window: TrackedWindow | null;
  /** PID of the terminal emulator process. */
  readonly terminalPid: number;
  /** Human-readable app name (e.g. "Ghostty", "Terminal"). */
  readonly appName: string;
  /** True when the window is missing from screen (minimized, hidden, etc.). */
  readonly isMinimized: boolean;
  /** True when other windows fully cover the terminal. */
  readonly isOccluded: boolean;
}

// ---------------------------------------------------------------------------
// get-windows dynamic import
// Electron's ESM + CJS bridging requires a dynamic import for ESM-only packages.
// ---------------------------------------------------------------------------

let getWindowsModule: { openWindows: () => Promise<unknown[]> } | null = null;

async function openWindows(): Promise<TrackedWindow[]> {
  if (!getWindowsModule) {
    // Dynamic import — avoids bundler issues with ESM-only package.
    const mod = await import("get-windows");
    getWindowsModule = mod as { openWindows: () => Promise<unknown[]> };
  }
  const raw = await getWindowsModule.openWindows();
  return raw.flatMap((w): TrackedWindow[] => {
    if (!isGetWindowsEntry(w)) return [];
    // On Windows, get-windows does not filter IsIconic (minimized) windows.
    // Minimized windows are parked off-screen at ~(-32000, -32000).
    // Filter them out here so the confinement logic sees the same invariant
    // as on macOS (where get-windows already excludes minimized windows).
    if (process.platform === "win32" && isWin32MinimizedBounds(w.bounds.x, w.bounds.y)) {
      return [];
    }
    return [{
      id: w.id,
      ownerPid: w.owner.processId,
      ownerName: w.owner.name,
      bounds: {
        x: w.bounds.x,
        y: w.bounds.y,
        width: w.bounds.width,
        height: w.bounds.height,
      },
    }];
  });
}

function isGetWindowsEntry(w: unknown): w is {
  id: number;
  owner: { processId: number; name: string };
  bounds: { x: number; y: number; width: number; height: number };
} {
  if (typeof w !== "object" || w === null) return false;
  const obj = w as Record<string, unknown>;
  if (typeof obj["id"] !== "number") return false;
  if (typeof obj["owner"] !== "object" || obj["owner"] === null) return false;
  const owner = obj["owner"] as Record<string, unknown>;
  if (typeof owner["processId"] !== "number") return false;
  if (typeof owner["name"] !== "string") return false;
  if (typeof obj["bounds"] !== "object" || obj["bounds"] === null) return false;
  const bounds = obj["bounds"] as Record<string, unknown>;
  return (
    typeof bounds["x"] === "number" &&
    typeof bounds["y"] === "number" &&
    typeof bounds["width"] === "number" &&
    typeof bounds["height"] === "number"
  );
}

// ---------------------------------------------------------------------------
// PPID walking — implementation in window-tracker-ppid.ts (pure, no Electron)
// ---------------------------------------------------------------------------

/**
 * Walk up the PPID chain from `clientPid` until we find a PID that owns a
 * window in `windows`. Returns { pid, appName } or null.
 * Implementation lives in window-chain.ts (pure, unit-testable).
 *
 * @param getParentFn  Injectable parent-PID lookup — defaults to the real
 *                     platform-dispatched `getParentPid` so production callers
 *                     are unaffected.
 */
export async function findTerminalPidInChain(
  clientPid: number,
  windows: TrackedWindow[],
  maxDepth = 10,
  getParentFn: (pid: number) => Promise<number | null> = getParentPid,
): Promise<{ pid: number; appName: string } | null> {
  return _findTerminalPidInChain(clientPid, windows, maxDepth, getParentFn);
}

// ---------------------------------------------------------------------------
// Occlusion detection (implementation lives in window-occlusion.ts)
// ---------------------------------------------------------------------------

/**
 * Returns true if `target` is substantially covered by a SINGLE foreground
 * window that appears in front of it (lower z-order index = front).
 *
 * Rules:
 * - Only considers windows in front of `target` in z-order.
 * - Excludes windows owned by `ownProcessId` (e.g. OpenPets' own always-on-top
 *   pet window) so the pet overlay never falsely occludes its own terminal.
 * - A single occluder must cover ≥ 90% of the target area to trigger.
 */
export function isWindowOccluded(
  target: TrackedWindow,
  allWindows: TrackedWindow[],
  ownProcessId: number,
): boolean {
  return _isWindowOccluded(target, allWindows, ownProcessId);
}

// ---------------------------------------------------------------------------
// Platform support check
// ---------------------------------------------------------------------------

function isPlatformSupported(): boolean {
  return (
    process.platform === "darwin" ||
    process.platform === "win32" ||
    process.platform === "linux"
  );
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * List all on-screen (non-minimized) windows.
 * Returns an empty array if `get-windows` is unavailable, fails, or the
 * platform is not supported.
 *
 * On macOS, get-windows throws (exit 1) when Screen Recording permission is
 * denied. On Windows and Linux no special permission is required.
 */
export async function listWindows(): Promise<TrackedWindow[]> {
  if (!isPlatformSupported()) return [];
  try {
    const windows = await openWindows();
    return windows;
  } catch (error) {
    // get-windows can THROW (exit 1) when Screen Recording permission is denied
    // (macOS). Treat as empty enumeration — the confinement poller will check
    // permission status and surface a notification via its DI deps.
    info("window-tracker", "listWindows failed — likely Screen Recording permission denied", {
      error: String(error),
      windowCount: 0,
    });
    return [];
  }
}

/**
 * Given the PID of an MCP client process (e.g. opencode), walk up the PPID
 * chain to find the terminal emulator window hosting that client.
 *
 * @returns TerminalWindowInfo describing confinement state, or null if the
 *          terminal cannot be identified.
 */
export async function findTerminalWindowForPid(clientPid: number): Promise<TerminalWindowInfo | null> {
  if (!isPlatformSupported() || clientPid <= 0) return null;

  try {
    const windows = await listWindows();
    const found = await findTerminalPidInChain(clientPid, windows);
    if (!found) {
      // Case (A): zero windows → likely a Screen Recording permission gap (macOS).
      // Case (B): windows present but no terminal ancestor in PPID chain.
      info("window-tracker", "no terminal found in ppid chain", {
        clientPid,
        windowCount: windows.length,
      });
      return null;
    }

    const { pid: terminalPid, appName } = found;
    // All windows for this terminal PID (there may be several tabs/panes).
    const termWindows = windows.filter((w) => w.ownerPid === terminalPid);

    if (termWindows.length === 0) {
      // PID exists (we found it in PPID chain) but it has no on-screen window →
      // treat as minimized. On Windows this path is reached for truly hidden
      // windows (not just minimized — those are filtered in openWindows()).
      return { window: null, terminalPid, appName, isMinimized: true, isOccluded: false };
    }

    // Use the largest terminal window as the confinement target.
    const target = termWindows.reduce((best, w) =>
      w.bounds.width * w.bounds.height > best.bounds.width * best.bounds.height ? w : best,
    );

    const occluded = isWindowOccluded(target, windows, process.pid);
    return { window: target, terminalPid, appName, isMinimized: false, isOccluded: occluded };
  } catch (error) {
    warn("window-tracker", "findTerminalWindowForPid failed", { clientPid, error: String(error) });
    return null;
  }
}

/**
 * Check whether the window with the given ownerPid is currently on-screen
 * (not minimized). Useful for quick re-checks without a full PPID walk.
 * Returns true (assume visible) on unsupported platforms.
 */
export async function isTerminalOnScreen(terminalPid: number): Promise<boolean> {
  if (!isPlatformSupported() || terminalPid <= 0) return true;
  const windows = await listWindows();
  return windows.some((w) => w.ownerPid === terminalPid);
}

// ---------------------------------------------------------------------------
// Polling manager (singleton)
// ---------------------------------------------------------------------------

type PollerCallback = (info: TerminalWindowInfo) => void;
type PollerNullCallback = () => void;

/**
 * `unknown` is a transient failed/stale observation. `unsupported` means this
 * desktop cannot observe foreground windows at all (e.g. Wayland).
 */
export type FullscreenStatus = "clear" | "fullscreen" | "unknown" | "unsupported";

const fullscreenSubscriptions = new Set<(status: FullscreenStatus) => void>();
let fullscreenStatus: FullscreenStatus = "unknown";
let fullscreenGeneration = 0;
let fullscreenObserverForTesting: (() => Promise<FullscreenStatus>) | null = null;
type FullscreenObservation = {
  readonly logicalCompletion: Promise<void>;
  readonly resolveLogical: () => void;
  timer: NodeJS.Timeout | null;
  expired: boolean;
};
let fullscreenObservation: FullscreenObservation | null = null;

/** Test seam for the native foreground boundary. */
export function _setFullscreenObserverForTesting(observer: (() => Promise<FullscreenStatus>) | null): void {
  fullscreenObserverForTesting = observer;
}

export function _pollFullscreenForTesting(): Promise<void> {
  return pollFullscreen();
}

export function _windowPollerActiveForTesting(): boolean {
  return pollerTimer !== null;
}

export function getFullscreenStatus(): FullscreenStatus {
  return fullscreenStatus;
}

export function subscribeFullscreenStatus(callback: (status: FullscreenStatus) => void): () => void {
  fullscreenSubscriptions.add(callback);
  callback(fullscreenStatus);
  startPollerIfNeeded();
  return () => {
    fullscreenSubscriptions.delete(callback);
    if (fullscreenSubscriptions.size === 0) {
      fullscreenGeneration += 1;
      fullscreenStatus = "unknown";
      if (fullscreenObservation && !fullscreenObservation.expired) {
        fullscreenObservation.expired = true;
        if (fullscreenObservation.timer) clearTimeout(fullscreenObservation.timer);
        fullscreenObservation.timer = null;
        fullscreenObservation.resolveLogical();
      }
    }
    if (fullscreenSubscriptions.size === 0 && pollerSubscriptions.size === 0) stopPoller();
  };
}

function setFullscreenStatus(status: FullscreenStatus): void {
  if (status === fullscreenStatus) return;
  fullscreenStatus = status;
  info("window-tracker", "fullscreen status changed", { status });
  for (const callback of fullscreenSubscriptions) callback(status);
}

type ObservedWindow = { readonly ownerPid: number; readonly bounds: WindowBounds };

/**
 * Evidence for a macOS fullscreen Space whose app sits below the menu bar.
 * On notched MacBooks (or with "show menu bar in full screen") a fullscreen
 * window starts below the menu bar, so its bounds equal a maximized window's.
 * An ordinary Space draws Finder's desktop on every display; a fullscreen
 * Space draws none on its own display.
 */
export interface FullscreenInsetEvidence {
  readonly maxTopInset: number;
  /** On-screen desktop (Finder desktop-icon level) windows. */
  readonly desktopWindows: readonly WindowBounds[];
}

/** Tallest macOS menu bar (notch included) a fullscreen window can sit below. */
const macFullscreenMaxTopInset = 48;
const fullscreenEdgeTolerance = 4;
const macInsetRefreshMs = 3_000;

function hasUsableBounds(bounds: WindowBounds): boolean {
  const finite = [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite);
  return finite && bounds.width > 0 && bounds.height > 0;
}

function coversDisplay(bounds: WindowBounds, display: WindowBounds, maxTopInset: number): boolean {
  const tolerance = fullscreenEdgeTolerance;
  const spansWidth = bounds.x <= display.x + tolerance
    && bounds.x + bounds.width >= display.x + display.width - tolerance;
  const reachesTop = bounds.y <= display.y + maxTopInset + tolerance;
  const reachesBottom = bounds.y + bounds.height >= display.y + display.height - tolerance;
  return spansWidth && reachesTop && reachesBottom;
}

function displayShowsDesktop(display: WindowBounds, desktopWindows: readonly WindowBounds[]): boolean {
  return desktopWindows.some((desktop) => hasUsableBounds(desktop) && coversDisplay(desktop, display, 0));
}

/**
 * Classify an independently observed foreground window; missing evidence is
 * never clear. OpenPets itself in front (pet click, Control Center) is clear:
 * no other app is fullscreen while the user is interacting with us.
 */
export function classifyFullscreenObservation(
  window: ObservedWindow | null,
  displays: readonly WindowBounds[],
  ownProcessId: number,
  insetEvidence: FullscreenInsetEvidence | null = null,
): FullscreenStatus {
  if (!window || !Number.isFinite(window.ownerPid) || window.ownerPid <= 0 || displays.length === 0) return "unknown";
  if (window.ownerPid === ownProcessId) return "clear";
  if (!hasUsableBounds(window.bounds)) return "unknown";
  if (!displays.every(hasUsableBounds)) return "unknown";

  const coversWholeDisplay = displays.some((display) => coversDisplay(window.bounds, display, 0));
  if (coversWholeDisplay) return "fullscreen";
  if (!insetEvidence) return "clear";

  const insetFullscreen = displays.some((display) => {
    if (!coversDisplay(window.bounds, display, insetEvidence.maxTopInset)) return false;
    return !displayShowsDesktop(display, insetEvidence.desktopWindows);
  });
  return insetFullscreen ? "fullscreen" : "clear";
}

/** Whether a window could be a fullscreen app below the macOS menu bar. */
function mayBeInsetFullscreen(window: ObservedWindow, displays: readonly WindowBounds[]): boolean {
  return displays.some((display) => coversDisplay(window.bounds, display, macFullscreenMaxTopInset));
}

export function createMacFullscreenClassifier(
  ownProcessId: number,
  readDesktopWindows: () => Promise<readonly WindowBounds[]>,
  now: () => number = () => performance.now(),
): (window: (ObservedWindow & { readonly id: number }) | null, displays: readonly WindowBounds[]) => Promise<FullscreenStatus> {
  let lastDecision: { readonly key: string; readonly status: FullscreenStatus; readonly checkedAt: number } | null = null;

  return async (window, displays) => {
    const status = classifyFullscreenObservation(window, displays, ownProcessId);
    if (!window || status !== "clear" || window.ownerPid === ownProcessId || !mayBeInsetFullscreen(window, displays)) {
      lastDecision = null;
      return status;
    }

    const { bounds } = window;
    const frame = (value: WindowBounds) => [value.x, value.y, value.width, value.height];
    const key = JSON.stringify([window.ownerPid, window.id, frame(bounds), displays.map(frame)]);
    // macOS can switch Spaces with the same window ID and bounds.
    if (lastDecision?.key === key && now() - lastDecision.checkedAt < macInsetRefreshMs) {
      return lastDecision.status;
    }

    lastDecision = null;
    const desktopWindows = await readDesktopWindows();
    const insetStatus = classifyFullscreenObservation(window, displays, ownProcessId, {
      maxTopInset: macFullscreenMaxTopInset,
      desktopWindows,
    });
    lastDecision = { key, status: insetStatus, checkedAt: now() };
    return insetStatus;
  };
}

const classifyMacFullscreen = createMacFullscreenClassifier(process.pid, async () => {
  const { listMacDesktopWindows } = await import("./macos-desktop-windows.js");
  return listMacDesktopWindows();
});

async function observeFullscreen(): Promise<FullscreenStatus> {
  try {
    if (!isPlatformSupported()) return "unsupported";
    const { app, screen } = await import("electron");
    if (process.platform === "linux") {
      const { computeEffectiveWaylandBackend, isLayerShellBackendRequested } = await import("./wayland-backend.js");
      if (isLayerShellBackendRequested(process.platform, process.env) || computeEffectiveWaylandBackend(
        process.platform, app.commandLine.getSwitchValue("ozone-platform"),
        process.env.XDG_SESSION_TYPE, process.env.WAYLAND_DISPLAY,
      )) return "unsupported";
    }
    const { activeWindow } = await import("get-windows");
    const window = await activeWindow({ accessibilityPermission: false, screenRecordingPermission: false });
    if (!window || !isGetWindowsEntry(window)) return "unknown";
    const bounds = process.platform === "win32" ? screen.screenToDipRect(null, window.bounds) : window.bounds;
    const observed = { id: window.id, ownerPid: window.owner.processId, bounds };
    const displays = screen.getAllDisplays().map((display) => display.bounds);
    if (process.platform === "darwin") return await classifyMacFullscreen(observed, displays);
    return classifyFullscreenObservation(observed, displays, process.pid);
  } catch {
    return "unknown";
  }
}

function pollFullscreen(): Promise<void> {
  // get-windows does not expose cancellation for its native child process.
  // Keep the physical observation reserved until it settles, even after its
  // logical deadline or the last subscriber has gone away.
  if (fullscreenObservation) return fullscreenObservation.logicalCompletion;
  const generation = fullscreenGeneration;
  let resolveLogical = (): void => {};
  const logicalCompletion = new Promise<void>((resolve) => {
    resolveLogical = resolve;
  });
  const entry: FullscreenObservation = { logicalCompletion, resolveLogical, timer: null, expired: false };
  fullscreenObservation = entry;
  entry.timer = setTimeout(() => {
    entry.timer = null;
    entry.expired = true;
    if (generation === fullscreenGeneration && fullscreenSubscriptions.size > 0) setFullscreenStatus("unknown");
    entry.resolveLogical();
  }, pollerIntervalMs);
  entry.timer.unref?.();
  const observation = fullscreenObserverForTesting ?? observeFullscreen;
  void Promise.resolve().then(observation).catch(() => "unknown" as const).then((status) => {
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = null;
    if (fullscreenObservation === entry) fullscreenObservation = null;
    if (!entry.expired && generation === fullscreenGeneration && fullscreenSubscriptions.size > 0) setFullscreenStatus(status);
    entry.resolveLogical();
  });
  return logicalCompletion;
}

const pollerSubscriptions = new Map<string, { clientPid: number; callback: PollerCallback; onNull?: PollerNullCallback }>();
let pollerTimer: NodeJS.Timeout | null = null;
const pollerIntervalMs = 500;

/**
 * Subscribe to window state updates for a given client PID.
 * - `callback` is called ~every 500ms when the terminal IS found.
 * - `onNull` (optional) is called when the terminal is NOT found on a tick,
 *   allowing callers to implement exponential backoff for the null-resolve case.
 * Returns an unsubscribe function.
 */
export function subscribeWindowTracking(
  subscriptionId: string,
  clientPid: number,
  callback: PollerCallback,
  onNull?: PollerNullCallback,
): () => void {
  pollerSubscriptions.set(subscriptionId, { clientPid, callback, onNull });
  startPollerIfNeeded();
  return () => {
    pollerSubscriptions.delete(subscriptionId);
    if (pollerSubscriptions.size === 0 && fullscreenSubscriptions.size === 0) stopPoller();
  };
}

async function pollAll(): Promise<void> {
  if (pollerSubscriptions.size === 0 && fullscreenSubscriptions.size === 0) { stopPoller(); return; }
  if (pollerSubscriptions.size === 0) return;
  // Batch: one openWindows() call, share result across all subscriptions.
  let windows: TrackedWindow[];
  try {
    windows = await listWindows();
  } catch {
    return; // listWindows already logs; just skip this tick
  }

  for (const [, sub] of pollerSubscriptions) {
    try {
      const found = await findTerminalPidInChainCached(sub.clientPid, windows);
      if (!found) {
        sub.onNull?.();
        continue;
      }

      const termWindows = windows.filter((w) => w.ownerPid === found.pid);
      if (termWindows.length === 0) {
        sub.callback({ window: null, terminalPid: found.pid, appName: found.appName, isMinimized: true, isOccluded: false });
        continue;
      }
      const target = termWindows.reduce((best, w) =>
        w.bounds.width * w.bounds.height > best.bounds.width * best.bounds.height ? w : best,
      );
      const occluded = isWindowOccluded(target, windows, process.pid);
      sub.callback({ window: target, terminalPid: found.pid, appName: found.appName, isMinimized: false, isOccluded: occluded });
    } catch (error) {
      debug("window-tracker", "poll subscription error", { error: String(error) });
    }
  }
}

/** Like findTerminalPidInChain but reuses an already-fetched windows list. */
async function findTerminalPidInChainCached(
  clientPid: number,
  windows: TrackedWindow[],
): Promise<{ pid: number; appName: string } | null> {
  return _findTerminalPidInChain(clientPid, windows, 10, getParentPid);
}

function startPollerIfNeeded(): void {
  if (pollerTimer) return;
  const tickWindows = createLatchedTick(() => pollAll());
  const tickFullscreen = createLatchedTick(() => pollFullscreen());
  const tick = (): void => {
    if (pollerSubscriptions.size > 0) tickWindows();
    if (fullscreenSubscriptions.size > 0) tickFullscreen();
  };
  pollerTimer = setInterval(tick, pollerIntervalMs);
  pollerTimer.unref?.();
  tick();
}

function stopPoller(): void {
  if (pollerTimer) { clearInterval(pollerTimer); pollerTimer = null; }
}
