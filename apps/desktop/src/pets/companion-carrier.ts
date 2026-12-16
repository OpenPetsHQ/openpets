import { BrowserWindow, type Display } from "electron";

import { getAppStateSnapshot } from "../state/state-store.js";
import type { PetScaleValue } from "../state/app-state-core.js";
import { defaultPetWindowSize, getAllDisplayKeys, getDefaultPetInitialPosition, getDisplayKey, getDisplayKeyForPosition, type Point } from "../platform/display.js";
import { toWindowPositionForBounds } from "./default-pet-chat-geometry.js";
import { motionCancelExplicitMove, motionHasPlay, motionMoveTo, motionSetRoaming, motionStop } from "./pet-motion-engine.js";
import { beginDefaultPetMove, cancelDefaultPetMove, finishDefaultPetMove, isDefaultPetMoveCurrent, type DefaultPetMoveCancellationState } from "./default-pet-move-cancellation.js";
import { registerRoamingPet, unregisterRoamingPet } from "./pet-roaming-controller.js";
import { debug, info, warn } from "../shared/logger.js";
import { t } from "../i18n/index.js";
import { transientDisplayMs, type OpenPetsReaction } from "../ipc/local-ipc-protocol.js";
import { applyPetBodyReaction, clearTransientReaction, createPersistentPetWindow, getCompanionPresentation, getSafeDefaultPetPosition, getTransientDisplayDurationMs, getTransientReactionAnimationMs, hidePetWindow, isPetWindowDragging, loadPersistentPetContent, mergePetTransientDisplay, readWindowPosition, recoverPetMouseInterop, setPetReactionState, showPetWindowInactive, type PetPluginBubbles, type PetShowMediaOptions, type PetStatusBadgeReaction, type PetTransientDisplay } from "./pet-window.js";
import { PetBubbleArbiter, type ActiveBubble, type PetBubbleSink } from "./plugin-bubble-arbiter.js";
import { notifyTrayMenuRefresh } from "../shared/shell-ui-port.js";
import { createClickGreeter } from "./pet-click-greeting.js";
import { createPetTransientPresentation, type PetTransientPresentation } from "./pet-transient-presentation.js";
import type { ManagerCheckInOffer } from "../teams/manager-check-in-service.js";
import type { DisplayChangeReason } from "./pet-display-coordinator.js";
import { setWindowPosition } from "../platform/window-position.js";
import { openExternalUrl } from "../platform/external-url-opener.js";
import { petBodyContext } from "./pet-body-state.js";
import type { MotionContextReaction } from "@open-pets/pet-format/motion";
import type { CompanionRecord } from "../state/companion-state.js";
import type { DefaultPetPositionState } from "./default-pet-position-state.js";

export type PetMoveOptions = { readonly x: number; readonly y: number; readonly durationMs?: number };
export type PetWanderOptions = { readonly distance?: number; readonly durationMs?: number };
export interface AgentPresentationToken {
  readonly dismissToken: string;
  readonly previousBodyContext: MotionContextReaction | "idle";
}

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
  let underlyingBodyContext: MotionContextReaction | "idle" = "idle";
  const agentFocusCallbacks = new Map<symbol, () => void>();
  const clickGreeter = createClickGreeter();

  function applyDefaultBodyReaction(reaction: OpenPetsReaction): void {
    const context = petBodyContext(reaction);
    if (context) underlyingBodyContext = context;
    if (!defaultPetWindow || defaultPetWindow.isDestroyed()) return;
    applyPetBodyReaction(defaultPetWindow, reaction);
  }
  const maxPluginMoveDistance = 160;
  const minPluginMoveDurationMs = 250;
  const maxPluginMoveDurationMs = 1_500;
  const defaultPetMoveState: DefaultPetMoveCancellationState = { generation: 0, activeGeneration: null };
  const busyStatusBadgeMs = 120_000;

  const transientPresentation: PetTransientPresentation = createPetTransientPresentation({
    mergeDisplay: mergePetTransientDisplay,
    getDisplayDurationMs: getDefaultTransientDisplayDurationMs,
    getReactionAnimationMs: getDefaultTransientReactionAnimationMs,
    clearReaction: clearTransientReaction,
    badgeExpiryMs: { busy: busyStatusBadgeMs, normal: transientDisplayMs },
    callbacks: {
      onRenderNeeded: () => refreshDefaultPetContent(),
      onReactionIdle: () => {
        if (defaultPetWindow && !defaultPetWindow.isDestroyed()) setPetReactionState(defaultPetWindow, "idle");
      },
    },
  });

  // Plugin bubble slots (SDK v3): the arbiter decides what each slot shows; the
  // sink merges its decisions into the default pet render.
  let pluginTransientBubble: ActiveBubble | null = null;
  let pluginPinnedBubble: ActiveBubble | null = null;
  const managerCheckInBubblePluginId = "openpets.manager-check-ins";
  const managerCheckInPresentationCallbacks = new Map<string, () => void>();
  let pendingManagerCheckInPresentation: (() => void) | null = null;

  const defaultPetBubbleSink: PetBubbleSink = {
    present(slot, content) {
      if (disposed) return;
      if (slot === "pinned") pluginPinnedBubble = content;
      else pluginTransientBubble = content;
      if (slot === "transient" && content?.pluginId === managerCheckInBubblePluginId) {
        const onPresented = managerCheckInPresentationCallbacks.get(content.token) ?? pendingManagerCheckInPresentation;
        if (onPresented) {
          managerCheckInPresentationCallbacks.delete(content.token);
          if (pendingManagerCheckInPresentation === onPresented) {
            pendingManagerCheckInPresentation = null;
          }
          onPresented();
        }
      }
      debug("pet.default", "plugin bubble slot", { slot, token: content?.token ?? null, pluginId: content?.pluginId });
      if (content) showDefaultPetForExternalEvent();
      refreshDefaultPetContent();
    },
  };

  /** The default pet's bubble arbiter — the Electron bubbles capability targets this. */
  const defaultPetBubbleArbiter = new PetBubbleArbiter(defaultPetBubbleSink);

  function getDefaultPetPluginBubbles(): PetPluginBubbles | null {
    if (!pluginTransientBubble && !pluginPinnedBubble) return null;
    return { transient: pluginTransientBubble, pinned: pluginPinnedBubble };
  }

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
        applyCollapsedPositionToWindow(defaultPetWindow, position);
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
    const hidePosition = wasVisible ? readWindowPosition(window) : null;
    hidePetWindow(window);
    unregisterRoamingPet(port.motionHandleId);
    port.collapseChatWindow(window);
    if (!hidePosition || window.isDestroyed()) return wasVisible;

    info("pet.default", "hide requested", { windowId: window.id, position: hidePosition, petId: port.getPetId() });
    handlePositionChanged(hidePosition);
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

  function isDefaultPetVisible(): boolean {
    return Boolean(defaultPetWindow && !defaultPetWindow.isDestroyed() && defaultPetWindow.isVisible());
  }

  function setDefaultPetPaused(nextPaused: boolean): void {
    paused = nextPaused;
    info("pet.default", "pause changed", { paused });

    if (!defaultPetWindow || defaultPetWindow.isDestroyed()) {
      return;
    }

    if (paused) applyPetBodyReaction(defaultPetWindow, underlyingBodyContext);
    refreshDefaultPetContent();
  }

  function getDefaultPetPaused(): boolean {
    return paused;
  }

  function getDefaultPetWindowForPlugins(): BrowserWindow | null {
    return defaultPetWindow && !defaultPetWindow.isDestroyed() ? defaultPetWindow : null;
  }

  function refreshDefaultPetContent(): void {
    if (disposed) return;
    if (!defaultPetWindow || defaultPetWindow.isDestroyed()) {
      debug("pet.default", "refresh skipped", { reason: "no-window" });
      return;
    }

    void loadPersistentPetContent(defaultPetWindow, port.getPetId(), paused, getRenderedDisplay(), getRenderedBadge(), getCurrentDismissToken(), getDefaultPetPluginBubbles());
  }

  function recoverDefaultPetMouseInterop(reason: string): void {
    if (!defaultPetWindow || defaultPetWindow.isDestroyed()) {
      debug("pet.default", "mouse interop recovery skipped", { reason, skippedReason: "no-window" });
      return;
    }

    debug("pet.default", "mouse interop recovery requested", { windowId: defaultPetWindow.id, reason, petId: port.getPetId() });
    recoverPetMouseInterop(defaultPetWindow, reason);
  }

  function applyExternalPetReaction(reaction: OpenPetsReaction): { readonly shown: boolean; readonly reason?: string } {
    if (paused) {
      return { shown: false, reason: "paused" };
    }

    setTransientDisplay({ reaction });
    showDefaultPetForExternalEvent();
    applyDefaultBodyReaction(reaction);
    return { shown: isDefaultPetVisible() };
  }

  function applyExternalPetSay(message: string, reaction?: OpenPetsReaction): { readonly shown: boolean; readonly reason?: string } {
    if (paused) {
      return { shown: false, reason: "paused" };
    }

    if (getAppStateSnapshot().preferences.speechBubblesEnabled === false) {
      if (reaction) applyExternalPetReaction(reaction);
      return { shown: false, reason: "disabled" };
    }

    if (!reaction) clearStatusBadge();
    setTransientDisplay({ message, reaction });
    showDefaultPetForExternalEvent();
    if (reaction) applyDefaultBodyReaction(reaction);
    return { shown: isDefaultPetVisible() };
  }

  function presentManagerCheckInOffer(
    offer: ManagerCheckInOffer,
    onOpenCheckIn: () => void,
    onPresented: () => void,
  ): { readonly shown: boolean; readonly reason?: string } {
    if (paused) {
      return { shown: false, reason: "paused" };
    }

    pendingManagerCheckInPresentation = onPresented;
    let handleId: string | null = null;
    const handle = defaultPetBubbleArbiter.show(
      managerCheckInBubblePluginId,
      {
        text: `${offer.title}\n${offer.introduction}\n${t("teams.checkIn.description")}`,
        priority: "high",
        durationMs: 12_000,
        actions: [
          {
            id: "open-manager-check-in",
            label: t("teams.checkIn.action.checkInNow"),
            style: "primary",
            dismissesBubble: true,
          },
        ],
      },
      {
        onAction: (actionId) => {
          if (actionId === "open-manager-check-in") {
            onOpenCheckIn();
          }
        },
        onSubmit: () => undefined,
        onDismiss: () => {
          if (handleId) {
            managerCheckInPresentationCallbacks.delete(handleId);
          }
          if (pendingManagerCheckInPresentation === onPresented) {
            pendingManagerCheckInPresentation = null;
          }
        },
      },
    );
    handleId = handle.id;

    if (pendingManagerCheckInPresentation === onPresented) {
      pendingManagerCheckInPresentation = null;
      managerCheckInPresentationCallbacks.set(handle.id, onPresented);
    }

    showDefaultPetForExternalEvent();
    const shown = defaultPetBubbleArbiter.snapshot().current?.token === handle.id;
    return { shown, ...(shown ? {} : { reason: "queued" }) };
  }

  /** Open the private check-in surface without routing through Control Center. */
  function openDefaultPetManagerCheckIn(): void {
    port.openManagerCheckIn();
  }

  function applyExternalPetShowMedia(options: PetShowMediaOptions): { readonly shown: boolean; readonly reason?: string } {
    if (paused) {
      return { shown: false, reason: "paused" };
    }

    if (getAppStateSnapshot().preferences.speechBubblesEnabled === false) {
      if (options.reaction) applyExternalPetReaction(options.reaction);
      return { shown: false, reason: "disabled" };
    }

    if (!options.reaction) clearStatusBadge();
    setTransientDisplay({ message: options.message, reaction: options.reaction, mediaPath: options.mediaPath, displayDurationMs: options.durationMs, clickUrl: options.clickUrl });
    showDefaultPetForExternalEvent();
    if (options.reaction) applyDefaultBodyReaction(options.reaction);
    return { shown: isDefaultPetVisible() };
  }

  function applyExternalPetStatusReaction(reaction: OpenPetsReaction | null): void {
    applyDefaultBodyReaction(reaction ?? "idle");
    if (reaction === null || reaction === "idle") clearStatusBadge();
    else setStatusBadge(reaction);
    refreshDefaultPetContent();
  }

  function applyExternalPetMoveBy(options: PetMoveOptions): Promise<{ readonly moved: boolean; readonly reason?: string }> {
    return moveDefaultPetBy(Number(options.x), Number(options.y), options.durationMs);
  }

  function applyExternalPetWander(options: PetWanderOptions): Promise<{ readonly moved: boolean; readonly reason?: string }> {
    if (!defaultPetWindow || defaultPetWindow.isDestroyed()) return Promise.resolve({ moved: false, reason: "no-window" });
    const blockedReason = getMovementBlockedReason(defaultPetWindow);
    if (blockedReason) {
      debug("pet.default", "wander skipped", { reason: blockedReason });
      return Promise.resolve({ moved: false, reason: blockedReason });
    }
    const distance = clampNumber(Number(options.distance ?? 80), 0, maxPluginMoveDistance);
    const angle = Math.random() * Math.PI * 2;
    const current = readWindowPosition(defaultPetWindow);
    const durationMs = clampNumber(Number(options.durationMs ?? 700), minPluginMoveDurationMs, maxPluginMoveDurationMs);
    const rawTarget = {
      x: current.x + Math.cos(angle) * distance,
      y: current.y + Math.sin(angle) * distance,
    };
    const target = getSafeDefaultPetPosition(rawTarget);
    return motionMoveTo(port.motionHandleId, getDefaultPetWindowForPlugins, target, { durationMs })
      .then(() => {
        // The move loop repositions the window via repeated setBounds() calls
        // (see pet-motion-engine.ts) without ever refreshing window content --
        // on Linux this can leave the pet's shape/paint stale and effectively
        // invisible until something else happens to trigger a refresh. Force
        // one here so every wander hop actually leaves the pet visible.
        refreshDefaultPetContent();
        return { moved: true } as const;
      })
      .catch(() => ({ moved: false, reason: "engine-error" } as const));
  }

  function applyExternalPetMoveToHome(): Promise<{ readonly moved: boolean; readonly reason?: string }> {
    if (!defaultPetWindow || defaultPetWindow.isDestroyed()) return Promise.resolve({ moved: false, reason: "no-window" });
    const current = readWindowPosition(defaultPetWindow);
    const home = getSafeDefaultPetPosition(getDefaultPetInitialPosition(defaultPetWindowSize));
    return moveDefaultPetBy(home.x - current.x, home.y - current.y, maxPluginMoveDurationMs, Number.POSITIVE_INFINITY);
  }

  /** Interrupt a legacy default-pet moveBy/moveToHome interpolation. */
  function cancelExternalPetMove(): void {
    cancelDefaultPetMove(defaultPetMoveState);
    motionCancelExplicitMove(port.motionHandleId);
  }

  function destroyDefaultPet(): void {
    if (disposed) return;
    disposed = true;
    windowGeneration += 1;
    const window = defaultPetWindow;
    defaultPetWindow = null;
    cancelExternalPetMove();
    clearDefaultPetDisplayTimers();
    cancelPositionPersistence?.();
    cancelPositionPersistence = null;
    try {
      defaultPetBubbleArbiter.dispose();
    } catch (error) {
      warn("pet.default", "bubble disposal failed", { error: error instanceof Error ? error.message : String(error) });
    }
    pluginTransientBubble = null;
    pluginPinnedBubble = null;
    managerCheckInPresentationCallbacks.clear();
    pendingManagerCheckInPresentation = null;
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
      handlePositionChanged(destroyPosition);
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

  function handleBubbleDismissed(dismissToken: string): void {
    debug("pet.default", "bubble dismissed callback", { windowId: defaultPetWindow?.id, dismissToken, currentGeneration: transientPresentation.getDismissToken() });
    if (PetBubbleArbiter.isArbiterToken(dismissToken)) {
      defaultPetBubbleArbiter.handleDismissed(dismissToken);
      return;
    }
    const result = transientPresentation.dismiss(dismissToken);
    if (!result.matched) {
      debug("pet.default", "bubble dismissed stale token", { dismissToken, currentGeneration: transientPresentation.getDismissToken() });
      return;
    }
    const clickUrl = result.display?.clickUrl;
    if (clickUrl) {
      info("pet.default", "media bubble clicked", { windowId: defaultPetWindow?.id });
      void openExternalUrl(clickUrl).catch((error: unknown) => {
        debug("pet.default", "media bubble click open failed", { error: error instanceof Error ? error.message : String(error) });
      });
    }
    if (defaultPetWindow && !defaultPetWindow.isDestroyed()) {
      refreshDefaultPetContent();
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
      port.bindChatWindow(window);
      let timer: NodeJS.Timeout | null = null;
      const savePosition = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          if (defaultPetWindow === window && !window.isDestroyed()) {
            handlePositionChanged(readWindowPosition(window));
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
      display: getRenderedDisplay(),
      badge: getRenderedBadge(),
      onCloseRequested: hideDefaultPet,
      get onFocusSessionWindow() {
        return [...agentFocusCallbacks.values()].at(-1);
      },
      onBubbleDismissed: handleBubbleDismissed,
      onBubbleAction: (token, actionId) => defaultPetBubbleArbiter.handleAction(token, actionId),
      onBubbleSubmit: (token, values) => defaultPetBubbleArbiter.handleSubmit(token, values),
      onPetEvent: (name, payload) => {
        if (name === "pet:clicked") greetOnClick();
        companionPetEventPublisher?.(port.motionHandleId, name, payload);
      },
      onWindowReplaced: (replacement) => {
        if (generation !== windowGeneration || !expectedWindow || defaultPetWindow !== expectedWindow) {
          if (!replacement.isDestroyed()) replacement.destroy();
          return;
        }
        trackWindow(replacement);
      },
    }, getCurrentDismissToken());
    trackWindow(createdWindow);
    info("pet.default", "created", { windowId: createdWindow.id, position, paused, petId });
    return createdWindow;
  }

  function setTransientDisplay(display: PetTransientDisplay): void {
    if (disposed) return;
    debug("pet.default", "transient display set", { reaction: display.reaction, hasMessage: Boolean(display.message), hasReactionMessage: Boolean(display.reactionMessage) });
    transientPresentation.setDisplay(display);
  }

  function getDefaultTransientReactionAnimationMs(transientDisplay: PetTransientDisplay): number | null {
    return getTransientReactionAnimationMs(transientDisplay);
  }

  function getDefaultTransientDisplayDurationMs(transientDisplay: PetTransientDisplay): number {
    return getTransientDisplayDurationMs(transientDisplay, getAppStateSnapshot().preferences.bubbleDurationScale);
  }

  function greetOnClick(): void {
    const companionId = port.motionHandleId;
    void clickGreeter.greet(() => {
      const window = defaultPetWindow;
      if (!window || window.isDestroyed() || isPetWindowDragging(window)) return null;
      return getCompanionPresentation(window, companionId);
    }).then((result) => {
      if (result) debug("pet.default", "click greeting settled", { companionId, status: result.status });
    }).catch((error: unknown) => {
      warn("pet.default", "click greeting failed", { companionId, error: error instanceof Error ? error.message : String(error) });
    });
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

  async function moveDefaultPetBy(rawX: number, rawY: number, rawDurationMs: unknown, maxDistance = maxPluginMoveDistance): Promise<{ readonly moved: boolean; readonly reason?: string }> {
    if (!defaultPetWindow || defaultPetWindow.isDestroyed()) return { moved: false, reason: "no-window" };
    const window = defaultPetWindow;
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
      await motionMoveTo(port.motionHandleId, getDefaultPetWindowForPlugins, target, { durationMs });
      if (!isDefaultPetMoveCurrent(defaultPetMoveState, generation)) return { moved: false, reason: "cancelled" };
      if (window.isDestroyed()) return { moved: false, reason: "destroyed" };
      if (motionHasPlay(port.motionHandleId)) return { moved: false, reason: "play-active" };
      handlePositionChanged(readWindowPosition(window));
      debug("pet.default", "move finished", { windowId: window.id, target });
      return { moved: true };
    } finally {
      finishDefaultPetMove(defaultPetMoveState, generation);
    }
  }

  function getMovementBlockedReason(window: BrowserWindow, allowMoving = false): string | undefined {
    if (motionHasPlay(port.motionHandleId)) return "play-active";
    if (defaultPetMoveState.activeGeneration !== null && !allowMoving) return "already-moving";
    if (!window.isVisible()) return "hidden";
    if (paused) return "paused";
    if (isPetWindowDragging(window)) return "dragging";
    if (getRenderedDisplay()) return "transient-display";
    if (getRenderedBadge()) return "status-active";
    return undefined;
  }

  function clampNumber(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) return min;
    return Math.min(Math.max(value, min), max);
  }

  function setStatusBadge(reaction: OpenPetsReaction): void {
    if (disposed) return;
    transientPresentation.setStatusBadge(reaction);
  }

  function clearStatusBadge(): void {
    transientPresentation.clearStatusBadge();
  }

  function clearDefaultPetDisplayTimers(): void {
    transientPresentation.reset();
  }

  function getRenderedDisplay(): PetTransientDisplay | null {
    return transientPresentation.getDisplay();
  }

  function getRenderedBadge(): PetStatusBadgeReaction | null {
    return transientPresentation.getBadge();
  }

  function getCurrentDismissToken(): string | undefined {
    return transientPresentation.getDismissToken();
  }

  function getAgentBodyContext(): MotionContextReaction | "idle" {
    return underlyingBodyContext;
  }

  function getAgentPresentationToken(previousBodyContext: MotionContextReaction | "idle"): AgentPresentationToken | undefined {
    const dismissToken = transientPresentation.getDismissToken();
    return dismissToken ? { dismissToken, previousBodyContext } : undefined;
  }

  function isAgentPresentationCurrent(token: AgentPresentationToken): boolean {
    return token.dismissToken === transientPresentation.getDismissToken();
  }

  function releaseAgentPresentation(token: AgentPresentationToken): void {
    if (!isAgentPresentationCurrent(token)) return;
    if (!transientPresentation.dismiss(token.dismissToken).matched) return;
    underlyingBodyContext = token.previousBodyContext;
    if (defaultPetWindow && !defaultPetWindow.isDestroyed()) {
      applyPetBodyReaction(defaultPetWindow, underlyingBodyContext);
    }
    refreshDefaultPetContent();
  }

  function registerAgentFocus(callback: () => void): () => void {
    const token = Symbol("agent-focus");
    agentFocusCallbacks.set(token, callback);
    return () => { agentFocusCallbacks.delete(token); };
  }

  /** Save the flat fallback and the per-monitor position in one state operation. */
  function handlePositionChanged(position: Point): void {
    const displayKey = getDisplayKeyForPosition(position);
    port.recordPosition(position, displayKey);
  }

  function reclampDefaultPetWindow(reason: DisplayChangeReason, changedDisplay?: Display): void {
    if (!defaultPetWindow || defaultPetWindow.isDestroyed()) {
      return;
    }

    const currentPosition = readWindowPosition(defaultPetWindow);
    const currentDisplayKey = getDisplayKeyForPosition(currentPosition);
    const changedDisplayKey = changedDisplay ? getDisplayKey(changedDisplay.bounds) : undefined;
    let restoredPosition: Point | undefined;

    // Only restore to a newly-added display. Iterating every connected display can
    // pick the primary display first and skip the secondary monitor that was just
    // reconnected.
    if (reason === "display-added" && changedDisplayKey && changedDisplayKey !== currentDisplayKey && getAllDisplayKeys().includes(changedDisplayKey)) {
      restoredPosition = port.getPositionState().perMonitorPositions?.[changedDisplayKey];
    }

    const safePosition = restoredPosition
      ? getSafeDefaultPetPosition(restoredPosition)
      : getSafeDefaultPetPosition(currentPosition);

    info("pet.default", "reclamp position", { windowId: defaultPetWindow.id, position: safePosition, restored: Boolean(restoredPosition), reason, changedDisplayKey });
    applyCollapsedPositionToWindow(defaultPetWindow, safePosition);
    handlePositionChanged(safePosition);
    recoverDefaultPetMouseInterop("display-change");
    // A live display-scale change invalidates the Linux setShape() click-through mask
    // (it's computed from the display's scaleFactor at render time — see
    // applyLinuxPetWindowShape() in pet-window.ts) — repositioning alone isn't enough,
    // the content/shape must be recomputed too, or the mask goes stale relative to the
    // new scale and the pet becomes invisible/unclickable.
    if (reason === "display-metrics-changed") {
      refreshDefaultPetContent();
    }
  }

  function shouldOpenDefaultPetOnLaunch(): boolean {
    return port.getVisibleIntent();
  }

  function resetDefaultPetToInitialPosition(): void {
    const safePosition = getSafeDefaultPetPosition(getDefaultPetInitialPosition(defaultPetWindowSize));
    port.resetPosition(safePosition);

    if (defaultPetWindow && !defaultPetWindow.isDestroyed()) {
      applyCollapsedPositionToWindow(defaultPetWindow, safePosition);
    }
  }

  return {
    defaultPetBubbleArbiter,
    getAgentBodyContext,
    getAgentPresentationToken,
    isAgentPresentationCurrent,
    releaseAgentPresentation,
    registerAgentFocus,
    getDefaultPetPluginBubbles,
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
    applyExternalPetReaction,
    applyExternalPetSay,
    presentManagerCheckInOffer,
    openDefaultPetManagerCheckIn,
    applyExternalPetShowMedia,
    applyExternalPetStatusReaction,
    applyExternalPetMoveBy,
    applyExternalPetWander,
    applyExternalPetMoveToHome,
    cancelExternalPetMove,
    destroyDefaultPet,
    reclampDefaultPetWindow,
    shouldOpenDefaultPetOnLaunch,
    resetDefaultPetToInitialPosition,
  };
}
