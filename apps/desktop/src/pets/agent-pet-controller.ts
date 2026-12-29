import type { BrowserWindow } from "electron";

import { borrowCompanionForPet } from "./companion-carriers.js";
import { claudePermissionBubbleOwnerId } from "../integrations/claude-permission-prompt-contract.js";
import type { AgentPresentationToken } from "./companion-carrier.js";
import { clampToTerminalBounds, getConfinementState, getEffectiveConfinementBounds } from "../platform/confinement-manager.js";
import { defaultPetWindowSize } from "../platform/display.js";
import { debug, info } from "../shared/logger.js";
import type { OpenPetsReaction } from "../ipc/local-ipc-protocol.js";
import type { DisplayChangeReason } from "./pet-display-coordinator.js";
import type { PetShowMediaOptions } from "./pet-window.js";
import { focusTerminalWindow } from "../platform/terminal-focus.js";
import { setWindowPosition } from "../platform/window-position.js";

type Borrow = NonNullable<ReturnType<typeof borrowCompanionForPet>>;
type AgentHandle = {
  readonly borrow: Borrow;
  readonly removeFocus: () => void;
  presentation?: AgentPresentationToken;
};

const handles = new Map<string, AgentHandle>();
const dismissedAgentPets = new Set<string>();

function getAgentHandle(petId: string): AgentHandle | undefined {
  if (dismissedAgentPets.has(petId)) return undefined;
  const existing = handles.get(petId);
  if (existing) {
    if (existing.borrow.isActive()) return existing;
    dismissedAgentPets.add(petId);
    return undefined;
  }
  const borrow = borrowCompanionForPet(petId);
  if (!borrow) return undefined;
  const removeFocus = borrow.carrier.registerAgentFocus(() => {
    if (!borrow.isActive()) return;
    const confinement = getConfinementState(petId);
    if (!confinement?.terminalOwnerPid) return;
    void focusTerminalWindow(confinement.terminalOwnerPid).catch((error: unknown) => {
      debug("pet.agent", "focus session window failed", { petId, error: String(error) });
    });
  });
  const handle: AgentHandle = { borrow, removeFocus };
  handles.set(petId, handle);
  return handle;
}

export function showAgentPet(petId: string): boolean {
  const handle = getAgentHandle(petId);
  if (!handle) return false;
  const window = handle.borrow.carrier.getDefaultPetWindowForPlugins();
  if (!window || window.isDestroyed()) return false;
  if (window.isMinimized()) window.restore();
  repositionConfinedPet(petId, window);
  return window.isVisible();
}

export function getAgentPetBubbleArbiter(petId: string) {
  const handle = handles.get(petId);
  if (!handle || !handle.borrow.isActive()) return undefined;
  const window = handle.borrow.carrier.getDefaultPetWindowForPlugins();
  if (!window || window.isDestroyed() || !window.isVisible()) return undefined;
  return handle.borrow.carrier.defaultPetBubbleArbiter;
}

/** The user answered this pet's agent, so it no longer needs to ask for attention. */
export function acknowledgeAgentPetNeed(petId: string): void {
  const handle = handles.get(petId);
  if (handle?.borrow.isActive()) handle.borrow.carrier.acknowledgeAgentNeed();
}

export function repositionConfinedPet(petId: string, win?: BrowserWindow): void {
  const bounds = getEffectiveConfinementBounds(petId);
  if (!bounds) return;
  const handle = handles.get(petId);
  const window = win ?? (handle?.borrow.isActive() ? handle.borrow.carrier.getDefaultPetWindowForPlugins() : null);
  if (!window || window.isDestroyed()) return;
  const [x, y] = window.getPosition();
  const clamped = clampToTerminalBounds({ x, y }, defaultPetWindowSize, bounds);
  if (clamped.x !== x || clamped.y !== y) {
    debug("pet.agent", "reposition confined", { petId, from: { x, y }, to: clamped });
    setWindowPosition(window, clamped.x, clamped.y, false);
  }
}

export function closeAgentPetIfOpen(petId: string): void {
  const handle = handles.get(petId);
  if (!handle) return;
  handle.borrow.carrier.defaultPetBubbleArbiter.clearPlugin(claudePermissionBubbleOwnerId(petId));
  handles.delete(petId);
  if (handle.presentation) handle.borrow.carrier.releaseAgentPresentation(handle.presentation);
  handle.removeFocus();
  handle.borrow.release();
}

export function dismissAgentPetForActiveLease(petId: string): void {
  dismissedAgentPets.add(petId);
  closeAgentPetIfOpen(petId);
}

export function clearAgentPetDismissal(petId: string): void {
  dismissedAgentPets.delete(petId);
}

export function clearAgentPetLeaseState(petId: string): void {
  closeAgentPetIfOpen(petId);
  dismissedAgentPets.delete(petId);
}

function presentAgentEffect(
  petId: string,
  apply: (carrier: Borrow["carrier"]) => { readonly shown: boolean; readonly reason?: string },
): { readonly shown: boolean; readonly reason?: string } {
  if (!showAgentPet(petId)) {
    return { shown: false, reason: dismissedAgentPets.has(petId) ? "dismissed" : "unavailable" };
  }
  const handle = handles.get(petId);
  if (!handle || !handle.borrow.isActive()) return { shown: false, reason: "dismissed" };
  const carrier = handle.borrow.carrier;
  const previousContext = handle.presentation && carrier.isAgentPresentationCurrent(handle.presentation)
    ? handle.presentation.previousContext
    : carrier.getAgentPresentationContext();
  const result = apply(carrier);
  if (result.reason !== "paused") {
    handle.presentation = carrier.getAgentPresentationToken(previousContext);
  }
  return result;
}

export function applyAgentPetReaction(petId: string, reaction: OpenPetsReaction): { readonly shown: boolean; readonly reason?: string } {
  return presentAgentEffect(petId, (carrier) => carrier.applyExternalPetReaction(reaction));
}

export function applyAgentPetSay(petId: string, message: string, reaction?: OpenPetsReaction): { readonly shown: boolean; readonly reason?: string } {
  return presentAgentEffect(petId, (carrier) => carrier.applyExternalPetSay(message, reaction));
}

export function applyAgentPetShowMedia(petId: string, options: PetShowMediaOptions): { readonly shown: boolean; readonly reason?: string } {
  return presentAgentEffect(petId, (carrier) => carrier.applyExternalPetShowMedia(options));
}

export function closeAllAgentPets(): void {
  info("pet.agent", "close all requested", { activeBorrows: handles.size });
  for (const petId of [...handles.keys()]) closeAgentPetIfOpen(petId);
  dismissedAgentPets.clear();
}

export function refreshAgentPetContent(targetPetId?: string): void {
  for (const [petId, handle] of handles) {
    if ((!targetPetId || targetPetId === petId) && handle.borrow.isActive()) {
      handle.borrow.carrier.refreshDefaultPetContent();
    }
  }
}

export function reclampAgentPetWindows(reason: DisplayChangeReason = "display-removed"): void {
  for (const handle of handles.values()) {
    if (handle.borrow.isActive()) handle.borrow.carrier.reclampDefaultPetWindow(reason);
  }
}
