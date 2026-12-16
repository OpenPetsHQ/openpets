import { contextBridge, ipcRenderer } from "electron";

const COMMAND_CHANNEL = "openpets:voice-realtime-command";
const EVENT_CHANNEL = "openpets:voice-realtime-event";
const MAX_EVENT_BYTES = 64 * 1024;
const commandListeners = new Set<(command: unknown) => void>();
const textEncoder = new TextEncoder();

ipcRenderer.on(COMMAND_CHANNEL, (_event, command: unknown) => {
  for (const listener of commandListeners) {
    try {
      listener(command);
    } catch (error) {
      // Renderer command handlers are isolated from the host.
      void error;
    }
  }
});

contextBridge.exposeInMainWorld(
  "openPetsVoiceRealtime",
  Object.freeze({
    onCommand(listener: unknown) {
      if (typeof listener !== "function") {
        throw new TypeError("Voice realtime command listener must be a function.");
      }
      const typedListener = listener as (command: unknown) => void;
      commandListeners.add(typedListener);
      return () => commandListeners.delete(typedListener);
    },
    emit(event: unknown) {
      if (!event || typeof event !== "object") return;
      let size: number;
      try {
        size = textEncoder.encode(JSON.stringify(event)).byteLength;
      } catch {
        return;
      }
      if (size > MAX_EVENT_BYTES) return;
      ipcRenderer.send(EVENT_CHANNEL, event);
    },
  }),
);
