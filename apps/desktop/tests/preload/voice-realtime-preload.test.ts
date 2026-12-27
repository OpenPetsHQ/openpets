import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

type ExposedApi = {
  onCommand(listener: (command: unknown) => void): () => void;
  emit(event: unknown): void;
};

const desktopRoot = process.env.OPENPETS_DESKTOP_ROOT ?? join(import.meta.dirname, "..", "..", "..");
const preloadPath = join(desktopRoot, "dist", "preloads", "voice-realtime-preload.cjs");
const preloadSource = readFileSync(preloadPath, "utf8");

let exposedApi: ExposedApi | null = null;
const sent: Array<{ readonly channel: string; readonly payload: unknown }> = [];
const listeners = new Map<string, Array<(event: unknown, payload: unknown) => void>>();

const fakeElectron = {
  contextBridge: {
    exposeInMainWorld(name: string, api: unknown) {
      if (name === "openPetsVoiceRealtime") {
        exposedApi = api as ExposedApi;
      }
    },
  },
  ipcRenderer: {
    on(channel: string, listener: (event: unknown, payload: unknown) => void) {
      listeners.set(channel, [...(listeners.get(channel) ?? []), listener]);
    },
    send(channel: string, payload: unknown) {
      sent.push({ channel, payload });
    },
  },
};

const sandbox: Record<string, unknown> = {
  console,
  module: { exports: {} },
  exports: {},
  require: (id: string) => {
    if (id === "electron") return fakeElectron;
    throw new Error(`Unexpected preload require: ${id}`);
  },
};
sandbox.globalThis = sandbox;

vm.runInNewContext(preloadSource, sandbox, { filename: preloadPath });
assert.ok(exposedApi, "preload exposes openPetsVoiceRealtime");

const api = exposedApi as ExposedApi;

// Preload forwards object payloads without duplicating main's 64 KB JSON size gate.
const largeOffer = { type: "offer", sdp: `v=0\r\n${"a".repeat(80 * 1024)}` };
api.emit(largeOffer);
assert.equal(sent.length, 1);
assert.equal(sent[0]?.channel, "openpets:voice-realtime-event");
assert.equal(sent[0]?.payload, largeOffer);

// Non-object values are still ignored.
api.emit(null);
api.emit("not-an-object");
assert.equal(sent.length, 1);

// Command listeners still receive commands and unsubscribe cleanly.
const received: unknown[] = [];
const unsubscribe = api.onCommand((command) => received.push(command));
for (const listener of listeners.get("openpets:voice-realtime-command") ?? []) {
  listener({}, { type: "start" });
}
unsubscribe();
for (const listener of listeners.get("openpets:voice-realtime-command") ?? []) {
  listener({}, { type: "close" });
}
assert.deepEqual(received, [{ type: "start" }]);

console.log("Voice realtime preload behavior passed.");
