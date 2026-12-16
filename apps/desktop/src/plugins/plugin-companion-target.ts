import type { BrowserWindow } from "electron";
import type { ResolvedCompanionAppearance } from "@open-pets/pet-format/companion";

import { getAppStateSnapshot } from "../state/state-store.js";
import type { OpenPetsStateV1 } from "../state/app-state-types.js";
import { getCompanionCarrier } from "../pets/companion-carriers.js";
import type { CompanionRecord, CompanionSnapshot } from "../state/companion-state.js";
import { getCommittedCompanionAppearance } from "../pets/pet-window.js";

type Carrier = NonNullable<ReturnType<typeof getCompanionCarrier>>;

type InvokedPresenterEntry = {
  readonly companionId: string;
  readonly assignedSnapshot: string | undefined;
};

const invokedPresenters = new Map<string, InvokedPresenterEntry>();

export class NoCompanionPresenterError extends Error {
  constructor(pluginId: string) {
    super(`No visible, available companion presenter for plugin ${pluginId}.`);
    this.name = "NoCompanionPresenterError";
  }
}

export type PluginCompanionTarget = {
  readonly companionId: string;
  readonly carrier: Carrier;
  readonly window: BrowserWindow;
  readonly appearanceRevision: string;
  readonly appearance: ResolvedCompanionAppearance;
};

/**
 * Remember the companion whose context menu invoked a plugin command/action so
 * subsequent HUD/speech/alert output for that plugin targets the pet the user
 * interacted with. Automatically yields if the user later changes the plugin's
 * explicit presenter assignment in settings.
 */
export function setPluginInvokedCompanion(pluginId: string, companionId: string | null | undefined): void {
  if (!companionId) {
    invokedPresenters.delete(pluginId);
    return;
  }
  const assignedSnapshot = getAppStateSnapshot().companions.pluginPresenters[pluginId];
  invokedPresenters.set(pluginId, { companionId, assignedSnapshot });
}

export function clearPluginInvokedCompanion(pluginId: string): void {
  invokedPresenters.delete(pluginId);
}

function readInvokedCompanionId(snapshot: CompanionSnapshot, pluginId: string): string | undefined {
  const entry = invokedPresenters.get(pluginId);
  if (!entry) {
    return undefined;
  }
  if (entry.assignedSnapshot !== snapshot.pluginPresenters[pluginId]) {
    invokedPresenters.delete(pluginId);
    return undefined;
  }
  return entry.companionId;
}

function candidateIds(
  snapshot: CompanionSnapshot,
  pluginId: string,
  id: string | null,
  includeVisibleFallback: boolean,
): readonly string[] {
  if (id !== null && id !== "default") {
    return [id];
  }
  const candidates: string[] = [];
  const pushUnique = (candidateId: string | undefined): void => {
    if (candidateId && !candidates.includes(candidateId)) {
      candidates.push(candidateId);
    }
  };
  pushUnique(readInvokedCompanionId(snapshot, pluginId));
  pushUnique(snapshot.pluginPresenters[pluginId]);
  pushUnique(snapshot.primaryCompanionId);
  if (includeVisibleFallback) {
    for (const companion of snapshot.companions) {
      if (companion.visible) {
        pushUnique(companion.id);
      }
    }
  }
  return candidates;
}

function installedCompanion(state: OpenPetsStateV1, id: string): CompanionRecord | undefined {
  const record = state.companions.companions.find((item) => item.id === id);
  if (!record || !state.pets.installed.some((pet) => pet.id === record.petId && !pet.broken)) {
    return undefined;
  }
  return record;
}

/** Management targets the invoked, assigned, or primary identity even when its window is hidden. */
export function resolvePluginCompanionIdentity(pluginId: string, id: string | null): string | null {
  const state = getAppStateSnapshot();
  for (const candidateId of candidateIds(state.companions, pluginId, id, false)) {
    if (installedCompanion(state, candidateId) && getCompanionCarrier(candidateId)) {
      return candidateId;
    }
  }
  return null;
}

/** Resolve only existing, logically visible and fully committed companion surfaces. */
export function resolvePluginCompanionTarget(pluginId: string, petId: string | null = null): PluginCompanionTarget | null {
  const state = getAppStateSnapshot();
  for (const companionId of candidateIds(state.companions, pluginId, petId, true)) {
    const record = installedCompanion(state, companionId);
    if (!record?.visible) {
      continue;
    }
    const carrier = getCompanionCarrier(companionId);
    if (!carrier || carrier.getDefaultPetPaused()) {
      continue;
    }
    const window = carrier.getDefaultPetWindowForPlugins();
    if (!window || window.isDestroyed()) {
      continue;
    }
    const appearance = getCommittedCompanionAppearance(window, companionId);
    if (!appearance) {
      continue;
    }
    return {
      companionId,
      carrier,
      window,
      appearanceRevision: appearance.capabilities.appearanceRevision,
      appearance,
    };
  }
  return null;
}

export function requirePluginCompanionTarget(pluginId: string, petId: string | null = null): PluginCompanionTarget {
  const target = resolvePluginCompanionTarget(pluginId, petId);
  if (!target) {
    throw new NoCompanionPresenterError(pluginId);
  }
  return target;
}
