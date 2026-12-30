import { claudePermissionBubbleOwnerId } from "../integrations/claude-permission-prompt-contract.js";
import type { BrowserWindow } from "electron";

import { getAppStateSnapshot } from "../state/state-store.js";
import type { PetScaleValue } from "../state/app-state-core.js";
import type { Point } from "../platform/display.js";
import { debug, info, warn } from "../shared/logger.js";
import { notifyTrayMenuRefresh } from "../shared/shell-ui-port.js";
import { motionSetRoaming, motionStop } from "./pet-motion-engine.js";
import { registerRoamingPet, unregisterRoamingPet } from "./pet-roaming-controller.js";
import {
  createPersistentPetWindow,
  getCompanionPresentation,
  getCompanionSemanticState,
  getSafeDefaultPetPosition,
  hidePetWindow,
  isPetWindowDragging,
  loadPersistentPetContent,
  readWindowPosition,
  recoverPetMouseInterop,
  showPetHearts,
  showPetWindowInactive,
} from "./pet-window.js";
import { getPetReducedMotion } from "./pet-activities.js";
import type { PresentationOwnerToken } from "./companion-presentation.js";
import type { SleepyPet } from "./pet-auto-sleep.js";
import type { CompanionRecord } from "../state/companion-state.js";
import type { DefaultPetPositionState } from "./default-pet-position-state.js";
import { createCompanionMovementController, type PetMoveOptions, type PetWanderOptions } from "./companion-movement.js";
import { createCompanionPresentationBridge, type AgentPresentationToken } from "./companion-presentation-bridge.js";

export type { AgentPresentationToken, PetMoveOptions, PetWanderOptions };

export interface PetControllerPort {
  readonly getPetId: () => string;
  readonly motionHandleId: string;
  readonly getPositionState: () => DefaultPetPositionState;
  readonly recordPosition: (position: Point, displayKey: string) => void;
  readonly resetPosition: (position: Point) => void;
  readonly setVisibleIntent: (visible: boolean) => void;
  readonly getVisibleIntent: () => boolean;
  readonly shouldShowForExternalEvent: (visible: boolean, paused: boolean) => boolean;
  readonly bindChatWindow: (window: BrowserWindow) => void;
  readonly collapseChatWindow: (window: BrowserWindow) => void;
  readonly unbindChatWindow: (window: BrowserWindow) => void;
  readonly openManagerCheckIn: () => void;
}

const autoSleepOwner: PresentationOwnerToken = { pluginId: "openpets.host.auto-sleep", generation: 1 };

export type CompanionPetEventPublisher = (petId: string, name: string, payload: Record<string, unknown>) => void;

let companionPetEventPublisher: CompanionPetEventPublisher | null = null;

/** Wire plugin pet-event publishing without making companion carriers import plugins. */
export function setCompanionPetEventPublisher(publisher: CompanionPetEventPublisher | null): () => void {
  companionPetEventPublisher = publisher;
  return () => {
    if (companionPetEventPublisher === publisher) {
      companionPetEventPublisher = null;
    }
  };
}

export function createPetController(port: PetControllerPort) {
  let defaultPetWindow: BrowserWindow | null = null;
  let disposed = false;
  let windowGeneration = 0;
  let cancelPositionPersistence: (() => void) | null = null;
  let paused = false;
  const agentFocusCallbacks = new Map<symbol, () => void>();

  function getDefaultPetWindowForPlugins(): BrowserWindow | null {
    return defaultPetWindow && !defaultPetWindow.isDestroyed() ? defaultPetWindow : null;
  }

  function isDefaultPetVisible(): boolean {
    return Boolean(defaultPetWindow && !defaultPetWindow.isDestroyed() && defaultPetWindow.isVisible());
  }

  const presentationBridge = createCompanionPresentationBridge({
    motionHandleId: port.motionHandleId,
    isDisposed: () => disposed,
    isPaused: () => paused,
    isVisible: isDefaultPetVisible,
    getWindow: getDefaultPetWindowForPlugins,
    showForExternalEvent: showDefaultPetForExternalEvent,
    refreshContent: refreshDefaultPetContent,
    openManagerCheckIn: () => port.openManagerCheckIn(),
  });

  const movement = createCompanionMovementController({
    motionHandleId: port.motionHandleId,
    getPositionState: port.getPositionState,
    recordPosition: port.recordPosition,
    resetPosition: port.resetPosition,
    getWindow: getDefaultPetWindowForPlugins,
    isPaused: () => paused,
    hasRenderedDisplay: () => Boolean(presentationBridge.getRenderedDisplay()),
    hasRenderedBadge: () => Boolean(presentationBridge.getRenderedBadge()),
    refreshContent: refreshDefaultPetContent,
    recoverMouseInterop: recoverDefaultPetMouseInterop,
  });

  function showDefaultPet(): void {
    if (disposed) return;
    port.setVisibleIntent(true);
    showDefaultPetWindow("user");
  }

  function showDefaultPetForLan(): void {
    showDefaultPetWindow("external-event");
  }

  function showDefaultPetWindow(source: "user" | "external-event"): void {
    if (disposed) return;
    const window = getOrCreateDefaultPetWindow();
    info("pet.default", "show requested", { source, windowId: window.id, visible: window.isVisible(), minimized: window.isMinimized(), paused, petId: port.getPetId() });

    if (window.isMinimized()) {
      window.restore();
    }

    showPetWindowInactive(window);
    registerRoamingPet(port.motionHandleId, getDefaultPetWindowForPlugins, port.getPetId());
  }

  function hideDefaultPet(): void {
    port.setVisibleIntent(false);
    hideDefaultPetWindow();
  }

  function hideDefaultPetTemporarily(): void {
    if (hideDefaultPetWindow()) {
      refreshTrayMenuAfterVisibilityChange();
    }
  }

  function hideDefaultPetForLan(): void {
    hideDefaultPetWindow();
  }

  /** Apply canonical companion changes without persisting visibility or the outgoing position. */
  function syncDefaultCompanion(primary: CompanionRecord, previous: CompanionRecord | null, away: boolean): void {
    const changedPrimary = previous?.id !== primary.id;
    const changedPosition = changedPrimary
      || previous?.position?.x !== primary.position?.x
      || previous?.position?.y !== primary.position?.y;
    if (defaultPetWindow && !defaultPetWindow.isDestroyed() && changedPosition && !isPetWindowDragging(defaultPetWindow)) {
      const position = getSafeDefaultPetPosition(primary.position ?? undefined);
      const currentCollapsed = readWindowPosition(defaultPetWindow);
      if (currentCollapsed.x !== position.x || currentCollapsed.y !== position.y) {
        movement.applyCollapsedPositionToWindow(defaultPetWindow, position);
      }
    }
    if (!primary.visible || away) {
      if (defaultPetWindow && !defaultPetWindow.isDestroyed()) {
        hidePetWindow(defaultPetWindow);
        unregisterRoamingPet(port.motionHandleId);
        port.collapseChatWindow(defaultPetWindow);
      }
    } else if (!isDefaultPetVisible()) {
      showDefaultPetWindow("user");
    }
    if (primary.visible && !away && isDefaultPetVisible()) {
      motionSetRoaming(port.motionHandleId, getDefaultPetWindowForPlugins, primary.roamingEnabled && port.getVisibleIntent());
    }
    if (changedPrimary || previous?.displayName !== primary.displayName || JSON.stringify(previous?.personality) !== JSON.stringify(primary.personality)) {
      refreshDefaultPetContent();
    }
  }

  function hideDefaultPetWindow(): boolean {
    if (!defaultPetWindow || defaultPetWindow.isDestroyed()) {
      debug("pet.default", "hide skipped", { reason: "no-window" });
      return false;
    }
    const window = defaultPetWindow;
    const wasVisible = window.isVisible();
    presentationBridge.defaultPetBubbleArbiter.clearPlugin(claudePermissionBubbleOwnerId(port.getPetId()));
    const hidePosition = wasVisible ? readWindowPosition(window) : null;
    hidePetWindow(window);
    unregisterRoamingPet(port.motionHandleId);
    port.collapseChatWindow(window);
    if (!hidePosition || window.isDestroyed()) return wasVisible;

    info("pet.default", "hide requested", { windowId: window.id, position: hidePosition, petId: port.getPetId() });
    movement.handlePositionChanged(hidePosition);
    return wasVisible;
  }

  function refreshTrayMenuAfterVisibilityChange(): void {
    notifyTrayMenuRefresh();
  }

  function watchDefaultPetVisibility(window: BrowserWindow): void {
    window.on("show", refreshTrayMenuAfterVisibilityChange);
  }

  function getDefaultPetLanPosition(): { readonly x: number; readonly y: number } | null {
    if (!defaultPetWindow || defaultPetWindow.isDestroyed()) return null;
    return readWindowPosition(defaultPetWindow);
  }

  function setDefaultPetPaused(nextPaused: boolean): void {
    paused = nextPaused;
    info("pet.default", "pause changed", { paused });

    if (!defaultPetWindow || defaultPetWindow.isDestroyed()) {
      return;
    }

    if (paused) presentationBridge.applyUnderlyingBodyContext();
    refreshDefaultPetContent();
  }

  function getDefaultPetPaused(): boolean {
    return paused;
  }

  function refreshDefaultPetContent(): void {
    if (disposed) return;
    if (!defaultPetWindow || defaultPetWindow.isDestroyed()) {
      debug("pet.default", "refresh skipped", { reason: "no-window" });
      return;
    }

    void loadPersistentPetContent(
      defaultPetWindow,
      port.getPetId(),
      paused,
      presentationBridge.getRenderedDisplay(),
      presentationBridge.getRenderedBadge(),
      presentationBridge.getCurrentDismissToken(),
      presentationBridge.getDefaultPetPluginBubbles(),
    );
  }

  function recoverDefaultPetMouseInterop(reason: string): void {
    if (!defaultPetWindow || defaultPetWindow.isDestroyed()) {
      debug("pet.default", "mouse interop recovery skipped", { reason, skippedReason: "no-window" });
      return;
    }

    debug("pet.default", "mouse interop recovery requested", { windowId: defaultPetWindow.id, reason, petId: port.getPetId() });
    recoverPetMouseInterop(defaultPetWindow, reason);
  }

  function showDefaultPetForExternalEvent(): void {
    if (disposed) return;
    const visible = isDefaultPetVisible();
    if (!port.shouldShowForExternalEvent(visible, paused)) {
      debug("pet.default", "external show skipped", { visible, paused, desiredVisible: port.getVisibleIntent() });
      return;
    }

    showDefaultPetWindow("external-event");
  }

  function destroyDefaultPet(): void {
    if (disposed) return;
    disposed = true;
    windowGeneration += 1;
    const window = defaultPetWindow;
    defaultPetWindow = null;
    movement.cancelExternalPetMove();
    presentationBridge.dispose();
    cancelPositionPersistence?.();
    cancelPositionPersistence = null;
    agentFocusCallbacks.clear();
    motionStop(port.motionHandleId);
    unregisterRoamingPet(port.motionHandleId);
    if (!window || window.isDestroyed()) {
      debug("pet.default", "destroy skipped", { reason: "no-window" });
      return;
    }
    try {
      const destroyPosition = readWindowPosition(window);
      info("pet.default", "destroy requested", { windowId: window.id, position: destroyPosition, petId: port.getPetId() });
      movement.handlePositionChanged(destroyPosition);
    } catch (error) {
      warn("pet.default", "position save during destroy failed", { error: error instanceof Error ? error.message : String(error) });
    }
    try {
      port.collapseChatWindow(window);
    } catch (error) {
      warn("pet.default", "chat collapse during destroy failed", { error: error instanceof Error ? error.message : String(error) });
    }
    try {
      port.unbindChatWindow(window);
    } catch (error) {
      warn("pet.default", "chat unbind during destroy failed", { error: error instanceof Error ? error.message : String(error) });
    }
    try {
      window.setIgnoreMouseEvents(false);
    } finally {
      window.destroy();
    }
  }

  function getOrCreateDefaultPetWindow(): BrowserWindow {
    if (disposed) throw new Error("Pet carrier has been disposed.");
    if (defaultPetWindow && !defaultPetWindow.isDestroyed()) {
      return defaultPetWindow;
    }

    // The flat position is the most recently saved position across all monitors.
    // Do not scan every connected per-monitor entry here: display order is usually
    // primary-first, which can override the true last position with an older
    // primary-display entry.
    const position = getSafeDefaultPetPosition(port.getPositionState().position);
    const petId = port.getPetId();
    const state = getAppStateSnapshot();
    const displayName = state.pets.installed.find((pet) => pet.id === petId)?.displayName ?? petId;
    const generation = ++windowGeneration;
    let expectedWindow: BrowserWindow | null = null;
    const trackWindow = (window: BrowserWindow): void => {
      cancelPositionPersistence?.();
      defaultPetWindow = window;
      expectedWindow = window;
      watchDefaultPetVisibility(window);
      presentationBridge.syncNeedsYou();
      port.bindChatWindow(window);
      let timer: NodeJS.Timeout | null = null;
      const savePosition = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          if (defaultPetWindow === window && !window.isDestroyed()) {
            movement.handlePositionChanged(readWindowPosition(window));
          }
        }, 150);
      };
      window.on("move", savePosition);
      window.on("moved", savePosition);
      cancelPositionPersistence = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        window.removeListener("move", savePosition);
        window.removeListener("moved", savePosition);
      };
      window.on("close", (event) => {
        if (defaultPetWindow !== window) return;
        event.preventDefault();
        hideDefaultPetTemporarily();
      });
      window.on("closed", () => {
        if (defaultPetWindow !== window) return;
        cancelPositionPersistence?.();
        cancelPositionPersistence = null;
        unregisterRoamingPet(port.motionHandleId);
        port.collapseChatWindow(window);
        port.unbindChatWindow(window);
        info("pet.default", "closed", { windowId: window.id });
        defaultPetWindow = null;
      });
      refreshDefaultPetContent();
    };

    const createdWindow = createPersistentPetWindow({
      petId,
      displayName,
      scale: state.preferences.petScale as PetScaleValue,
      position,
      display: presentationBridge.getRenderedDisplay(),
      badge: presentationBridge.getRenderedBadge(),
      onCloseRequested: hideDefaultPet,
      get onFocusSessionWindow() {
        return [...agentFocusCallbacks.values()].at(-1);
      },
      onBubbleDismissed: presentationBridge.handleBubbleDismissed,
      onBubbleAction: (token, actionId) => presentationBridge.defaultPetBubbleArbiter.handleAction(token, actionId),
      onBubbleSubmit: (token, values) => presentationBridge.defaultPetBubbleArbiter.handleSubmit(token, values),
      onPetEvent: (name, payload) => {
        if (name === "pet:clicked") {
          presentationBridge.acknowledgeAgentNeed();
          presentationBridge.greet();
        }
        companionPetEventPublisher?.(port.motionHandleId, name, payload);
      },
      onPetRubbed: presentationBridge.petOnRub,
      onWindowReplaced: (replacement) => {
        if (generation !== windowGeneration || !expectedWindow || defaultPetWindow !== expectedWindow) {
          if (!replacement.isDestroyed()) replacement.destroy();
          return;
        }
        trackWindow(replacement);
      },
    }, presentationBridge.getCurrentDismissToken());
    trackWindow(createdWindow);
    info("pet.default", "created", { windowId: createdWindow.id, position, paused, petId });
    return createdWindow;
  }

  function registerAgentFocus(callback: () => void): () => void {
    const token = Symbol("agent-focus");
    agentFocusCallbacks.set(token, callback);
    return () => { agentFocusCallbacks.delete(token); };
  }

  function shouldOpenDefaultPetOnLaunch(): boolean {
    return port.getVisibleIntent();
  }

  function getRestState(): ReturnType<SleepyPet["restState"]> {
    const window = getDefaultPetWindowForPlugins();
    if (!window || !isDefaultPetVisible() || paused || isPetWindowDragging(window)) return "busy";
    // Null means the document has not reported yet; either way there is nothing to animate.
    if (getPetReducedMotion(window) !== false) return "busy";
    if (presentationBridge.isAgentKeepingAwake()) return "busy";
    const state = getCompanionSemanticState(window);
    if (state === null || state === "idle") return "free";
    return state === "resting" ? "resting" : "busy";
  }

  const sleeper: SleepyPet = {
    id: port.motionHandleId,
    restState: getRestState,
    async fallAsleep() {
      const window = getDefaultPetWindowForPlugins();
      if (!window) throw new Error("Pet window is unavailable.");
      presentationBridge.settleSilentAgent();
      return await getCompanionPresentation(window, port.motionHandleId).holdState(autoSleepOwner, "resting");
    },
    welcomeBack() {
      const window = getDefaultPetWindowForPlugins();
      if (window) showPetHearts(window, "welcome");
    },
    noteUserPresence: presentationBridge.noteUserPresence,
  };

  return {
    defaultPetBubbleArbiter: presentationBridge.defaultPetBubbleArbiter,
    getAgentPresentationContext: presentationBridge.getAgentPresentationContext,
    getAgentPresentationToken: presentationBridge.getAgentPresentationToken,
    isAgentPresentationCurrent: presentationBridge.isAgentPresentationCurrent,
    releaseAgentPresentation: presentationBridge.releaseAgentPresentation,
    registerAgentFocus,
    sleeper,
    acknowledgeAgentNeed: presentationBridge.acknowledgeAgentNeed,
    getDefaultPetPluginBubbles: presentationBridge.getDefaultPetPluginBubbles,
    greetOnArrival: presentationBridge.greetOnArrival,
    showDefaultPet,
    showDefaultPetForLan,
    hideDefaultPet,
    hideDefaultPetTemporarily,
    hideDefaultPetForLan,
    syncDefaultCompanion,
    getDefaultPetLanPosition,
    isDefaultPetVisible,
    setDefaultPetPaused,
    getDefaultPetPaused,
    getDefaultPetWindowForPlugins,
    refreshDefaultPetContent,
    recoverDefaultPetMouseInterop,
    applyExternalPetReaction: presentationBridge.applyExternalPetReaction,
    applyExternalPetSay: presentationBridge.applyExternalPetSay,
    presentManagerCheckInOffer: presentationBridge.presentManagerCheckInOffer,
    openDefaultPetManagerCheckIn: presentationBridge.openDefaultPetManagerCheckIn,
    applyExternalPetShowMedia: presentationBridge.applyExternalPetShowMedia,
    applyExternalPetStatusReaction: presentationBridge.applyExternalPetStatusReaction,
    applyExternalPetMoveBy: movement.applyExternalPetMoveBy,
    applyExternalPetWander: movement.applyExternalPetWander,
    applyExternalPetMoveToHome: movement.applyExternalPetMoveToHome,
    cancelExternalPetMove: movement.cancelExternalPetMove,
    destroyDefaultPet,
    reclampDefaultPetWindow: movement.reclampDefaultPetWindow,
    shouldOpenDefaultPetOnLaunch,
    resetDefaultPetToInitialPosition: movement.resetDefaultPetToInitialPosition,
  };
}
