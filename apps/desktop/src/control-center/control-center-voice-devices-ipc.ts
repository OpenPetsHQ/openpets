import { normalizeVoiceDeviceId } from "../voice/voice-device-resolver.js";

type Event = { readonly sender: { readonly id: number } };
type Channel =
  | "openpets:voice-devices-get"
  | "openpets:voice-devices-refresh"
  | "openpets:voice-devices-save-preferences";
type Handler = (event: Event, ...args: unknown[]) => unknown | Promise<unknown>;

export function installControlCenterVoiceDevicesIpcHandlers(options: {
  registerHandle: (channel: Channel, handler: Handler) => void;
  authorizeSender: (event: Event) => void;
  refreshVoiceDevices: () => Promise<unknown>;
  saveVoiceDevicePreferences: (patch: {
    readonly preferredInputDeviceId?: string | null;
    readonly preferredOutputDeviceId?: string | null;
  }) => unknown;
}): void {
  options.registerHandle("openpets:voice-devices-get", async (event) => {
    options.authorizeSender(event);
    return options.refreshVoiceDevices();
  });

  options.registerHandle("openpets:voice-devices-refresh", async (event) => {
    options.authorizeSender(event);
    return options.refreshVoiceDevices();
  });

  options.registerHandle("openpets:voice-devices-save-preferences", (event, input: unknown) => {
    options.authorizeSender(event);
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
