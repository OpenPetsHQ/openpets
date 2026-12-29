import { BrowserWindow, ipcMain, screen } from "electron";

import { getAppStateSnapshot } from "../state/state-store.js";
import type { HudScaleValue, PetScaleValue } from "../state/app-state-core.js";
import { debug, error as logError } from "../shared/logger.js";
import { defaultPetSprite } from "@open-pets/pet-format/animation";
import { isExpandedCarrierState } from "./pet-carrier-surface.js";
import { calculateMotionLayout, type MotionLayout } from "./pet-motion-layout.js";
import { getPetWindowScaleOverride } from "./pet-window-scale-override.js";
import { calculatePetInteractiveShape, type PetShapeRectangle } from "./pet-window-shape.js";
import {
  ensurePetWindowRecord,
  getPetWindowRecord,
  getPetWindowSurfacePort,
  trackedPetWindows,
} from "./pet-window-registry.js";

let rendererLayoutListenersInstalled = false;

/** Follow what each pet document draws outside its fixed layout. */
export function ensureRendererLayoutListeners(): void {
  if (rendererLayoutListenersInstalled) return;
  rendererLayoutListenersInstalled = true;
  installSignAreaListener();
  installOverlayBottomListener();
  ipcMain.on("openpets:pet-pinned-hud-layout", (event, payload: unknown) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    if (!senderWindow || senderWindow.isDestroyed() || !trackedPetWindows.has(senderWindow)) return;
    if (typeof payload !== "object" || payload === null) return;
    const record = ensurePetWindowRecord(senderWindow);
    const rawLift = (payload as { lift?: unknown }).lift;
    const rawHudHeight = (payload as { hudHeight?: unknown }).hudHeight;
    if (rawLift === null || rawLift === undefined) {
      if (!record.measuredPinnedHud) return;
      record.measuredPinnedHud = undefined;
    } else if (typeof rawLift === "number" && Number.isFinite(rawLift) && rawLift >= 0 && rawLift <= 200) {
      const lift = Math.round(rawLift);
      const hudHeight = typeof rawHudHeight === "number" && Number.isFinite(rawHudHeight) && rawHudHeight > 0 && rawHudHeight <= 400
        ? Math.ceil(rawHudHeight)
        : undefined;
      const previous = record.measuredPinnedHud;
      if (previous && previous.lift === lift && previous.hudHeight === hudHeight) return;
      record.measuredPinnedHud = { lift, hudHeight };
    } else {
      return;
    }
    refreshLinuxPetWindowShape(senderWindow);
  });
}

/** Undefined for anything that is not a box, which clears the area. */
function readSignArea(payload: unknown): PetShapeRectangle | undefined {
  if (typeof payload !== "object" || payload === null) return undefined;
  const { left, top, right, bottom } = payload as Record<string, unknown>;
  if (![left, top, right, bottom].every((edge) => typeof edge === "number" && Number.isFinite(edge))) return undefined;
  const [x, y, x2, y2] = [left, top, right, bottom] as [number, number, number, number];
  return { x, y, width: x2 - x, height: y2 - y };
}

function installSignAreaListener(): void {
  ipcMain.on("openpets:pet-sign-area", (event, payload: unknown) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    if (!senderWindow || senderWindow.isDestroyed() || !trackedPetWindows.has(senderWindow)) return;
    ensurePetWindowRecord(senderWindow).signArea = readSignArea(payload);
    refreshLinuxPetWindowShape(senderWindow);
  });
}

function installOverlayBottomListener(): void {
  ipcMain.on("openpets:pet-overlay-bottom", (event, bottom: unknown) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    if (!senderWindow || senderWindow.isDestroyed() || !trackedPetWindows.has(senderWindow)) return;
    if (typeof bottom !== "number" || !Number.isFinite(bottom)) return;
    ensurePetWindowRecord(senderWindow).measuredOverlayBottom = bottom;
    refreshLinuxPetWindowShape(senderWindow);
  });
}

/** Recompute the shape after something other than the content changed it. */
function refreshLinuxPetWindowShape(window: BrowserWindow): void {
  if (process.platform !== "linux") return;
  const shapeState = getPetWindowRecord(window)?.shapeState;
  if (!shapeState) return;
  applyLinuxPetWindowShape(window, shapeState.scale, shapeState.hasBubble, shapeState.hasPinned, shapeState.hasMediaBubble, shapeState.hasReviewableBubble);
}

function currentMotionLayout(window: BrowserWindow): MotionLayout | undefined {
  const record = getPetWindowRecord(window);
  const committed = record?.motionLayout;
  if (!committed) return undefined;
  const requestedScale = getPetWindowScaleOverride(window) ?? committed.input.requestedScale;
  const shapeState = record?.shapeState;
  const measured = shapeState?.hasPinned ? record?.measuredPinnedHud : undefined;
  return calculateMotionLayout({
    ...committed.input,
    requestedScale,
    ...(measured ? { hitboxBottomInset: measured.lift } : {}),
  });
}

function applyLinuxShapeRects(
  window: BrowserWindow,
  bounds: Electron.Rectangle,
  shape: readonly Electron.Rectangle[],
  successMessage: string,
  failureMessage: string,
  logFields: Record<string, unknown>,
): void {
  // setShape() expects its rects in DIP (logical) pixels and scales them to
  // physical pixels internally. #183 pre-multiplied the DIP-computed rects by the
  // display scaleFactor, which double-scaled the mask at fractional scales and
  // pushed its top edge below the top of the pet sprite, clipping it (#238).
  // Verified by A/B on the affected hardware: passing the DIP rects unscaled does
  // not clip, while scaleFactor-scaled rects clip the top. Pass them through as-is.
  // scaleFactor is logged only as diagnostic context for future shape reports.
  const scaleFactor = screen.getDisplayMatching(bounds).scaleFactor;
  try {
    window.setShape([...shape]);
    debug("pet.window", successMessage, { windowId: window.id, ...logFields, scaleFactor, bounds, shape: [...shape] });
  } catch (error) {
    logError("pet.window", failureMessage, error instanceof Error ? error : { error });
  }
}

export function applyLinuxPetWindowShape(
  window: BrowserWindow,
  scale: PetScaleValue,
  hasBubble: boolean,
  hasPinned = false,
  hasMediaBubble = false,
  hasReviewableBubble = false,
): void {
  const record = ensurePetWindowRecord(window);
  record.shapeState = { scale, hasBubble, hasPinned, hasMediaBubble, hasReviewableBubble };
  if (!hasPinned) record.measuredPinnedHud = undefined;
  if (process.platform !== "linux" || window.isDestroyed()) return;

  const surfacePort = getPetWindowSurfacePort();
  const panelState = surfacePort.getCarrierPanelState(window);
  const isExpanded = isExpandedCarrierState(panelState);
  const bounds = window.getBounds();
  const { preferences } = getAppStateSnapshot();
  const hudScale = preferences.hudScale as HudScaleValue;
  const measuredPinned = hasPinned ? record.measuredPinnedHud : undefined;
  const { shape } = calculatePetInteractiveShape({
    windowWidth: bounds.width,
    windowHeight: bounds.height,
    spriteWidth: record.spriteGeometry?.width ?? defaultPetSprite.frameWidth,
    spriteHeight: record.spriteGeometry?.height ?? defaultPetSprite.frameHeight,
    scale,
    motionLayout: currentMotionLayout(window),
    motionDocumentBodyHeight: record.motionLayout?.bodyBounds.height,
    hasBubble,
    hasPinned,
    hudScale,
    measuredPinnedLift: measuredPinned?.lift,
    measuredPinnedHudHeight: measuredPinned?.hudHeight,
    bubbleScale: preferences.bubbleScale,
    bubbleTextScale: preferences.bubbleTextScale,
    bubbleHasMedia: hasMediaBubble,
    bubbleIsReviewable: hasReviewableBubble,
    measuredOverlayBottom: record.measuredOverlayBottom,
    signArea: record.signArea,
    isExpanded,
    isCompactOpen: !isExpanded && panelState === "compact-chat",
    isSessionOpen: panelState === "expanded-session",
    panelHeight: isExpanded ? surfacePort.getCarrierChatPanelHeight(window) : undefined,
  });

  applyLinuxShapeRects(window, bounds, shape, "linux window shape applied", "linux window shape failed", { scale, hasBubble, hasPinned, hudScale });
}

export function applyLinuxPetWindowShapeWithExpansion(
  window: BrowserWindow,
  isExpanded: boolean,
  isCompactOpen = getPetWindowSurfacePort().getCarrierPanelState(window) === "compact-chat",
  panelHeight = isExpanded ? getPetWindowSurfacePort().getCarrierChatPanelHeight(window) : undefined,
): void {
  if (process.platform !== "linux" || window.isDestroyed()) return;

  const record = getPetWindowRecord(window);
  const state = getAppStateSnapshot();
  const scale = state.preferences.petScale as PetScaleValue;
  const hudScale = state.preferences.hudScale as HudScaleValue;
  const bounds = window.getBounds();
  const hasPinned = record?.shapeState?.hasPinned ?? false;
  const measuredPinned = hasPinned ? record?.measuredPinnedHud : undefined;
  const { shape } = calculatePetInteractiveShape({
    windowWidth: bounds.width,
    windowHeight: bounds.height,
    spriteWidth: record?.spriteGeometry?.width ?? defaultPetSprite.frameWidth,
    spriteHeight: record?.spriteGeometry?.height ?? defaultPetSprite.frameHeight,
    scale,
    motionLayout: currentMotionLayout(window),
    motionDocumentBodyHeight: record?.motionLayout?.bodyBounds.height,
    hasPinned,
    hasBubble: false,
    hudScale,
    measuredPinnedLift: measuredPinned?.lift,
    measuredPinnedHudHeight: measuredPinned?.hudHeight,
    isExpanded,
    isCompactOpen: !isExpanded && isCompactOpen,
    measuredOverlayBottom: record?.measuredOverlayBottom,
    signArea: record?.signArea,
    isSessionOpen: getPetWindowSurfacePort().getCarrierPanelState(window) === "expanded-session",
    panelHeight,
  });

  applyLinuxShapeRects(
    window,
    bounds,
    shape,
    "linux window shape applied with expansion",
    "linux window shape with expansion failed",
    { isExpanded, isCompactOpen },
  );
}
