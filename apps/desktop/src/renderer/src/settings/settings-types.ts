/**
 * Renderer-side shapes of the settings snapshot and preference patches the
 * Control Center exchanges with the main process (see preference-patch.ts).
 */

export type PetScaleOption = { label: string; value: number };
export type PetPoolCandidate = { id: string; displayName: string };
export type AppearanceTheme = "system" | "light" | "dark";
export type PetAssistantResponseLength = "concise" | "balanced" | "detailed";
export type PetAssistantPersonality = {
  petName: string;
  tone: string;
  style: string;
  ownerAddress: string;
  responseLength: PetAssistantResponseLength;
};
export type VoiceAssistantShortcutStatus = "registered" | "conflict" | "unavailable" | "invalid";
export type VoiceAssistantShortcutSnapshot = {
  readonly accelerator: string;
  readonly status: VoiceAssistantShortcutStatus;
  readonly reason?: string;
};

export type SettingsPreferences = {
  openDefaultPetOnLaunch: boolean;
  speechBubblesEnabled: boolean;
  appearanceTheme: AppearanceTheme;
  locale?: "system" | string;
  petScale: number;
  hudScale: number;
  bubbleScale: number;
  bubbleDurationScale: number;
  motionPlaybackSpeed: number;
  bubbleTheme: "light" | "dark" | "system";
  idleCursorGazeEnabled: boolean;
  petPoolEnabled: boolean;
  petPoolOrder?: readonly string[];
  petConfinementEnabled: boolean;
  petCrossDisplayEnabled: boolean;
  petGravityEnabled: boolean;
  petBounciness: number;
  petFloorFriction: number;
  personality: PetAssistantPersonality;
  voiceAssistantShortcut?: string;
  chatShortcut?: string;
  petToggleShortcut?: string;
  showChatButton: boolean;
  showTalkButton: boolean;
  petButtonsPosition: "left" | "right";
  petButtonsSize: "small" | "medium" | "large";
};

export type SettingsState = {
  preferences: SettingsPreferences;
  petScaleOptions: PetScaleOption[];
  hudScaleOptions: PetScaleOption[];
  bubbleScaleOptions: PetScaleOption[];
  bubbleDurationScaleOptions: PetScaleOption[];
  motionPlaybackSpeedOptions: PetScaleOption[];
  petPoolCandidates: ReadonlyArray<PetPoolCandidate>;
  voiceAssistantShortcutStatus?: VoiceAssistantShortcutSnapshot;
  chatShortcutStatus?: VoiceAssistantShortcutSnapshot;
  petToggleShortcutStatus?: VoiceAssistantShortcutSnapshot;
};

export type PreferencePatch = Omit<Partial<SettingsPreferences>, "personality"> & {
  personality?: Partial<PetAssistantPersonality>;
};

export type LaunchAtLoginState = { supported: boolean; enabled: boolean };

export type UpdateStatus = {
  state: "idle" | "checking" | "available" | "current" | "error";
  currentVersion: string;
  latestVersion?: string;
  releaseUrl?: string;
  checkedAt?: number;
  error?: string;
};
