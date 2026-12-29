/**
 * preference-patch.ts — pure preference-patch validation (no Electron).
 *
 * Extracted from windows.ts so the validation logic can be unit-tested
 * without an Electron process context.
 */

import { type AppUpdateChannel, defaultAppUpdateChannel, defaultAutoUpdateApp, defaultAutoUpdatePets, defaultAutoUpdatePlugins, normalizeAppUpdateChannel, type MotionPlaybackSpeedValue, normalizeMotionPlaybackSpeed, type PetLiveliness, normalizePetLiveliness, type BubbleDurationScaleValue, type BubbleScaleValue, type BubbleTextScaleValue, type BubbleTheme, normalizeBubbleDurationScale, normalizeBubbleScale, normalizeBubbleTextScale, normalizeBubbleTheme, normalizeAppearanceTheme, normalizeHudScale, normalizePetButtonsPosition, normalizePetButtonsSize, normalizePetScale, normalizeWaitingAnimationDurationMs, type AppearanceTheme, type PetButtonsPosition, type PetButtonsSize, type WaitingAnimationDurationMs } from "./app-state-core.js";
import { normalizeBubbleAccent, normalizeBubbleFont, normalizeBubbleStyle, type BubbleAccent, type BubbleFont, type BubbleStyle } from "./bubble-look-core.js";
import { isSupportedLocale, type LocalePreference } from "../i18n/index.js";
import { validatePetAssistantPersonalityPatch, type PetAssistantPersonalityPatch } from "../assistant/pet-assistant-personality.js";
import { validateGlobalShortcut } from "../app/global-shortcut-service.js";

export type PreferencePatch = {
  openDefaultPetOnLaunch?: boolean;
  speechBubblesEnabled?: boolean;
  locale?: LocalePreference;
  appearanceTheme?: AppearanceTheme;
  petScale?: number;
  hudScale?: number;
  bubbleScale?: BubbleScaleValue;
  bubbleDurationScale?: BubbleDurationScaleValue;
  motionPlaybackSpeed?: MotionPlaybackSpeedValue;
  petLiveliness?: PetLiveliness;
  bubbleTheme?: BubbleTheme;
  bubbleTextScale?: BubbleTextScaleValue;
  bubbleStyle?: BubbleStyle;
  bubbleAccent?: BubbleAccent;
  bubbleFont?: BubbleFont;
  waitingAnimationDurationMs?: WaitingAnimationDurationMs;
  idleCursorGazeEnabled?: boolean;
  petFeelingsEnabled?: boolean;
  petPoolEnabled?: boolean;
  petConfinementEnabled?: boolean;
  petCrossDisplayEnabled?: boolean;
  petGravityEnabled?: boolean;
  petBounciness?: number;
  petFloorFriction?: number;
  personality?: PetAssistantPersonalityPatch;
  voiceAssistantShortcut?: string;
  /** Empty string disables the chat shortcut; otherwise a canonical accelerator. */
  chatShortcut?: string;
  /** Empty string disables the pet visibility shortcut; otherwise a canonical accelerator. */
  petToggleShortcut?: string;
  showChatButton?: boolean;
  showTalkButton?: boolean;
  petButtonsPosition?: PetButtonsPosition;
  petButtonsSize?: PetButtonsSize;
  autoUpdateApp?: boolean;
  autoUpdatePlugins?: boolean;
  autoUpdatePets?: boolean;
  appUpdateChannel?: AppUpdateChannel;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validate and parse an arbitrary preferences patch from the renderer.
 * Only recognised keys are forwarded; unknown keys are silently ignored.
 * Throws on malformed values so the IPC handler can return a clean error.
 */
export function validatePreferencePatch(value: unknown): PreferencePatch {
  if (!isRecord(value)) {
    throw new Error("Invalid preferences patch.");
  }

  const patch: PreferencePatch = {};

  if ("openDefaultPetOnLaunch" in value) {
    if (typeof value.openDefaultPetOnLaunch !== "boolean") throw new Error("Invalid open-on-launch value.");
    patch.openDefaultPetOnLaunch = value.openDefaultPetOnLaunch;
  }

  if ("speechBubblesEnabled" in value) {
    if (typeof value.speechBubblesEnabled !== "boolean") throw new Error("Invalid speech-bubbles-enabled value.");
    patch.speechBubblesEnabled = value.speechBubblesEnabled;
  }

  if ("petPoolEnabled" in value) {
    if (typeof value.petPoolEnabled !== "boolean") throw new Error("Invalid pet-pool-enabled value.");
    patch.petPoolEnabled = value.petPoolEnabled;
  }

  if ("petConfinementEnabled" in value) {
    if (typeof value.petConfinementEnabled !== "boolean") throw new Error("Invalid pet-confinement-enabled value.");
    patch.petConfinementEnabled = value.petConfinementEnabled;
  }

  for (const key of ["petBounciness", "petFloorFriction"] as const) {
    if (!(key in value)) continue;
    const fraction = value[key];
    if (typeof fraction !== "number" || !Number.isFinite(fraction) || fraction < 0 || fraction > 1) {
      throw new Error(`Invalid ${key} value.`);
    }
    patch[key] = fraction;
  }

  if ("petGravityEnabled" in value) {
    if (typeof value.petGravityEnabled !== "boolean") throw new Error("Invalid pet-gravity-enabled value.");
    patch.petGravityEnabled = value.petGravityEnabled;
  }

  if ("idleCursorGazeEnabled" in value) {
    if (typeof value.idleCursorGazeEnabled !== "boolean") throw new Error("Invalid idle-cursor-gaze-enabled value.");
    patch.idleCursorGazeEnabled = value.idleCursorGazeEnabled;
  }

  if ("petFeelingsEnabled" in value) {
    if (typeof value.petFeelingsEnabled !== "boolean") throw new Error("Invalid pet-feelings-enabled value.");
    patch.petFeelingsEnabled = value.petFeelingsEnabled;
  }

  if ("petCrossDisplayEnabled" in value) {
    if (typeof value.petCrossDisplayEnabled !== "boolean") throw new Error("Invalid pet-cross-display-enabled value.");
    patch.petCrossDisplayEnabled = value.petCrossDisplayEnabled;
  }

  if ("locale" in value) {
    if (value.locale !== "system" && !isSupportedLocale(value.locale)) throw new Error("Invalid locale value.");
    patch.locale = value.locale as LocalePreference;
  }

  if ("appearanceTheme" in value) {
    const theme = normalizeAppearanceTheme(value.appearanceTheme);
    if (theme !== value.appearanceTheme) throw new Error("Invalid appearance theme value.");
    patch.appearanceTheme = theme;
  }

  if ("petScale" in value) {
    const scale = normalizePetScale(value.petScale);
    if (scale !== value.petScale) throw new Error("Invalid pet scale value.");
    patch.petScale = scale;
  }

  if ("hudScale" in value) {
    const scale = normalizeHudScale(value.hudScale);
    if (scale !== value.hudScale) throw new Error("Invalid HUD scale value.");
    patch.hudScale = scale;
  }

  if ("bubbleScale" in value) {
    const scale = normalizeBubbleScale(value.bubbleScale);
    if (scale !== value.bubbleScale) throw new Error("Invalid speech bubble scale value.");
    patch.bubbleScale = scale;
  }

  if ("bubbleDurationScale" in value) {
    const durationScale = normalizeBubbleDurationScale(value.bubbleDurationScale);
    if (durationScale !== value.bubbleDurationScale) throw new Error("Invalid speech bubble duration value.");
    patch.bubbleDurationScale = durationScale;
  }

  if ("motionPlaybackSpeed" in value) {
    const speed = normalizeMotionPlaybackSpeed(value.motionPlaybackSpeed);
    if (speed !== value.motionPlaybackSpeed) throw new Error("Invalid Motion playback speed value.");
    patch.motionPlaybackSpeed = speed;
  }

  if ("petLiveliness" in value) {
    const liveliness = normalizePetLiveliness(value.petLiveliness);
    if (liveliness !== value.petLiveliness) throw new Error("Invalid pet liveliness value.");
    patch.petLiveliness = liveliness;
  }

  if ("bubbleTheme" in value) {
    const theme = normalizeBubbleTheme(value.bubbleTheme);
    if (theme !== value.bubbleTheme) throw new Error("Invalid speech bubble theme value.");
    patch.bubbleTheme = theme;
  }

  if ("bubbleTextScale" in value) {
    const textScale = normalizeBubbleTextScale(value.bubbleTextScale);
    if (textScale !== value.bubbleTextScale) throw new Error("Invalid speech bubble text size value.");
    patch.bubbleTextScale = textScale;
  }

  if ("bubbleStyle" in value) {
    const style = normalizeBubbleStyle(value.bubbleStyle);
    if (style !== value.bubbleStyle) throw new Error("Invalid speech bubble style value.");
    patch.bubbleStyle = style;
  }

  if ("bubbleAccent" in value) {
    const accent = normalizeBubbleAccent(value.bubbleAccent);
    if (accent !== value.bubbleAccent) throw new Error("Invalid speech bubble accent value.");
    patch.bubbleAccent = accent;
  }

  if ("bubbleFont" in value) {
    const font = normalizeBubbleFont(value.bubbleFont);
    if (font !== value.bubbleFont) throw new Error("Invalid speech bubble font value.");
    patch.bubbleFont = font;
  }

  if ("waitingAnimationDurationMs" in value) {
    const durationMs = normalizeWaitingAnimationDurationMs(value.waitingAnimationDurationMs);
    if (durationMs !== value.waitingAnimationDurationMs) throw new Error("Invalid waiting animation duration value.");
    patch.waitingAnimationDurationMs = durationMs;
  }

  if ("personality" in value) {
    patch.personality = validatePetAssistantPersonalityPatch(value.personality);
  }

  if ("voiceAssistantShortcut" in value) {
    // Clearable: an empty accelerator disables the Talk shortcut.
    patch.voiceAssistantShortcut = value.voiceAssistantShortcut === ""
      ? ""
      : validateGlobalShortcut(value.voiceAssistantShortcut, "voice assistant shortcut");
  }

  if ("chatShortcut" in value) {
    // Unlike the Talk shortcut, the chat shortcut can be cleared entirely.
    patch.chatShortcut = value.chatShortcut === ""
      ? ""
      : validateGlobalShortcut(value.chatShortcut, "voice assistant shortcut");
  }

  if ("petToggleShortcut" in value) {
    // Clearable like the chat shortcut.
    patch.petToggleShortcut = value.petToggleShortcut === ""
      ? ""
      : validateGlobalShortcut(value.petToggleShortcut, "voice assistant shortcut");
  }

  if ("showChatButton" in value) {
    if (typeof value.showChatButton !== "boolean") throw new Error("Invalid chat button visibility value.");
    patch.showChatButton = value.showChatButton;
  }

  if ("showTalkButton" in value) {
    if (typeof value.showTalkButton !== "boolean") throw new Error("Invalid talk button visibility value.");
    patch.showTalkButton = value.showTalkButton;
  }

  if ("petButtonsPosition" in value) {
    const position = normalizePetButtonsPosition(value.petButtonsPosition);
    if (position !== value.petButtonsPosition) throw new Error("Invalid pet buttons position value.");
    patch.petButtonsPosition = position;
  }

  if ("petButtonsSize" in value) {
    const size = normalizePetButtonsSize(value.petButtonsSize);
    if (size !== value.petButtonsSize) throw new Error("Invalid pet buttons size value.");
    patch.petButtonsSize = size;
  }

  if ("autoUpdateApp" in value) {
    if (typeof value.autoUpdateApp !== "boolean") throw new Error("Invalid auto-update-app value.");
    patch.autoUpdateApp = value.autoUpdateApp;
  }

  if ("autoUpdatePlugins" in value) {
    if (typeof value.autoUpdatePlugins !== "boolean") throw new Error("Invalid auto-update-plugins value.");
    patch.autoUpdatePlugins = value.autoUpdatePlugins;
  }

  if ("autoUpdatePets" in value) {
    if (typeof value.autoUpdatePets !== "boolean") throw new Error("Invalid auto-update-pets value.");
    patch.autoUpdatePets = value.autoUpdatePets;
  }

  if ("appUpdateChannel" in value) {
    const channel = normalizeAppUpdateChannel(value.appUpdateChannel);
    if (channel !== value.appUpdateChannel) throw new Error("Invalid app update channel value.");
    patch.appUpdateChannel = channel;
  }

  return patch;
}
