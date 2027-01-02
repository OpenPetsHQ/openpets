import type {
  ControlCenterFullscreenStatus,
  ControlCenterIpcSenderEvent,
  ControlCenterI18nSnapshot,
  ControlCenterLanStatusSnapshot,
  ControlCenterLaunchAtLoginState,
  ControlCenterSettingsStateSnapshot,
  ControlCenterTestSpeechBubbleResult,
  TypedControlCenterRegisterHandle,
} from "../ipc/control-center-ipc-contract.js";
import { resolveOpenPetsSocialUrl } from "../shared/social-links.js";
import type { OpenPetsStateV1 } from "../state/app-state-types.js";

export function isLaunchAtLoginSupported(): boolean {
  return process.platform === "darwin" || process.platform === "win32";
}

export function installControlCenterSettingsIpcHandlers(options: {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly getSettingsStateSnapshot: () => ControlCenterSettingsStateSnapshot;
  readonly getI18nSnapshot: () => ControlCenterI18nSnapshot;
  readonly getAppStateSnapshot: () => OpenPetsStateV1;
  readonly applyPreferencesPatch: (patch: unknown) => OpenPetsStateV1;
  readonly getLanStatusSnapshot: () => ControlCenterLanStatusSnapshot;
  readonly getFullscreenStatus: () => Promise<ControlCenterFullscreenStatus> | ControlCenterFullscreenStatus;
  readonly getLaunchAtLoginState: () => ControlCenterLaunchAtLoginState;
  readonly setLaunchAtLoginEnabled: (enabled: boolean) => ControlCenterLaunchAtLoginState;
  readonly isDefaultPetAwayForLan: () => boolean;
  readonly hasTransientPluginBubble: () => boolean;
  readonly showTestSpeechBubble: () => ControlCenterTestSpeechBubbleResult;
  readonly openExternal: (url: string) => Promise<void>;
  readonly logDebug: (message: string, fields: Record<string, unknown>) => void;
}): void {
  options.registerHandle("openpets:get-settings-state", () => options.getSettingsStateSnapshot());
  options.registerHandle("openpets:get-lan-status", () => options.getLanStatusSnapshot());
  options.registerHandle("openpets:get-i18n", () => options.getI18nSnapshot());
  options.registerHandle("openpets:get-fullscreen-status", () => options.getFullscreenStatus());

  options.registerHandle("openpets:update-preferences", (_event, patch: unknown) => {
    options.applyPreferencesPatch(patch);
    return options.getSettingsStateSnapshot();
  });

  options.registerHandle("openpets:get-launch-at-login", () => options.getLaunchAtLoginState());

  options.registerHandle("openpets:set-launch-at-login", (_event, enabled: unknown) => {
    if (typeof enabled !== "boolean") throw new Error("Invalid launch-at-login value.");
    return options.setLaunchAtLoginEnabled(enabled);
  });

  options.registerHandle("openpets:show-test-speech-bubble", (): ControlCenterTestSpeechBubbleResult => {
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

  options.registerHandle("openpets:open-social-link", async (_event: ControlCenterIpcSenderEvent, id: unknown) => {
    const url = resolveOpenPetsSocialUrl(id);
    if (!url) {
      throw new Error("Unknown social link.");
    }
    options.logDebug("social link opened", { id });
    await options.openExternal(url);
  });
}
