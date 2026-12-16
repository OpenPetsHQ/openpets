/**
 * Renderer-side shapes of the settings snapshot and preference patches the
 * Control Center exchanges with the main process (see `control-center-ipc-contract.ts`).
 */

import type {
  ControlCenterGlobalShortcutSnapshot,
  ControlCenterLaunchAtLoginState,
  ControlCenterOptionItem,
  ControlCenterPreferencePatch,
  ControlCenterSettingsPreferences,
  ControlCenterSettingsStateSnapshot,
} from "../../../ipc/control-center-ipc-contract.js";

export type PetScaleOption = ControlCenterOptionItem;
export type PetPoolCandidate = ControlCenterSettingsStateSnapshot["petPoolCandidates"][number];
export type AppearanceTheme = ControlCenterSettingsPreferences["appearanceTheme"];
export type AppUpdateChannel = ControlCenterSettingsPreferences["appUpdateChannel"];
export type PetAssistantPersonality = ControlCenterSettingsPreferences["personality"];
export type PetAssistantResponseLength = PetAssistantPersonality["responseLength"];
export type VoiceAssistantShortcutSnapshot = ControlCenterGlobalShortcutSnapshot;
export type VoiceAssistantShortcutStatus = ControlCenterGlobalShortcutSnapshot["status"];
export type SettingsPreferences = ControlCenterSettingsPreferences;
export type SettingsState = ControlCenterSettingsStateSnapshot;
export type PreferencePatch = ControlCenterPreferencePatch;
export type LaunchAtLoginState = ControlCenterLaunchAtLoginState;

export type { UpdateStatus } from "../../../updates/update-contract.js";

export type { PetUpdateLaneSnapshot, PluginUpdateLaneSnapshot, UnifiedUpdateSnapshot } from "../../../updates/update-coordinator-core.js";
