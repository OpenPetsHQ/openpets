import type { BrowserWindow } from "electron";

import { t } from "../i18n/index.js";
import { transientDisplayMs, type OpenPetsReaction } from "../ipc/local-ipc-protocol.js";
import { openExternalUrl } from "../platform/external-url-opener.js";
import { debug, info, warn } from "../shared/logger.js";
import { getAppStateSnapshot } from "../state/state-store.js";
import type { ManagerCheckInOffer } from "../teams/manager-check-in-service.js";
import type { MotionContextReaction } from "@open-pets/pet-format/motion";
import { createAgentAttention, isAgentTurnFinished, type AgentAttentionMoment } from "./agent-attention-core.js";
import { petBodyContext } from "./pet-body-state.js";
import { createClickGreeter } from "./pet-click-greeting.js";
import { createPettingResponse } from "./pet-petting-response.js";
import { createPetTransientPresentation, type PetTransientPresentation } from "./pet-transient-presentation.js";
import {
  applyPetBodyReaction,
  clearTransientReaction,
  getCommittedCompanionAppearance,
  getCompanionPresentation,
  getTransientDisplayDurationMs,
  getTransientReactionAnimationMs,
  isPetWindowDragging,
  mergePetTransientDisplay,
  setPetNeedsYou,
  setPetReactionState,
  type PetPluginBubbles,
  type PetShowMediaOptions,
  type PetStatusBadgeReaction,
  type PetTransientDisplay,
} from "./pet-window.js";
import { PetBubbleArbiter, type ActiveBubble, type PetBubbleSink } from "./plugin-bubble-arbiter.js";

/** The pose of a pet and what its agents wanted, before another agent borrows it. */
export interface AgentPresentationContext {
  readonly bodyContext: MotionContextReaction | "idle";
  readonly attention: AgentAttentionMoment;
}

export interface AgentPresentationToken {
  readonly dismissToken: string;
  readonly previousContext: AgentPresentationContext;
}

export interface CompanionPresentationBridgeDeps {
  readonly motionHandleId: string;
  readonly isDisposed: () => boolean;
  readonly isPaused: () => boolean;
  readonly isVisible: () => boolean;
  readonly getWindow: () => BrowserWindow | null;
  readonly showForExternalEvent: () => void;
  readonly refreshContent: () => void;
  readonly openManagerCheckIn: () => void;
}

const managerCheckInBubblePluginId = "openpets.manager-check-ins";
const busyStatusBadgeMs = 120_000;
/** How often, and for how long, a pet that just arrived is checked for being on screen. */
const arrivalCheckMs = 200;
const arrivalTimeoutMs = 10_000;

function getDefaultTransientReactionAnimationMs(transientDisplay: PetTransientDisplay): number | null {
  return getTransientReactionAnimationMs(transientDisplay);
}

function getDefaultTransientDisplayDurationMs(transientDisplay: PetTransientDisplay): number {
  return getTransientDisplayDurationMs(transientDisplay, getAppStateSnapshot().preferences.bubbleDurationScale);
}

export function createCompanionPresentationBridge(deps: CompanionPresentationBridgeDeps) {
  let underlyingBodyContext: MotionContextReaction | "idle" = "idle";
  const clickGreeter = createClickGreeter();
  let arrivalTimer: ReturnType<typeof setTimeout> | null = null;
  const pettingResponse = createPettingResponse();
  const agentAttention = createAgentAttention();

  // Plugin bubble slots (SDK v3): the arbiter decides what each slot shows; the
  // sink merges its decisions into the default pet render.
  let pluginTransientBubble: ActiveBubble | null = null;
  let pluginPinnedBubble: ActiveBubble | null = null;
  const managerCheckInPresentationCallbacks = new Map<string, () => void>();
  let pendingManagerCheckInPresentation: (() => void) | null = null;

  const transientPresentation: PetTransientPresentation = createPetTransientPresentation({
    mergeDisplay: mergePetTransientDisplay,
    getDisplayDurationMs: getDefaultTransientDisplayDurationMs,
    getReactionAnimationMs: getDefaultTransientReactionAnimationMs,
    clearReaction: clearTransientReaction,
    badgeExpiryMs: { busy: busyStatusBadgeMs, normal: transientDisplayMs },
    callbacks: {
      onRenderNeeded: () => deps.refreshContent(),
      onReactionIdle: () => {
        const window = deps.getWindow();
        if (window && !window.isDestroyed()) setPetReactionState(window, "idle");
      },
    },
  });

  const defaultPetBubbleSink: PetBubbleSink = {
    present(slot, content) {
      if (deps.isDisposed()) return;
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
      if (content) deps.showForExternalEvent();
      deps.refreshContent();
    },
  };

  /** The default pet's bubble arbiter — the Electron bubbles capability targets this. */
  const defaultPetBubbleArbiter = new PetBubbleArbiter(defaultPetBubbleSink);

  /** Shows or clears the "needs you" sign to match what the agents want now. */
  function syncNeedsYou(): void {
    const window = deps.getWindow();
    if (window && !window.isDestroyed()) setPetNeedsYou(window, agentAttention.needsUser());
  }

  function applyDefaultBodyReaction(reaction: OpenPetsReaction): void {
    agentAttention.note(reaction);
    // Agents announce the end of a turn, never "idle", so the end of a turn is
    // what returns the body to rest once its closing reaction has played.
    const turnFinished = isAgentTurnFinished(reaction) && underlyingBodyContext !== "idle";
    const context = turnFinished ? "idle" : petBodyContext(reaction);
    if (context) underlyingBodyContext = context;
    const window = deps.getWindow();
    if (!window || window.isDestroyed()) return;
    if (turnFinished) applyPetBodyReaction(window, "idle");
    applyPetBodyReaction(window, reaction);
    syncNeedsYou();
  }

  /** The user looked at the pet or answered the agent; keeps the body as it is. */
  function acknowledgeAgentNeed(): void {
    agentAttention.acknowledge();
    syncNeedsYou();
  }

  function noteUserPresence(present: boolean): void {
    if (!agentAttention.needsUser()) return;
    agentAttention.noteUserPresence(present);
    syncNeedsYou();
  }

  /** Drops the last working pose of an agent that went silent, so a waking pet rests instead of typing. */
  function settleSilentAgent(): void {
    if (agentAttention.keepsAwake() || underlyingBodyContext === "idle") return;
    underlyingBodyContext = "idle";
    applyUnderlyingBodyContext();
  }

  function applyUnderlyingBodyContext(): void {
    const window = deps.getWindow();
    if (!window || window.isDestroyed()) return;
    applyPetBodyReaction(window, underlyingBodyContext);
  }

  function getDefaultPetPluginBubbles(): PetPluginBubbles | null {
    if (!pluginTransientBubble && !pluginPinnedBubble) return null;
    return { transient: pluginTransientBubble, pinned: pluginPinnedBubble };
  }

  function setTransientDisplay(display: PetTransientDisplay): void {
    if (deps.isDisposed()) return;
    debug("pet.default", "transient display set", { reaction: display.reaction, hasMessage: Boolean(display.message), hasReactionMessage: Boolean(display.reactionMessage) });
    transientPresentation.setDisplay(display);
  }

  function applyExternalPetReaction(reaction: OpenPetsReaction): { readonly shown: boolean; readonly reason?: string } {
    if (deps.isPaused()) {
      return { shown: false, reason: "paused" };
    }

    setTransientDisplay({ reaction });
    deps.showForExternalEvent();
    applyDefaultBodyReaction(reaction);
    return { shown: deps.isVisible() };
  }

  function applyExternalPetSay(message: string, reaction?: OpenPetsReaction): { readonly shown: boolean; readonly reason?: string } {
    if (deps.isPaused()) {
      return { shown: false, reason: "paused" };
    }

    if (getAppStateSnapshot().preferences.speechBubblesEnabled === false) {
      if (reaction) applyExternalPetReaction(reaction);
      return { shown: false, reason: "disabled" };
    }

    if (!reaction) transientPresentation.clearStatusBadge();
    setTransientDisplay({ message, reaction });
    deps.showForExternalEvent();
    if (reaction) applyDefaultBodyReaction(reaction);
    return { shown: deps.isVisible() };
  }

  function presentManagerCheckInOffer(
    offer: ManagerCheckInOffer,
    onOpenCheckIn: () => void,
    onPresented: () => void,
  ): { readonly shown: boolean; readonly reason?: string } {
    if (deps.isPaused()) {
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

    deps.showForExternalEvent();
    const shown = defaultPetBubbleArbiter.snapshot().current?.token === handle.id;
    return { shown, ...(shown ? {} : { reason: "queued" }) };
  }

  /** Open the private check-in surface without routing through Control Center. */
  function openDefaultPetManagerCheckIn(): void {
    deps.openManagerCheckIn();
  }

  function applyExternalPetShowMedia(options: PetShowMediaOptions): { readonly shown: boolean; readonly reason?: string } {
    if (deps.isPaused()) {
      return { shown: false, reason: "paused" };
    }

    if (getAppStateSnapshot().preferences.speechBubblesEnabled === false) {
      if (options.reaction) applyExternalPetReaction(options.reaction);
      return { shown: false, reason: "disabled" };
    }

    if (!options.reaction) transientPresentation.clearStatusBadge();
    setTransientDisplay({
      message: options.message,
      reaction: options.reaction,
      mediaPath: options.mediaPath,
      displayDurationMs: options.durationMs,
      clickUrl: options.clickUrl,
    });
    deps.showForExternalEvent();
    if (options.reaction) applyDefaultBodyReaction(options.reaction);
    return { shown: deps.isVisible() };
  }

  function applyExternalPetStatusReaction(reaction: OpenPetsReaction | null): void {
    applyDefaultBodyReaction(reaction ?? "idle");
    if (reaction === null || reaction === "idle") transientPresentation.clearStatusBadge();
    else if (!deps.isDisposed()) transientPresentation.setStatusBadge(reaction);
    deps.refreshContent();
  }

  function handleBubbleDismissed(dismissToken: string): void {
    const window = deps.getWindow();
    debug("pet.default", "bubble dismissed callback", { windowId: window?.id, dismissToken, currentGeneration: transientPresentation.getDismissToken() });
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
      info("pet.default", "media bubble clicked", { windowId: window?.id });
      void openExternalUrl(clickUrl).catch((error: unknown) => {
        debug("pet.default", "media bubble click open failed", { error: error instanceof Error ? error.message : String(error) });
      });
    }
    if (window && !window.isDestroyed()) {
      deps.refreshContent();
    }
  }

  function getInteractionTarget() {
    const window = deps.getWindow();
    if (!window || window.isDestroyed() || isPetWindowDragging(window)) return null;
    return getCompanionPresentation(window, deps.motionHandleId);
  }

  function petOnRub(): void {
    const companionId = deps.motionHandleId;
    void pettingResponse.pet(getInteractionTarget).then((result) => {
      if (result) debug("pet.default", "petting settled", { companionId, status: result.status });
    }).catch((error: unknown) => {
      warn("pet.default", "petting failed", { companionId, error: error instanceof Error ? error.message : String(error) });
    });
  }

  function greet(): void {
    const companionId = deps.motionHandleId;
    void clickGreeter.greet(getInteractionTarget).then((result) => {
      if (result) debug("pet.default", "greeting settled", { companionId, status: result.status });
    }).catch((error: unknown) => {
      warn("pet.default", "greeting failed", { companionId, error: error instanceof Error ? error.message : String(error) });
    });
  }

  function isPetOnScreen(): boolean {
    const window = deps.getWindow();
    if (!window || window.isDestroyed()) return false;
    return getCommittedCompanionAppearance(window, deps.motionHandleId)?.capabilities.available === true;
  }

  function cancelArrivalGreeting(): void {
    if (arrivalTimer) clearTimeout(arrivalTimer);
    arrivalTimer = null;
  }

  /** A pet that was just added waves once its artwork is on screen; one that never appears stays quiet. */
  function greetOnArrival(): void {
    cancelArrivalGreeting();
    const deadline = Date.now() + arrivalTimeoutMs;
    const greetWhenReady = (): void => {
      arrivalTimer = null;
      if (isPetOnScreen()) {
        greet();
        return;
      }
      if (Date.now() >= deadline) {
        debug("pet.default", "arrival greeting skipped", { companionId: deps.motionHandleId, reason: "not-on-screen" });
        return;
      }
      arrivalTimer = setTimeout(greetWhenReady, arrivalCheckMs);
    };
    greetWhenReady();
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

  function getAgentPresentationContext(): AgentPresentationContext {
    return { bodyContext: underlyingBodyContext, attention: agentAttention.capture() };
  }

  function getAgentPresentationToken(previousContext: AgentPresentationContext): AgentPresentationToken | undefined {
    const dismissToken = transientPresentation.getDismissToken();
    return dismissToken ? { dismissToken, previousContext } : undefined;
  }

  function isAgentPresentationCurrent(token: AgentPresentationToken): boolean {
    return token.dismissToken === transientPresentation.getDismissToken();
  }

  function releaseAgentPresentation(token: AgentPresentationToken): void {
    if (!isAgentPresentationCurrent(token)) return;
    if (!transientPresentation.dismiss(token.dismissToken).matched) return;
    underlyingBodyContext = token.previousContext.bodyContext;
    agentAttention.restore(token.previousContext.attention);
    const window = deps.getWindow();
    if (window && !window.isDestroyed()) {
      applyPetBodyReaction(window, underlyingBodyContext);
      syncNeedsYou();
    }
    deps.refreshContent();
  }

  function dispose(): void {
    cancelArrivalGreeting();
    transientPresentation.reset();
    try {
      defaultPetBubbleArbiter.dispose();
    } catch (error) {
      warn("pet.default", "bubble disposal failed", { error: error instanceof Error ? error.message : String(error) });
    }
    pluginTransientBubble = null;
    pluginPinnedBubble = null;
    managerCheckInPresentationCallbacks.clear();
    pendingManagerCheckInPresentation = null;
  }

  return {
    defaultPetBubbleArbiter,
    applyUnderlyingBodyContext,
    getDefaultPetPluginBubbles,
    applyExternalPetReaction,
    applyExternalPetSay,
    presentManagerCheckInOffer,
    openDefaultPetManagerCheckIn,
    applyExternalPetShowMedia,
    applyExternalPetStatusReaction,
    handleBubbleDismissed,
    greet,
    greetOnArrival,
    petOnRub,
    syncNeedsYou,
    acknowledgeAgentNeed,
    noteUserPresence,
    settleSilentAgent,
    isAgentKeepingAwake: agentAttention.keepsAwake,
    getRenderedDisplay,
    getRenderedBadge,
    getCurrentDismissToken,
    getAgentPresentationContext,
    getAgentPresentationToken,
    isAgentPresentationCurrent,
    releaseAgentPresentation,
    dispose,
  };
}
