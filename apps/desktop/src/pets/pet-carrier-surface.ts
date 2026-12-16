import {
  calculateCollapsedCarrierBounds,
  calculateExpandedCarrierBounds,
  calculateSessionWindowSize,
  defaultPetChatPanelLayout,
  expandedPetWindowSize,
  sessionBreathingCardEstimatedHeight,
  sessionPetWindowWidth,
  toCollapsedPosition,
} from "./default-pet-chat-geometry.js";
import type { Point, WindowSize } from "../platform/display.js";

export type PetCarrierMode = "collapsed" | "compact-chat" | "expanded-chat" | "expanded-check-in" | "expanded-session";
type Bounds = Point & WindowSize;

export interface PetCarrierSurfacePort {
  getBounds(): Bounds | null;
  getWorkArea(bounds: Bounds): Bounds | undefined;
  getCollapsedSize(): WindowSize;
  getScaledSpriteHeight(): number;
  applyBounds(bounds: Bounds): void;
  interruptActivity(): void;
  publishPanelState(next: PetCarrierMode, previous: PetCarrierMode): void;
  refreshInput(state: PetCarrierMode, chatHeight: number | undefined): void;
  activate(): void;
  onListenerError(error: unknown): void;
}

export function isExpandedCarrierState(state: PetCarrierMode): boolean {
  return state === "expanded-chat" || state === "expanded-check-in" || state === "expanded-session";
}

export function createPetCarrierSurface(port: PetCarrierSurfacePort) {
  let mode: PetCarrierMode = "collapsed";
  let chatHeight: number | undefined;
  let sessionEstimate = sessionBreathingCardEstimatedHeight;
  let sessionHeight: number | null = null;
  let disposed = false;
  const listeners = new Set<(state: PetCarrierMode) => void>();

  const notify = (state: PetCarrierMode): void => {
    for (const listener of listeners) {
      try {
        listener(state);
      } catch (error) {
        port.onListenerError(error);
      }
    }
  };

  const expandedSize = (state: PetCarrierMode): WindowSize | null => {
    if (state === "expanded-chat" || state === "expanded-check-in") return expandedPetWindowSize;
    if (state !== "expanded-session") return null;
    return sessionHeight === null
      ? calculateSessionWindowSize(port.getScaledSpriteHeight(), sessionEstimate)
      : { width: sessionPetWindowWidth, height: sessionHeight };
  };

  const resizeSession = (): void => {
    if (disposed || mode !== "expanded-session") return;
    const bounds = port.getBounds();
    const size = expandedSize(mode);
    if (!bounds || !size || (bounds.width === size.width && bounds.height === size.height)) return;
    const collapsed = toCollapsedPosition(bounds, bounds, port.getCollapsedSize());
    port.applyBounds(calculateExpandedCarrierBounds(collapsed, port.getCollapsedSize(), size, port.getWorkArea(bounds)));
  };

  const setMode = (next: PetCarrierMode, activation = false): void => {
    if (disposed || mode === next) return;
    const bounds = port.getBounds();
    if (!bounds) return;
    port.interruptActivity();
    const previous = mode;
    mode = next;
    if (next !== "expanded-chat") chatHeight = undefined;
    if (next !== "expanded-session") sessionHeight = null;
    const previousSize = isExpandedCarrierState(previous) ? bounds : null;
    const nextSize = expandedSize(next);
    const collapsedSize = port.getCollapsedSize();
    const workArea = port.getWorkArea(bounds);
    if (nextSize && !previousSize) {
      port.applyBounds(calculateExpandedCarrierBounds(bounds, collapsedSize, nextSize, workArea));
    } else if (!nextSize && previousSize) {
      port.applyBounds(calculateCollapsedCarrierBounds(bounds, previousSize, collapsedSize, workArea));
    } else if (nextSize && previousSize && (nextSize.width !== previousSize.width || nextSize.height !== previousSize.height)) {
      const collapsed = toCollapsedPosition(bounds, previousSize, collapsedSize);
      port.applyBounds(calculateExpandedCarrierBounds(collapsed, collapsedSize, nextSize, workArea));
    }
    if (activation && isExpandedCarrierState(next)) port.activate();
    port.refreshInput(next, chatHeight);
    port.publishPanelState(next, previous);
    notify(next);
  };

  return {
    getState: () => mode,
    getChatHeight: () => mode === "expanded-chat" ? chatHeight : undefined,
    setMode,
    setChatHeight(height: number): void {
      if (disposed || mode !== "expanded-chat" || !Number.isFinite(height) || height <= 0) return;
      const next = Math.min(defaultPetChatPanelLayout.maxHeight, Math.max(defaultPetChatPanelLayout.minHeight, Math.round(height)));
      if (chatHeight === next) return;
      chatHeight = next;
      port.refreshInput(mode, chatHeight);
    },
    openSession(height = sessionBreathingCardEstimatedHeight, activation = false): void {
      if (disposed || !port.getBounds()) return;
      sessionEstimate = height;
      sessionHeight = null;
      if (mode === "expanded-session") resizeSession();
      else setMode("expanded-session", activation);
    },
    setSessionMeasuredHeight(height: number): void {
      if (disposed || mode !== "expanded-session" || !Number.isFinite(height) || height <= 0 || sessionHeight === height) return;
      sessionHeight = height;
      resizeSession();
    },
    closeSession(): void {
      if (mode === "expanded-session") setMode("collapsed");
    },
    subscribe(listener: (state: PetCarrierMode) => void): () => void {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (mode !== "collapsed") {
        mode = "collapsed";
        notify(mode);
      }
      listeners.clear();
    },
  };
}
