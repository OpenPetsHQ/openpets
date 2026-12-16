import { app, BrowserWindow, ipcMain, screen, type IpcMainEvent } from "electron";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

import { getAppStateSnapshot, getPetThrowPhysics, type HudScaleValue, type PetScaleValue } from "./app-state.js";
import { clampToNearestDisplayIfOffscreen, clampToVisibleWorkArea, defaultPetWindowSize, getDefaultPetInitialPosition, isCrossDisplayRoamingEnabled, type Point, type WindowSize } from "./display.js";
import { t } from "./i18n/index.js";
import { debug, error as logError, info, warn } from "./logger.js";
import { defaultPetSprite, type PetMotionState, type UniversalSpriteState } from "@open-pets/pet-format/animation";
import { computeEffectiveWaylandBackend, isLayerShellBackendRequested, shouldPetWindowBeFocusable } from "./wayland-backend.js";
import { adoptPetWindowForLayerShell, isLayerShellHelperAvailable } from "./wayland-layer-backend.js";
import { isLatestPetRenderSequence } from "./pet-render-lifecycle.js";
import { calculatePetInteractiveShape } from "./pet-window-shape.js";
import { toCollapsedPosition } from "./default-pet-chat-geometry.js";
import { isExpandedCarrierState, type PetCarrierMode } from "./pet-carrier-surface.js";

import type { AgentPetWindowOptions, PetContentRender, PetPluginBubbles, PetShowMediaOptions, PetStatusBadgeReaction, PetTransientDisplay, PetWindowAudioPayload, PetWindowInteractionHooks, PetWindowSpeechCompletion } from "./pet-window-types.js";
import { bubbleHasMediaPreview, createBubbleMarkup, createDefaultPetRenderContent, createInstalledPetRender, createPersistentPetRenderContent } from "./pet-window-render.js";
import { registerPetGazeWindow, resetPetGazeWindow, setPetGazeDragging, setPetGazeMotionState, setPetGazePluginOverride, setPetGazeReactionState, setPetGazeRendererReady, setPetGazeScale, suspendPetGazeForMovement, updatePetGazeConfiguration } from "./pet-window-gaze.js";
import { installPetWindowInteraction, recoverPetMouseInterop } from "./pet-window-interaction.js";
import { isPetHiddenForFullscreen, registerPetWindowForFullscreenHiding } from "./pet-fullscreen-hiding.js";
import { beginPetWindowX11MapLifecycle, type PetWindowX11MapLifecycle } from "./x11-pet-window-state.js";
import { createPetWindowShowCoordinator, type PetWindowShowCoordinator } from "./pet-window-show-coordinator.js";
import { finishPetActivitySpeech, movePetActivityWindow, preparePetActivityRender, registerPetActivityWindow, setPetActivityPluginOverride, setPetActivityReactionOverride, setPetActivityReducedMotion, setPetActivityScale, startPetActivitySpeech, updatePetActivityBody, updatePetActivityRender } from "./pet-activities.js";
import { getPetWindowScaleOverride, rememberPetWindowScaleOverride, restorePetWindowScaleOverride } from "./pet-window-scale-override.js";
import { calculateMotionLayout, type MotionLayout } from "./pet-motion-layout.js";
import { petBodyChannels } from "./pet-body-contract.js";
import type { MotionAppearance } from "./pet-body-contract.js";
import { petContentCommittedChannel, registerPetBodyWindowCleanup } from "./pet-window-body-cleanup.js";
import { createPetBodyState, createPetBodyVisibility, isCurrentPetContentCommit, readPetMotionPreference, updateLoadedPetDocument } from "./pet-body-state.js";
import { releaseSupersededWindowSnapshots, releaseWindowSnapshots, retainWindowSnapshot } from "./pet-motion-snapshot.js";
import type { OpenPetsReaction } from "./local-ipc-protocol.js";
import { commitRenderedOutfit, failOutfitRequest, forgetOutfitWindow, getRenderedOutfits, noteOutfitRequest } from "./pet-wardrobe-render-state.js";
import { createPetWindowDocumentStorage } from "./pet-window-document-storage.js";
import type { CompanionActionId, CompanionActionStatus, CompanionState } from "@open-pets/plugin-sdk/companion";
import type { ResolvedCompanionAppearance } from "@open-pets/pet-format/companion";
import { PetActivityAssetCache } from "./pet-activity-asset-cache.js";
import { createWindowCompanionPresentation } from "./pet-window-companion-presentation.js";
import type { PresentationClock, PresentationOwnerToken } from "./companion-presentation.js";
import { motionSetWindowResting } from "./pet-motion-engine.js";

export type { AgentPetWindowOptions, PetContentRender, PetPluginBubbles, PetShowMediaOptions, PetStatusBadgeReaction, PetTransientDisplay, PetWindowAudioPayload, PetWindowInteractionHooks, PetWindowSpeechCompletion } from "./pet-window-types.js";
export { createPetBodyMarkup, pluginBubblesCacheKey } from "./pet-window-render.js";
export { refreshPetGazePreference } from "./pet-window-gaze.js";
export { clearTransientReaction, getTransientReactionAnimationMs, mergePetTransientDisplay, preparePetTransientDisplay } from "./pet-transient-policy.js";
export { getTransientDisplayDurationMs } from "./pet-transient-duration.js";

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

const petWindowRenderCache = new WeakMap<BrowserWindow, string>();
let petWindowSpeechSequence = 0;

const windowLoadChains = new WeakMap<BrowserWindow, Promise<void>>();
const windowDocumentStorage = new WeakMap<BrowserWindow, ReturnType<typeof createPetWindowDocumentStorage>>();
const windowLoadSequences = new WeakMap<BrowserWindow, number>();
const petWindowFocusPolicy = new WeakMap<BrowserWindow, boolean>();
const petWindowShowCoordinators = new WeakMap<BrowserWindow, PetWindowShowCoordinator>();
const petWindowLayerShellBackends = new WeakMap<BrowserWindow, boolean>();
const petWindowX11MapLifecycles = new WeakMap<BrowserWindow, PetWindowX11MapLifecycle>();
const petWindowSpriteGeometry = new WeakMap<BrowserWindow, { width: number; height: number }>();
const petWindowMotionLayout = new WeakMap<BrowserWindow, MotionLayout>();
const petWindowShapeState = new WeakMap<BrowserWindow, { scale: PetScaleValue; hasBubble: boolean; hasPinned: boolean; hasMediaBubble: boolean }>();
const bodyStates = new WeakMap<BrowserWindow, ReturnType<typeof createPetBodyState>>();
const fetchObservers = new WeakMap<BrowserWindow, Set<() => void>>();
const committedFetchRevision = new WeakMap<BrowserWindow, string>();
const bodyVisibility = new WeakMap<BrowserWindow, ReturnType<typeof createPetBodyVisibility>>();
/** Persistent companion windows; preferred over temporary windows of the same pet. */
const companionBodyWindows = new WeakSet<BrowserWindow>();
const outfitRefresh = new WeakMap<BrowserWindow, { petId: string; reason: "manual" | "scheduled"; retry: boolean }>();
const requestedMotionAssets = new WeakMap<BrowserWindow, string>();
let systemPetBodiesSuspended = false;
const resetBodyReady = new WeakMap<BrowserWindow, () => void>();
const bodyReady = new WeakSet<BrowserWindow>();
const classicReactionStates = new WeakMap<BrowserWindow, UniversalSpriteState>();
const classicCommittedRenders = new WeakMap<BrowserWindow, PetContentRender>();
const semanticActivityAssets = new PetActivityAssetCache();
const companionPresentations = new WeakMap<BrowserWindow, { companionId: string; adapter: ReturnType<typeof createWindowCompanionPresentation> }>();
const companionPresentationBlocks = new WeakMap<BrowserWindow, { drag: boolean; activity: boolean; fetch: Set<symbol> }>();
const presentationClock: PresentationClock = {
  now: Date.now,
  setTimeout: (callback, delay) => setTimeout(callback, delay),
  clearTimeout: (timer) => clearTimeout(timer as NodeJS.Timeout),
};
const pendingContentCommit = new WeakMap<BrowserWindow, { token: string; sequence: number; presentationId: string | null; outfitId: string | null; render: PetContentRender; commit: () => void }>();

function installPetBodyState(window: BrowserWindow): void {
  const contents = window.webContents;
  const windowId = window.id;
  let ready = false;
  const state = createPetBodyState((snapshot) => {
    if (ready && !window.isDestroyed() && !contents.isDestroyed()) contents.send(petBodyChannels.state, snapshot);
  }, (appearance, outcome) => {
    const petId = appearance.assets.metadata.id;
    if (outcome === "started") {
      if (committedFetchRevision.get(window) !== appearance.presentationId) {
        committedFetchRevision.set(window, appearance.presentationId);
        notifyPetFetchChanged(window);
      }
      companionPresentations.get(window)?.adapter.committed(appearance.presentationId);
      releaseSupersededWindowSnapshots(window, appearance.assets.snapshotId);
      commitRenderedOutfit(windowId, petId, appearance.presentationId);
    } else {
      failOutfitRequest(windowId, petId, appearance.presentationId, outcome);
    }
  }, (body) => updatePetActivityBody(window, body));
  bodyStates.set(window, state);
  const visibility = createPetBodyVisibility(systemPetBodiesSuspended, (suspended, details) => {
    debug("pet.window", "body visibility changed", { windowId, ...details, suspended });
    if (suspended) companionPresentations.get(window)?.adapter.invalidate();
    state.setSuspended(suspended);
    if (!suspended) companionPresentations.get(window)?.adapter.recover(false);
  });
  bodyVisibility.set(window, visibility);
  const onShow = () => {
    if (petWindowLayerShellBackends.get(window) !== true && !window.isDestroyed()) {
      visibility.syncNative(() => ({ visible: window.isVisible(), minimized: window.isMinimized() }), "native-show");
    }
  };
  const onHide = () => {
    if (petWindowLayerShellBackends.get(window) !== true && !window.isDestroyed()) {
      visibility.syncNative(() => ({ visible: window.isVisible(), minimized: window.isMinimized() }), "native-hide");
    }
  };
  window.on("show", onShow);
  window.on("hide", onHide);
  const onReady = (event: IpcMainEvent) => {
    if (event.sender !== contents || ready) return;
    ready = true;
    bodyReady.add(window);
    companionPresentations.get(window)?.adapter.recover(true);
    state.ready();
    if (state.semanticState() !== null) contents.send("openpets:pet-reaction-state", "idle");
  };
  const onResult = (event: IpcMainEvent, result: unknown) => {
    if (event.sender === contents) state.result(result);
  };
  const onPreference = (event: IpcMainEvent, payload: unknown) => {
    const reducedMotion = readPetMotionPreference(payload, ready && event.sender === contents, state.isCurrentEpoch);
    if (reducedMotion !== null) setPetActivityReducedMotion(window, reducedMotion);
  };
  const onContentCommitted = (event: IpcMainEvent, payload: unknown) => {
    if (event.sender !== contents || !payload || typeof payload !== "object") return;
    const pending = pendingContentCommit.get(window);
    if (!pending || !isCurrentPetContentCommit(pending, windowLoadSequences.get(window), payload)) return;
    pendingContentCommit.delete(window);
    pending.commit();
    if (!pending.render.motion) {
      applyPetBodyRender(window, pending.render);
      commitClassicCompanionAppearance(window, pending.render);
      releaseWindowSnapshots(window);
      commitRenderedOutfit(windowId, pending.render.renderedPetId, classicPresentationId(pending.render));
    }
  };
  const onNavigation = () => {
    setPetActivityReducedMotion(window, null);
    if (!ready) return;
    ready = false;
    bodyReady.delete(window);
    companionPresentations.get(window)?.adapter.invalidate();
    pendingContentCommit.delete(window);
    state.documentLost();
  };
  resetBodyReady.set(window, onNavigation);
  ipcMain.on(petBodyChannels.ready, onReady);
  ipcMain.on(petBodyChannels.result, onResult);
  ipcMain.on(petBodyChannels.preference, onPreference);
  ipcMain.on(petContentCommittedChannel, onContentCommitted);
  contents.on("did-start-loading", onNavigation);
  contents.on("render-process-gone", onNavigation);
  registerPetBodyWindowCleanup({
    window, contents, ipc: ipcMain,
    ready: onReady, result: onResult, preference: onPreference, contentCommitted: onContentCommitted,
    navigation: onNavigation, show: onShow, hide: onHide,
    forgetState: () => {
      companionPresentations.get(window)?.adapter.dispose();
      companionPresentations.delete(window);
      companionPresentationBlocks.delete(window);
      state.cancelAllFiniteActions();
      bodyStates.delete(window);
      fetchObservers.delete(window);
      committedFetchRevision.delete(window);
      bodyVisibility.delete(window);
      resetBodyReady.delete(window);
      pendingContentCommit.delete(window);
      bodyReady.delete(window);
      classicReactionStates.delete(window);
      classicCommittedRenders.delete(window);
      outfitRefresh.delete(window);
      requestedMotionAssets.delete(window);
      forgetOutfitWindow(windowId);
    },
    releaseSnapshots: () => releaseWindowSnapshots(window),
  });
}

export function suspendPetBodies(suspended: boolean): void {
  systemPetBodiesSuspended = suspended;
  for (const window of trackedPetWindows) {
    bodyVisibility.get(window)?.setSystemSuspended(suspended);
  }
}

/** Called once at semantic ingress, never by transient presentation expiry. */
export function applyPetBodyReaction(window: BrowserWindow, reaction: OpenPetsReaction): void {
  bodyStates.get(window)?.react(reaction);
}

/** Returns only the document's actually presented appearance, never a pending render. */
export function getCommittedCompanionAppearance(window: BrowserWindow, companionId: string): ResolvedCompanionAppearance | null {
  if (window.isDestroyed() || window.webContents.isDestroyed() || !bodyReady.has(window) || !bodyVisibility.get(window)?.isAvailable()) return null;
  return bodyStates.get(window)?.committedAppearance(companionId) ?? null;
}

export function getCompanionPresentation(window: BrowserWindow, companionId: string) {
  const existing = companionPresentations.get(window);
  if (existing) {
    if (existing.companionId !== companionId) throw new Error("Pet window already belongs to a different companion.");
    return existing.adapter.engine;
  }
  if (window.isDestroyed() || !bodyStates.has(window)) throw new Error("Pet window is unavailable.");
  const adapter = createWindowCompanionPresentation(companionId, {
    capabilities: () => getCommittedCompanionAppearance(window, companionId)?.capabilities ?? { available: false },
    applyWinningState: (state) => setCompanionSemanticState(window, state),
    startFiniteAction: (id, action, revision, onTerminal) => startCompanionFiniteAction(window, id, action, revision, onTerminal),
    cancelFiniteAction: (id) => cancelCompanionFiniteAction(window, id),
  }, presentationClock, (operation, failure) => {
    logError("pet.window", "companion presentation delivery failed", {
      windowId: window.id, companionId, operation, error: failure instanceof Error ? failure.message : String(failure),
    });
  });
  const current = getCommittedCompanionAppearance(window, companionId);
  if (current) adapter.committed(current.capabilities.appearanceRevision);
  companionPresentations.set(window, { companionId, adapter });
  const blocks = companionPresentationBlocks.get(window);
  if (blocks?.drag) adapter.setDragBlocked(true);
  if (blocks?.activity || blocks?.fetch.size) adapter.setActivityBlocked(true);
  return adapter.engine;
}

function setCompanionPresentationBlocked(window: BrowserWindow, kind: "drag" | "activity", blocked: boolean): void {
  const state = companionPresentationBlocks.get(window) ?? { drag: false, activity: false, fetch: new Set<symbol>() };
  state[kind] = blocked;
  companionPresentationBlocks.set(window, state);
  const adapter = companionPresentations.get(window)?.adapter;
  if (kind === "drag") adapter?.setDragBlocked(blocked);
  else adapter?.setActivityBlocked(state.activity || state.fetch.size > 0);
}

export function invalidateCompanionPresentationOwner(owner: PresentationOwnerToken): void {
  for (const window of trackedPetWindows) {
    companionPresentations.get(window)?.adapter.engine.invalidateOwner(owner);
  }
}

export function setCompanionSemanticState(window: BrowserWindow, state: CompanionState | null): void {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return;
  const body = bodyStates.get(window);
  if (!body) return;
  body.setSemanticState(state);
  motionSetWindowResting(window, state === "resting");
  if (bodyReady.has(window)) {
    window.webContents.send("openpets:pet-reaction-state", state === null ? classicReactionStates.get(window) ?? "idle" : "idle");
  }
}

export function startCompanionFiniteAction(
  window: BrowserWindow,
  requestId: string,
  actionId: CompanionActionId,
  appearanceRevision: string,
  onTerminal: (status: Extract<CompanionActionStatus, "completed" | "cancelled" | "failed" | "unsupported">) => void,
): void {
  const body = bodyStates.get(window);
  if (!body || window.isDestroyed() || window.webContents.isDestroyed()
    || !bodyReady.has(window) || !bodyVisibility.get(window)?.isAvailable()) {
    onTerminal("cancelled");
    return;
  }
  const render = classicCommittedRenders.get(window);
  body.startFiniteAction(requestId, actionId, appearanceRevision, onTerminal, async (animation) => {
    const petPackage = render?.petPackage;
    const assets = render?.classicActivityAssets;
    if (!render || !assets || petPackage?.format !== "classic") throw new Error("Committed Classic activity artwork is unavailable.");
    const activity = petPackage.metadata.activities?.find((entry) => actionId === `pet:${petPackage.metadata.id}:${entry.id}`);
    const version = activity && assets.versions[activity.id];
    if (!activity || !version) throw new Error("Committed Classic activity artwork is unavailable.");
    const bytes = await semanticActivityAssets.readPinned(assets.directory, { ...activity, ...animation }, assets.packageVersion, version);
    return { imageUrl: `data:image/webp;base64,${bytes.toString("base64")}`, scale: getPetWindowScaleOverride(window) ?? render.petScale };
  });
}

export function cancelCompanionFiniteAction(window: BrowserWindow, requestId: string): void {
  bodyStates.get(window)?.cancelFiniteAction(requestId);
}

function notifyPetFetchChanged(window: BrowserWindow): void {
  for (const listener of fetchObservers.get(window) ?? []) listener();
}

export function observePetFetchChanges(window: BrowserWindow, listener: () => void): () => void {
  const observers = fetchObservers.get(window) ?? new Set<() => void>();
  observers.add(listener);
  fetchObservers.set(window, observers);
  return () => { observers.delete(listener); };
}

export function getPetFetchBody(window: BrowserWindow) {
  if (window.isDestroyed() || window.webContents.isDestroyed() || !bodyReady.has(window)
    || !bodyVisibility.get(window)?.isAvailable()) return null;
  return bodyStates.get(window)?.committedMotionAppearance() ?? null;
}

export function acquirePetFetchBlocking(window: BrowserWindow): () => void {
  const state = companionPresentationBlocks.get(window) ?? { drag: false, activity: false, fetch: new Set<symbol>() };
  const token = Symbol("fetch presentation");
  state.fetch.add(token);
  companionPresentationBlocks.set(window, state);
  companionPresentations.get(window)?.adapter.setActivityBlocked(true);
  return () => {
    if (!state.fetch.delete(token)) return;
    if (companionPresentationBlocks.get(window) === state) {
      companionPresentations.get(window)?.adapter.setActivityBlocked(state.activity || state.fetch.size > 0);
    }
  };
}

export function startPetFetchBodyStage(window: BrowserWindow, id: string, stage: NonNullable<import("./pet-body-contract.js").PetBodyInput["fetchAction"]>["stage"], revision: string, callback: (outcome: "started" | "completed" | "cancelled" | "failed") => void): void {
  const body = bodyStates.get(window);
  if (!body || !getPetFetchBody(window)) { callback("cancelled"); return; }
  body.startFetchAction(id, stage, revision, callback);
}

export function cancelPetFetchBodyStage(window: BrowserWindow, id: string): void {
  bodyStates.get(window)?.cancelFetchAction(id);
}

export function measurePetFetchBody(window: BrowserWindow, signal?: AbortSignal): Promise<{ x: number; y: number; width: number; height: number; flipped: boolean }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error("Pet body measurement cancelled.")); return; }
    if (window.isDestroyed() || window.webContents.isDestroyed() || !bodyReady.has(window)) {
      reject(new Error("Pet body is unavailable."));
      return;
    }
    const token = randomUUID();
    const contents = window.webContents;
    const cleanup = () => {
      clearTimeout(timer);
      ipcMain.off("openpets:pet-fetch-measured", receive);
      contents.off("did-start-loading", lost);
      contents.off("render-process-gone", lost);
      window.off("closed", lost);
      signal?.removeEventListener("abort", cancelled);
    };
    const lost = () => { cleanup(); reject(new Error("Pet body was lost during measurement.")); };
    const cancelled = () => { cleanup(); reject(new Error("Pet body measurement cancelled.")); };
    const timer = setTimeout(() => { cleanup(); reject(new Error("Pet body measurement timed out.")); }, 3000);
    const receive = (event: IpcMainEvent, payload: unknown) => {
      if (event.sender !== contents || !payload || typeof payload !== "object" || !("token" in payload) || payload.token !== token) return;
      cleanup();
      if (!("x" in payload) || typeof payload.x !== "number" || !Number.isFinite(payload.x)
        || !("y" in payload) || typeof payload.y !== "number" || !Number.isFinite(payload.y)
        || !("width" in payload) || typeof payload.width !== "number" || !Number.isFinite(payload.width) || payload.width <= 0
        || !("height" in payload) || typeof payload.height !== "number" || !Number.isFinite(payload.height) || payload.height <= 0
        || !("flipped" in payload) || typeof payload.flipped !== "boolean") {
        reject(new Error("Pet body measurement is invalid."));
        return;
      }
      resolve({ x: payload.x, y: payload.y, width: payload.width, height: payload.height, flipped: payload.flipped });
    };
    ipcMain.on("openpets:pet-fetch-measured", receive);
    contents.once("did-start-loading", lost);
    contents.once("render-process-gone", lost);
    window.once("closed", lost);
    signal?.addEventListener("abort", cancelled, { once: true });
    try { contents.send("openpets:pet-fetch-measure", { token }); }
    catch (error) { cleanup(); reject(error); }
  });
}

function commitClassicCompanionAppearance(window: BrowserWindow, render: PetContentRender): void {
  if (!render.petPackage || !render.appearanceKey) return;
  classicCommittedRenders.set(window, render);
  bodyStates.get(window)?.commitClassicAppearance(render.petPackage, render.renderedOutfitId, render.appearanceKey);
  const entry = companionPresentations.get(window);
  const appearance = entry && bodyStates.get(window)?.committedAppearance(entry.companionId);
  if (appearance) entry?.adapter.committed(appearance.capabilities.appearanceRevision);
}

function applyPetBodyRender(window: BrowserWindow, render: PetContentRender, appearance?: MotionAppearance): void {
  const state = bodyStates.get(window);
  if (!state) return;
  state.setPaused(render.paused);
  if (appearance) state.publishMotionAppearance(appearance);
  else if (!render.motion) state.clearMotion();
}

/** Mark one explicit wardrobe refresh for each matching live pet window. */
export function markOutfitRefresh(petId: string, reason: "manual" | "scheduled", retry: boolean): void {
  const ids = new Set(getRenderedOutfits(petId).map((entry) => entry.windowId));
  for (const window of trackedPetWindows) {
    if (!window.isDestroyed() && ids.has(window.id)) outfitRefresh.set(window, { petId, reason, retry });
  }
}

function preparePetAppearance(window: BrowserWindow, render: PetContentRender): MotionAppearance | undefined {
  if (!render.motion) return undefined;
  const state = bodyStates.get(window);
  if (!state) return undefined;
  const marker = outfitRefresh.get(window);
  const previous = requestedMotionAssets.get(window);
  const reason = marker?.petId === render.renderedPetId
    ? marker.reason
    : previous === undefined ? "initial" : previous !== render.motion.snapshotId ? "replacement" : "manual";
  const isMarked = marker?.petId === render.renderedPetId;
  const appearance = state.prepareMotionAppearance(render.motion, render.renderedOutfitId, reason, isMarked && marker?.retry === true, isMarked && marker?.reason === "manual");
  if (marker?.petId === render.renderedPetId) outfitRefresh.delete(window);
  requestedMotionAssets.set(window, render.motion.snapshotId);
  retainWindowSnapshot(window, appearance.assets);
  noteOutfitRequest(window.id, render.renderedPetId, appearance.outfitId, appearance.presentationId, !window.isVisible(), companionBodyWindows.has(window));
  return appearance;
}

function classicPresentationId(render: PetContentRender): string {
  return `classic:${render.renderedPetId}:${render.renderedOutfitId}`;
}

function noteClassicOutfit(window: BrowserWindow, render: PetContentRender): void {
  if (!render.motion) {
    outfitRefresh.delete(window);
    requestedMotionAssets.delete(window);
    noteOutfitRequest(window.id, render.renderedPetId, render.renderedOutfitId, classicPresentationId(render), !window.isVisible(), companionBodyWindows.has(window));
  }
}

function rememberPetRenderGeometry(window: BrowserWindow, render: PetContentRender): void {
  const previous = petWindowMotionLayout.get(window);
  if (JSON.stringify(previous?.input ?? null) !== JSON.stringify(render.motionLayout?.input ?? null)) notifyPetFetchChanged(window);
  const geometry = render.motion?.metadata.geometry;
  if (geometry) petWindowSpriteGeometry.set(window, { width: geometry.width / geometry.pixelsPerUnit, height: geometry.height / geometry.pixelsPerUnit });
  else petWindowSpriteGeometry.delete(window);
  if (render.motionLayout) petWindowMotionLayout.set(window, render.motionLayout);
  else petWindowMotionLayout.delete(window);
}

const petWindowMeasuredPinnedHud = new WeakMap<BrowserWindow, { readonly lift: number; readonly hudHeight?: number }>();
let pinnedHudLayoutListenerInstalled = false;

function ensurePinnedHudLayoutListener(): void {
  if (pinnedHudLayoutListenerInstalled) return;
  pinnedHudLayoutListenerInstalled = true;
  ipcMain.on("openpets:pet-pinned-hud-layout", (event, payload: unknown) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    if (!senderWindow || senderWindow.isDestroyed() || !trackedPetWindows.has(senderWindow)) return;
    if (typeof payload !== "object" || payload === null) return;
    const rawLift = (payload as { lift?: unknown }).lift;
    const rawHudHeight = (payload as { hudHeight?: unknown }).hudHeight;
    if (rawLift === null || rawLift === undefined) {
      if (!petWindowMeasuredPinnedHud.has(senderWindow)) return;
      petWindowMeasuredPinnedHud.delete(senderWindow);
    } else if (typeof rawLift === "number" && Number.isFinite(rawLift) && rawLift >= 0 && rawLift <= 200) {
      const lift = Math.round(rawLift);
      const hudHeight = typeof rawHudHeight === "number" && Number.isFinite(rawHudHeight) && rawHudHeight > 0 && rawHudHeight <= 400
        ? Math.ceil(rawHudHeight)
        : undefined;
      const previous = petWindowMeasuredPinnedHud.get(senderWindow);
      if (previous && previous.lift === lift && previous.hudHeight === hudHeight) return;
      petWindowMeasuredPinnedHud.set(senderWindow, { lift, hudHeight });
    } else {
      return;
    }
    const shapeState = petWindowShapeState.get(senderWindow);
    if (shapeState && process.platform === "linux") {
      applyLinuxPetWindowShape(senderWindow, shapeState.scale, shapeState.hasBubble, shapeState.hasPinned, shapeState.hasMediaBubble);
    }
  });
}

function currentMotionLayout(window: BrowserWindow): MotionLayout | undefined {
  const committed = petWindowMotionLayout.get(window);
  if (!committed) return undefined;
  const requestedScale = getPetWindowScaleOverride(window) ?? committed.input.requestedScale;
  const shapeState = petWindowShapeState.get(window);
  const measured = shapeState?.hasPinned ? petWindowMeasuredPinnedHud.get(window) : undefined;
  return calculateMotionLayout({
    ...committed.input,
    requestedScale,
    ...(measured ? { hitboxBottomInset: measured.lift } : {}),
  });
}

/** All live pet windows participating in the shared always-on-top contract. */
const trackedPetWindows = new Set<BrowserWindow>();
const loggedWaylandTopmost = new WeakSet<BrowserWindow>();
let petWindowAlwaysOnTopTimer: NodeJS.Timeout | null = null;
let petWindowOverlaySuppressed = false;

export function setPetWindowOverlaySuppressed(suppressed: boolean): void {
  petWindowOverlaySuppressed = suppressed;
  reassertAllPetWindows();
}

function reassertAllPetWindows(): void {
  for (const candidate of [...trackedPetWindows]) {
    if (candidate.isDestroyed()) {
      trackedPetWindows.delete(candidate);
      continue;
    }
    if (!candidate.isVisible()) continue;
    applyPetAlwaysOnTop(candidate);
  }
}

function ensurePetWindowAlwaysOnTopTimer(): void {
  if (petWindowAlwaysOnTopTimer) return;
  const cadence = process.platform === "win32" ? 1_000 : 2_000;
  petWindowAlwaysOnTopTimer = setInterval(() => {
    for (const candidate of [...trackedPetWindows]) {
      if (candidate.isDestroyed()) trackedPetWindows.delete(candidate);
    }
    reassertAllPetWindows();
    if (trackedPetWindows.size === 0 && petWindowAlwaysOnTopTimer) {
      clearInterval(petWindowAlwaysOnTopTimer);
      petWindowAlwaysOnTopTimer = null;
    }
  }, cadence);
  petWindowAlwaysOnTopTimer.unref?.();
}
export { isPetWindowDragging, recoverPetMouseInterop, subscribePetWindowSpeechCompletion, subscribePetWindowSpeechStart } from "./pet-window-interaction.js";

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
 * Whether to use Wayland native window-move drag instead of the manual
 * setBounds drag path.  Under x11/XWayland the manual path works correctly.
 * In layer-shell mode the pet is dragged by the native helper (which moves
 * the overlay surface directly), so the renderer must not participate in the
 * manual setBounds drag either — it would fight the helper's own motion.
 */
export function shouldUseWaylandNativePetDrag(): boolean {
  return isEffectiveWaylandBackend() || shouldUseLayerShellBackend();
}

export function createAgentPetWindow(options: AgentPetWindowOptions, dismissToken?: string): BrowserWindow {
  return createExplicitPetWindow(options, false, dismissToken);
}

export function createPersistentPetWindow(options: AgentPetWindowOptions, dismissToken?: string): BrowserWindow {
  return createExplicitPetWindow(options, true, dismissToken);
}

function createExplicitPetWindow(options: AgentPetWindowOptions, persistent: boolean, dismissToken?: string): BrowserWindow {
  const window = createBasePetWindow(
    `OpenPets — ${options.displayName}`,
    options.position,
    {},
    (fallbackPosition, wasVisible) => {
      // layer-shell backend failed asynchronously — rebuild as a normal window
      // at the pet's latest tracked position, not its original spawn point.
      info("pet.window", "layer-shell failed; rebuilding agent pet as a normal window", { petId: options.petId, position: fallbackPosition, wasVisible });
      const replacement = createBasePetWindowWithMode(`OpenPets — ${options.displayName}`, fallbackPosition, {}, false);
      installAgentPetWindow(replacement, options, persistent, dismissToken);
      options.onWindowReplaced?.(replacement);
      if (wasVisible) showPetWindowInactive(replacement);
    },
  );
  if (!window.isDestroyed()) installAgentPetWindow(window, options, persistent, dismissToken);
  return window;
}

function installAgentPetWindow(window: BrowserWindow, options: AgentPetWindowOptions, persistent: boolean, dismissToken?: string): void {
  if (persistent) {
    petWindowSurfacePort.bindCarrierSurface(window);
    companionBodyWindows.add(window);
  }
  installPetBodyState(window);
  if (options.nativeActivities !== false) {
    registerPetActivityWindow(window, persistent ? () => {
      const state = petWindowSurfacePort.getCarrierPanelState(window);
      return isExpandedCarrierState(state) || state === "compact-chat"
        ? "This pet is busy with an interaction."
        : null;
    } : undefined, (blocked) => setCompanionPresentationBlocked(window, "activity", blocked));
  }
  info("pet.window", "agent window create", { windowId: window.id, petId: options.petId, displayName: options.displayName, position: options.position, hasDisplay: Boolean(options.display), badge: options.badge });
  installPetWindowInteraction(window, {
    useWaylandNativeDrag: shouldUseWaylandNativePetDrag(),
    readWindowPosition,
    getThrowPhysics: getPetThrowPhysics,
    onDragChanged: (dragging) => setCompanionPresentationBlocked(window, "drag", dragging),
  }, options);
  installMotionStatePublisher(window);
  petWindowContextMenuInstaller?.(window, {
    label: persistent ? t("pet.menu.hidePet") : t("pet.menu.closePet"),
    click: options.onCloseRequested,
    get focusSessionWindow() { return options.onFocusSessionWindow; },
    petId: options.petId,
    companion: persistent,
  }, shouldUseLayerShellBackend);
  if (persistent) {
    void loadPersistentPetContent(window, options.petId, false, options.display, options.badge, dismissToken);
  } else {
    void loadExplicitPetContent(window, options.petId, options.display, options.badge, dismissToken, options.scale);
  }
}

export async function createDefaultPetRender(
  paused: boolean,
  display: PetTransientDisplay | null,
  badge: PetStatusBadgeReaction | null,
  dismissToken?: string,
  pluginBubbles: PetPluginBubbles | null = null,
): Promise<PetContentRender> {
  return createDefaultPetRenderContent(
    paused,
    display,
    badge,
    dismissToken,
    pluginBubbles,
    shouldUseWaylandNativePetDrag() ? "drag" : "no-drag",
  );
}

function createBasePetWindow(title: string, position: Point, focusOptions: { readonly hasInteractiveInput?: boolean } = {}, onLayerShellFatal?: (position: Point, wasVisible: boolean) => void): BrowserWindow {
  return createBasePetWindowWithMode(title, position, focusOptions, shouldUseLayerShellBackend(), onLayerShellFatal);
}

/**
 * Whether the experimental native Wayland layer-shell backend should carry pet
 * windows. Opt-in via `OPENPETS_NATIVE_WAYLAND=1` and only when the native
 * helper binary is present. See `wayland-layer-backend.ts`.
 */
export function shouldUseLayerShellBackend(): boolean {
  return isLayerShellBackendRequested(process.platform, process.env) && isLayerShellHelperAvailable();
}

/** Show pet carriers only after Linux shell-exclusion hints are ready. */
export function showPetWindowInactive(window: BrowserWindow): void {
  if (window.isDestroyed()) return;
  const coordinator = getPetWindowShowCoordinator(window);
  if (!shouldSetX11PetWindowState(window)) {
    coordinator.cancel();
    cancelPetWindowX11MapLifecycle(window);
    showPetWindowNow(window);
    return;
  }

  let lifecycle = petWindowX11MapLifecycles.get(window);
  if (!lifecycle) {
    try {
      lifecycle = beginPetWindowX11MapLifecycle(window.getNativeWindowHandle(), process.env.DISPLAY);
      petWindowX11MapLifecycles.set(window, lifecycle);
      void lifecycle.finished.then(() => {
        if (petWindowX11MapLifecycles.get(window) === lifecycle) petWindowX11MapLifecycles.delete(window);
      });
    } catch (error) {
      coordinator.cancel();
      logError("pet.window", "Linux X11 map watcher could not start; showing pet", { windowId: window.id, error: error instanceof Error ? error.message : String(error) });
      showPetWindowNow(window);
      return;
    }
  }
  const showReady = lifecycle.ready.catch((error: unknown) => {
    logError("pet.window", "showing pet after X11 shell exclusion failure", { windowId: window.id, error: error instanceof Error ? error.message : String(error) });
  });
  coordinator.schedule(showReady, () => {
    if (window.isDestroyed()) return;
    showPetWindowNow(window);
  });
}

function showPetWindowNow(window: BrowserWindow): void {
  const visibility = bodyVisibility.get(window);
  if (visibility) visibility.show(() => window.showInactive());
  else window.showInactive();
}

/** Invalidates a pending readiness-gated show before hiding a reusable carrier. */
export function hidePetWindow(window: BrowserWindow): void {
  if (window.isDestroyed()) return;
  getPetWindowShowCoordinator(window).cancel();
  cancelPetWindowX11MapLifecycle(window);
  const visibility = bodyVisibility.get(window);
  if (visibility) visibility.hide(() => window.hide());
  else window.hide();
}

function cancelPetWindowX11MapLifecycle(window: BrowserWindow): void {
  const lifecycle = petWindowX11MapLifecycles.get(window);
  if (!lifecycle) return;
  petWindowX11MapLifecycles.delete(window);
  lifecycle.cancel();
}

function getPetWindowShowCoordinator(window: BrowserWindow): PetWindowShowCoordinator {
  const existing = petWindowShowCoordinators.get(window);
  if (existing) return existing;
  const coordinator = createPetWindowShowCoordinator();
  petWindowShowCoordinators.set(window, coordinator);
  return coordinator;
}

function shouldSetX11PetWindowState(window: BrowserWindow): boolean {
  return process.platform === "linux" && !isEffectiveWaylandBackend() && petWindowLayerShellBackends.get(window) !== true;
}

function createBasePetWindowWithMode(title: string, position: Point, focusOptions: { readonly hasInteractiveInput?: boolean }, useLayerShell: boolean, onLayerShellFatal?: (position: Point, wasVisible: boolean) => void): BrowserWindow {
  const effectiveWaylandBackend = isEffectiveWaylandBackend();
  const focusable = shouldPetWindowBeFocusable(process.platform, effectiveWaylandBackend, focusOptions.hasInteractiveInput === true);
  const window = new BrowserWindow({
    title,
    width: defaultPetWindowSize.width,
    height: defaultPetWindowSize.height,
    x: position.x,
    y: position.y,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable,
    show: false,
    hasShadow: false,
    backgroundColor: "#00000000",
    // In layer-shell mode this window never appears on screen — it only
    // renders the pet page offscreen so its frames can be streamed to the
    // native layer-shell helper. The visible pet is the helper's overlay
    // surface, not this window. `paintWhenInitiallyHidden` must be a
    // top-level option so the hidden renderer keeps painting (and therefore
    // `beginFrameSubscription` keeps producing frames); `offscreen` and
    // `backgroundThrottling` belong in webPreferences.
    ...(useLayerShell ? { paintWhenInitiallyHidden: true } : {}),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: join(app.getAppPath(), "dist", "pet-preload.cjs"),
      zoomFactor: 1,
      ...(useLayerShell ? { offscreen: true, backgroundThrottling: false } : {}),
    },
  });
  petWindowLayerShellBackends.set(window, useLayerShell);
  trackedPetWindows.add(window);
  ensurePinnedHudLayoutListener();
  ensurePetWindowAlwaysOnTopTimer();
  registerPetWindowForFullscreenHiding(window, () => {
    recoverPetMouseInterop(window, "fullscreen-app-closed");
  });
  window.once("closed", () => {
    cancelPetWindowX11MapLifecycle(window);
    trackedPetWindows.delete(window);
  });
  pinPetWindowZoom(window);

  petWindowFocusPolicy.set(window, focusable);
  window.setMenu(null);
  applyPetAlwaysOnTop(window);
  window.on("show", () => reassertAllPetWindows());
  window.on("restore", () => reassertAllPetWindows());
  window.on("focus", () => {
    // A pet taking focus can pull keyboard focus away from Control Center.
    debug("pet.window", "pet window focused", { windowId: window.id });
    reassertAllPetWindows();
  });
  window.on("blur", () => reassertAllPetWindows());

  // Show the pet window on all macOS Spaces (desktop workspaces).
  // Without this, the window is bound to the Space where it was created
  // and disappears when the user switches to another Space.
  if (process.platform === "darwin") {
    // skipTransformProcessType: without it Electron hides the Dock on every call,
    // which drops OpenPets out of ⌘-Tab while Control Center is open. Dock
    // visibility is owned by windows.ts (syncDockVisibilityForInternalUi).
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  }

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, url) => {
    if (isAllowedPetDocumentUrl(url)) return;
    event.preventDefault();
  });
  window.webContents.on("will-redirect", (event) => {
    event.preventDefault();
  });
  window.webContents.on("did-fail-load", (_event, errorCode, errorDescription) => {
    logError("pet.window", "renderer load failed", { windowId: window.id, errorCode, errorDescription });
    console.error("Failed to load default pet window.", { errorCode, errorDescription });
  });
  window.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    const fields = { windowId: window.id, level, line, sourceId, message };
    if (level >= 3) logError("pet.window", "renderer console", fields);
    else if (level === 2) warn("pet.window", "renderer console", fields);
    else debug("pet.window", "renderer console", fields);
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    logError("pet.window", "renderer process gone", { windowId: window.id, details });
    console.error("Default pet renderer process gone.", details);
  });

  if (useLayerShell) {
    try {
      // Adopt the window into a native layer-shell surface. This patches the
      // display-facing methods on the instance so the rest of the pet stack
      // (controllers, motion engine, content loading) keeps working unchanged
      // while the visible carrier is the helper's overlay surface.
      const surface = adoptPetWindowForLayerShell(window, position, (visible) => bodyVisibility.get(window)?.setVisible(visible, "layer-shell"));
      // Asynchronous startup/runtime failure (helper cannot start, keeps
      // dying, never becomes ready) — tear the offscreen window down and let
      // the caller rebuild the pet as a normal visible window.
      surface.onFatal = () => {
        if (window.isDestroyed()) return;
        logError("pet.window", "layer-shell backend fatal; falling back to a normal window", {});
        // Build and publish the replacement first. The old window's `closed`
        // listener can then see that it no longer owns the controller slot and
        // must not clear the replacement's state.
        try {
          onLayerShellFatal?.(readWindowPosition(window), window.isVisible());
        } catch (error) {
          logError("pet.window", "normal-window fallback failed", error instanceof Error ? error : { error });
        } finally {
          try {
            if (!window.isDestroyed()) window.destroy();
          } catch (error) {
            debug("pet.window", "window destroy after failure skipped", { error: String(error) });
          }
        }
      };
    } catch (error) {
      logError("pet.window", "layer-shell adoption failed; falling back to a normal window", error instanceof Error ? error : { error });
      if (!window.isDestroyed()) window.destroy();
      return createBasePetWindowWithMode(title, position, focusOptions, false);
    }
  }

  return window;
}

function applyPetAlwaysOnTop(window: BrowserWindow): void {
  if (window.isDestroyed()) return;

  if (petWindowOverlaySuppressed) {
    if (petWindowLayerShellBackends.get(window) !== true && window.isAlwaysOnTop()) {
      window.setAlwaysOnTop(false);
    }
    return;
  }

  // Layer-shell pets (Wayland) rely on the native helper for Z-order; Electron's
  // setAlwaysOnTop is a no-op there. Degrade gracefully and record this instead of
  // silently claiming success, so a helper failure is observable in the logs.
  if (petWindowLayerShellBackends.get(window) === true) {
    if (!loggedWaylandTopmost.has(window)) {
      loggedWaylandTopmost.add(window);
      info("pet.window", "always-on-top delegated to Wayland layer-shell helper", { windowId: window.id });
    }
    return;
  }

  try {
    if (process.platform === "win32" && window.isAlwaysOnTop()) {
      window.setAlwaysOnTop(false);
    }
    window.setAlwaysOnTop(true, process.platform === "linux" ? "screen-saver" : "floating");
    if (process.platform === "linux") {
      window.setVisibleOnAllWorkspaces(true);
    }
  } catch (error) {
    logError("pet.window", "always-on-top could not be honored", { windowId: window.id, platform: process.platform, error: error instanceof Error ? error.message : String(error) });
  }
}

export async function loadPersistentPetContent(window: BrowserWindow, petId: string, paused: boolean, display: PetTransientDisplay | null = null, badge: PetStatusBadgeReaction | null = null, dismissToken?: string, pluginBubbles: PetPluginBubbles | null = null): Promise<void> {
  preparePetActivityRender(window, paused || Boolean(display || badge || pluginBubbles?.transient || pluginBubbles?.pinned?.bubble.input));
  const sequence = allocateWindowLoadSequence(window);
  debug("pet.window", "persistent content render begin", { windowId: window.id, sequence, paused, petId, hasDisplay: Boolean(display), reaction: display?.reaction, hasMessage: Boolean(display?.message), badge, hasPluginBubble: Boolean(pluginBubbles?.transient), hasPinned: Boolean(pluginBubbles?.pinned) });
  const panelState = petWindowSurfacePort.getCarrierPanelState(window);
  applyPetWindowFocusPolicy(window, petPluginBubblesHaveInteractiveInput(pluginBubbles) || isExpandedCarrierState(panelState) || panelState === "compact-chat");
  let render: PetContentRender;
  try {
    render = await createPersistentPetRenderContent(petId, paused, display, badge, dismissToken, pluginBubbles, shouldUseWaylandNativePetDrag() ? "drag" : "no-drag");
  } catch (error) {
    logError("pet.window", "default motion preparation failed; retaining current body", error instanceof Error ? error : { error });
    return;
  }
  const hasPinned = Boolean(pluginBubbles?.pinned);
  const speechBubblesEnabled = getAppStateSnapshot().preferences.speechBubblesEnabled;
  const bubbleHtml = createBubbleMarkup(display, paused, badge, dismissToken, pluginBubbles, speechBubblesEnabled);
  const hasBubble = Boolean(bubbleHtml.trim());
  const hasMediaBubble = bubbleHasMediaPreview(display, paused, pluginBubbles, speechBubblesEnabled);
  const commit = () => {
    classicReactionStates.set(window, render.reactionState);
    rememberPetRenderGeometry(window, render);
    updatePetGazeConfiguration(window, render, render.flipped);
    if (!render.motion) updatePetActivityRender(window, render);
    applyLinuxPetWindowShape(window, render.petScale, hasBubble, hasPinned, hasMediaBubble);
  };
  if (windowLoadSequences.get(window) !== sequence || window.isDestroyed()) return;
  const appearance = preparePetAppearance(window, render);
  noteClassicOutfit(window, render);
  if (tryUpdateLoadedPetContent(window, render, "default", sequence, commit, appearance)) {
    if (appearance) applyPetBodyRender(window, render, appearance);
    return;
  }
  resetBodyReady.get(window)?.();
  applyPetBodyRender(window, render, appearance);
  await loadPetHtmlFile(window, render.html, "default", sequence).then(() => {
    if (windowLoadSequences.get(window) !== sequence || window.isDestroyed()) return;
    if (!render.motion) releaseWindowSnapshots(window);
    petWindowRenderCache.set(window, render.cacheKey);
    commit();
    if (!render.motion) commitRenderedOutfit(window.id, render.renderedPetId, classicPresentationId(render));
    if (!render.motion) commitClassicCompanionAppearance(window, render);
  }).catch((error: unknown) => {
    logError("pet.window", "default content load failed", error instanceof Error ? error : { error });
    console.error("Failed to load default pet URL.", error);
  });
}

export async function loadExplicitPetContent(window: BrowserWindow, petId: string, display: PetTransientDisplay | null = null, badge: PetStatusBadgeReaction | null = null, dismissToken?: string, scaleOverride?: PetScaleValue, pluginBubbles: PetPluginBubbles | null = null): Promise<void> {
  preparePetActivityRender(window, Boolean(display || badge || pluginBubbles?.transient || pluginBubbles?.pinned?.bubble.input));
  const sequence = allocateWindowLoadSequence(window);
  try {
    applyPetWindowFocusPolicy(window, petPluginBubblesHaveInteractiveInput(pluginBubbles));
    const state = getAppStateSnapshot();
    const pet = state.pets.installed.find((candidate) => candidate.id === petId);
    if (!pet || pet.broken) {
      throw new Error(`Cannot render explicit pet: ${petId}`);
    }
    debug("pet.window", "explicit content render begin", { windowId: window.id, sequence, petId, displayName: pet.displayName, hasDisplay: Boolean(display), reaction: display?.reaction, hasMessage: Boolean(display?.message), badge });
    const scale = scaleOverride ?? state.preferences.petScale as PetScaleValue;
    const render = await createInstalledPetRender(
      pet.id,
      pet.displayName,
      false,
      display,
      scale,
      badge,
      `explicit:${pet.id}`,
      dismissToken,
      pluginBubbles,
      pet.source?.kind === "team" ? "team" : "personal",
      "agent",
      undefined,
      shouldUseWaylandNativePetDrag() ? "drag" : "no-drag",
    );
    const hasPinned = Boolean(pluginBubbles?.pinned);
    const speechBubblesEnabled = getAppStateSnapshot().preferences.speechBubblesEnabled;
    const bubbleHtml = createBubbleMarkup(display, false, badge, dismissToken, pluginBubbles, speechBubblesEnabled);
    const hasBubble = Boolean(bubbleHtml.trim());
    const hasMediaBubble = bubbleHasMediaPreview(display, false, pluginBubbles, speechBubblesEnabled);
    const commit = () => {
      classicReactionStates.set(window, render.reactionState);
      rememberPetRenderGeometry(window, render);
      updatePetGazeConfiguration(window, render, render.flipped);
      if (!render.motion) updatePetActivityRender(window, render);
      applyLinuxPetWindowShape(window, scale, hasBubble, hasPinned, hasMediaBubble);
    };
    if (windowLoadSequences.get(window) !== sequence || window.isDestroyed()) return;
    const appearance = preparePetAppearance(window, render);
    noteClassicOutfit(window, render);
    if (tryUpdateLoadedPetContent(window, render, `explicit-${pet.id}`, sequence, commit, appearance)) {
      if (appearance) applyPetBodyRender(window, render, appearance);
      return;
    }
    resetBodyReady.get(window)?.();
    applyPetBodyRender(window, render, appearance);
    await loadPetHtmlFile(window, render.html, `explicit-${pet.id}`, sequence);
    if (windowLoadSequences.get(window) !== sequence || window.isDestroyed()) return;
    if (!render.motion) releaseWindowSnapshots(window);
    petWindowRenderCache.set(window, render.cacheKey);
    commit();
    if (!render.motion) commitRenderedOutfit(window.id, render.renderedPetId, classicPresentationId(render));
    if (!render.motion) commitClassicCompanionAppearance(window, render);
  } catch (error: unknown) {
    logError("pet.window", "explicit content load failed", error instanceof Error ? error : { petId, error });
    console.error(`Failed to load explicit pet ${petId} URL.`, error);
  }
}

function petPluginBubblesHaveInteractiveInput(pluginBubbles: PetPluginBubbles | null | undefined): boolean {
  return Boolean(pluginBubbles?.transient?.bubble.input || pluginBubbles?.pinned?.bubble.input);
}

function applyPetWindowFocusPolicy(window: BrowserWindow, hasInteractiveInput: boolean): void {
  if (window.isDestroyed()) return;
  const effectiveWaylandBackend = isEffectiveWaylandBackend();
  const focusable = shouldPetWindowBeFocusable(process.platform, effectiveWaylandBackend, hasInteractiveInput);
  if (petWindowFocusPolicy.get(window) === focusable) return;
  try {
    window.setFocusable(focusable);
    petWindowFocusPolicy.set(window, focusable);
    debug("pet.window", "focus policy applied", { windowId: window.id, focusable, hasInteractiveInput, platform: process.platform, effectiveWaylandBackend });
  } catch (error) {
    logError("pet.window", "focus policy failed", error instanceof Error ? error : { windowId: window.id, focusable, hasInteractiveInput, error });
  }
}

export function setPetReactionState(window: BrowserWindow, state: UniversalSpriteState): void {
  if (window.isDestroyed()) return;
  classicReactionStates.set(window, state);
  setPetActivityReactionOverride(window, state !== "idle");
  setPetGazeReactionState(window, state);
  window.webContents.send("openpets:pet-reaction-state", bodyStates.get(window)?.semanticState() ? "idle" : state);
}

/** Override the pet sprite with a plugin-bundled spritesheet strip (§5), or clear with null. */
export function setPetSpriteOverride(window: BrowserWindow, override: { readonly filePath: string; readonly fps: number; readonly loop: boolean } | null): void {
  if (window.isDestroyed()) return;
  setPetActivityPluginOverride(window, override !== null);
  setPetGazePluginOverride(window, override !== null);
  window.webContents.send("openpets:pet-sprite-override", override ? { fileUrl: pathToFileURL(override.filePath).toString(), fps: override.fps, loop: override.loop } : null);
}

/** Scale override for a single pet window (plugin setScale). */
export function setPetWindowScale(window: BrowserWindow, scale: number): void {
  if (window.isDestroyed()) return;
  rememberPetWindowScaleOverride(window, scale);
  notifyPetFetchChanged(window);
  applyPetWindowScaleOverride(window);
}

function applyPetWindowScaleOverride(window: BrowserWindow): void {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return;
  restorePetWindowScaleOverride(window, (scale) => {
    setPetActivityScale(window, scale);
    setPetGazeScale(window, scale);
    window.webContents.send("openpets:pet-scale-override", scale);
    const shapeState = petWindowShapeState.get(window);
    if (shapeState) applyLinuxPetWindowShape(window, shapeState.scale, shapeState.hasBubble, shapeState.hasPinned, shapeState.hasMediaBubble);
  });
}

/** Play a sound through the pet window's WebAudio pipeline. */
export function playPetWindowAudio(window: BrowserWindow, requestId: string, payload: PetWindowAudioPayload, onStarted?: () => void): Promise<"ended" | "error" | "stopped"> {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return Promise.resolve("stopped");
  const contents = window.webContents;
  return new Promise((resolve) => {
    let settled = false;
    let started = false;
    const finish = (outcome: "ended" | "error" | "stopped") => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      ipcMain.off("openpets:pet-audio-event", handleEvent);
      contents.off("did-start-navigation", lost);
      contents.off("render-process-gone", lost);
      contents.off("destroyed", lost);
      window.off("closed", lost);
      resolve(outcome);
    };
    const lost = () => finish("stopped");
    const handleEvent = (event: IpcMainEvent, value: unknown) => {
      if (event.sender !== contents || typeof value !== "object" || value === null) return;
      const payload = value as Record<string, unknown>;
      if (payload.requestId !== requestId) return;
      if (payload.outcome === "started" && !started) {
        started = true;
        try {
          onStarted?.();
        } catch (error) {
          warn("pet.window", "audio start observer failed", { requestId, reason: error instanceof Error ? error.message : String(error) });
        }
      }
      else if (payload.outcome === "ended" || payload.outcome === "error" || payload.outcome === "stopped") finish(payload.outcome);
    };
    const timeout = setTimeout(() => {
      stopPetWindowAudio(window, requestId);
      finish("error");
    }, 120_000);
    ipcMain.on("openpets:pet-audio-event", handleEvent);
    contents.on("did-start-navigation", lost);
    contents.on("render-process-gone", lost);
    contents.on("destroyed", lost);
    window.on("closed", lost);
    try {
      contents.send("openpets:play-audio", { ...payload, requestId });
    } catch {
      finish("error");
    }
  });
}

export function stopPetWindowAudio(window: BrowserWindow, requestId: string): void {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return;
  window.webContents.send("openpets:stop-audio", { requestId });
}

/** Speak text via the renderer speechSynthesis voice (plugin voice.speak). */
export function speakPetWindowTts(window: BrowserWindow, text: string, opts: { readonly voice?: string; readonly rate?: number; readonly requestId?: string; readonly priority?: "host" | "plugin" }): void {
  if (window.isDestroyed()) return;
  const requestId = opts.requestId ?? `pet-tts-${window.id}-${++petWindowSpeechSequence}`;
  startPetActivitySpeech(window, requestId);
  window.webContents.send("openpets:tts-speak", { text, voice: opts.voice, rate: opts.rate, requestId, priority: opts.priority ?? "host" });
}

export function stopPetWindowTts(window: BrowserWindow, requestId?: string): void {
  if (window.isDestroyed()) return;
  finishPetActivitySpeech(window, requestId);
  window.webContents.send("openpets:tts-stop", { requestId });
}

function tryUpdateLoadedPetContent(window: BrowserWindow, render: PetContentRender, name: string, sequence: number, commit: () => void, appearance?: MotionAppearance): boolean {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return false;
  if (!isLatestPetRenderSequence(windowLoadSequences.get(window), sequence)) {
    debug("pet.window", "content update skipped", { windowId: window.id, name, sequence, latestSequence: windowLoadSequences.get(window), reason: "superseded" });
    return false;
  }
  const url = window.webContents.getURL();
  const updated = updateLoadedPetDocument(bodyReady.has(window), windowLoadSequences.get(window), sequence, url, () => {
    const contentCommitToken = `${window.id}:${sequence}`;
    pendingContentCommit.set(window, { token: contentCommitToken, sequence, presentationId: appearance?.presentationId ?? null, outfitId: appearance?.outfitId ?? null, render, commit });
    debug("pet.window", "content update in place", { windowId: window.id, name, sequence, reactionState: render.reactionState, cacheChanged: petWindowRenderCache.get(window) !== render.cacheKey });
    window.webContents.send("openpets:pet-content-state", {
      bodyHtml: render.bodyHtml,
      documentHtml: render.html,
      contentCommitToken,
      motionSnapshotId: appearance?.assets.snapshotId ?? null,
      motionPresentationId: appearance?.presentationId ?? null,
      motionOutfitId: appearance?.outfitId ?? null,
      displayName: render.displayName,
      assetName: render.assetName,
      reactionState: bodyStates.get(window)?.semanticState() ? "idle" : render.reactionState,
    });
    petWindowRenderCache.set(window, render.cacheKey);
  });
  if (updated) {
    void queueWindowDocumentOperation(window, async () => {
      if (window.isDestroyed() || windowLoadSequences.get(window) !== sequence) return;
      await getWindowDocumentStorage(window).write(render.html);
    }).catch((error: unknown) => {
      logError("pet.window", "updated document write failed", error instanceof Error ? error : { windowId: window.id, error });
    });
  }
  return updated;
}

export function getSafeDefaultPetPosition(position: Point | undefined, size: WindowSize = defaultPetWindowSize): Point {
  const pos = position ?? getDefaultPetInitialPosition(size);
  if (isCrossDisplayRoamingEnabled()) return clampToNearestDisplayIfOffscreen(pos, size);
  return clampToVisibleWorkArea(pos, size);
}

export function readWindowPosition(window: BrowserWindow): Point {
  const [x, y] = window.getPosition();
  const bounds = window.getBounds();
  let rawPos: Point = { x, y };
  if (bounds.width > defaultPetWindowSize.width || bounds.height > defaultPetWindowSize.height) {
    rawPos = toCollapsedPosition(rawPos, { width: bounds.width, height: bounds.height }, defaultPetWindowSize);
  }
  if (isCrossDisplayRoamingEnabled()) return clampToNearestDisplayIfOffscreen(rawPos, defaultPetWindowSize);
  return clampToVisibleWorkArea(rawPos, defaultPetWindowSize);
}

function applyLinuxPetWindowShape(window: BrowserWindow, scale: PetScaleValue, hasBubble: boolean, hasPinned = false, hasMediaBubble = false): void {
  petWindowShapeState.set(window, { scale, hasBubble, hasPinned, hasMediaBubble });
  if (!hasPinned) petWindowMeasuredPinnedHud.delete(window);
  if (process.platform !== "linux" || window.isDestroyed()) return;

  const panelState = petWindowSurfacePort.getCarrierPanelState(window);
  const isExpanded = isExpandedCarrierState(panelState);
  const bounds = window.getBounds();
  const hudScale = getAppStateSnapshot().preferences.hudScale as HudScaleValue;
  const measuredPinned = hasPinned ? petWindowMeasuredPinnedHud.get(window) : undefined;
  const { shape } = calculatePetInteractiveShape({
    windowWidth: bounds.width,
    windowHeight: bounds.height,
    spriteWidth: petWindowSpriteGeometry.get(window)?.width ?? defaultPetSprite.frameWidth,
    spriteHeight: petWindowSpriteGeometry.get(window)?.height ?? defaultPetSprite.frameHeight,
    scale,
    motionLayout: currentMotionLayout(window),
    motionDocumentScale: petWindowMotionLayout.get(window)?.input.requestedScale,
    hasBubble,
    hasPinned,
    hudScale,
    measuredPinnedLift: measuredPinned?.lift,
    measuredPinnedHudHeight: measuredPinned?.hudHeight,
    bubbleScale: getAppStateSnapshot().preferences.bubbleScale,
    bubbleHasMedia: hasMediaBubble,
    isExpanded,
    isCompactOpen: !isExpanded && panelState === "compact-chat",
    isSessionOpen: panelState === "expanded-session",
    panelHeight: isExpanded ? petWindowSurfacePort.getCarrierChatPanelHeight(window) : undefined,
  });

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
    debug("pet.window", "linux window shape applied", { windowId: window.id, scale, hasBubble, hasPinned, hudScale, scaleFactor, shape: physicalShape });
  } catch (error) {
    logError("pet.window", "linux window shape failed", error instanceof Error ? error : { error });
  }
}

export function applyLinuxPetWindowShapeWithExpansion(
  window: BrowserWindow,
  isExpanded: boolean,
  isCompactOpen = petWindowSurfacePort.getCarrierPanelState(window) === "compact-chat",
  panelHeight = isExpanded ? petWindowSurfacePort.getCarrierChatPanelHeight(window) : undefined,
): void {
  if (process.platform !== "linux" || window.isDestroyed()) return;

  const state = getAppStateSnapshot();
  const scale = state.preferences.petScale as PetScaleValue;
  const hudScale = state.preferences.hudScale as HudScaleValue;
  const bounds = window.getBounds();
  const hasPinned = petWindowShapeState.get(window)?.hasPinned ?? false;
  const measuredPinned = hasPinned ? petWindowMeasuredPinnedHud.get(window) : undefined;
  const { shape } = calculatePetInteractiveShape({
    windowWidth: bounds.width,
    windowHeight: bounds.height,
    spriteWidth: petWindowSpriteGeometry.get(window)?.width ?? defaultPetSprite.frameWidth,
    spriteHeight: petWindowSpriteGeometry.get(window)?.height ?? defaultPetSprite.frameHeight,
    scale,
    motionLayout: currentMotionLayout(window),
    motionDocumentScale: petWindowMotionLayout.get(window)?.input.requestedScale,
    hasPinned,
    hasBubble: false,
    hudScale,
    measuredPinnedLift: measuredPinned?.lift,
    measuredPinnedHudHeight: measuredPinned?.hudHeight,
    isExpanded,
    isCompactOpen: !isExpanded && isCompactOpen,
    isSessionOpen: petWindowSurfacePort.getCarrierPanelState(window) === "expanded-session",
    panelHeight,
  });

  const scaleFactor = screen.getDisplayMatching(bounds).scaleFactor;
  const physicalShape: Electron.Rectangle[] = scaleFactor === 1 ? [...shape] : shape.map((rect) => ({
    x: Math.round(rect.x * scaleFactor),
    y: Math.round(rect.y * scaleFactor),
    width: Math.round(rect.width * scaleFactor),
    height: Math.round(rect.height * scaleFactor),
  }));

  try {
    window.setShape(physicalShape);
    debug("pet.window", "linux window shape applied with expansion", { windowId: window.id, isExpanded, isCompactOpen, scaleFactor, shape: physicalShape });
  } catch (error) {
    logError("pet.window", "linux window shape with expansion failed", error instanceof Error ? error : { error });
  }
}

export function refreshDefaultPetFocusPolicy(window: BrowserWindow): void {
  if (window.isDestroyed()) return;
  const state = petWindowSurfacePort.getCarrierPanelState(window);
  applyPetWindowFocusPolicy(window, isExpandedCarrierState(state) || state === "compact-chat");
}

function installMotionStatePublisher(window: BrowserWindow): void {
  registerPetGazeWindow(window);
  let lastX = window.getPosition()[0];
  let lastSent: PetMotionState = "idle";
  let idleTimer: NodeJS.Timeout | null = null;

  const sendMotionState = (state: PetMotionState): void => {
    if (window.isDestroyed() || lastSent === state) return;
    lastSent = state;
    setPetGazeMotionState(window, state);
    window.webContents.send("openpets:pet-motion", state);
  };

  const scheduleIdle = (): void => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimer = null;
      sendMotionState("idle");
    }, 180);
  };

  const handleMove = (): void => {
    if (window.isDestroyed()) return;
    movePetActivityWindow(window);
    suspendPetGazeForMovement(window);
    const [x] = window.getPosition();
    const deltaX = x - lastX;
    lastX = x;

    if (Math.abs(deltaX) >= 3) {
      sendMotionState(deltaX > 0 ? "run-right" : "run-left");
    }
    scheduleIdle();
  };

  window.on("move", handleMove);
  window.on("moved", handleMove);
  window.webContents.on("did-finish-load", () => {
    lastSent = "idle";
    setPetGazeMotionState(window, "idle");
    window.webContents.send("openpets:pet-motion", "idle");
  });
  window.on("closed", () => {
    if (idleTimer) clearTimeout(idleTimer);
  });
}

/**
 * Keep the pet window at 1x zoom. Chromium remembers zoom per host and every
 * file:// page shares one host, so a zoom set on another local page leaks in.
 * The pet page is laid out in window pixels (carrier bounds, hit-testing, the
 * session overlay's measured height), so any zoom desyncs it from the window.
 */
function pinPetWindowZoom(window: BrowserWindow): void {
  const reset = () => {
    if (window.isDestroyed() || window.webContents.isDestroyed()) return;
    if (window.webContents.getZoomFactor() !== 1) {
      debug("pet.window", "pet window zoom reset", { zoomFactor: window.webContents.getZoomFactor(), windowId: window.id });
      window.webContents.setZoomFactor(1);
    }
  };
  window.webContents.on("did-finish-load", reset);
  window.webContents.on("zoom-changed", reset);
  window.webContents.setVisualZoomLevelLimits(1, 1).catch((error: unknown) => {
    warn("pet.window", "pet window pinch-zoom lock failed", { error: error instanceof Error ? error.message : String(error) });
  });
}

function isAllowedPetDocumentUrl(url: string): boolean {
  return url.startsWith("data:text/html") || url.startsWith("file://");
}

function allocateWindowLoadSequence(window: BrowserWindow): number {
  const sequence = (windowLoadSequences.get(window) ?? 0) + 1;
  windowLoadSequences.set(window, sequence);
  return sequence;
}

function getWindowDocumentStorage(window: BrowserWindow) {
  const existing = windowDocumentStorage.get(window);
  if (existing) return existing;
  const storage = createPetWindowDocumentStorage(app.getPath("userData"));
  windowDocumentStorage.set(window, storage);
  window.once("closed", () => {
    const pending = windowLoadChains.get(window) ?? Promise.resolve();
    void pending.catch(() => undefined).then(() => storage.dispose()).catch((error: unknown) => {
      warn("pet.window", "document cleanup failed", { windowId: window.id, error: error instanceof Error ? error.message : String(error) });
    });
  });
  return storage;
}

async function loadPetHtmlFile(window: BrowserWindow, html: string, name: string, sequence: number): Promise<void> {
  const safeName = name.replace(/[^a-z0-9_-]/gi, "-").slice(0, 80) || "pet";

  return queueWindowDocumentOperation(window, async () => {
    if (window.isDestroyed()) {
      debug("pet.window", "load skipped", { windowId: window.id, name: safeName, sequence, reason: "destroyed" });
      return;
    }

    if (windowLoadSequences.get(window) !== sequence) {
      debug("pet.window", "load skipped", { windowId: window.id, name: safeName, sequence, latestSequence: windowLoadSequences.get(window), reason: "superseded" });
      return;
    }

    const filePath = await getWindowDocumentStorage(window).write(html);
    if (window.isDestroyed()) {
      debug("pet.window", "load skipped", { windowId: window.id, name: safeName, sequence, reason: "destroyed-after-write" });
      return;
    }
    if (windowLoadSequences.get(window) !== sequence) {
      debug("pet.window", "load skipped", { windowId: window.id, name: safeName, sequence, reason: "superseded-after-write" });
      return;
    }
    debug("pet.window", "load file begin", { windowId: window.id, name: safeName, sequence, filePath });
    // A pet hidden over a fullscreen app stays click-through while it reloads.
    window.setIgnoreMouseEvents(isPetHiddenForFullscreen());
    try {
      await window.loadFile(filePath);
      debug("pet.window", "load file complete", { windowId: window.id, name: safeName, sequence, url: window.webContents.getURL() });
      if (windowLoadSequences.get(window) === sequence) applyPetWindowScaleOverride(window);
    } catch (error) {
      if (!window.isDestroyed()) {
        if (isPetHiddenForFullscreen()) window.setIgnoreMouseEvents(true);
        else if (process.platform === "linux") window.setIgnoreMouseEvents(false);
        else window.setIgnoreMouseEvents(true, { forward: true });
      }
      logError("pet.window", "load file rejected", error instanceof Error ? error : { windowId: window.id, name: safeName, sequence, error });
      throw error;
    }
  });
}

function queueWindowDocumentOperation(window: BrowserWindow, operation: () => Promise<void>): Promise<void> {
  const previous = windowLoadChains.get(window) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(operation);

  windowLoadChains.set(window, next);
  void next.catch(() => {}).finally(() => {
    if (windowLoadChains.get(window) === next) windowLoadChains.delete(window);
  });

  return next;
}
