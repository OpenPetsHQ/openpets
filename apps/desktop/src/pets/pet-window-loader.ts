import { app, type BrowserWindow } from "electron";

import { getAppStateSnapshot } from "../state/state-store.js";
import type { PetScaleValue } from "../state/app-state-core.js";
import { debug, error as logError, warn } from "../shared/logger.js";
import { petBubbleHasKeyboardControls, shouldPetWindowBeFocusable } from "../platform/wayland-backend.js";
import { preparePetActivityRender, updatePetActivityRender } from "./pet-activities.js";
import type { MotionAppearance } from "./pet-body-contract.js";
import { updateLoadedPetDocument } from "./pet-body-state.js";
import { isExpandedCarrierState } from "./pet-carrier-surface.js";
import { isPetHiddenForFullscreen } from "./pet-fullscreen-hiding.js";
import { releaseWindowSnapshots } from "./pet-motion-snapshot.js";
import { isLatestPetRenderSequence } from "./pet-render-lifecycle.js";
import { commitRenderedOutfit } from "./pet-wardrobe-render-state.js";
import {
  applyPetBodyRender,
  classicPresentationId,
  commitClassicCompanionAppearance,
  noteClassicOutfit,
  preparePetAppearance,
  rememberPetRenderGeometry,
} from "./pet-window-body-bridge.js";
import { createPetWindowDocumentStorage } from "./pet-window-document-storage.js";
import { setPetCursorWatching } from "./pet-window-cursor.js";
import { updatePetGazeConfiguration } from "./pet-window-gaze.js";
import { applyPetWindowScaleOverride } from "./pet-window-media.js";
import {
  ensurePetWindowRecord,
  getPetWindowRecord,
  getPetWindowSurfacePort,
  isEffectiveWaylandBackend,
  shouldUseWaylandNativePetDrag,
} from "./pet-window-registry.js";
import {
  bubbleHasMediaPreview,
  bubbleIsReviewable,
  createBubbleMarkup,
  createDefaultPetRenderContent,
  createInstalledPetRender,
  createPersistentPetRenderContent,
  getBubbleLookForPet,
} from "./pet-window-render.js";
import { applyLinuxPetWindowShape } from "./pet-window-shape-linux.js";
import type {
  PetContentRender,
  PetPluginBubbles,
  PetStatusBadgeReaction,
  PetTransientDisplay,
} from "./pet-window-types.js";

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

export async function loadPersistentPetContent(
  window: BrowserWindow,
  petId: string,
  paused: boolean,
  display: PetTransientDisplay | null = null,
  badge: PetStatusBadgeReaction | null = null,
  dismissToken?: string,
  pluginBubbles: PetPluginBubbles | null = null,
): Promise<void> {
  preparePetActivityRender(window, paused || Boolean(display || badge || pluginBubbles?.transient || pluginBubbles?.pinned?.bubble.input));
  const sequence = allocateWindowLoadSequence(window);
  debug("pet.window", "persistent content render begin", { windowId: window.id, sequence, paused, petId, hasDisplay: Boolean(display), reaction: display?.reaction, hasMessage: Boolean(display?.message), badge, hasPluginBubble: Boolean(pluginBubbles?.transient), hasPinned: Boolean(pluginBubbles?.pinned) });
  const panelState = getPetWindowSurfacePort().getCarrierPanelState(window);
  applyPetWindowFocusPolicy(window, petBubbleHasKeyboardControls(pluginBubbles) || isExpandedCarrierState(panelState) || panelState === "compact-chat");
  let render: PetContentRender;
  try {
    render = await createPersistentPetRenderContent(petId, paused, display, badge, dismissToken, pluginBubbles, shouldUseWaylandNativePetDrag() ? "drag" : "no-drag");
  } catch (error) {
    logError("pet.window", "default motion preparation failed; retaining current body", error instanceof Error ? error : { error });
    return;
  }
  const record = ensurePetWindowRecord(window);
  const hasPinned = Boolean(pluginBubbles?.pinned);
  const speechBubblesEnabled = getAppStateSnapshot().preferences.speechBubblesEnabled;
  const bubbleHtml = createBubbleMarkup(display, paused, badge, dismissToken, pluginBubbles, speechBubblesEnabled, getBubbleLookForPet(petId));
  const hasBubble = Boolean(bubbleHtml.trim());
  const hasMediaBubble = bubbleHasMediaPreview(display, paused, pluginBubbles, speechBubblesEnabled);
  const commit = () => {
    record.classicReactionState = render.reactionState;
    rememberPetRenderGeometry(window, render);
    updatePetGazeConfiguration(window, render, render.flipped);
    setPetCursorWatching(window, Boolean(render.motion?.metadata.model));
    if (!render.motion) updatePetActivityRender(window, render);
    applyLinuxPetWindowShape(window, render.petScale, hasBubble, hasPinned, hasMediaBubble, bubbleIsReviewable(pluginBubbles));
  };
  if (record.loadSequence !== sequence || window.isDestroyed()) return;
  const appearance = preparePetAppearance(window, render);
  noteClassicOutfit(window, render);
  if (tryUpdateLoadedPetContent(window, render, "default", sequence, commit, appearance)) {
    if (appearance) applyPetBodyRender(window, render, appearance);
    return;
  }
  record.resetBodyReady?.();
  applyPetBodyRender(window, render, appearance);
  await loadPetHtmlFile(window, render.html, "default", sequence).then(() => {
    if (record.loadSequence !== sequence || window.isDestroyed()) return;
    if (!render.motion) releaseWindowSnapshots(window);
    record.renderCache = render.cacheKey;
    commit();
    if (!render.motion) commitRenderedOutfit(window.id, render.renderedPetId, classicPresentationId(render));
    if (!render.motion) commitClassicCompanionAppearance(window, render);
  }).catch((error: unknown) => {
    logError("pet.window", "default content load failed", error instanceof Error ? error : { error });
    console.error("Failed to load default pet URL.", error);
  });
}

export async function loadExplicitPetContent(
  window: BrowserWindow,
  petId: string,
  display: PetTransientDisplay | null = null,
  badge: PetStatusBadgeReaction | null = null,
  dismissToken?: string,
  scaleOverride?: PetScaleValue,
  pluginBubbles: PetPluginBubbles | null = null,
): Promise<void> {
  preparePetActivityRender(window, Boolean(display || badge || pluginBubbles?.transient || pluginBubbles?.pinned?.bubble.input));
  const sequence = allocateWindowLoadSequence(window);
  try {
    applyPetWindowFocusPolicy(window, petBubbleHasKeyboardControls(pluginBubbles));
    const state = getAppStateSnapshot();
    const pet = state.pets.installed.find((candidate) => candidate.id === petId);
    if (!pet || pet.broken) {
      throw new Error(`Cannot render explicit pet: ${petId}`);
    }
    debug("pet.window", "explicit content render begin", { windowId: window.id, sequence, petId, displayName: pet.displayName, hasDisplay: Boolean(display), reaction: display?.reaction, hasMessage: Boolean(display?.message), badge });
    const record = ensurePetWindowRecord(window);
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
    const bubbleHtml = createBubbleMarkup(display, false, badge, dismissToken, pluginBubbles, speechBubblesEnabled, getBubbleLookForPet(petId));
    const hasBubble = Boolean(bubbleHtml.trim());
    const hasMediaBubble = bubbleHasMediaPreview(display, false, pluginBubbles, speechBubblesEnabled);
    const commit = () => {
      record.classicReactionState = render.reactionState;
      rememberPetRenderGeometry(window, render);
      updatePetGazeConfiguration(window, render, render.flipped);
      setPetCursorWatching(window, Boolean(render.motion?.metadata.model));
      if (!render.motion) updatePetActivityRender(window, render);
      applyLinuxPetWindowShape(window, scale, hasBubble, hasPinned, hasMediaBubble, bubbleIsReviewable(pluginBubbles));
    };
    if (record.loadSequence !== sequence || window.isDestroyed()) return;
    const appearance = preparePetAppearance(window, render);
    noteClassicOutfit(window, render);
    if (tryUpdateLoadedPetContent(window, render, `explicit-${pet.id}`, sequence, commit, appearance)) {
      if (appearance) applyPetBodyRender(window, render, appearance);
      return;
    }
    record.resetBodyReady?.();
    applyPetBodyRender(window, render, appearance);
    await loadPetHtmlFile(window, render.html, `explicit-${pet.id}`, sequence);
    if (record.loadSequence !== sequence || window.isDestroyed()) return;
    if (!render.motion) releaseWindowSnapshots(window);
    record.renderCache = render.cacheKey;
    commit();
    if (!render.motion) commitRenderedOutfit(window.id, render.renderedPetId, classicPresentationId(render));
    if (!render.motion) commitClassicCompanionAppearance(window, render);
  } catch (error: unknown) {
    logError("pet.window", "explicit content load failed", error instanceof Error ? error : { petId, error });
    console.error(`Failed to load explicit pet ${petId} URL.`, error);
  }
}

function applyPetWindowFocusPolicy(window: BrowserWindow, hasInteractiveInput: boolean): void {
  if (window.isDestroyed()) return;
  const record = ensurePetWindowRecord(window);
  const effectiveWaylandBackend = isEffectiveWaylandBackend();
  const focusable = shouldPetWindowBeFocusable(process.platform, effectiveWaylandBackend, hasInteractiveInput);
  if (record.focusPolicy === focusable) return;
  try {
    window.setFocusable(focusable);
    record.focusPolicy = focusable;
    debug("pet.window", "focus policy applied", { windowId: window.id, focusable, hasInteractiveInput, platform: process.platform, effectiveWaylandBackend });
  } catch (error) {
    logError("pet.window", "focus policy failed", error instanceof Error ? error : { windowId: window.id, focusable, hasInteractiveInput, error });
  }
}

export function refreshDefaultPetFocusPolicy(window: BrowserWindow): void {
  if (window.isDestroyed()) return;
  const state = getPetWindowSurfacePort().getCarrierPanelState(window);
  applyPetWindowFocusPolicy(window, isExpandedCarrierState(state) || state === "compact-chat");
}

function tryUpdateLoadedPetContent(
  window: BrowserWindow,
  render: PetContentRender,
  name: string,
  sequence: number,
  commit: () => void,
  appearance?: MotionAppearance,
): boolean {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return false;
  const record = ensurePetWindowRecord(window);
  const latestSequence = record.loadSequence || undefined;
  if (!isLatestPetRenderSequence(latestSequence, sequence)) {
    debug("pet.window", "content update skipped", { windowId: window.id, name, sequence, latestSequence, reason: "superseded" });
    return false;
  }
  const url = window.webContents.getURL();
  const updated = updateLoadedPetDocument(record.bodyReady, latestSequence, sequence, url, () => {
    const contentCommitToken = `${window.id}:${sequence}`;
    record.pendingContentCommit = {
      token: contentCommitToken,
      sequence,
      presentationId: appearance?.presentationId ?? null,
      outfitId: appearance?.outfitId ?? null,
      render,
      commit,
    };
    debug("pet.window", "content update in place", { windowId: window.id, name, sequence, reactionState: render.reactionState, cacheChanged: record.renderCache !== render.cacheKey });
    window.webContents.send("openpets:pet-content-state", {
      bodyHtml: render.bodyHtml,
      documentHtml: render.html,
      contentCommitToken,
      motionSnapshotId: appearance?.assets.snapshotId ?? null,
      motionPresentationId: appearance?.presentationId ?? null,
      motionOutfitId: appearance?.outfitId ?? null,
      displayName: render.displayName,
      assetName: render.assetName,
      reactionState: record.bodyState?.semanticState() ? "idle" : render.reactionState,
    });
    record.renderCache = render.cacheKey;
  });
  if (updated) {
    void queueWindowDocumentOperation(window, async () => {
      if (window.isDestroyed() || getPetWindowRecord(window)?.loadSequence !== sequence) return;
      await getWindowDocumentStorage(window).write(render.html);
    }).catch((error: unknown) => {
      logError("pet.window", "updated document write failed", error instanceof Error ? error : { windowId: window.id, error });
    });
  }
  return updated;
}

function allocateWindowLoadSequence(window: BrowserWindow): number {
  const record = ensurePetWindowRecord(window);
  const sequence = record.loadSequence + 1;
  record.loadSequence = sequence;
  return sequence;
}

function getWindowDocumentStorage(window: BrowserWindow) {
  const record = ensurePetWindowRecord(window);
  const existing = record.documentStorage;
  if (existing) return existing;
  const storage = createPetWindowDocumentStorage(app.getPath("userData"));
  record.documentStorage = storage;
  window.once("closed", () => {
    const pending = record.loadChain ?? Promise.resolve();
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

    const record = getPetWindowRecord(window);
    if (record?.loadSequence !== sequence) {
      debug("pet.window", "load skipped", { windowId: window.id, name: safeName, sequence, latestSequence: record?.loadSequence, reason: "superseded" });
      return;
    }

    const filePath = await getWindowDocumentStorage(window).write(html);
    if (window.isDestroyed()) {
      debug("pet.window", "load skipped", { windowId: window.id, name: safeName, sequence, reason: "destroyed-after-write" });
      return;
    }
    if (record.loadSequence !== sequence) {
      debug("pet.window", "load skipped", { windowId: window.id, name: safeName, sequence, reason: "superseded-after-write" });
      return;
    }
    debug("pet.window", "load file begin", { windowId: window.id, name: safeName, sequence, filePath });
    // A pet hidden over a fullscreen app stays click-through while it reloads.
    window.setIgnoreMouseEvents(isPetHiddenForFullscreen());
    try {
      await window.loadFile(filePath);
      debug("pet.window", "load file complete", { windowId: window.id, name: safeName, sequence, url: window.webContents.getURL() });
      if (record.loadSequence === sequence) applyPetWindowScaleOverride(window);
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
  const record = ensurePetWindowRecord(window);
  const previous = record.loadChain ?? Promise.resolve();
  const next = previous.catch(() => {}).then(operation);

  record.loadChain = next;
  void next.catch(() => {}).finally(() => {
    if (record.loadChain === next) record.loadChain = undefined;
  });

  return next;
}
