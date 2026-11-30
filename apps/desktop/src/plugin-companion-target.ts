import type { BrowserWindow } from "electron";
import type { ResolvedCompanionAppearance } from "@open-pets/pet-format/companion";

import { getAppStateSnapshot, type OpenPetsStateV1 } from "./app-state.js";
import { getCompanionCarrier } from "./companion-carriers.js";
import type { CompanionRecord, CompanionSnapshot } from "./companion-state.js";
import { companionCareTrait } from "./pet-assistant-personality.js";
import type { PluginCompanionInfo } from "./plugin-sdk-companion.js";
import { getCommittedCompanionAppearance } from "./pet-window.js";

type Carrier = NonNullable<ReturnType<typeof getCompanionCarrier>>;

export type PluginCompanionTarget = {
  readonly companionId: string;
  readonly carrier: Carrier;
  readonly window: BrowserWindow;
  readonly appearanceRevision: string;
  readonly appearance: ResolvedCompanionAppearance;
};

export function describeCompanionForPlugin(record: CompanionRecord): PluginCompanionInfo {
  return {
    companionId: record.id,
    petId: record.petId,
    name: record.displayName,
    visible: record.visible,
    careTrait: companionCareTrait(record.personality),
  };
}

function candidateIds(snapshot: CompanionSnapshot, pluginId: string, id: string | null): readonly string[] {
  if (id !== null && id !== "default") return [id];
  const primary = snapshot.primaryCompanionId;
  const assigned = snapshot.pluginPresenters[pluginId];
  return assigned && assigned !== primary ? [assigned, primary] : [primary];
}

function installedCompanion(state: OpenPetsStateV1, id: string): CompanionRecord | undefined {
  const record = state.companions.companions.find((item) => item.id === id);
  if (!record || !state.pets.installed.some((pet) => pet.id === record.petId && !pet.broken)) return;
  return record;
}

/** Management targets the assigned or primary identity even when its window is hidden. */
export function resolvePluginCompanionIdentity(pluginId: string, id: string | null): string | null {
  const state = getAppStateSnapshot();
  for (const candidateId of candidateIds(state.companions, pluginId, id)) {
    if (installedCompanion(state, candidateId) && getCompanionCarrier(candidateId)) return candidateId;
  }
  return null;
}

/** Resolve only existing, logically visible and fully committed companion surfaces. */
export function resolvePluginCompanionTarget(pluginId: string, petId: string | null = null): PluginCompanionTarget | null {
  const state = getAppStateSnapshot();
  for (const companionId of candidateIds(state.companions, pluginId, petId)) {
    const record = installedCompanion(state, companionId);
    if (!record?.visible) continue;
    const carrier = getCompanionCarrier(companionId);
    if (!carrier || carrier.getDefaultPetPaused()) continue;
    const window = carrier.getDefaultPetWindowForPlugins();
    if (!window || window.isDestroyed()) continue;
    const appearance = getCommittedCompanionAppearance(window, companionId);
    if (!appearance) continue;
    return { companionId, carrier, window, appearanceRevision: appearance.capabilities.appearanceRevision, appearance };
  }
  return null;
}

export function requirePluginCompanionTarget(pluginId: string, petId: string | null = null): PluginCompanionTarget {
  const target = resolvePluginCompanionTarget(pluginId, petId);
  if (!target) throw new Error(`No visible, available companion presenter for plugin ${pluginId}.`);
  return target;
}
