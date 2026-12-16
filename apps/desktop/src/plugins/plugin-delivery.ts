import type { BrowserWindow, BrowserWindowConstructorOptions, Event } from "electron";
import { createRequire } from "node:module";
import { join } from "node:path";
import { getDisplayKey } from "../platform/display.js";
import { setWindowPosition } from "../platform/window-position.js";
import { createHardenedWindowWithCtor, type HardenedWindowGuardTarget } from "../shared/window-factory-core.js";
import {
  AirmailQueueManager,
  getDisplayBoundsFromKey,
  type CourierSpriteLayout,
  type DeliveryBrowserWindow,
  type DeliveryDescriptor,
  type DeliveryDisplay,
  type DeliveryHandle,
  type DeliveryLogger,
  type DeliveryLogFields,
  type DismissReason,
  type QueuedDelivery,
  type SpriteStateDefinition,
} from "./plugin-delivery-core.js";

export {
  AirmailQueueManager,
  type AirmailQueueManagerOptions,
  type CourierSpriteLayout,
  type DeliveryBrowserWindow,
  type DeliveryDescriptor,
  type DeliveryDisplay,
  type DeliveryHandle,
  type DeliveryLogFields,
  type DeliveryLogger,
  type DeliveryWebContents,
  type DismissReason,
  type QueuedDelivery,
  type SpriteStateDefinition,
} from "./plugin-delivery-core.js";

const require = createRequire(import.meta.url);

type DeliveryClickListener = (event: { sender: unknown }) => void;
type DeliveryHitTestListener = (event: { sender: unknown }, interactive: boolean) => void;

export interface DeliveryElectronRuntime<W extends DeliveryBrowserWindow = BrowserWindow> {
  readonly app: {
    getAppPath(): string;
  };
  readonly screen: {
    getAllDisplays(): DeliveryDisplay[];
    getCursorScreenPoint(): { x: number; y: number };
    getDisplayNearestPoint(point: { x: number; y: number }): DeliveryDisplay;
    getPrimaryDisplay(): DeliveryDisplay;
    on(event: "display-removed", listener: (event: Event, oldDisplay: DeliveryDisplay) => void): unknown;
    off(event: "display-removed", listener: (event: Event, oldDisplay: DeliveryDisplay) => void): unknown;
  };
  readonly ipcMain: {
    on(channel: "openpets:delivery-clicked", listener: DeliveryClickListener): unknown;
    on(channel: "openpets:delivery-hit-test", listener: DeliveryHitTestListener): unknown;
    removeListener(channel: "openpets:delivery-clicked", listener: DeliveryClickListener): unknown;
    removeListener(channel: "openpets:delivery-hit-test", listener: DeliveryHitTestListener): unknown;
  };
  readonly BrowserWindow: new (options: BrowserWindowConstructorOptions) => W;
}

export interface DeliveryRuntimeDependencies<W extends DeliveryBrowserWindow = BrowserWindow> {
  readonly electron?: DeliveryElectronRuntime<W> | null;
  readonly logger?: DeliveryLogger;
}

const consoleLogger: DeliveryLogger = {
  warn: (scope, message, fields) => console.warn(`[WARN] [${scope}] ${message}`, fields ?? ""),
  info: (scope, message, fields) => console.log(`[INFO] [${scope}] ${message}`, fields ?? ""),
  debug: (scope, message, fields) => console.debug(`[DEBUG] [${scope}] ${message}`, fields ?? ""),
  error: (scope, message, errorOrFields, fields) => console.error(`[ERROR] [${scope}] ${message}`, errorOrFields, fields ?? ""),
};

function loadElectronRuntime(): DeliveryElectronRuntime<BrowserWindow> | null {
  try {
    const mod = require("electron") as Partial<typeof import("electron")>;
    if (!mod || !mod.app || !mod.screen || !mod.ipcMain || !mod.BrowserWindow) return null;
    return mod as DeliveryElectronRuntime<BrowserWindow>;
  } catch {
    return null;
  }
}

let cachedLogger: DeliveryLogger | null = null;
function resolveDefaultLogger(): DeliveryLogger {
  if (cachedLogger) return cachedLogger;
  if (process.versions.electron) {
    try {
      cachedLogger = require("../shared/logger.js") as typeof import("../shared/logger.js");
      return cachedLogger;
    } catch (error) {
      console.warn("[WARN] [ui] failed to load desktop logger for delivery system; falling back to console", error);
    }
  }
  return consoleLogger;
}

// ---------------------------------------------------------------------------
// Electron Integration Implementation
// ---------------------------------------------------------------------------

export interface DeliverySystemController<W extends DeliveryBrowserWindow = BrowserWindow> {
  readonly manager: AirmailQueueManager;
  readonly activeWindows: Map<string, W>;
  getActiveDeliveryWindows(): W[];
  startDeliverySystem(): void;
  stopDeliverySystem(): void;
  registerDelivery(courier: QueuedDelivery["courier"], descriptor: DeliveryDescriptor): Promise<DeliveryHandle>;
  teardownPluginDeliveries(pluginId: string): void;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildAirmailHtml(
  spriteUrl: string,
  title: string,
  detail: string,
  layout: CourierSpriteLayout,
  scale = 0.5
): string {
  const escapedTitle = escapeHtml(title);
  const escapedDetail = escapeHtml(detail);

  const csp = "default-src 'none'; img-src openpets-plugin-asset: data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-src 'none'";

  return `<!doctype html>
<html lang="en" data-reaction-state="loading" data-motion-state="idle">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <style>
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      background: transparent;
      overflow: hidden;
      user-select: none;
      -webkit-font-smoothing: antialiased;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }
    body {
      pointer-events: none;
    }
    .stage {
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      box-sizing: border-box;
      padding: 8px;
    }
    .airmail-card {
      pointer-events: auto;
      display: flex;
      align-items: center;
      width: 460px;
      height: 130px;
      box-sizing: border-box;
      cursor: pointer;
    }
    .pet-container {
      width: ${layout.frameWidth * scale}px;
      height: ${layout.frameHeight * scale}px;
      position: relative;
      flex-shrink: 0;
    }
    .installed-sprite {
      position: absolute;
      left: 0;
      top: 0;
      width: ${layout.frameWidth}px;
      height: ${layout.frameHeight}px;
      background-image: url("${spriteUrl}");
      background-size: ${layout.frameWidth * layout.frames}px ${layout.frameHeight}px;
      background-repeat: no-repeat;
      --sprite-row-y: 0px;
      --sprite-frames: ${layout.frames};
      --sprite-duration: ${layout.durationMs}ms;
      --sprite-iterations: infinite;
      background-position: 0 var(--sprite-row-y);
      transform: scale(${scale});
      transform-origin: top left;
    }
    html[data-reaction-state="running-left"] .installed-sprite {
      animation: pet-frames var(--sprite-duration) steps(var(--sprite-frames)) var(--sprite-iterations);
    }
    html[data-reaction-state="waiting"] .installed-sprite {
      animation: none;
      background-position: -${layout.frameWidth * (layout.frames - 1)}px var(--sprite-row-y);
    }

    @keyframes pet-frames {
      from { background-position: 0 var(--sprite-row-y); }
      to { background-position: calc(-${layout.frameWidth}px * var(--sprite-frames)) var(--sprite-row-y); }
    }

    .envelope-card {
      flex: 1;
      height: 110px;
      background: repeating-linear-gradient(-45deg,
        #ef4444, #ef4444 8px,
        #ffffff 8px, #ffffff 16px,
        #3b82f6 16px, #3b82f6 24px,
        #ffffff 24px, #ffffff 32px
      );
      padding: 4px;
      border-radius: 12px;
      box-shadow: 0 10px 25px rgba(15, 23, 42, 0.22);
      box-sizing: border-box;
      display: flex;
    }
    .envelope-body {
      background: #fdfcf7;
      width: 100%;
      height: 100%;
      border-radius: 9px;
      box-sizing: border-box;
      padding: 10px 14px;
      display: flex;
      flex-direction: column;
      justify-content: center;
      position: relative;
      overflow: hidden;
      border: 1px solid rgba(0, 0, 0, 0.05);
    }
    .envelope-title {
      font-family: Georgia, Garamond, serif;
      font-size: 14px;
      font-weight: bold;
      color: #1e293b;
      margin: 0 0 4px 0;
      line-height: 1.25;
      text-overflow: ellipsis;
      white-space: nowrap;
      overflow: hidden;
      padding-right: 32px;
    }
    .envelope-detail {
      font-size: 11.5px;
      line-height: 1.4;
      color: #475569;
      margin: 0;
      word-wrap: break-word;
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .postmark {
      position: absolute;
      top: 10px;
      right: 12px;
      width: 38px;
      height: 38px;
      border: 1.5px dashed rgba(239, 68, 68, 0.4);
      border-radius: 50%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      font-family: monospace;
      font-size: 6px;
      color: rgba(239, 68, 68, 0.5);
      transform: rotate(12deg);
      pointer-events: none;
      line-height: 1;
    }
    .postmark span {
      font-weight: bold;
    }
  </style>
</head>
<body class="pet-shell">
  <div class="stage">
    <div class="airmail-card pet-hitbox">
      <div class="envelope-card">
        <div class="envelope-body">
          <div class="postmark">
            <span>AIRMAIL</span>
            <div style="font-size: 4px; scale: 0.85;">OPENPETS</div>
          </div>
          <div class="envelope-title">${escapedTitle}</div>
          <div class="envelope-detail">${escapedDetail}</div>
        </div>
      </div>
      <div class="pet-container">
        <div class="installed-sprite"></div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function createDeliverySystem<W extends DeliveryBrowserWindow = BrowserWindow>(
  deps: DeliveryRuntimeDependencies<W> = {},
): DeliverySystemController<W> {
  const activeWindows = new Map<string, W>();
  const windowGenerations = new WeakMap<W, { generationId: string; pluginId: string; key: string }>();
  const activeWindowAnimations = new Map<string, NodeJS.Timeout>();
  let expiryInterval: NodeJS.Timeout | null = null;
  let isScreenListenerRegistered = false;
  let displayRemovedHandler: ((event: Event, oldDisplay: DeliveryDisplay) => void) | null = null;

  const getElectron = (): DeliveryElectronRuntime<W> | null => {
    if (deps.electron !== undefined) return deps.electron;
    return loadElectronRuntime() as DeliveryElectronRuntime<W> | null;
  };
  const logger = (): DeliveryLogger => deps.logger ?? resolveDefaultLogger();

  const stopWindowAnimation = (displayKey: string): void => {
    const animation = activeWindowAnimations.get(displayKey);
    if (!animation) return;
    clearInterval(animation);
    activeWindowAnimations.delete(displayKey);
  };

  const stopExpiryMonitor = (): void => {
    if (expiryInterval) {
      clearInterval(expiryInterval);
      expiryInterval = null;
    }
  };

  const manager: AirmailQueueManager = new AirmailQueueManager({
    now: () => Date.now(),
    getActiveDisplays: () => {
      const electron = getElectron();
      return electron ? electron.screen.getAllDisplays() : [];
    },
    getCursorDisplayKey: () => {
      const electron = getElectron();
      if (!electron) return "0,0,1920x1080";
      const cursor = electron.screen.getCursorScreenPoint();
      const display = electron.screen.getDisplayNearestPoint(cursor) ?? electron.screen.getPrimaryDisplay();
      return getDisplayKey(display.bounds);
    },
    getDisplayKey: (bounds) => getDisplayKey(bounds),
    createOrUpdateWindow: (displayKey, activeItem) => {
      createOrUpdateAirmailWindow(displayKey, activeItem).catch((err: unknown) => {
        logger().error("ui", "observed unhandled window construction failure", err);
        const item = manager.queues.get(displayKey)?.[0];
        if (item) {
          manager.dismiss(item.pluginId, item.key, "expired", false, activeItem.generationId);
        }
      });
    },
    destroyWindow: (displayKey) => {
      destroyAirmailWindow(displayKey);
    },
    logger: {
      warn: (scope, message, fields) => logger().warn(scope, message, fields),
      info: (scope, message, fields) => logger().info(scope, message, fields),
      debug: (scope, message, fields) => logger().debug(scope, message, fields),
      error: (scope, message, errorOrFields, fields) => logger().error(scope, message, errorOrFields, fields),
    },
  });

  const startExpiryMonitor = (): void => {
    if (expiryInterval) return;
    expiryInterval = setInterval(() => {
      manager.cleanupExpired();
    }, 1000);
    expiryInterval.unref?.();
  };

  const requestCursorHitTestProbe = (win: W): void => {
    const electron = getElectron();
    if (!electron || win.isDestroyed() || win.webContents.isDestroyed()) return;
    const cursor = electron.screen.getCursorScreenPoint();
    const bounds = win.getContentBounds();
    const clientX = cursor.x - bounds.x;
    const clientY = cursor.y - bounds.y;
    const inside = clientX >= 0 && clientX < bounds.width && clientY >= 0 && clientY < bounds.height;
    if (!inside) return;
    win.webContents.send("openpets:delivery-probe-hit-test", { clientX, clientY });
  };

  const setPassthrough = (win: W, passthrough: boolean): void => {
    if (win.isDestroyed()) return;
    if (process.platform === "linux") {
      // Keep Linux delivery window interactive to ensure mouse events work on Linux compositors
      win.setIgnoreMouseEvents(false);
      return;
    }
    const canForwardMouseEvents = process.platform === "darwin" || process.platform === "win32";
    if (passthrough && canForwardMouseEvents) {
      win.setIgnoreMouseEvents(true, { forward: true });
    } else if (passthrough) {
      win.setIgnoreMouseEvents(true);
    } else {
      win.setIgnoreMouseEvents(false);
    }
  };

  const destroyAirmailWindow = (displayKey: string): void => {
    stopWindowAnimation(displayKey);

    const win = activeWindows.get(displayKey);
    if (win) {
      activeWindows.delete(displayKey);
      // Lazy window destroy wrap in setTimeout to handle load-vs-dismiss races & transition safety
      setTimeout(() => {
        if (!win.isDestroyed()) {
          win.destroy();
        }
        if (activeWindows.size === 0) {
          stopExpiryMonitor();
        }
      }, 100);
    }
  };

  const createOrUpdateAirmailWindow = async (displayKey: string, activeItem: QueuedDelivery): Promise<void> => {
    try {
      const electron = getElectron();
      if (!electron) return;

      const { BrowserWindow: WindowCtor, ipcMain, app } = electron;
      startExpiryMonitor();

      const bounds = getDisplayBoundsFromKey(displayKey);
      const width = 480;
      const height = 155;

      const y_pos = Math.round(bounds.y + bounds.height * 0.15);
      const x_start = Math.round(bounds.x - width);
      const x_end = Math.round(bounds.x + bounds.width - width - 16);

      let win = activeWindows.get(displayKey);

      const { courier } = activeItem;
      const spriteUrl = `openpets-plugin-asset://${encodeURIComponent(courier.pluginId)}/sprites/${encodeURIComponent(courier.assetName)}?v=${encodeURIComponent(courier.version)}`;
      const htmlContent = buildAirmailHtml(spriteUrl, activeItem.title, activeItem.detail, courier.layout);

      const getActiveItem = () => manager.queues.get(displayKey)?.[0];

      if (!win || win.isDestroyed()) {
        stopWindowAnimation(displayKey);

        win = createHardenedWindowWithCtor(
          WindowCtor as new (options: BrowserWindowConstructorOptions) => W & HardenedWindowGuardTarget,
          {
          width,
          height,
          x: x_start,
          y: y_pos,
          frame: false,
          transparent: true,
          resizable: false,
          focusable: false,
          skipTaskbar: true,
          alwaysOnTop: true,
          show: false,
          hasShadow: false,
          backgroundColor: "#00000000",
          webPreferences: {
            preload: join(app.getAppPath(), "assets", "plugin-delivery-preload.cjs"),
          },
        }, {
          label: "plugin-delivery",
          logScope: "ui",
          hideMenu: true,
          onLog: (level, scope, message, fields) => logger()[level](scope, message, fields),
        });

        if (process.platform === "darwin" && typeof win.setVisibleOnAllWorkspaces === "function") {
          // Skip Electron's Dock-hiding process transform; windows.ts owns Dock visibility.
          win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
        }

        activeWindows.set(displayKey, win);

        windowGenerations.set(win, {
          generationId: activeItem.generationId,
          pluginId: activeItem.pluginId,
          key: activeItem.key,
        });

        const constructedWindow = win;
        const handleClickEvent: DeliveryClickListener = (event) => {
          if (constructedWindow.isDestroyed()) return;
          if (event.sender === constructedWindow.webContents) {
            logger().debug("ui", "delivery window click detected, dismissing handle", { displayKey });
            const currentGen = windowGenerations.get(constructedWindow);
            const item = getActiveItem();
            if (item && currentGen && item.generationId === currentGen.generationId) {
              manager.dismiss(item.pluginId, item.key, "click", false, item.generationId);
            }
          }
        };

        const handleHitTestEvent: DeliveryHitTestListener = (event, interactive) => {
          if (constructedWindow.isDestroyed()) return;
          if (event.sender === constructedWindow.webContents) {
            setPassthrough(constructedWindow, !interactive);
          }
        };

        ipcMain.on("openpets:delivery-clicked", handleClickEvent);
        ipcMain.on("openpets:delivery-hit-test", handleHitTestEvent);

        win.webContents.on("did-fail-load", (_event, _errorCode, _errorDescription, validatedURL) => {
          logger().error("ui", "delivery window webContents did-fail-load", { displayKey, validatedURL });
          const hashMatch = validatedURL.match(/#([^#]+)$/);
          const failedGenId = hashMatch ? hashMatch[1] : null;
          if (failedGenId) {
            const item = getActiveItem();
            if (item && item.generationId === failedGenId) {
              manager.dismiss(item.pluginId, item.key, "expired", false, failedGenId);
            }
          }
        });

        win.webContents.on("render-process-gone", (_event, details) => {
          logger().error("ui", "delivery window renderer crashed", { displayKey, reason: details?.reason });
          const currentGen = windowGenerations.get(constructedWindow);
          const item = getActiveItem();
          if (item && currentGen && item.generationId === currentGen.generationId) {
            manager.dismiss(item.pluginId, item.key, "expired", false, item.generationId);
          }
        });

        win.once("closed", () => {
          ipcMain.removeListener("openpets:delivery-clicked", handleClickEvent);
          ipcMain.removeListener("openpets:delivery-hit-test", handleHitTestEvent);
          if (activeWindows.get(displayKey) === constructedWindow) {
            activeWindows.delete(displayKey);
          }
          stopWindowAnimation(displayKey);

          const currentGen = windowGenerations.get(constructedWindow);
          const item = getActiveItem();
          if (item && currentGen && item.generationId === currentGen.generationId) {
            manager.dismiss(item.pluginId, item.key, "manual", false, item.generationId);
          }

          if (activeWindows.size === 0) {
            stopExpiryMonitor();
          }
        });

        const targetUrl = `data:text/html;charset=utf-8,${encodeURIComponent(htmlContent)}#${activeItem.generationId}`;
        await win.loadURL(targetUrl);

        if (win.isDestroyed() || getActiveItem()?.generationId !== activeItem.generationId) return;
        setWindowPosition(win, x_start, y_pos);
        win.showInactive();
        const [visibleXStart, visibleYStart] = win.getPosition();
        logger().debug("ui", "delivery flight starts from visible window position", { displayKey, requestedXStart: x_start, requestedYStart: y_pos, visibleXStart, visibleYStart, xEnd: x_end });
        if (!win.webContents.isDestroyed()) {
          win.webContents.send("openpets:pet-reaction-state", "running-left");
        }

        if (process.platform === "win32") {
          requestCursorHitTestProbe(win);
        }

        const animationDuration = 15_000;
        const animationStart = Date.now();
        const movingWindow = win;

        const animTimer = setInterval(() => {
          if (movingWindow.isDestroyed()) {
            clearInterval(animTimer);
            return;
          }

          const elapsed = Date.now() - animationStart;
          const progress = Math.min(elapsed / animationDuration, 1);
          const x = Math.round(visibleXStart + (x_end - visibleXStart) * progress);

          setWindowPosition(movingWindow, x, visibleYStart);

          if (progress >= 1) {
            clearInterval(animTimer);
            if (activeWindowAnimations.get(displayKey) === animTimer) {
              activeWindowAnimations.delete(displayKey);
            }
            if (!movingWindow.webContents.isDestroyed()) {
              movingWindow.webContents.send("openpets:pet-reaction-state", "waiting");
            }
          }
        }, 16);

        activeWindowAnimations.set(displayKey, animTimer);
      } else {
        stopWindowAnimation(displayKey);
        windowGenerations.set(win, {
          generationId: activeItem.generationId,
          pluginId: activeItem.pluginId,
          key: activeItem.key,
        });

        const targetUrl = `data:text/html;charset=utf-8,${encodeURIComponent(htmlContent)}#${activeItem.generationId}`;
        await win.loadURL(targetUrl);
        if (win.isDestroyed() || getActiveItem()?.generationId !== activeItem.generationId) return;
        setWindowPosition(win, x_end, y_pos);
        win.webContents.send("openpets:pet-reaction-state", "waiting");
      }
    } catch (err: unknown) {
      logger().error("ui", "failed to construct/load/update airmail window", err);
      const item = manager.queues.get(displayKey)?.[0];
      if (item && item.generationId === activeItem.generationId) {
        manager.dismiss(activeItem.pluginId, activeItem.key, "expired", false, activeItem.generationId);
      }
    }
  };

  const startDeliverySystem = (): void => {
    const electron = getElectron();
    if (electron && electron.screen && !isScreenListenerRegistered) {
      displayRemovedHandler = (_event, oldDisplay) => {
        const oldKey = getDisplayKey(oldDisplay.bounds);
        const surviving = electron.screen.getAllDisplays();
        manager.handleDisplayRemoved(oldKey, surviving);
      };
      electron.screen.on("display-removed", displayRemovedHandler);
      isScreenListenerRegistered = true;
    }
  };

  const stopDeliverySystem = (): void => {
    const electron = getElectron();
    if (electron && electron.screen && isScreenListenerRegistered && displayRemovedHandler) {
      electron.screen.off("display-removed", displayRemovedHandler);
      displayRemovedHandler = null;
      isScreenListenerRegistered = false;
    }
    stopExpiryMonitor();
    for (const displayKey of [...activeWindows.keys()]) {
      destroyAirmailWindow(displayKey);
    }
  };

  const registerDelivery = async (
    courier: QueuedDelivery["courier"],
    descriptor: DeliveryDescriptor
  ): Promise<DeliveryHandle> => {
    startDeliverySystem();
    manager.register(courier.pluginId, descriptor, courier);

    return {
      dismiss: () => {
        manager.dismiss(courier.pluginId, descriptor.key, "manual");
      },
      onDismiss: (handler) => {
        manager.registerDismissHandler(courier.pluginId, descriptor.key, handler);
      },
    };
  };

  const teardownPluginDeliveries = (pluginId: string): void => {
    manager.teardownPlugin(pluginId);
  };

  const getActiveDeliveryWindows = (): W[] =>
    [...activeWindows.values()].filter((win) => win && !win.isDestroyed());

  return {
    manager,
    activeWindows,
    getActiveDeliveryWindows,
    startDeliverySystem,
    stopDeliverySystem,
    registerDelivery,
    teardownPluginDeliveries,
  };
}

const defaultDeliverySystem = createDeliverySystem();

/** Courier windows currently on screen (one per display); used by the dev capture session. */
export function getActiveDeliveryWindows(): BrowserWindow[] {
  return defaultDeliverySystem.getActiveDeliveryWindows();
}

export function startDeliverySystem(): void {
  defaultDeliverySystem.startDeliverySystem();
}

export function stopDeliverySystem(): void {
  defaultDeliverySystem.stopDeliverySystem();
}

export function registerDelivery(
  courier: QueuedDelivery["courier"],
  descriptor: DeliveryDescriptor
): Promise<DeliveryHandle> {
  return defaultDeliverySystem.registerDelivery(courier, descriptor);
}

export function teardownPluginDeliveries(pluginId: string): void {
  defaultDeliverySystem.teardownPluginDeliveries(pluginId);
}
