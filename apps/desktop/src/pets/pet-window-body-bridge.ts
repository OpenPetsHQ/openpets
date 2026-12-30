import { ipcMain, type BrowserWindow, type IpcMainEvent } from "electron";
import { randomUUID } from "node:crypto";

import type { OpenPetsReaction } from "../ipc/local-ipc-protocol.js";
import { debug, error as logError } from "../shared/logger.js";
import { getAppStateSnapshot } from "../state/state-store.js";
import type { CompanionActionId, CompanionActionStatus, CompanionState } from "@open-pets/plugin-sdk/companion";
import type { ResolvedCompanionAppearance } from "@open-pets/pet-format/companion";
import type { PresentationClock, PresentationOwnerToken } from "./companion-presentation.js";
import { setPetActivityReducedMotion, updatePetActivityBody } from "./pet-activities.js";
import { PetActivityAssetCache } from "./pet-activity-asset-cache.js";
import type { MotionAppearance, PetHeartsReason } from "./pet-body-contract.js";
import { petBodyChannels } from "./pet-body-contract.js";
import { createPetBodyState, createPetBodyVisibility, isCurrentPetContentCommit, readPetMotionPreference } from "./pet-body-state.js";
import { motionHoldWindowRoaming } from "./pet-motion-engine.js";
import { releaseSupersededWindowSnapshots, releaseWindowSnapshots, retainWindowSnapshot } from "./pet-motion-snapshot.js";
import { commitRenderedOutfit, failOutfitRequest, forgetOutfitWindow, getRenderedOutfits, noteOutfitRequest } from "./pet-wardrobe-render-state.js";
import { petContentCommittedChannel, registerPetBodyWindowCleanup } from "./pet-window-body-cleanup.js";
import { createWindowCompanionPresentation } from "./pet-window-companion-presentation.js";
import {
  ensurePetWindowRecord,
  getPetWindowRecord,
  notifyPetFetchChanged,
  trackedPetWindows,
} from "./pet-window-registry.js";
import { getPetWindowScaleOverride } from "./pet-window-scale-override.js";
import type { PetContentRender } from "./pet-window-types.js";

const semanticActivityAssets = new PetActivityAssetCache();
let systemPetBodiesSuspended = false;

const presentationClock: PresentationClock = {
  now: Date.now,
  setTimeout: (callback, delay) => setTimeout(callback, delay),
  clearTimeout: (timer) => clearTimeout(timer as NodeJS.Timeout),
};

export function installPetBodyState(window: BrowserWindow): void {
  const contents = window.webContents;
  const windowId = window.id;
  const record = ensurePetWindowRecord(window);
  let ready = false;
  const state = createPetBodyState((snapshot) => {
    if (ready && !window.isDestroyed() && !contents.isDestroyed()) contents.send(petBodyChannels.state, snapshot);
  }, (appearance, outcome) => {
    const petId = appearance.assets.metadata.id;
    if (outcome === "started") {
      if (record.committedFetchRevision !== appearance.presentationId) {
        record.committedFetchRevision = appearance.presentationId;
        notifyPetFetchChanged(window);
      }
      record.companionPresentation?.adapter.committed(appearance.presentationId);
      releaseSupersededWindowSnapshots(window, appearance.assets.snapshotId);
      commitRenderedOutfit(windowId, petId, appearance.presentationId);
    } else {
      failOutfitRequest(windowId, petId, appearance.presentationId, outcome);
    }
  }, (body) => updatePetActivityBody(window, body));
  record.bodyState = state;
  state.setFeelingsEnabled(getAppStateSnapshot().preferences.petFeelingsEnabled);
  const visibility = createPetBodyVisibility(systemPetBodiesSuspended, (suspended, details) => {
    debug("pet.window", "body visibility changed", { windowId, ...details, suspended });
    if (suspended) record.companionPresentation?.adapter.invalidate();
    state.setSuspended(suspended);
    if (!suspended) record.companionPresentation?.adapter.recover(false);
  });
  record.bodyVisibility = visibility;
  const onShow = () => {
    if (!record.layerShellBackend && !window.isDestroyed()) {
      visibility.syncNative(() => ({ visible: window.isVisible(), minimized: window.isMinimized() }), "native-show");
    }
  };
  const onHide = () => {
    if (!record.layerShellBackend && !window.isDestroyed()) {
      visibility.syncNative(() => ({ visible: window.isVisible(), minimized: window.isMinimized() }), "native-hide");
    }
  };
  window.on("show", onShow);
  window.on("hide", onHide);
  const onReady = (event: IpcMainEvent) => {
    if (event.sender !== contents || ready) return;
    ready = true;
    record.bodyReady = true;
    record.companionPresentation?.adapter.recover(true);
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
    const pending = record.pendingContentCommit;
    if (!pending || !isCurrentPetContentCommit(pending, record.loadSequence || undefined, payload)) return;
    record.pendingContentCommit = undefined;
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
    record.bodyReady = false;
    record.companionPresentation?.adapter.invalidate();
    record.pendingContentCommit = undefined;
    state.documentLost();
  };
  record.resetBodyReady = onNavigation;
  ipcMain.on(petBodyChannels.ready, onReady);
  ipcMain.on(petBodyChannels.result, onResult);
  ipcMain.on(petBodyChannels.preference, onPreference);
  ipcMain.on(petContentCommittedChannel, onContentCommitted);
  contents.on("did-start-loading", onNavigation);
  contents.on("render-process-gone", onNavigation);
  registerPetBodyWindowCleanup({
    window,
    contents,
    ipc: ipcMain,
    ready: onReady,
    result: onResult,
    preference: onPreference,
    contentCommitted: onContentCommitted,
    navigation: onNavigation,
    show: onShow,
    hide: onHide,
    forgetState: () => {
      record.companionPresentation?.adapter.dispose();
      record.companionPresentation = undefined;
      record.companionPresentationBlocks = undefined;
      state.cancelAllFiniteActions();
      record.bodyState = undefined;
      record.fetchObservers = undefined;
      record.committedFetchRevision = undefined;
      record.bodyVisibility = undefined;
      record.resetBodyReady = undefined;
      record.pendingContentCommit = undefined;
      record.bodyReady = false;
      record.classicReactionState = undefined;
      record.classicCommittedRender = undefined;
      record.outfitRefresh = undefined;
      record.requestedMotionAsset = undefined;
      forgetOutfitWindow(windowId);
    },
    releaseSnapshots: () => releaseWindowSnapshots(window),
  });
}

export function suspendPetBodies(suspended: boolean): void {
  systemPetBodiesSuspended = suspended;
  for (const window of trackedPetWindows) {
    getPetWindowRecord(window)?.bodyVisibility?.setSystemSuspended(suspended);
  }
}

/** Called once at semantic ingress, never by transient presentation expiry. */
export function applyPetBodyReaction(window: BrowserWindow, reaction: OpenPetsReaction): void {
  getPetWindowRecord(window)?.bodyState?.react(reaction);
}

/** Apply a changed "Cartoon effects" setting to every live pet. */
export function refreshPetFeelingsPreference(): void {
  const enabled = getAppStateSnapshot().preferences.petFeelingsEnabled;
  for (const window of trackedPetWindows) {
    getPetWindowRecord(window)?.bodyState?.setFeelingsEnabled(enabled);
  }
}

export function setPetNeedsYou(window: BrowserWindow, needsYou: boolean): void {
  getPetWindowRecord(window)?.bodyState?.setNeedsYou(needsYou);
}

export function showPetHearts(window: BrowserWindow, reason: PetHeartsReason): void {
  getPetWindowRecord(window)?.bodyState?.showHearts(reason);
}

/** The body state currently winning on this window, whoever holds it. */
export function getCompanionSemanticState(window: BrowserWindow): CompanionState | null {
  return getPetWindowRecord(window)?.bodyState?.semanticState() ?? null;
}

/** Returns only the document's actually presented appearance, never a pending render. */
export function getCommittedCompanionAppearance(window: BrowserWindow, companionId: string): ResolvedCompanionAppearance | null {
  const record = getPetWindowRecord(window);
  if (window.isDestroyed() || window.webContents.isDestroyed() || !record?.bodyReady || !record.bodyVisibility?.isAvailable()) return null;
  return record.bodyState?.committedAppearance(companionId) ?? null;
}

export function getCompanionPresentation(window: BrowserWindow, companionId: string) {
  const record = ensurePetWindowRecord(window);
  const existing = record.companionPresentation;
  if (existing) {
    if (existing.companionId !== companionId) throw new Error("Pet window already belongs to a different companion.");
    return existing.adapter.engine;
  }
  if (window.isDestroyed() || !record.bodyState) throw new Error("Pet window is unavailable.");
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
  record.companionPresentation = { companionId, adapter };
  const blocks = record.companionPresentationBlocks;
  if (blocks?.drag) adapter.setDragBlocked(true);
  if (blocks?.activity || blocks?.fetch.size) adapter.setActivityBlocked(true);
  return adapter.engine;
}

export function setCompanionPresentationBlocked(window: BrowserWindow, kind: "drag" | "activity", blocked: boolean): void {
  const record = ensurePetWindowRecord(window);
  const state = record.companionPresentationBlocks ?? { drag: false, activity: false, fetch: new Set<symbol>() };
  state[kind] = blocked;
  record.companionPresentationBlocks = state;
  const adapter = record.companionPresentation?.adapter;
  if (kind === "drag") adapter?.setDragBlocked(blocked);
  else adapter?.setActivityBlocked(state.activity || state.fetch.size > 0);
}

export function invalidateCompanionPresentationOwner(owner: PresentationOwnerToken): void {
  for (const window of trackedPetWindows) {
    getPetWindowRecord(window)?.companionPresentation?.adapter.engine.invalidateOwner(owner);
  }
}

export function setCompanionSemanticState(window: BrowserWindow, state: CompanionState | null): void {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return;
  const record = getPetWindowRecord(window);
  const body = record?.bodyState;
  if (!body) return;
  body.setSemanticState(state);
  motionHoldWindowRoaming(window, "resting", state === "resting");
  if (record.bodyReady) {
    window.webContents.send("openpets:pet-reaction-state", state === null ? record.classicReactionState ?? "idle" : "idle");
  }
}

export function startCompanionFiniteAction(
  window: BrowserWindow,
  requestId: string,
  actionId: CompanionActionId,
  appearanceRevision: string,
  onTerminal: (status: Extract<CompanionActionStatus, "completed" | "cancelled" | "failed" | "unsupported">) => void,
): void {
  const record = getPetWindowRecord(window);
  const body = record?.bodyState;
  if (!body || window.isDestroyed() || window.webContents.isDestroyed()
    || !record.bodyReady || !record.bodyVisibility?.isAvailable()) {
    onTerminal("cancelled");
    return;
  }
  const render = record.classicCommittedRender;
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
  getPetWindowRecord(window)?.bodyState?.cancelFiniteAction(requestId);
}

export function observePetFetchChanges(window: BrowserWindow, listener: () => void): () => void {
  const record = ensurePetWindowRecord(window);
  const observers = record.fetchObservers ?? new Set<() => void>();
  observers.add(listener);
  record.fetchObservers = observers;
  return () => { observers.delete(listener); };
}

export function getPetFetchBody(window: BrowserWindow) {
  const record = getPetWindowRecord(window);
  if (window.isDestroyed() || window.webContents.isDestroyed() || !record?.bodyReady
    || !record.bodyVisibility?.isAvailable()) return null;
  return record.bodyState?.committedMotionAppearance() ?? null;
}

export function acquirePetFetchBlocking(window: BrowserWindow): () => void {
  const record = ensurePetWindowRecord(window);
  const state = record.companionPresentationBlocks ?? { drag: false, activity: false, fetch: new Set<symbol>() };
  const token = Symbol("fetch presentation");
  state.fetch.add(token);
  record.companionPresentationBlocks = state;
  record.companionPresentation?.adapter.setActivityBlocked(true);
  return () => {
    if (!state.fetch.delete(token)) return;
    if (record.companionPresentationBlocks === state) {
      record.companionPresentation?.adapter.setActivityBlocked(state.activity || state.fetch.size > 0);
    }
  };
}

export function startPetFetchBodyStage(
  window: BrowserWindow,
  request: Pick<NonNullable<import("./pet-body-contract.js").PetBodyInput["fetchAction"]>, "id" | "stage" | "passes">,
  revision: string,
  callback: (outcome: "started" | "completed" | "cancelled" | "failed") => void,
): void {
  const body = getPetWindowRecord(window)?.bodyState;
  if (!body || !getPetFetchBody(window)) { callback("cancelled"); return; }
  body.startFetchAction(request, revision, callback);
}

export function cancelPetFetchBodyStage(window: BrowserWindow, id: string): void {
  getPetWindowRecord(window)?.bodyState?.cancelFetchAction(id);
}

export function measurePetFetchBody(
  window: BrowserWindow,
  signal?: AbortSignal,
): Promise<{ x: number; y: number; width: number; height: number; flipped: boolean }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error("Pet body measurement cancelled.")); return; }
    const record = getPetWindowRecord(window);
    if (window.isDestroyed() || window.webContents.isDestroyed() || !record?.bodyReady) {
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

export function commitClassicCompanionAppearance(window: BrowserWindow, render: PetContentRender): void {
  if (!render.petPackage || !render.appearanceKey) return;
  const record = ensurePetWindowRecord(window);
  record.classicCommittedRender = render;
  record.bodyState?.commitClassicAppearance(render.petPackage, render.renderedOutfitId, render.appearanceKey);
  const entry = record.companionPresentation;
  const appearance = entry && record.bodyState?.committedAppearance(entry.companionId);
  if (appearance) entry?.adapter.committed(appearance.capabilities.appearanceRevision);
}

export function applyPetBodyRender(window: BrowserWindow, render: PetContentRender, appearance?: MotionAppearance): void {
  const state = getPetWindowRecord(window)?.bodyState;
  if (!state) return;
  state.setPaused(render.paused);
  if (appearance) state.publishMotionAppearance(appearance);
  else if (!render.motion) state.clearMotion();
}

/** Mark one explicit wardrobe refresh for each matching live pet window. */
export function markOutfitRefresh(petId: string, reason: "manual" | "scheduled", retry: boolean): void {
  const ids = new Set(getRenderedOutfits(petId).map((entry) => entry.windowId));
  for (const window of trackedPetWindows) {
    if (!window.isDestroyed() && ids.has(window.id)) {
      ensurePetWindowRecord(window).outfitRefresh = { petId, reason, retry };
    }
  }
}

export function preparePetAppearance(window: BrowserWindow, render: PetContentRender): MotionAppearance | undefined {
  if (!render.motion) return undefined;
  const record = ensurePetWindowRecord(window);
  const state = record.bodyState;
  if (!state) return undefined;
  const marker = record.outfitRefresh;
  const previous = record.requestedMotionAsset;
  const reason = marker?.petId === render.renderedPetId
    ? marker.reason
    : previous === undefined ? "initial" : previous !== render.motion.snapshotId ? "replacement" : "manual";
  const isMarked = marker?.petId === render.renderedPetId;
  const appearance = state.prepareMotionAppearance(
    render.motion,
    render.renderedOutfitId,
    reason,
    isMarked && marker?.retry === true,
    isMarked && marker?.reason === "manual",
  );
  if (marker?.petId === render.renderedPetId) record.outfitRefresh = undefined;
  record.requestedMotionAsset = render.motion.snapshotId;
  retainWindowSnapshot(window, appearance.assets);
  noteOutfitRequest(window.id, render.renderedPetId, appearance.outfitId, appearance.presentationId, !window.isVisible(), record.isCompanionBodyWindow);
  return appearance;
}

export function classicPresentationId(render: PetContentRender): string {
  return `classic:${render.renderedPetId}:${render.renderedOutfitId}`;
}

export function noteClassicOutfit(window: BrowserWindow, render: PetContentRender): void {
  if (!render.motion) {
    const record = ensurePetWindowRecord(window);
    record.outfitRefresh = undefined;
    record.requestedMotionAsset = undefined;
    noteOutfitRequest(window.id, render.renderedPetId, render.renderedOutfitId, classicPresentationId(render), !window.isVisible(), record.isCompanionBodyWindow);
  }
}

export function rememberPetRenderGeometry(window: BrowserWindow, render: PetContentRender): void {
  const record = ensurePetWindowRecord(window);
  const previous = record.motionLayout;
  if (JSON.stringify(previous?.input ?? null) !== JSON.stringify(render.motionLayout?.input ?? null)) notifyPetFetchChanged(window);
  const geometry = render.motion?.metadata.geometry;
  record.spriteGeometry = geometry
    ? { width: geometry.width / geometry.pixelsPerUnit, height: geometry.height / geometry.pixelsPerUnit }
    : undefined;
  record.motionLayout = render.motionLayout;
}
