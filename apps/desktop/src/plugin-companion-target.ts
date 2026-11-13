import type { BrowserWindow } from "electron";
import type { ResolvedCompanionAppearance } from "@open-pets/pet-format/companion";

import { getAppStateSnapshot } from "./app-state.js";
import { getCompanionCarrier } from "./companion-carriers.js";
import type { CompanionRecord, CompanionSnapshot } from "./companion-state.js";
import { getCommittedCompanionAppearance } from "./pet-window.js";

type Carrier = NonNullable<ReturnType<typeof getCompanionCarrier>>;

export type PluginCompanionTarget = {
  readonly companionId: string;
  readonly carrier: Carrier;
  readonly window: BrowserWindow;
  readonly appearanceRevision: string;
  readonly appearance: ResolvedCompanionAppearance;
};

/** Resolve only existing, logically visible and fully committed companion surfaces. */
export function resolvePluginCompanionTarget(pluginId: string, petId: string | null = null): PluginCompanionTarget | null {
  const state = getAppStateSnapshot();
  const snapshot: CompanionSnapshot = state.companions;
  // SDK v3's root ctx.pet currently sends this internal default-target sentinel.
  const explicitId = petId === "default" ? null : petId;

  function resolve(companionId: string): PluginCompanionTarget | null {
    const record: CompanionRecord | undefined = snapshot.companions.find((item) => item.id === companionId);
    if (!record?.visible || !state.pets.installed.some((pet) => pet.id === record.petId && !pet.broken)) return null;
    const carrier = getCompanionCarrier(companionId);
    if (!carrier || carrier.getDefaultPetPaused()) return null;
    const window = carrier.getDefaultPetWindowForPlugins();
    if (!window || window.isDestroyed()) return null;
    const appearance = getCommittedCompanionAppearance(window, companionId);
    if (!appearance) return null;
    return { companionId, carrier, window, appearanceRevision: appearance.capabilities.appearanceRevision, appearance };
  }

  if (explicitId !== null) return resolve(explicitId);
  const assigned = snapshot.pluginPresenters[pluginId];
  return (assigned ? resolve(assigned) : null) ?? resolve(snapshot.primaryCompanionId);
}

export function requirePluginCompanionTarget(pluginId: string, petId: string | null = null): PluginCompanionTarget {
  const target = resolvePluginCompanionTarget(pluginId, petId);
  if (!target) throw new Error(`No visible, available companion presenter for plugin ${pluginId}.`);
  return target;
}
