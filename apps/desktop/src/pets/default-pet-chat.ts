import { BrowserWindow, ipcMain, screen, type IpcMainInvokeEvent } from "electron";

import { debug, error as logError, warn } from "../shared/logger.js";
import { getPetAssistantConversationController, getPetAssistantConversationId, isPetAssistantConversationSwitching, onPetAssistantConversationControllerChange } from "../assistant/pet-assistant-host.js";
import { createEmptyPetAssistantConversationSnapshot, validateConversationMessageInput, type PetAssistantConversationSnapshot } from "../assistant/pet-assistant-conversation.js";
import type { VoiceAssistantTalkEvent, VoiceAssistantTalkSnapshot } from "../voice/voice-assistant-host.js";
import { createPetCarrierSurface, isExpandedCarrierState, type PetCarrierMode } from "./pet-carrier-surface.js";
import { getAppStateSnapshot } from "../state/state-store.js";
import { defaultPetSprite } from "@open-pets/pet-format/animation";
import { defaultPetWindowSize } from "../platform/display.js";
import { getManagerCheckInService, type ManagerCheckInPetSnapshot } from "../teams/manager-check-in-service.js";
import { interruptPetActivity } from "./pet-activities.js";
import { motionSetWindowSize } from "./pet-motion-engine.js";
import { applyLinuxPetWindowShapeWithExpansion, refreshDefaultPetFocusPolicy } from "./pet-window.js";

export interface VoiceChatBridgePort {
  readonly getSnapshot: () => VoiceAssistantTalkSnapshot;
  readonly start: () => Promise<VoiceAssistantTalkSnapshot>;
  readonly toggle: () => Promise<VoiceAssistantTalkSnapshot>;
  readonly retry: () => Promise<VoiceAssistantTalkSnapshot>;
  readonly mute: () => Promise<VoiceAssistantTalkSnapshot>;
  readonly unmute: () => Promise<VoiceAssistantTalkSnapshot>;
  readonly interrupt: () => Promise<VoiceAssistantTalkSnapshot>;
  readonly end: () => Promise<VoiceAssistantTalkSnapshot>;
  readonly onEvent: (listener: (event: VoiceAssistantTalkEvent) => void) => () => void;
}

let defaultPetWindowRef: BrowserWindow | null = null;
const defaultPetPanelStates = ["collapsed", "compact-chat", "expanded-chat", "expanded-check-in", "expanded-session"] as const;
export type DefaultPetPanelState = PetCarrierMode;
const carrierSurfaces = new WeakMap<BrowserWindow, ReturnType<typeof createPetCarrierSurface>>();
const panelCollapseListeners = new Set<() => void>();

export function subscribeDefaultPetPanelCollapse(listener: () => void): () => void {
  panelCollapseListeners.add(listener);
  return () => {
    panelCollapseListeners.delete(listener);
  };
}
let handlersInstalled = false;
let voiceBridge: VoiceChatBridgePort | null = null;
let conversationUnsubscribe: (() => void) | null = null;
let voiceUnsubscribe: (() => void) | null = null;
let petPanelEventSequence = 0;
let conversationPresentationSequence = 0;
let petCheckInSubmission: Promise<ManagerCheckInPetSnapshot> | null = null;

/** Returns true only when the assistant Chat history surface is expanded. */
export function isDefaultPetChatExpanded(): boolean {
  return getDefaultPetPanelState() === "expanded-chat";
}

export function isDefaultPetCarrierExpanded(): boolean {
  return isExpandedCarrierState(getDefaultPetPanelState());
}

export function isDefaultPetChatCompactOpen(): boolean {
  return getDefaultPetPanelState() === "compact-chat";
}

export function isDefaultPetCheckInOpen(): boolean {
  return getDefaultPetPanelState() === "expanded-check-in";
}

export function getDefaultPetPanelState(): DefaultPetPanelState {
  return defaultPetWindowRef ? getCarrierPanelState(defaultPetWindowRef) : "collapsed";
}

export function getCarrierPanelState(window: BrowserWindow): DefaultPetPanelState {
  return carrierSurfaces.get(window)?.getState() ?? "collapsed";
}

export function getCarrierChatPanelHeight(window: BrowserWindow): number | undefined {
  return carrierSurfaces.get(window)?.getChatHeight();
}

export function isDefaultPetPanelState(value: unknown): value is DefaultPetPanelState {
  return typeof value === "string" && defaultPetPanelStates.includes(value as DefaultPetPanelState);
}

export function projectDefaultPetPanelState(value: unknown): DefaultPetPanelState {
  return isDefaultPetPanelState(value) ? value : "collapsed";
}

export function bindPetCarrierSurface(window: BrowserWindow): void {
  if (carrierSurfaces.has(window)) return;
  const surface = createPetCarrierSurface({
    getBounds: () => window.isDestroyed() ? null : window.getBounds(),
    getWorkArea: (bounds) => screen.getDisplayMatching(bounds)?.workArea,
    getCollapsedSize: () => defaultPetWindowSize,
    getScaledSpriteHeight: () => Math.ceil(defaultPetSprite.frameHeight * (Number(getAppStateSnapshot().preferences.petScale) || 1)),
    applyBounds: (bounds) => {
      debug("pet.chat", "carrier bounds changed", { windowId: window.id, bounds });
      if (!window.isDestroyed()) {
        window.setBounds(bounds, false);
        motionSetWindowSize(window, bounds);
      }
    },
    interruptActivity: () => interruptPetActivity(window),
    refreshInput: (state, chatHeight) => {
      if (window.isDestroyed() || carrierSurfaces.get(window) !== surface || surface.getState() !== state || surface.getChatHeight() !== chatHeight) return;
      applyLinuxPetWindowShapeWithExpansion(window, isExpandedCarrierState(state), state === "compact-chat", chatHeight);
      refreshDefaultPetFocusPolicy(window);
    },
    activate: () => {
      if (window.isDestroyed()) return;
      window.setFocusable(true);
      window.focus();
    },
    publishPanelState: (next, previous) => {
      if (window.isDestroyed() || window.webContents.isDestroyed()) return;
      const compactWasOpen = previous === "compact-chat";
      const compactIsOpen = next === "compact-chat";
      if (compactWasOpen !== compactIsOpen) window.webContents.send("openpets:default-pet-chat-compact-changed", compactIsOpen);
      const sessionInvolved = previous === "expanded-session" || next === "expanded-session";
      if (isExpandedCarrierState(previous) !== isExpandedCarrierState(next) && !sessionInvolved) {
        window.webContents.send("openpets:default-pet-chat-expansion-changed", isExpandedCarrierState(next));
      }
      sendPanelState(window);
      if (next === "collapsed" && previous !== "collapsed") {
        for (const listener of panelCollapseListeners) {
          try {
            listener();
          } catch (error) {
            debug("pet.chat", "collapse listener failed", { error: String(error) });
          }
        }
      }
    },
    onListenerError: (error) => logError("pet.chat", "panel state listener failed", error instanceof Error ? error : { error }),
  });
  carrierSurfaces.set(window, surface);
  window.once("closed", () => {
    if (defaultPetWindowRef === window) unbindDefaultPetChatWindow();
    carrierSurfaces.delete(window);
    surface.dispose();
  });
}

export function bindDefaultPetChatWindow(window: BrowserWindow): void {
  if (defaultPetWindowRef === window) return;
  unbindDefaultPetChatWindow();
  bindPetCarrierSurface(window);
  defaultPetWindowRef = window;
  attachHostSubscriptions(window);
  sendInitialManagerCheckInState(window);
  sendPanelState(window);
}

export function unbindDefaultPetChatWindow(): void {
  teardownHostSubscriptions();
  defaultPetWindowRef = null;
}

function selectedSurface() {
  return defaultPetWindowRef ? carrierSurfaces.get(defaultPetWindowRef) : undefined;
}

export function expandDefaultPetChat(): void {
  selectedSurface()?.setMode("expanded-chat", true);
}
export function collapseDefaultPetChat(): void {
  selectedSurface()?.setMode("collapsed");
}
export function toggleDefaultPetChat(): void {
  selectedSurface()?.setMode(isDefaultPetChatExpanded() ? "collapsed" : "expanded-chat", true);
}
export function setDefaultPetChatCompactOpen(open: boolean): void {
  if (isDefaultPetCarrierExpanded()) return;
  selectedSurface()?.setMode(open ? "compact-chat" : "collapsed");
}
export function getDefaultPetSessionTarget() {
  const window = defaultPetWindowRef;
  return window ? getCarrierSessionTarget(window) : null;
}

export function getCarrierSessionTarget(window: BrowserWindow) {
  const surface = carrierSurfaces.get(window);
  if (window.isDestroyed() || !surface) return null;
  return {
    window,
    open: (height: number) => surface.openSession(height),
    close: () => surface.closeSession(),
    isOpen: () => surface.getState() === "expanded-session",
    setMeasuredHeight: (height: number) => surface.setSessionMeasuredHeight(height),
    subscribe: (listener: (state: PetCarrierMode) => void) => surface.subscribe(listener),
  };
}
export function openDefaultPetCheckIn(): void {
  selectedSurface()?.setMode("expanded-check-in", true);
}
export function closeDefaultPetCheckIn(): void {
  if (isDefaultPetCheckInOpen()) selectedSurface()?.setMode("collapsed");
}

export function setDefaultPetChatVoiceBridge(bridge: VoiceChatBridgePort | null): () => void {
  voiceBridge = bridge;
  if (defaultPetWindowRef && !defaultPetWindowRef.isDestroyed()) {
    attachHostSubscriptions(defaultPetWindowRef);
  }
  return () => {
    if (voiceBridge === bridge) {
      voiceBridge = null;
      if (voiceUnsubscribe) {
        try {
          voiceUnsubscribe();
        } catch (error) {
          debug("pet.chat", "voice unsubscribe failed", { error: String(error) });
        }
        voiceUnsubscribe = null;
      }
    }
  };
}

function requireVoiceBridge(): VoiceChatBridgePort {
  if (!voiceBridge) {
    throw new Error("Voice assistant is still starting.");
  }
  return voiceBridge;
}

export function installDefaultPetChatIpcHandlers(options?: { readonly voiceBridge?: VoiceChatBridgePort }): void {
  if (options?.voiceBridge) {
    setDefaultPetChatVoiceBridge(options.voiceBridge);
  }
  if (handlersInstalled) return;
  handlersInstalled = true;

  ipcMain.on("openpets:default-pet-chat-toggle", (event) => {
    if (!isAuthorizedDefaultPetSender(event.sender.id)) {
      warn("pet.chat", "unauthorized toggle request", { senderId: event.sender.id });
      return;
    }
    toggleDefaultPetChat();
  });

  ipcMain.on("openpets:default-pet-chat-expand", (event) => {
    if (!isAuthorizedDefaultPetSender(event.sender.id)) return;
    expandDefaultPetChat();
  });

  ipcMain.on("openpets:default-pet-chat-collapse", (event) => {
    if (!isAuthorizedDefaultPetSender(event.sender.id)) return;
    collapseDefaultPetChat();
  });

  ipcMain.on("openpets:default-pet-chat-compact-open", (event) => {
    if (!isAuthorizedDefaultPetSender(event.sender.id)) return;
    setDefaultPetChatCompactOpen(true);
  });

  ipcMain.on("openpets:default-pet-chat-compact-close", (event) => {
    if (!isAuthorizedDefaultPetSender(event.sender.id)) return;
    setDefaultPetChatCompactOpen(false);
  });

  ipcMain.on("openpets:default-pet-chat-panel-resize", (event, rawHeight: unknown) => {
    if (!isAuthorizedDefaultPetSender(event.sender.id)) return;
    if (typeof rawHeight === "number") selectedSurface()?.setChatHeight(rawHeight);
  });

  handleChat("openpets:default-pet-chat-get-snapshot", () => {
    return presentConversationSnapshot(getPetAssistantConversationController()?.getSnapshot() ?? createEmptyPetAssistantConversationSnapshot(getPetAssistantConversationId() ?? ""));
  });

  handleChat("openpets:default-pet-chat-is-expanded", () => {
    return isDefaultPetChatExpanded();
  });

  handleChat("openpets:default-pet-chat-is-compact-open", () => {
    return isDefaultPetChatCompactOpen();
  });

  handleChat("openpets:default-pet-check-in-get-snapshot", () => {
    return getManagerCheckInService().getPetSnapshot();
  });

  handleChat("openpets:default-pet-check-in-open", () => {
    openDefaultPetCheckIn();
    return getManagerCheckInService().getPetSnapshot();
  });

  handleChat("openpets:default-pet-check-in-close", () => {
    closeDefaultPetCheckIn();
  });

  handleChat("openpets:default-pet-check-in-submit", async (_event, input: unknown) => {
    if (petCheckInSubmission) return petCheckInSubmission;
    const operation = getManagerCheckInService()
      .submit(input as {
        readonly scheduleId: unknown;
        readonly scheduleRevision: unknown;
        readonly cycleId: unknown;
      readonly feelingCode: unknown;
      readonly note?: unknown;
    })
      .then(() => getManagerCheckInService().getPetSnapshot());
    petCheckInSubmission = operation;
    try {
      return await operation;
    } finally {
      if (petCheckInSubmission === operation) petCheckInSubmission = null;
    }
  });

  ipcMain.handle("openpets:default-pet-panel-get-state", (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    return window ? getCarrierPanelState(window) : "collapsed";
  });

  ipcMain.handle("openpets:default-pet-chat-is-bound", (event) => {
    return isAuthorizedDefaultPetSender(event.sender.id);
  });

  handleChat("openpets:default-pet-chat-send-message", async (_event, text: unknown) => {
    if (isPetAssistantConversationSwitching()) throw new Error("Companion selection is in progress.");
    const controller = getPetAssistantConversationController();
    if (!controller) {
      throw new Error("Pet Assistant is still starting.");
    }
    const validated = validateConversationMessageInput(text);
    return controller.sendTypedMessage(validated);
  });

  handleChat("openpets:default-pet-chat-cancel-turn", () => {
    return { cancelled: getPetAssistantConversationController()?.cancelTypedTurn() ?? false };
  });

  handleChat("openpets:default-pet-chat-get-voice-snapshot", () => {
    return requireVoiceBridge().getSnapshot();
  });

  handleChat("openpets:default-pet-chat-voice-start", () => {
    return requireVoiceBridge().start();
  });

  // Talk button on the pet: a second click submits an active generic recording
  // and otherwise ends the session.
  handleChat("openpets:default-pet-chat-voice-toggle", () => {
    return requireVoiceBridge().toggle();
  });

  handleChat("openpets:default-pet-chat-voice-retry", () => {
    return requireVoiceBridge().retry();
  });

  handleChat("openpets:default-pet-chat-voice-mute", () => {
    return requireVoiceBridge().mute();
  });

  handleChat("openpets:default-pet-chat-voice-unmute", () => {
    return requireVoiceBridge().unmute();
  });

  handleChat("openpets:default-pet-chat-voice-interrupt", () => {
    return requireVoiceBridge().interrupt();
  });

  handleChat("openpets:default-pet-chat-voice-end", () => {
    return requireVoiceBridge().end();
  });
}

function handleChat<T extends unknown[]>(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: T) => unknown,
): void {
  ipcMain.handle(channel, (event, ...args: T) => {
    if (!isAuthorizedDefaultPetSender(event.sender.id)) {
      throw new Error("Chat request came from an unexpected window.");
    }
    return handler(event, ...args);
  });
}

function isAuthorizedDefaultPetSender(senderWebContentsId: number): boolean {
  return Boolean(
    defaultPetWindowRef
    && !defaultPetWindowRef.isDestroyed()
    && !isPetAssistantConversationSwitching()
    && defaultPetWindowRef.webContents.id === senderWebContentsId,
  );
}

function attachHostSubscriptions(window: BrowserWindow): void {
  teardownHostSubscriptions();

  const webContents = window.webContents;
  if (webContents.isDestroyed()) return;

  // 1. Voice assistant events
  if (voiceBridge) {
    voiceUnsubscribe = voiceBridge.onEvent((voiceEvent) => {
      if (webContents.isDestroyed()) {
        teardownHostSubscriptions();
        return;
      }
      if (defaultPetWindowRef !== window || isPetAssistantConversationSwitching()) return;
      try {
        webContents.send("openpets:default-pet-chat-voice-event", voiceEvent);
      } catch (error) {
        logError("pet.chat", "voice event send failed", error instanceof Error ? error : { error });
      }
    });
    try {
      if (defaultPetWindowRef === window && !isPetAssistantConversationSwitching()) {
        webContents.send("openpets:default-pet-chat-voice-event", {
          type: "snapshot",
          sequence: 0,
          snapshot: voiceBridge.getSnapshot(),
        });
      }
    } catch (error) {
      logError("pet.chat", "initial voice snapshot send failed", error instanceof Error ? error : { error });
    }
  }

  // 2. Conversation events
  let unsubscribeProjection: (() => void) | null = null;
  const attachConversation = (controller: NonNullable<ReturnType<typeof getPetAssistantConversationController>>): void => {
    if (webContents.isDestroyed()) return;
    unsubscribeProjection?.();
    unsubscribeProjection = controller.subscribe((event) => {
      if (webContents.isDestroyed()) {
        teardownHostSubscriptions();
        return;
      }
      if (defaultPetWindowRef !== window) return;
      if (event.snapshot.conversationId !== getPetAssistantConversationId()) return;
      try {
        const snapshot = presentConversationSnapshot(event.snapshot);
        webContents.send("openpets:default-pet-chat-event", { ...event, sequence: snapshot.lastSequence, snapshot });
      } catch (error) {
        logError("pet.chat", "conversation event send failed", error instanceof Error ? error : { error });
      }
    });
    // Send initial snapshot on attach
    try {
      const current = controller.getSnapshot();
      if (defaultPetWindowRef !== window || current.conversationId !== getPetAssistantConversationId()) return;
      const snapshot = presentConversationSnapshot(current);
      webContents.send("openpets:default-pet-chat-event", {
        type: "snapshot",
        sequence: snapshot.lastSequence,
        snapshot,
      });
    } catch (error) {
      logError("pet.chat", "initial conversation snapshot send failed", error instanceof Error ? error : { error });
    }
  };

  const unsubscribeSelection = onPetAssistantConversationControllerChange(attachConversation);
  conversationUnsubscribe = () => {
    unsubscribeProjection?.();
    unsubscribeSelection();
  };
}

function presentConversationSnapshot(snapshot: PetAssistantConversationSnapshot): PetAssistantConversationSnapshot {
  return { ...snapshot, lastSequence: ++conversationPresentationSequence };
}

function teardownHostSubscriptions(): void {
  if (conversationUnsubscribe) {
    try { conversationUnsubscribe(); } catch (error) { debug("pet.chat", "conversation unsubscribe failed", { error: String(error) }); }
    conversationUnsubscribe = null;
  }
  if (voiceUnsubscribe) {
    try { voiceUnsubscribe(); } catch (error) { debug("pet.chat", "voice unsubscribe failed", { error: String(error) }); }
    voiceUnsubscribe = null;
  }
}

/** Broadcast the pet-safe projection from the main-process service subscription. */
export function broadcastDefaultPetManagerCheckInSnapshot(snapshot: ManagerCheckInPetSnapshot): void {
  if (!defaultPetWindowRef || defaultPetWindowRef.isDestroyed()) return;
  sendManagerCheckInSnapshot(defaultPetWindowRef, snapshot);
}

function sendManagerCheckInSnapshot(window: BrowserWindow, snapshot: ManagerCheckInPetSnapshot): void {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return;
  window.webContents.send("openpets:default-pet-check-in-event", {
    type: "snapshot",
    sequence: ++petPanelEventSequence,
    snapshot,
  });
}

function sendInitialManagerCheckInState(window: BrowserWindow): void {
  try {
    sendManagerCheckInSnapshot(window, getManagerCheckInService().getPetSnapshot());
  } catch (error) {
    // The manager service is initialized before normal pet creation. A
    // replacement window during early startup can still bind before it is
    // available; the renderer's initial invoke will retry in that case.
    debug("pet.chat", "manager check-in initial snapshot skipped", { error: String(error) });
  }
}

function sendPanelState(window: BrowserWindow): void {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return;
  window.webContents.send("openpets:default-pet-panel-state", {
    type: "panel-state",
    sequence: ++petPanelEventSequence,
    state: getCarrierPanelState(window),
  });
}
