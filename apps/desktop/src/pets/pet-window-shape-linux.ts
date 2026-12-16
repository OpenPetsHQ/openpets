import { BrowserWindow, ipcMain, screen } from "electron";

import { getAppStateSnapshot } from "../state/state-store.js";
import type { HudScaleValue, PetScaleValue } from "../state/app-state-core.js";
import { debug, error as logError } from "../shared/logger.js";
import { defaultPetSprite } from "@open-pets/pet-format/animation";
import { isExpandedCarrierState } from "./pet-carrier-surface.js";
import { calculateMotionLayout, type MotionLayout } from "./pet-motion-layout.js";
import { getPetWindowScaleOverride } from "./pet-window-scale-override.js";
import { calculatePetInteractiveShape } from "./pet-window-shape.js";
import {
  ensurePetWindowRecord,
  getPetWindowRecord,
  getPetWindowSurfacePort,
  trackedPetWindows,
} from "./pet-window-registry.js";

let pinnedHudLayoutListenerInstalled = false;

export function ensurePinnedHudLayoutListener(): void {
  if (pinnedHudLayoutListenerInstalled) return;
  pinnedHudLayoutListenerInstalled = true;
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
    const shapeState = record.shapeState;
    if (shapeState && process.platform === "linux") {
      applyLinuxPetWindowShape(senderWindow, shapeState.scale, shapeState.hasBubble, shapeState.hasPinned, shapeState.hasMediaBubble, shapeState.hasReviewableBubble);
    }
  });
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
  // setShape's rects are undocumented as to units, but empirically the window's
  // true on-screen size/position are scaled by the display's scaleFactor, while
  // window.getBounds()/getContentBounds() unreliably report values close to the
  // unscaled logical size instead of the true physical geometry — so getBounds()
  // must not be used here. Scale the DIP-computed rect by the live scaleFactor
  // directly instead.
  const scaleFactor = screen.getDisplayMatching(bounds).scaleFactor;
  const physicalShape: Electron.Rectangle[] = scaleFactor === 1 ? [...shape] : shape.map((rect) => ({
    x: Math.round(rect.x * scaleFactor),
    y: Math.round(rect.y * scaleFactor),
    width: Math.round(rect.width * scaleFactor),
    height: Math.round(rect.height * scaleFactor),
  }));

  try {
    window.setShape(physicalShape);
    debug("pet.window", successMessage, { windowId: window.id, ...logFields, scaleFactor, shape: physicalShape });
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
  const hudScale = getAppStateSnapshot().preferences.hudScale as HudScaleValue;
  const measuredPinned = hasPinned ? record.measuredPinnedHud : undefined;
  const { shape } = calculatePetInteractiveShape({
    windowWidth: bounds.width,
    windowHeight: bounds.height,
    spriteWidth: record.spriteGeometry?.width ?? defaultPetSprite.frameWidth,
    spriteHeight: record.spriteGeometry?.height ?? defaultPetSprite.frameHeight,
    scale,
    motionLayout: currentMotionLayout(window),
    motionDocumentScale: record.motionLayout?.input.requestedScale,
    hasBubble,
    hasPinned,
    hudScale,
    measuredPinnedLift: measuredPinned?.lift,
    measuredPinnedHudHeight: measuredPinned?.hudHeight,
    bubbleScale: getAppStateSnapshot().preferences.bubbleScale,
    bubbleHasMedia: hasMediaBubble,
    bubbleIsReviewable: hasReviewableBubble,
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
    motionDocumentScale: record?.motionLayout?.input.requestedScale,
    hasPinned,
    hasBubble: false,
    hudScale,
    measuredPinnedLift: measuredPinned?.lift,
    measuredPinnedHudHeight: measuredPinned?.hudHeight,
    isExpanded,
    isCompactOpen: !isExpanded && isCompactOpen,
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
