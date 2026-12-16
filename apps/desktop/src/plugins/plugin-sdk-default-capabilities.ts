import type { PluginPetApi } from "./plugin-pet-api.js";
import type { PluginHostCapabilities } from "./plugin-sdk-types.js";

/**
 * Capability defaults used when the Electron layer is not wired (contract
 * tests, headless runs). Pet speech/reactions fall back to the v2 pet API;
 * everything host-bound reports a clear, structured unavailability error.
 */
export function createDefaultPluginHostCapabilities(petApi: PluginPetApi): PluginHostCapabilities {
  const unavailable = (feature: string) => async (): Promise<never> => {
    throw new Error(`Plugin host capability is unavailable: ${feature}`);
  };
  return {
    presentations: { resolve: () => null, resolveIdentity: () => null, list: () => [], onChange: () => () => undefined, invalidateOwner: () => undefined },
    bubbles: {
      async show({ bubble, callbacks }) {
        if (bubble.text) await petApi.speak(bubble.text);
        let dismissed = false;
        return {
          id: `bubble-${Math.random().toString(36).slice(2)}`,
          update: async () => undefined,
          dismiss: async () => { if (!dismissed) { dismissed = true; callbacks.onDismiss("manual"); } },
          pin: async () => undefined,
          unpin: async () => { if (!dismissed) { dismissed = true; callbacks.onDismiss("unpinned"); } },
        };
      },
    },
    audio: { play: unavailable("audio.play"), importUserSound: async (_pluginId, _fileId, opts) => ({ kind: "user-sound", id: "0".repeat(32), name: opts?.name }), importUserSoundFromPath: async (_pluginId, _path, opts) => ({ kind: "user-sound", id: "0".repeat(32), name: opts?.name }), forgetUserSound: async () => undefined, stop: async () => undefined, stopOwner: () => undefined },
    events: { subscribe: () => () => undefined },
    pets: {
      show: async () => undefined,
      hide: async () => undefined,
      setScale: async () => undefined,
      cancelMove: async () => undefined,
      clearMovementOwner: () => undefined,
      moveBy: async (_petId, opts) => { await petApi.moveBy(opts); },
      wander: async (_petId, opts) => { await petApi.wander(opts); },
      moveToHome: async () => { await petApi.moveToHome(); },
      moveTo: unavailable("pets.moveTo"),
      setAutomaticMovement: async () => undefined,
      followCursor: async () => undefined,
      physics: async () => undefined,
      getState: unavailable("pets.getState"),
      onTick: () => () => undefined,
    },
    toast: async () => undefined,
    notify: async () => undefined,
    panels: { open: unavailable("panels.open") },
    delivery: { register: unavailable("delivery.register"), teardown: () => undefined },
    session: { open: unavailable("session.open") },
    secrets: (() => {
      const store = new Map<string, string>();
      return {
        get: async (pluginId: string, key: string) => store.get(`${pluginId}\0${key}`),
        set: async (pluginId: string, key: string, value: string) => void store.set(`${pluginId}\0${key}`, value),
        delete: async (pluginId: string, key: string) => void store.delete(`${pluginId}\0${key}`),
        has: async (pluginId: string, key: string) => store.has(`${pluginId}\0${key}`),
      };
    })(),
    ai: { available: async () => false, complete: unavailable("ai.complete"), stream: unavailable("ai.stream") },
    voice: { speak: unavailable("voice.speak"), listen: unavailable("voice.listen") },
    auth: { oauth: unavailable("auth.oauth"), refresh: unavailable("auth.refresh"), signOut: async () => undefined },
    files: { pick: async () => [], read: unavailable("files.read"), save: unavailable("files.save") },
    system: {
      info: async () => ({ platform: process.platform === "darwin" ? "mac" : process.platform === "win32" ? "win" : "linux", locale: "en-US", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC", theme: "light", appVersion: "0.0.0", online: true }),
      metrics: async () => ({ cpuPercent: 0, memUsedPercent: 0 }),
      openExternal: unavailable("system.openExternal"),
      readClipboardText: unavailable("system.readClipboardText"),
      writeClipboardText: unavailable("system.writeClipboardText"),
    },
    settings: { audioAllowed: () => true, dynamicSpeechAllowed: () => false, voiceAllowed: () => true, listenAllowed: () => false, inQuietHours: () => false },
  };
}
