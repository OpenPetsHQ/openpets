import { app, type BrowserWindow } from "electron";

import type { PetScaleValue } from "../state/app-state-core.js";
import type { PetWindowX11MapLifecycle } from "../platform/x11-pet-window-state.js";
import { computeEffectiveWaylandBackend, isLayerShellBackendRequested } from "../platform/wayland-backend.js";
import { isLayerShellHelperAvailable } from "../platform/wayland-layer-backend.js";
import type { UniversalSpriteState } from "@open-pets/pet-format/animation";
import type { createPetBodyState, createPetBodyVisibility } from "./pet-body-state.js";
import type { MotionLayout } from "./pet-motion-layout.js";
import type { createWindowCompanionPresentation } from "./pet-window-companion-presentation.js";
import type { createPetWindowDocumentStorage } from "./pet-window-document-storage.js";
import type { PetShapeRectangle } from "./pet-window-shape.js";
import type { PetWindowShowCoordinator } from "./pet-window-show-coordinator.js";
import type { PetContentRender } from "./pet-window-types.js";
import type { PetCarrierMode } from "./pet-carrier-surface.js";

export interface PetWindowSurfacePort {
  readonly bindCarrierSurface: (window: BrowserWindow) => void;
  readonly getCarrierPanelState: (window: BrowserWindow) => PetCarrierMode;
  readonly getCarrierChatPanelHeight: (window: BrowserWindow) => number | undefined;
}

export interface PetWindowContextMenuAction {
  readonly label: string;
  readonly click: () => void;
  /** Persistent user-owned companion: gets the full consumer menu. */
  readonly companion?: boolean;
  readonly petId?: string;
  readonly focusSessionWindow?: () => void;
}

export type PetWindowContextMenuInstaller = (
  window: BrowserWindow,
  action: PetWindowContextMenuAction,
  shouldUseLayerShellBackend: () => boolean,
) => void;

const defaultPetWindowSurfacePort: PetWindowSurfacePort = {
  bindCarrierSurface: () => {},
  getCarrierPanelState: () => "collapsed",
  getCarrierChatPanelHeight: () => undefined,
};

let petWindowSurfacePort: PetWindowSurfacePort = defaultPetWindowSurfacePort;
let petWindowContextMenuInstaller: PetWindowContextMenuInstaller | null = null;

export function getPetWindowSurfacePort(): PetWindowSurfacePort {
  return petWindowSurfacePort;
}

export function getPetWindowContextMenuInstaller(): PetWindowContextMenuInstaller | null {
  return petWindowContextMenuInstaller;
}

/** Register the carrier surface port without importing chat modules downward. */
export function setPetWindowSurfacePort(port: PetWindowSurfacePort | null): () => void {
  const nextPort = port ?? defaultPetWindowSurfacePort;
  petWindowSurfacePort = nextPort;
  return () => {
    if (petWindowSurfacePort === nextPort) {
      petWindowSurfacePort = defaultPetWindowSurfacePort;
    }
  };
}

/** Register the context menu installer without creating an import cycle. */
export function setPetWindowContextMenuInstaller(installer: PetWindowContextMenuInstaller | null): () => void {
  petWindowContextMenuInstaller = installer;
  return () => {
    if (petWindowContextMenuInstaller === installer) {
      petWindowContextMenuInstaller = null;
    }
  };
}

export type PendingPetContentCommit = {
  token: string;
  sequence: number;
  presentationId: string | null;
  outfitId: string | null;
  render: PetContentRender;
  commit: () => void;
};

export type PetWindowShapeState = {
  scale: PetScaleValue;
  hasBubble: boolean;
  hasPinned: boolean;
  hasMediaBubble: boolean;
  hasReviewableBubble?: boolean;
};

/** Tells the pet document which way the pet is walking. */
export interface PetMotionPublisher {
  /** A stroll announces its walk up front; `passes` is how many whole strides Motion artwork takes. */
  beginStroll(direction: "left" | "right", passes?: number): void;
  endStroll(): void;
}

export interface PetWindowRecord {
  motionPublisher?: PetMotionPublisher;
  renderCache?: string;
  loadChain?: Promise<void>;
  documentStorage?: ReturnType<typeof createPetWindowDocumentStorage>;
  loadSequence: number;
  focusPolicy?: boolean;
  showCoordinator?: PetWindowShowCoordinator;
  layerShellBackend: boolean;
  x11MapLifecycle?: PetWindowX11MapLifecycle;
  spriteGeometry?: { width: number; height: number };
  motionLayout?: MotionLayout;
  shapeState?: PetWindowShapeState;
  /** Where the pet's signs currently draw; Linux clips drawing outside its shape. */
  signArea?: PetShapeRectangle;
  /** Where the pet document put its speech bubble or chat: distance from the window bottom (DIP). */
  measuredOverlayBottom?: number;
  measuredPinnedHud?: { readonly lift: number; readonly hudHeight?: number };
  bodyState?: ReturnType<typeof createPetBodyState>;
  fetchObservers?: Set<() => void>;
  committedFetchRevision?: string;
  bodyVisibility?: ReturnType<typeof createPetBodyVisibility>;
  isCompanionBodyWindow: boolean;
  outfitRefresh?: { petId: string; reason: "manual" | "scheduled"; retry: boolean };
  requestedMotionAsset?: string;
  resetBodyReady?: () => void;
  bodyReady: boolean;
  classicReactionState?: UniversalSpriteState;
  classicCommittedRender?: PetContentRender;
  companionPresentation?: { companionId: string; adapter: ReturnType<typeof createWindowCompanionPresentation> };
  companionPresentationBlocks?: { drag: boolean; activity: boolean; fetch: Set<symbol> };
  pendingContentCommit?: PendingPetContentCommit;
  loggedWaylandTopmost: boolean;
}

const petWindowRecords = new WeakMap<BrowserWindow, PetWindowRecord>();

/** All live pet windows participating in shared carrier/always-on-top lifecycles. */
export const trackedPetWindows = new Set<BrowserWindow>();

export function getPetWindowRecord(window: BrowserWindow): PetWindowRecord | undefined {
  return petWindowRecords.get(window);
}

export function ensurePetWindowRecord(window: BrowserWindow): PetWindowRecord {
  let record = petWindowRecords.get(window);
  if (!record) {
    record = {
      loadSequence: 0,
      layerShellBackend: false,
      isCompanionBodyWindow: false,
      bodyReady: false,
      loggedWaylandTopmost: false,
    };
    petWindowRecords.set(window, record);
  }
  return record;
}

export function notifyPetFetchChanged(window: BrowserWindow): void {
  const observers = petWindowRecords.get(window)?.fetchObservers;
  if (!observers) return;
  for (const listener of observers) listener();
}

/**
 * Returns true when Electron is effectively running on the native Wayland
 * backend (ozone-platform=wayland). Under x11/XWayland this returns false
 * even on a Wayland session, because the positioning and z-order APIs work.
 *
 * Must be called after app is ready (after main.ts has appended the switch).
 * Cached on first call so window-creation cost is negligible.
 */
let _effectiveWaylandBackendCache: boolean | undefined;
export function isEffectiveWaylandBackend(): boolean {
  if (_effectiveWaylandBackendCache !== undefined) return _effectiveWaylandBackendCache;
  // Delegate to the pure, Electron-free decision in wayland-backend.ts so the
  // exact production logic is unit-testable without importing this module.
  const result = computeEffectiveWaylandBackend(
    process.platform,
    app.commandLine.getSwitchValue("ozone-platform"),
    process.env.XDG_SESSION_TYPE,
    process.env.WAYLAND_DISPLAY,
  );
  _effectiveWaylandBackendCache = result;
  return result;
}

export function _resetEffectiveWaylandBackendCache(): void {
  _effectiveWaylandBackendCache = undefined;
}

/**
 * Whether the experimental native Wayland layer-shell backend should carry pet
 * windows. Opt-in via `OPENPETS_NATIVE_WAYLAND=1` and only when the native
 * helper binary is present. See `wayland-layer-backend.ts`.
 */
export function shouldUseLayerShellBackend(): boolean {
  return isLayerShellBackendRequested(process.platform, process.env) && isLayerShellHelperAvailable();
}

/**
 * Whether to use Wayland native window-move drag instead of the manual
 * setBounds drag path. Under x11/XWayland the manual path works correctly.
 * In layer-shell mode the pet is dragged by the native helper (which moves
 * the overlay surface directly), so the renderer must not participate in the
 * manual setBounds drag either — it would fight the helper's own motion.
 */
export function shouldUseWaylandNativePetDrag(): boolean {
  return isEffectiveWaylandBackend() || shouldUseLayerShellBackend();
}
