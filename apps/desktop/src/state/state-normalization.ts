import { realpathSync, statSync } from "node:fs";
import { isAbsolute, normalize } from "node:path";

import { isValidZedNodeCommand } from "@open-pets/zed";
import { normalizePetAccessoryPreferences } from "@open-pets/pet-format/accessories";
import { normalizePetWardrobePreferences } from "@open-pets/pet-format/wardrobe";

import { isCanonicalGlobalShortcut } from "../app/global-shortcut-service.js";
import {
  defaultPetAssistantPersonality,
  normalizePetAssistantPersonality,
} from "../assistant/pet-assistant-personality.js";
import { isSupportedLocale, type LocalePreference } from "../i18n/catalog.js";
import { allowedReactions, type OpenPetsReaction } from "../ipc/local-ipc-protocol.js";
import { builtInPet, legacyBuiltInPetId } from "../pets/built-in-pet.js";
import { normalizePetActivityPreferences } from "../pets/pet-activity-policy.js";
import { assertSafePetId } from "../pets/pet-paths.js";
import { normalizePetPoolOrder } from "../pets/pet-pool.js";
import type { PersistedPetRating } from "../pets/pet-rating-contract.js";
import { normalizePinnedPetIds, normalizePinnedPetPositions, prunePinnedPetPositions } from "../pets/pinned-pets.js";
import { normalizeLastSeenWhatsNewVersion } from "../updates/whats-new.js";
import { normalizeVoiceDeviceId } from "../voice/voice-device-resolver.js";
import {
  defaultAppUpdateChannel,
  defaultAppearanceTheme,
  defaultAutoUpdateApp,
  defaultAutoUpdatePets,
  defaultAutoUpdatePlugins,
  defaultBubbleDurationScale,
  defaultBubbleScale,
  defaultBubbleTextScale,
  defaultBubbleTheme,
  defaultHudScale,
  defaultIdleCursorGazeEnabled,
  defaultMotionPlaybackSpeed,
  defaultPetLiveliness,
  defaultPetBounciness,
  defaultPetButtonsPosition,
  defaultPetButtonsSize,
  defaultPetFeelingsEnabled,
  defaultPetFloorFriction,
  defaultPetScale,
  defaultWaitingAnimationDurationMs,
  normalizeAppUpdateChannel,
  normalizeAppearanceTheme,
  normalizeBubbleDurationScale,
  normalizeBubbleScale,
  normalizeBubbleTextScale,
  normalizeBubbleTheme,
  normalizeHudScale,
  normalizeIdleCursorGazeEnabled,
  normalizeMotionPlaybackSpeed,
  normalizePetLiveliness,
  normalizeOnboardingCompleted,
  normalizePetButtonsPosition,
  normalizePetButtonsSize,
  normalizePetConfinementEnabled,
  normalizePetCrossDisplayEnabled,
  normalizePetGravityEnabled,
  normalizePetHorizontalFlip,
  normalizePetPhysicsFraction,
  normalizePetScale,
  normalizeWaitingAnimationDurationMs,
} from "./app-state-core.js";
import type { OpenPetsActivityState, OpenPetsStateV1 } from "./app-state-types.js";
import { defaultBubbleLook, normalizeBubbleAccent, normalizeBubbleFont, normalizeBubbleStyle } from "./bubble-look-core.js";
import { normalizeInstalledPetCatalogMeta, normalizeMotionProgress } from "./motion-progress-core.js";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function cloneState(state: OpenPetsStateV1): OpenPetsStateV1 {
  return structuredClone(state) as OpenPetsStateV1;
}

export function normalizeCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export function normalizeTimestamp(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
}

export function normalizeReactionCounts(value: unknown): Record<OpenPetsReaction, number> {
  const record = isRecord(value) ? value : {};
  const counts = {} as Record<OpenPetsReaction, number>;
  for (const reaction of allowedReactions) {
    counts[reaction] = normalizeCount(record[reaction]);
  }
  return counts;
}

export function normalizePerPetActivityCounts(value: unknown): Record<string, number> {
  const record = isRecord(value) ? value : {};
  const counts: Record<string, number> = {};
  for (const [petId, rawCount] of Object.entries(record)) {
    // The v4 id is accepted here so validation passes before the migration renames it.
    if (petId !== builtInPet.id && petId !== legacyBuiltInPetId) {
      try {
        assertSafePetId(petId);
      } catch {
        continue;
      }
    }
    const count = normalizeCount(rawCount);
    if (count > 0) counts[petId] = count;
  }
  return counts;
}

export function normalizeActivity(value: unknown): OpenPetsActivityState {
  const record = isRecord(value) ? value : {};
  return {
    messagesSent: normalizeCount(record.messagesSent),
    reactionsSent: normalizeCount(record.reactionsSent),
    reactionCounts: normalizeReactionCounts(record.reactionCounts),
    perPetActivityCounts: normalizePerPetActivityCounts(record.perPetActivityCounts),
    lastActivityAt: normalizeTimestamp(record.lastActivityAt),
  };
}

export function normalizeFavoritePetIds(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(item)) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    normalized.push(item);
    if (normalized.length >= 500) break;
  }
  return normalized.length > 0 ? normalized : undefined;
}

export function normalizePetRatings(
  value: unknown,
): Readonly<Record<string, PersistedPetRating>> | undefined {
  if (!isRecord(value)) return undefined;
  const normalized: Record<string, PersistedPetRating> = {};
  let count = 0;
  for (const [petId, rawEntry] of Object.entries(value)) {
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(petId) || !isRecord(rawEntry)) continue;
    const paws = rawEntry.paws;
    if (typeof paws !== "number" || !Number.isInteger(paws) || paws < 1 || paws > 5) continue;
    const updatedAt = typeof rawEntry.updatedAt === "number" && Number.isFinite(rawEntry.updatedAt) && rawEntry.updatedAt > 0
      ? Math.floor(rawEntry.updatedAt)
      : Date.now();
    normalized[petId] = { paws, updatedAt };
    count += 1;
    if (count >= 500) break;
  }
  return count > 0 ? normalized : undefined;
}

export function normalizeInsightsDeviceId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length < 16 || trimmed.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

export function normalizeFeedbackDisplayNamePreference(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, 40);
}

export function normalizeLocalePreference(value: unknown): LocalePreference {
  if (value === "system") return "system";
  return isSupportedLocale(value) ? value : "system";
}

export function normalizeCommandPath(value: unknown, requireSafeNodeCommand = false): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed !== value || trimmed.length > 4096 || /[\r\n\0]/.test(trimmed) || !isAbsolute(trimmed)) return undefined;
  if (process.platform === "win32" && /[&|<>^%!]/.test(trimmed)) return undefined;
  if (requireSafeNodeCommand && !isValidZedNodeCommand(trimmed)) return undefined;
  return trimmed;
}

/** Validate newly configured commands without making persisted paths depend on availability. */
export function validateAvailableCommandPath(value: unknown, requireSafeNodeCommand: boolean): boolean {
  const trimmed = normalizeCommandPath(value, requireSafeNodeCommand);
  if (!trimmed) return false;
  let normalized = normalize(trimmed);
  if (requireSafeNodeCommand) {
    try {
      normalized = realpathSync(trimmed);
    } catch {
      return false;
    }
    if (!isValidZedNodeCommand(normalized)) return false;
  }
  if (process.platform === "win32" && /[&|<>^%!]/.test(normalized)) return false;
  try {
    if (!statSync(normalized).isFile()) return false;
  } catch {
    return false;
  }
  return true;
}

export function createDefaultState(): OpenPetsStateV1 {
  return {
    version: 5,
    companions: { primaryCompanionId: "", companions: [], pluginPresenters: {} },
    preferences: {
      defaultPetId: builtInPet.id,
      openDefaultPetOnLaunch: true,
      locale: "system",
      appearanceTheme: defaultAppearanceTheme,
      speechBubblesEnabled: true,
      petScale: defaultPetScale,
      hudScale: defaultHudScale,
      bubbleScale: defaultBubbleScale,
      bubbleDurationScale: defaultBubbleDurationScale,
      motionPlaybackSpeed: defaultMotionPlaybackSpeed,
      petLiveliness: defaultPetLiveliness,
      bubbleTheme: defaultBubbleTheme,
      bubbleTextScale: defaultBubbleTextScale,
      bubbleStyle: defaultBubbleLook.style,
      bubbleAccent: defaultBubbleLook.accent,
      bubbleFont: defaultBubbleLook.font,
      waitingAnimationDurationMs: defaultWaitingAnimationDurationMs,
      idleCursorGazeEnabled: defaultIdleCursorGazeEnabled,
      petFeelingsEnabled: defaultPetFeelingsEnabled,
      onboardingCompleted: false,
      claudeCommandPath: undefined,
      nodeCommandPath: undefined,
      opencodeCommandPath: undefined,
      openclawCommandPath: undefined,
      petPoolOrder: undefined,
      petPoolEnabled: true,
      petConfinementEnabled: true,
      petCrossDisplayEnabled: false,
      petGravityEnabled: false,
      petBounciness: defaultPetBounciness,
      petFloorFriction: defaultPetFloorFriction,
      personality: defaultPetAssistantPersonality,
      voiceAssistantShortcut: "",
      preferredVoiceInputDeviceId: null,
      preferredVoiceOutputDeviceId: null,
      chatShortcut: "",
      petToggleShortcut: "",
      showChatButton: false,
      showTalkButton: false,
      petButtonsPosition: defaultPetButtonsPosition,
      petButtonsSize: defaultPetButtonsSize,
      petHorizontalFlip: undefined,
      pinnedPets: undefined,
      pinnedPetPositions: undefined,
      petWardrobePreferences: undefined,
      petAccessoryPreferences: undefined,
      favoritePetIds: undefined,
      petRatings: undefined,
      motionProgress: undefined,
      installedPetCatalogMeta: undefined,
      insightsDeviceId: undefined,
      feedbackDisplayName: undefined,
      lastSeenWhatsNewVersion: undefined,
      autoUpdateApp: defaultAutoUpdateApp,
      autoUpdatePlugins: defaultAutoUpdatePlugins,
      autoUpdatePets: defaultAutoUpdatePets,
      appUpdateChannel: defaultAppUpdateChannel,
    },
    pets: {
      installed: [builtInPet],
    },
    activity: {
      messagesSent: 0,
      reactionsSent: 0,
      reactionCounts: normalizeReactionCounts(undefined),
      perPetActivityCounts: {},
      lastActivityAt: undefined,
    },
  };
}

export function normalizePreferences(value: Partial<OpenPetsStateV1["preferences"]>): OpenPetsStateV1["preferences"] {
  const defaultState = createDefaultState();
  const pinnedPets = normalizePinnedPetIds(value.pinnedPets);

  return {
    defaultPetId: typeof value.defaultPetId === "string" ? value.defaultPetId : builtInPet.id,
    openDefaultPetOnLaunch: typeof value.openDefaultPetOnLaunch === "boolean"
      ? value.openDefaultPetOnLaunch
      : defaultState.preferences.openDefaultPetOnLaunch,
    locale: normalizeLocalePreference(value.locale),
    appearanceTheme: normalizeAppearanceTheme(value.appearanceTheme),
    speechBubblesEnabled: typeof value.speechBubblesEnabled === "boolean"
      ? value.speechBubblesEnabled
      : defaultState.preferences.speechBubblesEnabled,
    petScale: normalizePetScale(value.petScale),
    hudScale: normalizeHudScale(value.hudScale),
    bubbleScale: normalizeBubbleScale(value.bubbleScale),
    bubbleDurationScale: normalizeBubbleDurationScale(value.bubbleDurationScale),
    motionPlaybackSpeed: normalizeMotionPlaybackSpeed(value.motionPlaybackSpeed),
    petLiveliness: normalizePetLiveliness(value.petLiveliness),
    bubbleTheme: normalizeBubbleTheme(value.bubbleTheme),
    bubbleTextScale: normalizeBubbleTextScale(value.bubbleTextScale),
    bubbleStyle: normalizeBubbleStyle(value.bubbleStyle),
    bubbleAccent: normalizeBubbleAccent(value.bubbleAccent),
    bubbleFont: normalizeBubbleFont(value.bubbleFont),
    waitingAnimationDurationMs: normalizeWaitingAnimationDurationMs(value.waitingAnimationDurationMs),
    idleCursorGazeEnabled: normalizeIdleCursorGazeEnabled(value.idleCursorGazeEnabled, defaultState.preferences.idleCursorGazeEnabled),
    petFeelingsEnabled: typeof value.petFeelingsEnabled === "boolean" ? value.petFeelingsEnabled : defaultState.preferences.petFeelingsEnabled,
    onboardingCompleted: normalizeOnboardingCompleted(value),
    claudeCommandPath: normalizeCommandPath(value.claudeCommandPath),
    nodeCommandPath: normalizeCommandPath(value.nodeCommandPath, true),
    opencodeCommandPath: normalizeCommandPath(value.opencodeCommandPath),
    openclawCommandPath: normalizeCommandPath(value.openclawCommandPath),
    petPoolOrder: normalizePetPoolOrder(value.petPoolOrder),
    petPoolEnabled: typeof value.petPoolEnabled === "boolean"
      ? value.petPoolEnabled
      : defaultState.preferences.petPoolEnabled,
    petConfinementEnabled: normalizePetConfinementEnabled(value.petConfinementEnabled, defaultState.preferences.petConfinementEnabled),
    petCrossDisplayEnabled: normalizePetCrossDisplayEnabled(value.petCrossDisplayEnabled, defaultState.preferences.petCrossDisplayEnabled),
    petGravityEnabled: normalizePetGravityEnabled(value.petGravityEnabled, defaultState.preferences.petGravityEnabled),
    petBounciness: normalizePetPhysicsFraction(value.petBounciness, defaultState.preferences.petBounciness),
    petFloorFriction: normalizePetPhysicsFraction(value.petFloorFriction, defaultState.preferences.petFloorFriction),
    personality: normalizePetAssistantPersonality(value.personality),
    voiceAssistantShortcut: value.voiceAssistantShortcut === "" ? "" : isCanonicalGlobalShortcut(value.voiceAssistantShortcut) ? value.voiceAssistantShortcut : defaultState.preferences.voiceAssistantShortcut,
    preferredVoiceInputDeviceId: normalizeVoiceDeviceId(value.preferredVoiceInputDeviceId),
    preferredVoiceOutputDeviceId: normalizeVoiceDeviceId(value.preferredVoiceOutputDeviceId),
    chatShortcut: isCanonicalGlobalShortcut(value.chatShortcut) ? value.chatShortcut : "",
    petToggleShortcut: isCanonicalGlobalShortcut(value.petToggleShortcut) ? value.petToggleShortcut : "",
    showChatButton: typeof value.showChatButton === "boolean" ? value.showChatButton : defaultState.preferences.showChatButton,
    showTalkButton: typeof value.showTalkButton === "boolean" ? value.showTalkButton : defaultState.preferences.showTalkButton,
    petButtonsPosition: normalizePetButtonsPosition(value.petButtonsPosition),
    petButtonsSize: normalizePetButtonsSize(value.petButtonsSize),
    petHorizontalFlip: normalizePetHorizontalFlip(value.petHorizontalFlip),
    pinnedPets,
    // Pruned here, in the one place every write path goes through, so the unpin paths
    // cannot disagree about which positions are still meaningful.
    pinnedPetPositions: prunePinnedPetPositions(normalizePinnedPetPositions(value.pinnedPetPositions), pinnedPets),
    petWardrobePreferences: normalizePetWardrobePreferences(value.petWardrobePreferences),
    petAccessoryPreferences: normalizePetAccessoryPreferences(value.petAccessoryPreferences),
    enabledPetActivityIds: normalizePetActivityPreferences(value.enabledPetActivityIds),
    favoritePetIds: normalizeFavoritePetIds(value.favoritePetIds),
    petRatings: normalizePetRatings(value.petRatings),
    motionProgress: normalizeMotionProgress(value.motionProgress),
    installedPetCatalogMeta: normalizeInstalledPetCatalogMeta(value.installedPetCatalogMeta),
    insightsDeviceId: normalizeInsightsDeviceId(value.insightsDeviceId),
    feedbackDisplayName: normalizeFeedbackDisplayNamePreference(value.feedbackDisplayName),
    lastSeenWhatsNewVersion: normalizeLastSeenWhatsNewVersion(value.lastSeenWhatsNewVersion),
    autoUpdateApp: typeof value.autoUpdateApp === "boolean"
      ? value.autoUpdateApp
      : defaultState.preferences.autoUpdateApp,
    autoUpdatePlugins: typeof value.autoUpdatePlugins === "boolean"
      ? value.autoUpdatePlugins
      : defaultState.preferences.autoUpdatePlugins,
    autoUpdatePets: typeof value.autoUpdatePets === "boolean"
      ? value.autoUpdatePets
      : defaultState.preferences.autoUpdatePets,
    appUpdateChannel: normalizeAppUpdateChannel(value.appUpdateChannel),
  };
}
