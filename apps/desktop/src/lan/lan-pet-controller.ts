import { BrowserWindow } from "electron";

import { getAppStateSnapshot } from "../state/state-store.js";
import type { PetScaleValue } from "../state/app-state-core.js";
import { clampToVisibleWorkArea, defaultPetWindowSize, getDefaultPetInitialPosition } from "../platform/display.js";
import { debug, info, warn } from "../shared/logger.js";
import { planLanPetPresence, resolveRenderableLanPetId } from "./lan-pet-presence.js";
import type { LanPetRecord, LanPoint } from "./lan-contract.js";
import { createPetTransientPresentation, type PetTransientPresentation } from "../pets/pet-transient-presentation.js";
import {
  applyPetBodyReaction,
  clearTransientReaction,
  createEphemeralPetWindow,
  getTransientDisplayDurationMs,
  getTransientReactionAnimationMs,
  loadExplicitPetContent,
  mergePetTransientDisplay,
  readWindowPosition,
  setPetReactionState,
  showPetWindowInactive,
  type PetTransientDisplay,
} from "../pets/pet-window.js";
import { transientDisplayMs, type OpenPetsReaction } from "../ipc/local-ipc-protocol.js";
import { registerRoamingPet, unregisterRoamingPet } from "../pets/pet-roaming-controller.js";
import { setWindowPosition } from "../platform/window-position.js";

type VisitingPetWindow = {
  readonly ownerHost: string;
  readonly requestedPetId: string;
  readonly renderedPetId: string;
  readonly motionHandleId: string;
  readonly transient: PetTransientPresentation;
  window: BrowserWindow;
};

const visitingPetWindows = new Map<string, VisitingPetWindow>();
const dismissedOwnerHosts = new Set<string>();
const unavailablePetWarnings = new Set<string>();

function createLanTransientPresentation(ownerHost: string): PetTransientPresentation {
  return createPetTransientPresentation({
    mergeDisplay: mergePetTransientDisplay,
    getDisplayDurationMs: (display) => getTransientDisplayDurationMs(display, getAppStateSnapshot().preferences.bubbleDurationScale),
    getReactionAnimationMs: getTransientReactionAnimationMs,
    clearReaction: clearTransientReaction,
    badgeExpiryMs: { busy: 120_000, normal: transientDisplayMs },
    callbacks: {
      onRenderNeeded: () => {
        const entry = visitingPetWindows.get(ownerHost);
        if (entry) refreshLanVisitingPet(entry);
      },
      onReactionIdle: () => {
        const entry = visitingPetWindows.get(ownerHost);
        if (entry && !entry.window.isDestroyed()) {
          setPetReactionState(entry.window, "idle");
        }
      },
    },
  });
}

export function syncLanVisitingPets(localHost: string, pets: readonly LanPetRecord[]): void {
  const plan = planLanPetPresence(localHost, pets, [...visitingPetWindows.keys()]);
  const desiredOwners = new Set(plan.show.map((pet) => pet.ownerHost));
  for (const ownerHost of [...dismissedOwnerHosts]) {
    if (!desiredOwners.has(ownerHost)) dismissedOwnerHosts.delete(ownerHost);
  }
  for (const ownerHost of [...unavailablePetWarnings]) {
    if (!desiredOwners.has(ownerHost)) unavailablePetWarnings.delete(ownerHost);
  }
  for (const ownerHost of plan.closeOwnerHosts) {
    closeLanVisitingPet(ownerHost);
  }
  for (const pet of plan.show) showLanVisitingPet(pet);
}

export function getLanVisitingPetPosition(ownerHost: string): LanPoint | null {
  const entry = visitingPetWindows.get(ownerHost);
  if (!entry || entry.window.isDestroyed() || !entry.window.isVisible()) return null;
  return readWindowPosition(entry.window);
}

export function closeAllLanVisitingPets(): void {
  for (const ownerHost of [...visitingPetWindows.keys()]) closeLanVisitingPet(ownerHost);
  dismissedOwnerHosts.clear();
  unavailablePetWarnings.clear();
}

export function applyLanVisitingPetSay(ownerHost: string, message: string, reaction: OpenPetsReaction, sequence: number): boolean {
  const entry = visitingPetWindows.get(ownerHost);
  if (!entry || entry.window.isDestroyed()) return false;
  applyPetBodyReaction(entry.window, reaction);
  entry.transient.setDisplay({
    message,
    reaction,
    suppressReactionMessage: true,
    dismissToken: `lan-work:${ownerHost}:${sequence}`,
  });
  refreshLanVisitingPet(entry);
  return true;
}

export function refreshLanVisitingPetsForPetId(petId: string): void {
  for (const entry of visitingPetWindows.values()) {
    if (entry.renderedPetId === petId) {
      refreshLanVisitingPet(entry);
    }
  }
}

export function refreshAllLanVisitingPets(): void {
  for (const entry of visitingPetWindows.values()) {
    refreshLanVisitingPet(entry);
  }
}

function refreshLanVisitingPet(entry: VisitingPetWindow): void {
  if (entry.window.isDestroyed()) return;
  const display: PetTransientDisplay | null = entry.transient.getDisplay();
  const badge = entry.transient.getBadge();
  const dismissToken = entry.transient.getDismissToken();
  void loadExplicitPetContent(entry.window, entry.renderedPetId, display, badge, dismissToken, getAppStateSnapshot().preferences.petScale as PetScaleValue);
}

export function reclampLanVisitingPetWindows(): void {
  for (const entry of visitingPetWindows.values()) {
    if (entry.window.isDestroyed()) continue;
    const safe = readWindowPosition(entry.window);
    const [x, y] = entry.window.getPosition();
    if (safe.x !== x || safe.y !== y) setWindowPosition(entry.window, safe.x, safe.y, false);
  }
}

function showLanVisitingPet(pet: LanPetRecord): void {
  if (dismissedOwnerHosts.has(pet.ownerHost)) return;
  const state = getAppStateSnapshot();
  const renderedPetId = resolveRenderableLanPetId(pet.petId, state.pets.installed);
  if (!renderedPetId) {
    if (!unavailablePetWarnings.has(pet.ownerHost)) {
      unavailablePetWarnings.add(pet.ownerHost);
      warn("pet.agent", "lan visiting pet unavailable", { ownerHost: pet.ownerHost, petId: pet.petId });
    }
    closeLanVisitingPet(pet.ownerHost);
    return;
  }
  unavailablePetWarnings.delete(pet.ownerHost);

  const existing = visitingPetWindows.get(pet.ownerHost);
  if (existing && !existing.window.isDestroyed() && existing.renderedPetId === renderedPetId) {
    showPetWindowInactive(existing.window);
    return;
  }
  if (existing) closeLanVisitingPet(pet.ownerHost);

  const installed = state.pets.installed.find((candidate) => candidate.id === renderedPetId);
  if (!installed) return;
  const offset = visitingPetWindows.size + 1;
  const base = getDefaultPetInitialPosition(defaultPetWindowSize);
  const position = clampToVisibleWorkArea({ x: base.x - offset * 48, y: base.y - offset * 28 }, defaultPetWindowSize);
  const motionHandleId = `lan:${pet.ownerHost}`;
  const transient = createLanTransientPresentation(pet.ownerHost);
  const window = createEphemeralPetWindow({
    nativeActivities: false,
    petId: renderedPetId,
    displayName: `${installed.displayName} — ${pet.ownerHost}`,
    scale: state.preferences.petScale as PetScaleValue,
    position,
    display: null,
    badge: null,
    plainContextMenu: true,
    onCloseRequested: () => {
      dismissedOwnerHosts.add(pet.ownerHost);
      closeLanVisitingPet(pet.ownerHost);
    },
    onWindowReplaced: (replacement) => {
      const current = visitingPetWindows.get(pet.ownerHost);
      if (!current) return;
      current.window = replacement;
      refreshLanVisitingPet(current);
      replacement.once("closed", () => {
        const latest = visitingPetWindows.get(pet.ownerHost);
        if (latest?.window !== replacement) return;
        latest.transient.reset();
        unregisterRoamingPet(motionHandleId);
        visitingPetWindows.delete(pet.ownerHost);
      });
    },
  });
  const entry: VisitingPetWindow = {
    ownerHost: pet.ownerHost,
    requestedPetId: pet.petId,
    renderedPetId,
    motionHandleId,
    transient,
    window,
  };
  visitingPetWindows.set(pet.ownerHost, entry);
  window.once("closed", () => {
    const current = visitingPetWindows.get(pet.ownerHost);
    if (current?.window !== window) return;
    current.transient.reset();
    unregisterRoamingPet(motionHandleId);
    visitingPetWindows.delete(pet.ownerHost);
  });
  showPetWindowInactive(window);
  registerRoamingPet(motionHandleId, () => {
    const current = visitingPetWindows.get(pet.ownerHost);
    return current?.window && !current.window.isDestroyed() ? current.window : null;
  });
  info("pet.agent", "lan visiting pet shown", { ownerHost: pet.ownerHost, requestedPetId: pet.petId, renderedPetId, windowId: window.id });
}

function closeLanVisitingPet(ownerHost: string): void {
  const entry = visitingPetWindows.get(ownerHost);
  if (!entry) return;
  visitingPetWindows.delete(ownerHost);
  entry.transient.reset();
  unregisterRoamingPet(entry.motionHandleId);
  if (!entry.window.isDestroyed()) {
    debug("pet.agent", "lan visiting pet close", { ownerHost, petId: entry.renderedPetId, windowId: entry.window.id });
    entry.window.destroy();
  }
}
