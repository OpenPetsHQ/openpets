import { refreshAgentPetContent } from "../pets/agent-pet-controller.js";
import { getAppStateSnapshot } from "../state/state-store.js";
import { normalizePetPoolOrder } from "../pets/pet-pool.js";
import { setPetPoolOrder, updatePreferences } from "../state/preferences-state.js";
import type { OpenPetsStateV1 } from "../state/app-state-types.js";
import { setConfinementEnabled } from "../platform/confinement-manager.js";
import { configureGlobalShortcut, resolveGlobalShortcutPreference } from "./global-shortcut-service.js";
import { refreshDefaultPetContent, refreshPinnedPetContent } from "../pets/companion-carriers.js";
import { setCrossDisplayRoamingEnabled } from "../platform/display.js";
import { getActiveLocale, setLocaleFromPreference } from "../i18n/index.js";
import { debug } from "../shared/logger.js";
import { applyRoamingToAllPets } from "../pets/pet-roaming-controller.js";
import { refreshPetFeelingsPreference, refreshPetGazePreference } from "../pets/pet-window.js";
import { refreshAllPetWindows } from "../pets/pet-window-refresh.js";
import {
  getPluginPlatformSettings,
  updatePluginPlatformSettings,
  validateProviderGatesPatch,
  type PluginPlatformSettings,
  type ProviderGatesPatch,
} from "../state/plugin-platform-settings.js";
import { validatePreferencePatch } from "../state/preference-patch.js";
import { notifyTrayMenuRefresh } from "../shared/shell-ui-port.js";

export type PetPoolToggleHandler = (enabled: boolean) => void;

let petPoolToggleHandler: PetPoolToggleHandler | null = null;

/** Inject the IPC pool-toggle handler so preferences remain independent of local-ipc. */
export function setPetPoolToggleHandler(handler: PetPoolToggleHandler | null): () => void {
  petPoolToggleHandler = handler;
  return () => {
    if (petPoolToggleHandler === handler) {
      petPoolToggleHandler = null;
    }
  };
}

export type SettingsChangeEvent = {
  readonly preferencesChanged: boolean;
  readonly gatesChanged: boolean;
  readonly localeChanged: boolean;
  readonly personalityPetNameChanged: boolean;
};

type SettingsChangeListener = (event: SettingsChangeEvent) => void;

const settingsListeners = new Set<SettingsChangeListener>();

export function subscribeSettingsChanged(listener: SettingsChangeListener): () => void {
  settingsListeners.add(listener);
  return () => {
    settingsListeners.delete(listener);
  };
}

function notifySettingsChanged(event: SettingsChangeEvent): void {
  for (const listener of settingsListeners) {
    listener(event);
  }
}

export interface UnifiedSettingsSnapshot {
  readonly openDefaultPetOnLaunch: boolean;
  readonly speechBubblesEnabled: boolean;
  readonly locale: OpenPetsStateV1["preferences"]["locale"];
  readonly appearanceTheme: OpenPetsStateV1["preferences"]["appearanceTheme"];
  readonly petScale: number;
  readonly hudScale: number;
  readonly bubbleScale: OpenPetsStateV1["preferences"]["bubbleScale"];
  readonly bubbleDurationScale: OpenPetsStateV1["preferences"]["bubbleDurationScale"];
  readonly motionPlaybackSpeed: OpenPetsStateV1["preferences"]["motionPlaybackSpeed"];
  readonly petLiveliness: OpenPetsStateV1["preferences"]["petLiveliness"];
  readonly bubbleTheme: OpenPetsStateV1["preferences"]["bubbleTheme"];
  readonly bubbleTextScale: OpenPetsStateV1["preferences"]["bubbleTextScale"];
  readonly bubbleStyle: OpenPetsStateV1["preferences"]["bubbleStyle"];
  readonly bubbleAccent: OpenPetsStateV1["preferences"]["bubbleAccent"];
  readonly bubbleFont: OpenPetsStateV1["preferences"]["bubbleFont"];
  readonly waitingAnimationDurationMs: OpenPetsStateV1["preferences"]["waitingAnimationDurationMs"];
  readonly idleCursorGazeEnabled: boolean;
  readonly petFeelingsEnabled: boolean;
  readonly petPoolEnabled: boolean;
  readonly petPoolOrder: readonly string[];
  readonly petConfinementEnabled: boolean;
  readonly petCrossDisplayEnabled: boolean;
  readonly petGravityEnabled: boolean;
  readonly petBounciness: number;
  readonly petFloorFriction: number;
  readonly voiceAssistantShortcut: string;
  readonly chatShortcut: string;
  readonly petToggleShortcut: string;
  readonly showChatButton: boolean;
  readonly showTalkButton: boolean;
  readonly petButtonsPosition: OpenPetsStateV1["preferences"]["petButtonsPosition"];
  readonly petButtonsSize: OpenPetsStateV1["preferences"]["petButtonsSize"];
  readonly autoUpdateApp: boolean;
  readonly autoUpdatePlugins: boolean;
  readonly autoUpdatePets: boolean;
  readonly appUpdateChannel: OpenPetsStateV1["preferences"]["appUpdateChannel"];
  readonly allowPluginAudio: boolean;
  readonly allowPluginVoice: boolean;
  readonly allowMicrophone: boolean;
  readonly quietHours: PluginPlatformSettings["quietHours"];
}

export function getUnifiedSettingsSnapshot(): UnifiedSettingsSnapshot {
  const preferences = getAppStateSnapshot().preferences;
  const platform = getPluginPlatformSettings();
  return {
    openDefaultPetOnLaunch: preferences.openDefaultPetOnLaunch,
    speechBubblesEnabled: preferences.speechBubblesEnabled,
    locale: preferences.locale,
    appearanceTheme: preferences.appearanceTheme,
    petScale: preferences.petScale,
    hudScale: preferences.hudScale,
    bubbleScale: preferences.bubbleScale,
    bubbleDurationScale: preferences.bubbleDurationScale,
    motionPlaybackSpeed: preferences.motionPlaybackSpeed,
    petLiveliness: preferences.petLiveliness,
    bubbleTheme: preferences.bubbleTheme,
    bubbleTextScale: preferences.bubbleTextScale,
    bubbleStyle: preferences.bubbleStyle,
    bubbleAccent: preferences.bubbleAccent,
    bubbleFont: preferences.bubbleFont,
    waitingAnimationDurationMs: preferences.waitingAnimationDurationMs,
    idleCursorGazeEnabled: preferences.idleCursorGazeEnabled,
    petFeelingsEnabled: preferences.petFeelingsEnabled,
    petPoolEnabled: preferences.petPoolEnabled,
    petPoolOrder: preferences.petPoolOrder ?? [],
    petConfinementEnabled: preferences.petConfinementEnabled,
    petCrossDisplayEnabled: preferences.petCrossDisplayEnabled,
    petGravityEnabled: preferences.petGravityEnabled,
    petBounciness: preferences.petBounciness,
    petFloorFriction: preferences.petFloorFriction,
    voiceAssistantShortcut: preferences.voiceAssistantShortcut,
    chatShortcut: preferences.chatShortcut,
    petToggleShortcut: preferences.petToggleShortcut,
    showChatButton: preferences.showChatButton,
    showTalkButton: preferences.showTalkButton,
    petButtonsPosition: preferences.petButtonsPosition,
    petButtonsSize: preferences.petButtonsSize,
    autoUpdateApp: preferences.autoUpdateApp,
    autoUpdatePlugins: preferences.autoUpdatePlugins,
    autoUpdatePets: preferences.autoUpdatePets,
    appUpdateChannel: preferences.appUpdateChannel,
    allowPluginAudio: platform.allowPluginAudio,
    allowPluginVoice: platform.allowPluginVoice,
    allowMicrophone: platform.allowMicrophone,
    quietHours: platform.quietHours,
  };
}

/**
 * Single main-process owner for applying a preferences patch and propagating
 * all live window, shortcut, gaze, roaming, tray, and Control Center side effects.
 */
export function applyPreferencesPatch(patch: unknown): OpenPetsStateV1 {
  const previous = getAppStateSnapshot().preferences;
  const previousLocale = getActiveLocale();
  const validatedPatch = validatePreferencePatch(patch);

  let effectivePatch = { ...validatedPatch };
  if (validatedPatch.voiceAssistantShortcut !== undefined) {
    const shortcutSnapshot = configureGlobalShortcut("voiceAssistant", validatedPatch.voiceAssistantShortcut);
    effectivePatch = {
      ...effectivePatch,
      voiceAssistantShortcut: resolveGlobalShortcutPreference(
        previous.voiceAssistantShortcut,
        validatedPatch.voiceAssistantShortcut,
        shortcutSnapshot,
      ),
    };
  }
  if (validatedPatch.chatShortcut !== undefined) {
    const chatSnapshot = configureGlobalShortcut("chat", validatedPatch.chatShortcut);
    effectivePatch = {
      ...effectivePatch,
      chatShortcut: resolveGlobalShortcutPreference(
        previous.chatShortcut,
        validatedPatch.chatShortcut,
        chatSnapshot,
      ),
    };
  }
  if (validatedPatch.petToggleShortcut !== undefined) {
    const petToggleSnapshot = configureGlobalShortcut("petToggle", validatedPatch.petToggleShortcut);
    effectivePatch = {
      ...effectivePatch,
      petToggleShortcut: resolveGlobalShortcutPreference(
        previous.petToggleShortcut,
        validatedPatch.petToggleShortcut,
        petToggleSnapshot,
      ),
    };
  }

  const state = updatePreferences(effectivePatch);
  if (validatedPatch.personality) {
    debug("ui", "Pet Assistant personality preferences updated", { fields: Object.keys(validatedPatch.personality) });
  }

  const petButtonPrefsChanged = validatedPatch.showChatButton !== undefined
    || validatedPatch.showTalkButton !== undefined
    || validatedPatch.petButtonsPosition !== undefined
    || validatedPatch.petButtonsSize !== undefined;
  const personalityPetNameChanged = state.preferences.personality.petName !== previous.personality.petName;

  if (personalityPetNameChanged) {
    refreshDefaultPetContent();
  }
  if (
    state.preferences.petScale !== previous.petScale
    || state.preferences.hudScale !== previous.hudScale
    || state.preferences.waitingAnimationDurationMs !== previous.waitingAnimationDurationMs
    || petButtonPrefsChanged
  ) {
    refreshDefaultPetContent();
    refreshAgentPetContent();
    refreshPinnedPetContent();
  }

  const bubbleLookChanged = state.preferences.bubbleScale !== previous.bubbleScale
    || state.preferences.speechBubblesEnabled !== previous.speechBubblesEnabled
    || state.preferences.bubbleTheme !== previous.bubbleTheme
    || state.preferences.bubbleTextScale !== previous.bubbleTextScale
    || state.preferences.bubbleStyle !== previous.bubbleStyle
    || state.preferences.bubbleAccent !== previous.bubbleAccent
    || state.preferences.bubbleFont !== previous.bubbleFont;
  if (bubbleLookChanged) {
    refreshAllPetWindows("speech bubble change");
  }

  if (state.preferences.motionPlaybackSpeed !== previous.motionPlaybackSpeed) {
    debug("ui", "Motion playback speed changed", {
      from: previous.motionPlaybackSpeed,
      to: state.preferences.motionPlaybackSpeed,
    });
    refreshAllPetWindows("motion playback speed change");
  }

  if (state.preferences.idleCursorGazeEnabled !== previous.idleCursorGazeEnabled) {
    refreshPetGazePreference();
  }

  if (state.preferences.petFeelingsEnabled !== previous.petFeelingsEnabled) {
    refreshPetFeelingsPreference();
  }

  const localeChanged = setLocaleFromPreference(state.preferences.locale) !== previousLocale;
  if (localeChanged) {
    notifyTrayMenuRefresh();
  }

  setConfinementEnabled(state.preferences.petConfinementEnabled);
  setCrossDisplayRoamingEnabled(state.preferences.petCrossDisplayEnabled);
  applyRoamingToAllPets();

  if (state.preferences.petPoolEnabled !== previous.petPoolEnabled) {
    petPoolToggleHandler?.(state.preferences.petPoolEnabled);
  }

  notifySettingsChanged({
    preferencesChanged: true,
    gatesChanged: false,
    localeChanged,
    personalityPetNameChanged,
  });

  return state;
}

const gateKeys = new Set([
  "allowPluginAudio",
  "allowPluginVoice",
  "allowMicrophone",
  "quietHours",
]);

/**
 * Applies a unified settings patch covering desktop preferences, `petPoolOrder`,
 * and plugin platform gates (`quietHours`, audio/voice/microphone flags).
 */
export function applyUnifiedSettingsPatch(rawPatch: unknown): UnifiedSettingsSnapshot {
  if (typeof rawPatch !== "object" || rawPatch === null || Array.isArray(rawPatch)) {
    throw new Error("Settings patch must be an object.");
  }

  const record = rawPatch as Record<string, unknown>;
  const prefRecord: Record<string, unknown> = {};
  const gateRecord: Record<string, unknown> = {};
  let hasPoolOrder = false;
  let poolOrderValue: unknown;

  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) continue;
    if (key === "petPoolOrder") {
      hasPoolOrder = true;
      poolOrderValue = value;
    } else if (gateKeys.has(key)) {
      gateRecord[key] = value;
    } else {
      prefRecord[key] = value;
    }
  }

  // Validate all sections up front before mutating any persisted store.
  const validatedPrefs = Object.keys(prefRecord).length > 0 ? validatePreferencePatch(prefRecord) : null;
  let normalizedPoolOrder: readonly string[] | undefined;
  if (hasPoolOrder) {
    if (!Array.isArray(poolOrderValue)) {
      throw new Error("Invalid petPoolOrder: expected an array of pet IDs.");
    }
    normalizedPoolOrder = normalizePetPoolOrder(poolOrderValue) ?? [];
  }
  let validatedGates: ProviderGatesPatch | null = null;
  if (Object.keys(gateRecord).length > 0) {
    validatedGates = validateProviderGatesPatch(gateRecord);
  }

  if (validatedPrefs && Object.keys(validatedPrefs).length > 0) {
    applyPreferencesPatch(validatedPrefs);
  }
  if (normalizedPoolOrder !== undefined) {
    setPetPoolOrder(normalizedPoolOrder);
  }
  if (validatedGates) {
    updatePluginPlatformSettings(validatedGates);
  }

  if (normalizedPoolOrder !== undefined || validatedGates) {
    notifySettingsChanged({
      preferencesChanged: normalizedPoolOrder !== undefined,
      gatesChanged: Boolean(validatedGates),
      localeChanged: false,
      personalityPetNameChanged: false,
    });
  }

  return getUnifiedSettingsSnapshot();
}
