import type { OpenPetsStateV1 } from "../state/app-state-types.js";

type Event = { readonly sender: { readonly id: number } };
type Channel =
  | "openpets:get-settings-state"
  | "openpets:get-lan-status"
  | "openpets:get-i18n"
  | "openpets:get-fullscreen-status"
  | "openpets:update-preferences"
  | "openpets:get-launch-at-login"
  | "openpets:set-launch-at-login"
  | "openpets:show-test-speech-bubble";
type Handler = (event: Event, ...args: unknown[]) => unknown | Promise<unknown>;

export function isLaunchAtLoginSupported(): boolean {
  return process.platform === "darwin" || process.platform === "win32";
}

export function installControlCenterSettingsIpcHandlers<SettingsSnapshot, I18nSnapshot>(options: {
  registerHandle: (channel: Channel, handler: Handler) => void;
  authorizeSender: (event: Event) => void;
  isCurrentControlCenterSender: (event: Event) => boolean;
  getSettingsStateSnapshot: () => SettingsSnapshot;
  getI18nSnapshot: () => I18nSnapshot;
  getAppStateSnapshot: () => OpenPetsStateV1;
  applyPreferencesPatch: (patch: unknown) => OpenPetsStateV1;
  getLanStatusSnapshot: () => unknown;
  getFullscreenStatus: () => unknown;
  getLaunchAtLoginState: () => { supported: boolean; enabled: boolean };
  setLaunchAtLoginEnabled: (enabled: boolean) => { supported: boolean; enabled: boolean };
  isDefaultPetAwayForLan: () => boolean;
  hasTransientPluginBubble: () => boolean;
  showTestSpeechBubble: () => { readonly shown: boolean; readonly reason?: string };
  logDebug: (message: string, fields: Record<string, unknown>) => void;
}): void {
  options.registerHandle("openpets:get-settings-state", (event) => {
    options.authorizeSender(event);
    return options.getSettingsStateSnapshot();
  });

  options.registerHandle("openpets:get-lan-status", (event) => {
    options.authorizeSender(event);
    return options.getLanStatusSnapshot();
  });

  options.registerHandle("openpets:get-i18n", (event) => {
    options.authorizeSender(event);
    return options.getI18nSnapshot();
  });

  options.registerHandle("openpets:get-fullscreen-status", (event) => {
    options.authorizeSender(event);
    return options.getFullscreenStatus();
  });

  options.registerHandle("openpets:update-preferences", (event, patch: unknown) => {
    options.authorizeSender(event);
    const state = options.applyPreferencesPatch(patch);
    return options.isCurrentControlCenterSender(event) ? options.getSettingsStateSnapshot() : state;
  });

  options.registerHandle("openpets:get-launch-at-login", (event) => {
    options.authorizeSender(event);
    return options.getLaunchAtLoginState();
  });

  options.registerHandle("openpets:set-launch-at-login", (event, enabled: unknown) => {
    options.authorizeSender(event);
    if (typeof enabled !== "boolean") throw new Error("Invalid launch-at-login value.");
    return options.setLaunchAtLoginEnabled(enabled);
  });

  options.registerHandle("openpets:show-test-speech-bubble", (event): { readonly shown: boolean; readonly reason?: string } => {
    options.authorizeSender(event);
    if (!options.getAppStateSnapshot().preferences.speechBubblesEnabled) {
      return { shown: false, reason: "disabled" };
    }
    // A default pet visiting another LAN host must not be woken here.
    if (options.isDefaultPetAwayForLan()) {
      return { shown: false, reason: "away" };
    }
    // A plugin bubble in the transient slot is drawn instead of the sample.
    if (options.hasTransientPluginBubble()) {
      return { shown: false, reason: "plugin-bubble" };
    }
    const result = options.showTestSpeechBubble();
    options.logDebug("test speech bubble requested", { shown: result.shown, reason: result.reason });
    return result;
  });
}
