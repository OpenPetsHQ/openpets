import { join } from "node:path";

import { t } from "../i18n/index.js";
import type { MessageKey } from "../i18n/catalog.js";
import { getCompanionCarrier } from "../pets/companion-carriers.js";
import { getWornOutfitId } from "../pets/pet-wardrobe.js";
import { showPetHearts } from "../pets/pet-window-body-bridge.js";
import { createAtomicJsonStore } from "../shared/atomic-json-store.js";
import { info, warn } from "../shared/logger.js";
import { getCompanionSnapshot } from "../state/companions-state.js";
import type { CompanionRecord } from "../state/companion-state.js";
import { emptyUsageState, normalizeUsageState, usageFamilyOf, type UsageProgress } from "./usage-badges-core.js";
import { createUsageTracker, type PetOnDesktop, type UsageTracker } from "./usage-tracker.js";

/** Connects the usage tracker to the pets on the desktop and to the official plugins it learns from. */

const usageFileName = "usage.json";
const maxUsageFileBytes = 256 * 1024;
const focusPluginId = "openpets.focus-buddy";
const waterPluginId = "openpets.water-reminder";
/** Water Reminder's own default, for people who never changed it. */
const defaultWaterGoal = 8;

export interface UsageServiceOptions {
  readonly rootPath: string;
  readonly getIdleSeconds: () => number;
  readonly readPluginValue: (pluginId: string, key: string) => unknown;
  readonly readPluginConfig: (pluginId: string) => Readonly<Record<string, unknown>>;
}

let tracker: UsageTracker | null = null;

export function startUsageService(options: UsageServiceOptions): () => void {
  const active = createUsageTracker({
    store: createAtomicJsonStore({
      path: join(options.rootPath, usageFileName),
      defaultValue: emptyUsageState,
      normalize: normalizeUsageState,
      maxBytes: maxUsageFileBytes,
      onWarn: (message, fields) => warn("usage", message, fields),
    }),
    now: () => new Date(),
    getIdleSeconds: options.getIdleSeconds,
    listPetsOnDesktop,
    readFocusHistory: () => options.readPluginValue(focusPluginId, "history"),
    readWaterHistory: () => ({
      drinksByDay: readDrinksByDay(options.readPluginValue(waterPluginId, "state")),
      goal: readWaterGoal(options.readPluginConfig(waterPluginId)),
    }),
    celebrate,
    log: (level, message, fields) => (level === "warn" ? warn("usage", message, fields) : info("usage", message, fields)),
  });
  tracker = active;
  active.start();
  return () => {
    active.stop();
    if (tracker === active) tracker = null;
  };
}

export function noteUsageAgentActivity(): void {
  tracker?.noteAgentActivity();
}

/** Null while nothing is counted, as in a screenshot session. */
export function getUsageProgress(): UsageProgress | null {
  return tracker?.getProgress() ?? null;
}

function isOnDesktop(companion: CompanionRecord): boolean {
  return getCompanionCarrier(companion.id)?.isDefaultPetVisible() ?? false;
}

function listPetsOnDesktop(): readonly PetOnDesktop[] {
  return getCompanionSnapshot().companions
    .filter(isOnDesktop)
    .map((companion) => ({ petId: companion.petId, outfitId: getWornOutfitId(companion.petId) }));
}

function readDrinksByDay(saved: unknown): unknown {
  return typeof saved === "object" && saved !== null && "dailyCounts" in saved ? saved.dailyCounts : undefined;
}

function readWaterGoal(config: Readonly<Record<string, unknown>>): number {
  const goal = Number(config.dailyGoal);
  return Number.isFinite(goal) && goal >= 1 ? Math.round(goal) : defaultWaterGoal;
}

/** The pet that earned it celebrates, or else the main pet, or any other pet on the desktop. */
function celebrate(badgeId: string, petId: string | null): boolean {
  const snapshot = getCompanionSnapshot();
  const onDesktop = snapshot.companions.filter(isOnDesktop);
  const companion = onDesktop.find((item) => item.petId === petId)
    ?? onDesktop.find((item) => item.id === snapshot.primaryCompanionId)
    ?? onDesktop[0];
  const carrier = companion && getCompanionCarrier(companion.id);
  if (!carrier) return false;

  const badge = t(`cc.feed.badge.${badgeId}` as MessageKey);
  const isTogether = usageFamilyOf(badgeId) === "together" && companion.petId === petId;
  const message = t(isTogether ? "usage.celebrate.together" : "usage.celebrate.badge", { badge });
  const result = carrier.applyExternalPetSay(message, "celebrating");
  // With speech bubbles turned off the pet still celebrates, just without words.
  const celebrated = result.shown || result.reason === "disabled";
  const window = carrier.getDefaultPetWindowForPlugins();
  if (celebrated && isTogether && window) showPetHearts(window, "welcome");
  return celebrated;
}
