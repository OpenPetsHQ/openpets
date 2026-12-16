import type {
  ControlCenterVoiceDevicePreferencesPatch,
  ControlCenterVoiceDevicesSnapshot,
  TypedControlCenterRegisterHandle,
} from "../ipc/control-center-ipc-contract.js";
import { normalizeVoiceDeviceId } from "../voice/voice-device-resolver.js";

export function installControlCenterVoiceDevicesIpcHandlers(options: {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly refreshVoiceDevices: () => Promise<ControlCenterVoiceDevicesSnapshot>;
  readonly saveVoiceDevicePreferences: (
    patch: ControlCenterVoiceDevicePreferencesPatch,
  ) => Promise<ControlCenterVoiceDevicesSnapshot> | ControlCenterVoiceDevicesSnapshot;
}): void {
  options.registerHandle("openpets:voice-devices-get", () => options.refreshVoiceDevices());
  options.registerHandle("openpets:voice-devices-refresh", () => options.refreshVoiceDevices());

  options.registerHandle("openpets:voice-devices-save-preferences", (_event, input: unknown) => {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new Error("Voice device preferences must be an object.");
    }
    const value = input as {
      readonly preferredInputDeviceId?: unknown;
      readonly preferredOutputDeviceId?: unknown;
    };
    if (
      value.preferredInputDeviceId !== undefined
      && value.preferredInputDeviceId !== null
      && typeof value.preferredInputDeviceId !== "string"
    ) {
      throw new Error("Preferred input device id is invalid.");
    }
    if (
      value.preferredOutputDeviceId !== undefined
      && value.preferredOutputDeviceId !== null
      && typeof value.preferredOutputDeviceId !== "string"
    ) {
      throw new Error("Preferred output device id is invalid.");
    }
    if (typeof value.preferredInputDeviceId === "string" && normalizeVoiceDeviceId(value.preferredInputDeviceId) === null) {
      throw new Error("Preferred input device id is invalid.");
    }
    if (typeof value.preferredOutputDeviceId === "string" && normalizeVoiceDeviceId(value.preferredOutputDeviceId) === null) {
      throw new Error("Preferred output device id is invalid.");
    }
    return options.saveVoiceDevicePreferences({
      ...(value.preferredInputDeviceId === undefined
        ? {}
        : { preferredInputDeviceId: value.preferredInputDeviceId === null ? null : normalizeVoiceDeviceId(value.preferredInputDeviceId) }),
      ...(value.preferredOutputDeviceId === undefined
        ? {}
        : { preferredOutputDeviceId: value.preferredOutputDeviceId === null ? null : normalizeVoiceDeviceId(value.preferredOutputDeviceId) }),
    });
  });
}
