import type { BrowserWindow, Display } from "electron";

import {
  defaultPetWindowSize,
  getAllDisplayKeys,
  getDefaultPetInitialPosition,
  getDisplayKey,
  getDisplayKeyForPosition,
  type Point,
} from "../platform/display.js";
import { setWindowPosition } from "../platform/window-position.js";
import { debug, info } from "../shared/logger.js";
import { toCollapsedPosition, toWindowPositionForBounds } from "./default-pet-chat-geometry.js";
import {
  beginDefaultPetMove,
  cancelDefaultPetMove,
  finishDefaultPetMove,
  isDefaultPetMoveCurrent,
  type DefaultPetMoveCancellationState,
} from "./default-pet-move-cancellation.js";
import type { DefaultPetPositionState } from "./default-pet-position-state.js";
import type { DisplayChangeReason } from "./pet-display-coordinator.js";
import { motionCancelExplicitMove, motionHasPlay, motionMoveTo } from "./pet-motion-engine.js";
import { getSafeDefaultPetPosition, isPetWindowDragging, readWindowPosition } from "./pet-window.js";

export type PetMoveOptions = { readonly x: number; readonly y: number; readonly durationMs?: number };
export type PetWanderOptions = { readonly distance?: number; readonly durationMs?: number };

const maxPluginMoveDistance = 160;
const minPluginMoveDurationMs = 250;
const maxPluginMoveDurationMs = 1_500;

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

export interface CompanionMovementDeps {
  readonly motionHandleId: string;
  readonly getPositionState: () => DefaultPetPositionState;
  readonly recordPosition: (position: Point, displayKey: string) => void;
  readonly resetPosition: (position: Point) => void;
  readonly getWindow: () => BrowserWindow | null;
  readonly isPaused: () => boolean;
  readonly hasRenderedDisplay: () => boolean;
  readonly hasRenderedBadge: () => boolean;
  readonly refreshContent: () => void;
  readonly recoverMouseInterop: (reason: string) => void;
}

export function createCompanionMovementController(deps: CompanionMovementDeps) {
  const defaultPetMoveState: DefaultPetMoveCancellationState = { generation: 0, activeGeneration: null };

  function applyCollapsedPositionToWindow(window: BrowserWindow, collapsedPosition: Point): void {
    const bounds = typeof window.getBounds === "function"
      ? window.getBounds()
      : { x: collapsedPosition.x, y: collapsedPosition.y, width: defaultPetWindowSize.width, height: defaultPetWindowSize.height };
    const isExpanded = bounds.width > defaultPetWindowSize.width || bounds.height > defaultPetWindowSize.height;
    const target = isExpanded
      ? getSafeDefaultPetPosition(
          toWindowPositionForBounds(
            collapsedPosition,
            { width: bounds.width, height: bounds.height },
            defaultPetWindowSize,
          ),
          { width: bounds.width, height: bounds.height },
        )
      : collapsedPosition;
    if (target.x === bounds.x && target.y === bounds.y) return;
    setWindowPosition(window, target.x, target.y, false);
  }

  function handlePositionChanged(position: Point): void {
    const displayKey = getDisplayKeyForPosition(position);
    deps.recordPosition(position, displayKey);
  }

  function getMovementBlockedReason(window: BrowserWindow, allowMoving = false): string | undefined {
    if (motionHasPlay(deps.motionHandleId)) return "play-active";
    if (defaultPetMoveState.activeGeneration !== null && !allowMoving) return "already-moving";
    if (!window.isVisible()) return "hidden";
    if (deps.isPaused()) return "paused";
    if (isPetWindowDragging(window)) return "dragging";
    if (deps.hasRenderedDisplay()) return "transient-display";
    if (deps.hasRenderedBadge()) return "status-active";
    return undefined;
  }

  async function moveDefaultPetBy(
    rawX: number,
    rawY: number,
    rawDurationMs: unknown,
    maxDistance = maxPluginMoveDistance,
  ): Promise<{ readonly moved: boolean; readonly reason?: string }> {
    const window = deps.getWindow();
    if (!window || window.isDestroyed()) return { moved: false, reason: "no-window" };
    const blockedReason = getMovementBlockedReason(window);
    if (blockedReason) {
      debug("pet.default", "move skipped", { reason: blockedReason });
      return { moved: false, reason: blockedReason };
    }
    const current = readWindowPosition(window);
    const distance = Math.min(Math.hypot(rawX, rawY), maxDistance);
    if (!Number.isFinite(distance) || distance <= 0) return { moved: false, reason: "invalid-distance" };
    const scale = distance / Math.hypot(rawX, rawY);
    const target = getSafeDefaultPetPosition({ x: current.x + rawX * scale, y: current.y + rawY * scale });
    const durationMs = clampNumber(Number(rawDurationMs ?? 700), minPluginMoveDurationMs, maxPluginMoveDurationMs);
    const generation = beginDefaultPetMove(defaultPetMoveState);
    debug("pet.default", "move start", { windowId: window.id, from: current, target, durationMs });
    try {
      await motionMoveTo(deps.motionHandleId, deps.getWindow, target, { durationMs });
      if (!isDefaultPetMoveCurrent(defaultPetMoveState, generation)) return { moved: false, reason: "cancelled" };
      if (window.isDestroyed()) return { moved: false, reason: "destroyed" };
      if (motionHasPlay(deps.motionHandleId)) return { moved: false, reason: "play-active" };
      handlePositionChanged(readWindowPosition(window));
      debug("pet.default", "move finished", { windowId: window.id, target });
      return { moved: true };
    } finally {
      finishDefaultPetMove(defaultPetMoveState, generation);
    }
  }

  function applyExternalPetMoveBy(options: PetMoveOptions): Promise<{ readonly moved: boolean; readonly reason?: string }> {
    return moveDefaultPetBy(Number(options.x), Number(options.y), options.durationMs);
  }

  function applyExternalPetWander(options: PetWanderOptions): Promise<{ readonly moved: boolean; readonly reason?: string }> {
    const window = deps.getWindow();
    if (!window || window.isDestroyed()) return Promise.resolve({ moved: false, reason: "no-window" });
    const blockedReason = getMovementBlockedReason(window);
    if (blockedReason) {
      debug("pet.default", "wander skipped", { reason: blockedReason });
      return Promise.resolve({ moved: false, reason: blockedReason });
    }
    const distance = clampNumber(Number(options.distance ?? 80), 0, maxPluginMoveDistance);
    const angle = Math.random() * Math.PI * 2;
    const current = readWindowPosition(window);
    const durationMs = clampNumber(Number(options.durationMs ?? 700), minPluginMoveDurationMs, maxPluginMoveDurationMs);
    const rawTarget = {
      x: current.x + Math.cos(angle) * distance,
      y: current.y + Math.sin(angle) * distance,
    };
    const target = getSafeDefaultPetPosition(rawTarget);
    return motionMoveTo(deps.motionHandleId, deps.getWindow, target, { durationMs })
      .then(() => {
        // The move loop repositions the window via repeated setBounds() calls
        // (see pet-motion-engine.ts) without ever refreshing window content --
        // on Linux this can leave the pet's shape/paint stale and effectively
        // invisible until something else happens to trigger a refresh. Force
        // one here so every wander hop actually leaves the pet visible.
        deps.refreshContent();
        return { moved: true } as const;
      })
      .catch(() => ({ moved: false, reason: "engine-error" } as const));
  }

  function applyExternalPetMoveToHome(): Promise<{ readonly moved: boolean; readonly reason?: string }> {
    const window = deps.getWindow();
    if (!window || window.isDestroyed()) return Promise.resolve({ moved: false, reason: "no-window" });
    const current = readWindowPosition(window);
    const home = getSafeDefaultPetPosition(getDefaultPetInitialPosition(defaultPetWindowSize));
    return moveDefaultPetBy(home.x - current.x, home.y - current.y, maxPluginMoveDurationMs, Number.POSITIVE_INFINITY);
  }

  /** Interrupt a legacy default-pet moveBy/moveToHome interpolation. */
  function cancelExternalPetMove(): void {
    cancelDefaultPetMove(defaultPetMoveState);
    motionCancelExplicitMove(deps.motionHandleId);
  }

  function reclampDefaultPetWindow(reason: DisplayChangeReason, changedDisplay?: Display): void {
    const window = deps.getWindow();
    if (!window || window.isDestroyed()) {
      return;
    }

    const currentPosition = readWindowPosition(window);
    const currentDisplayKey = getDisplayKeyForPosition(currentPosition);
    const changedDisplayKey = changedDisplay ? getDisplayKey(changedDisplay.bounds) : undefined;
    let restoredPosition: Point | undefined;

    // Only restore to a newly-added display. Iterating every connected display can
    // pick the primary display first and skip the secondary monitor that was just
    // reconnected.
    if (reason === "display-added" && changedDisplayKey && changedDisplayKey !== currentDisplayKey && getAllDisplayKeys().includes(changedDisplayKey)) {
      restoredPosition = deps.getPositionState().perMonitorPositions?.[changedDisplayKey];
    }

    const safePosition = restoredPosition
      ? getSafeDefaultPetPosition(restoredPosition)
      : getSafeDefaultPetPosition(currentPosition);

    info("pet.default", "reclamp position", { windowId: window.id, position: safePosition, restored: Boolean(restoredPosition), reason, changedDisplayKey });
    applyCollapsedPositionToWindow(window, safePosition);
    handlePositionChanged(safePosition);
    deps.recoverMouseInterop("display-change");
    // A live display-scale change invalidates the Linux setShape() click-through mask
    // (it's computed from the display's scaleFactor at render time — see
    // applyLinuxPetWindowShape() in pet-window-shape-linux.ts) — repositioning alone isn't
    // enough, the content/shape must be recomputed too, or the mask goes stale relative
    // to the new scale and the pet becomes invisible/unclickable.
    if (reason === "display-metrics-changed") {
      deps.refreshContent();
    }
  }

  function resetDefaultPetToInitialPosition(): void {
    const safePosition = getSafeDefaultPetPosition(getDefaultPetInitialPosition(defaultPetWindowSize));
    deps.resetPosition(safePosition);

    const window = deps.getWindow();
    if (window && !window.isDestroyed()) {
      applyCollapsedPositionToWindow(window, safePosition);
    }
  }

  return {
    applyCollapsedPositionToWindow,
    handlePositionChanged,
    applyExternalPetMoveBy,
    applyExternalPetWander,
    applyExternalPetMoveToHome,
    cancelExternalPetMove,
    reclampDefaultPetWindow,
    resetDefaultPetToInitialPosition,
  };
}
