import { join } from "node:path";

import { app, BrowserWindow, nativeTheme, screen } from "electron";

import { createAppIcon } from "../app/assets.js";
import type {
  ControlCenterEventChannel,
  ControlCenterEventMap,
} from "../ipc/control-center-ipc-contract.js";
import type { AgentProvisioningActivityItem } from "../integrations/agent-provisioning-service.js";
import type { PetInstallProgress } from "../pets/pet-installation.js";
import { subscribeRenderedOutfits } from "../pets/pet-wardrobe-render-state.js";
import { subscribePetAccessoryChanges } from "../pets/pet-accessories.js";
import { subscribePetWardrobeChanges } from "../pets/pet-wardrobe.js";
import { debug, error as logError, info, warn } from "../shared/logger.js";
import { createHardenedBrowserWindow } from "../shared/window-factory.js";
import { getAppStateSnapshot } from "../state/state-store.js";
import type { StudioBillingLinkEvent } from "../studio/studio-billing-contract.js";
import type { MotionUnlocksChangeEvent } from "../studio/motion-unlocks-service.js";
import type { UpdateStatus } from "../updates/update-contract.js";
import type { UnifiedUpdateSnapshot } from "../updates/update-coordinator-core.js";
import {
  normalizeControlCenterRoute,
  normalizeControlCenterRouteTarget,
  type ControlCenterRoute,
  type ControlCenterRouteTarget,
} from "./control-center-route.js";

export type { ControlCenterRoute } from "./control-center-route.js";

type InternalUiWindowKind = "control-center";

export interface ControlCenterWindowCleanupCallbacks {
  readonly onRenderProcessGone?: (webContentsId: number) => void;
  readonly onClosed?: (webContentsId: number) => void;
}

// The renderer layout reads slightly oversized at native scale; zoom the whole
// control center out a notch so more content fits without restyling every view.
const controlCenterZoomFactor = 0.9;

/** The page colour of the chosen theme, so the window never flashes white before the page draws. */
function controlCenterBackgroundColor(): string {
  const { appearanceTheme } = getAppStateSnapshot().preferences;
  const dark = appearanceTheme === "system" ? nativeTheme.shouldUseDarkColors : appearanceTheme === "dark";
  return dark ? "#0f1219" : "#f2f5fc";
}

let controlCenterWindow: BrowserWindow | null = null;
let inspectedPluginId: string | null = null;
let pendingControlCenterRouteTarget: ControlCenterRouteTarget | null = null;
let windowCleanupCallbacks: ControlCenterWindowCleanupCallbacks = {};
const pendingOverviewBroadcasts = new Map<string, ReturnType<typeof setTimeout>>();

export function registerControlCenterWindowCleanup(callbacks: ControlCenterWindowCleanupCallbacks): void {
  windowCleanupCallbacks = callbacks;
}

export function isPluginInspectedInControlCenter(id: string): boolean {
  return inspectedPluginId === id;
}

export function setInspectedPluginId(id: string | null): void {
  inspectedPluginId = id;
}

export function getControlCenterWindow(): BrowserWindow | null {
  return controlCenterWindow && !controlCenterWindow.isDestroyed() ? controlCenterWindow : null;
}

function getInternalUiWindowKindForWebContents(webContentsId: number): InternalUiWindowKind | null {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed() && controlCenterWindow.webContents.id === webContentsId) {
    return "control-center";
  }
  return null;
}

export function assertAllowedControlCenterSender(
  event: { readonly sender: { readonly id: number } },
  allowedKinds: readonly InternalUiWindowKind[] = ["control-center"],
): void {
  const actualKind = getInternalUiWindowKindForWebContents(event.sender.id);
  if (!actualKind || !allowedKinds.includes(actualKind)) {
    throw new Error("OpenPets internal UI request came from an unexpected window.");
  }
}

function hasOpenInternalUiWindows(): boolean {
  return Boolean(controlCenterWindow && !controlCenterWindow.isDestroyed());
}

/**
 * On macOS OpenPets is a menu bar app: it appears in the Dock and ⌘-Tab only
 * while Control Center is open. The activation policy applies immediately,
 * unlike app.dock.hide()/show() (TransformProcessType), which is asynchronous
 * and can leave the app unable to take focus or update the cursor.
 */
function syncDockVisibilityForInternalUi(): void {
  if (process.platform !== "darwin") return;

  if (hasOpenInternalUiWindows()) {
    app.dock?.setIcon(createAppIcon());
    app.setActivationPolicy("regular");
  } else {
    app.setActivationPolicy("accessory");
  }
}

/**
 * Opening Control Center is an explicit request, so it comes in front of
 * other apps. OpenPets runs without a Dock icon, and on macOS focusing a
 * window does not activate such an app; activate it explicitly.
 */
function bringControlCenterToFront(window: BrowserWindow): void {
  if (window.isMinimized()) window.restore();
  window.show();
  if (process.platform === "darwin") {
    app.focus({ steal: true });
  }
  window.focus();
  window.moveTop();
  info("ui", "control center bring to front", {
    dockVisible: process.platform === "darwin" ? app.dock?.isVisible() ?? null : null,
    focused: window.isFocused(),
  });
  // Activation is asynchronous on macOS; record whether it actually landed.
  setTimeout(() => {
    if (window.isDestroyed()) return;
    const focusedWindow = BrowserWindow.getFocusedWindow();
    info("ui", "control center focus settled", {
      focused: window.isFocused(),
      visible: window.isVisible(),
      focusedWindowId: focusedWindow?.id ?? null,
      controlCenterWindowId: window.id,
    });
  }, 400);
}

function getControlCenterPreloadPath(): string {
  return join(app.getAppPath(), "dist", "preloads", "control-center-preload.cjs");
}

function getSafeControlCenterDevUrl(): string | null {
  if (app.isPackaged) return null;
  const raw = process.env.OPENPETS_RENDERER_URL;
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if ((url.protocol === "http:" || url.protocol === "https:") && ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)) {
      return url.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function sendControlCenterEvent<C extends ControlCenterEventChannel>(
  channel: C,
  ...args: ControlCenterEventMap[C]
): void {
  if (!controlCenterWindow || controlCenterWindow.isDestroyed()) return;
  controlCenterWindow.webContents.send(channel, ...args);
}

function sendControlCenterRoute(target: ControlCenterRouteTarget): void {
  sendControlCenterEvent("openpets:control-center-route", target);
}

function routeControlCenterWindow(window: BrowserWindow, target: ControlCenterRouteTarget): void {
  pendingControlCenterRouteTarget = target;
  if (window.webContents.isLoading()) return;
  flushPendingControlCenterRoute(window);
}

function flushPendingControlCenterRoute(window: BrowserWindow): void {
  if (window.isDestroyed() || !pendingControlCenterRouteTarget) return;
  const target = pendingControlCenterRouteTarget;
  pendingControlCenterRouteTarget = null;
  sendControlCenterRoute(target);
}

function controlCenterRouteQuery(
  target: ControlCenterRouteTarget,
): {
  route: string;
  assistantTab?: string;
  petId?: string;
  petTab?: string;
  feedFilter?: string;
  feedCompose?: string;
  challengeSlug?: string;
  creatorUsername?: string;
  preTaggedPetId?: string;
} {
  return {
    route: target.route,
    ...(target.assistantTab ? { assistantTab: target.assistantTab } : {}),
    ...(target.petId ? { petId: target.petId } : {}),
    ...(target.route === "pets" && target.petTab ? { petTab: target.petTab } : {}),
    ...(target.route === "feed" && target.feedFilter ? { feedFilter: target.feedFilter } : {}),
    ...(target.route === "feed" && target.feedCompose ? { feedCompose: "1" } : {}),
    ...(target.route === "feed" && target.challengeSlug ? { challengeSlug: target.challengeSlug } : {}),
    ...(target.route === "feed" && target.creatorUsername ? { creatorUsername: target.creatorUsername } : {}),
    ...(target.route === "feed" && target.preTaggedPetId ? { preTaggedPetId: target.preTaggedPetId } : {}),
  };
}

function withControlCenterRoute(rawUrl: string, target: ControlCenterRouteTarget): string {
  const url = new URL(rawUrl);
  url.searchParams.set("route", target.route);
  if (target.assistantTab) url.searchParams.set("assistantTab", target.assistantTab);
  if (target.petId) url.searchParams.set("petId", target.petId);
  if (target.route === "pets" && target.petTab) url.searchParams.set("petTab", target.petTab);
  if (target.route === "feed" && target.feedFilter) url.searchParams.set("feedFilter", target.feedFilter);
  if (target.route === "feed" && target.feedCompose) url.searchParams.set("feedCompose", "1");
  if (target.route === "feed" && target.challengeSlug) url.searchParams.set("challengeSlug", target.challengeSlug);
  if (target.route === "feed" && target.creatorUsername) url.searchParams.set("creatorUsername", target.creatorUsername);
  if (target.route === "feed" && target.preTaggedPetId) url.searchParams.set("preTaggedPetId", target.preTaggedPetId);
  return url.toString();
}

export function openControlCenterWindow(route: ControlCenterRoute = "pets"): void {
  openControlCenterWindowTarget({ route: normalizeControlCenterRoute(route) });
}

/**
 * Brings an already-open Control Center window to the front without changing
 * its active route; opens it at `fallbackTarget` only if no window exists.
 */
export function focusOrOpenControlCenterWindowTarget(fallbackTarget: ControlCenterRouteTarget): void {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    syncDockVisibilityForInternalUi();
    bringControlCenterToFront(controlCenterWindow);
    return;
  }
  openControlCenterWindowTarget(fallbackTarget);
}

export function openControlCenterWindowTarget(target: ControlCenterRouteTarget): void {
  const safeTarget = normalizeControlCenterRouteTarget(target);
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    syncDockVisibilityForInternalUi();
    bringControlCenterToFront(controlCenterWindow);
    routeControlCenterWindow(controlCenterWindow, safeTarget);
    return;
  }

  // Wide enough for the sidebar plus the pet page's two side-by-side panels;
  // clamp to the work area so it never spawns larger than small laptop screens.
  const { workAreaSize } = screen.getPrimaryDisplay();
  const window = createHardenedBrowserWindow({
    title: "OpenPets — Control Center",
    width: Math.min(1020, Math.floor(workAreaSize.width * 0.85)),
    height: Math.min(720, Math.floor(workAreaSize.height * 0.85)),
    minWidth: 780,
    minHeight: 560,
    show: false,
    icon: createAppIcon(),
    backgroundColor: controlCenterBackgroundColor(),
    webPreferences: {
      preload: getControlCenterPreloadPath(),
      zoomFactor: controlCenterZoomFactor,
    },
  }, {
    label: "control-center",
    logScope: "ui",
    hideMenu: true,
  });

  controlCenterWindow = window;
  const unsubscribeWardrobe = subscribePetWardrobeChanges(broadcastWardrobeChanged);
  const unsubscribeAccessories = subscribePetAccessoryChanges((petId) => {
    sendControlCenterEvent("openpets:pet-accessories-changed", petId);
  });
  const unsubscribeRendered = subscribeRenderedOutfits(broadcastWardrobeChanged);
  // Capture webContents.id now, before it can ever be destroyed -- the
  // "closed" handler below fires after window.webContents is already gone,
  // and reading .webContents.id at that point throws "Object has been
  // destroyed" (same bug class as the original Control Center crash fixed
  // in #179, recurring here at a different call site introduced later).
  const webContentsId = window.webContents.id;
  syncDockVisibilityForInternalUi();
  window.webContents.on("did-start-navigation", ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) {
      inspectedPluginId = null;
    }
  });
  window.webContents.on("did-fail-load", (_event, errorCode, errorDescription) => {
    console.error("Failed to load Control Center renderer.", { errorCode, errorDescription });
    logError("ui", "control center load failed", { errorCode, errorDescription });
  });
  window.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    const fields = { level, line, sourceId, message };
    if (level >= 3) logError("ui", "control center console", fields);
    else if (level === 2) warn("ui", "control center console", fields);
    else debug("ui", "control center console", fields);
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    inspectedPluginId = null;
    console.error("Control Center renderer process gone.", details);
    logError("ui", "control center renderer gone", details);
    windowCleanupCallbacks.onRenderProcessGone?.(webContentsId);
  });
  window.on("closed", () => {
    unsubscribeWardrobe();
    unsubscribeAccessories();
    unsubscribeRendered();
    windowCleanupCallbacks.onClosed?.(webContentsId);
    controlCenterWindow = null;
    inspectedPluginId = null;
    for (const timer of pendingOverviewBroadcasts.values()) {
      clearTimeout(timer);
    }
    pendingOverviewBroadcasts.clear();
    syncDockVisibilityForInternalUi();
  });
  window.on("focus", () => {
    debug("ui", "control center focused", {});
    window.moveTop();
  });
  window.on("blur", () => {
    debug("ui", "control center blurred", { focusedWindowId: BrowserWindow.getFocusedWindow()?.id ?? null });
  });
  window.once("ready-to-show", () => {
    bringControlCenterToFront(window);
  });
  pendingControlCenterRouteTarget = safeTarget;
  window.webContents.on("did-finish-load", () => {
    // Chromium remembers per-host zoom, which can override the initial
    // webPreferences value after reloads; pin it on every load.
    window.webContents.setZoomFactor(controlCenterZoomFactor);
    flushPendingControlCenterRoute(window);
  });

  const devUrl = getSafeControlCenterDevUrl();
  const load = devUrl
    ? window.loadURL(withControlCenterRoute(devUrl, safeTarget))
    : window.loadFile(join(app.getAppPath(), "dist", "renderer", "index.html"), { query: controlCenterRouteQuery(safeTarget) });
  load.catch((error: unknown) => {
    console.error("Failed to load Control Center.", error);
  });
}

export function focusOpenTaskWindows(): void {
  syncDockVisibilityForInternalUi();
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    bringControlCenterToFront(controlCenterWindow);
  }
}

export function broadcastWardrobeChanged(petId: string): void {
  sendControlCenterEvent("openpets:pet-wardrobe-changed", petId);
}

export function broadcastStudioSessionChanged(): void {
  sendControlCenterEvent("openpets:studio-session-changed");
}

export function broadcastStudioCreditsChanged(): void {
  sendControlCenterEvent("openpets:studio-credits-changed");
}

export function broadcastStudioBillingResult(event: StudioBillingLinkEvent): boolean {
  if (!controlCenterWindow || controlCenterWindow.isDestroyed() || controlCenterWindow.webContents.isLoading()) {
    return false;
  }
  controlCenterWindow.webContents.send("openpets:studio-billing-result", event);
  return true;
}

export function broadcastStudioAuthError(message: string): void {
  sendControlCenterEvent("openpets:studio-auth-error", message);
}

export function broadcastMotionUnlocksChanged(event: MotionUnlocksChangeEvent): void {
  sendControlCenterEvent("openpets:motion-unlocks-changed", event);
}

/** Tells an open Control Center that Manager Check-in data changed (sync, submission, pause). */
export function broadcastManagerCheckInsRefresh(): void {
  sendControlCenterEvent("openpets:manager-check-ins-refresh");
}

/** Tell the open Control Center to re-fetch the plugin snapshot (e.g. after a locale change). */
export function broadcastPluginRecordsRefresh(): void {
  sendControlCenterEvent("openpets:plugins-refresh");
}

export function broadcastPluginOverviewChanged(pluginId: string): void {
  if (!controlCenterWindow || controlCenterWindow.isDestroyed()) {
    return;
  }
  if (pendingOverviewBroadcasts.has(pluginId)) {
    return;
  }
  const timer = setTimeout(() => {
    pendingOverviewBroadcasts.delete(pluginId);
    sendControlCenterEvent("openpets:plugin-overview-changed", pluginId);
  }, 50);
  timer.unref?.();
  pendingOverviewBroadcasts.set(pluginId, timer);
}

/** Tell the open Control Center that update status changed (e.g. background check, snooze, or skip). */
export function broadcastUpdateStatusChanged(status: UpdateStatus): void {
  sendControlCenterEvent("openpets:update-status-changed", status);
}

/** Tell the open Control Center to re-fetch the dashboard snapshot (e.g. after personality or default pet changes). */
export function broadcastDashboardRefresh(): void {
  sendControlCenterEvent("openpets:dashboard-refresh");
}

export function broadcastSettingsRefresh(): void {
  sendControlCenterEvent("openpets:settings-refresh");
}

export function broadcastCompanionsRefresh(): void {
  sendControlCenterEvent("openpets:companions-refresh");
}

export function broadcastPetsRefresh(): void {
  sendControlCenterEvent("openpets:pets-refresh");
}

export function broadcastProvidersRefresh(): void {
  sendControlCenterEvent("openpets:providers-refresh");
}

export function broadcastAiSetupActivity(items: readonly AgentProvisioningActivityItem[]): void {
  sendControlCenterEvent("openpets:ai-setup-activity", items);
}

/** Push throttled unified update snapshots only while Control Center is open. */
export function broadcastUpdateSnapshot(snapshot: UnifiedUpdateSnapshot): void {
  sendControlCenterEvent("openpets:update-snapshot-changed", snapshot);
}

/** Push catalog pet download/extraction progress to Control Center while open. */
export function broadcastPetInstallProgress(progress: PetInstallProgress | null): void {
  sendControlCenterEvent("openpets:pet-install-progress", progress);
}
