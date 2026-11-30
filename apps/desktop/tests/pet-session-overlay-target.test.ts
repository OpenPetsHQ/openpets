import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";
import type { PetCarrierMode } from "../src/pet-carrier-surface.js";
import type { SessionOverlayTarget } from "../src/pet-session-overlay.js";
import type { PluginBreathingSessionDescriptor, PluginPlayerSessionDescriptor, PluginSessionEvent } from "../src/plugin-session-descriptor.js";

if (Number(process.versions.node.split(".")[0]) < 22) {
  console.warn("Session target regression requires Node 22 module mocking.");
} else if (!process.execArgv.includes("--experimental-test-module-mocks")) {
  const source = fileURLToPath(import.meta.url);
  const loader: string[] = [];
  if (source.endsWith(".ts")) {
    for (let index = 0; index < process.execArgv.length; index++) {
      if (process.execArgv[index] === "--require" || process.execArgv[index] === "--import") {
        loader.push(process.execArgv[index], process.execArgv[++index]);
      }
    }
  }
  const result = spawnSync(process.execPath, ["--experimental-test-module-mocks", ...loader, source], { stdio: "inherit" });
  assert.equal(result.status, 0);
} else {
  const handlers = new Map<string, (event: { sender: { id: number } }, payload?: unknown) => unknown>();
  mock.module("electron", {
    namedExports: {
      ipcMain: {
        handle: (name: string, handler: (event: { sender: { id: number } }, payload?: unknown) => unknown) => handlers.set(name, handler),
        on: (name: string, handler: (event: { sender: { id: number } }, payload?: unknown) => unknown) => handlers.set(name, handler),
      },
    },
  });
  const stub = (name: string, namedExports: Record<string, unknown>) => {
    const extension = import.meta.url.endsWith(".ts") ? "ts" : "js";
    mock.module(new URL(`../src/${name}.${extension}`, import.meta.url), { namedExports });
  };
  const noop = () => {};
  stub("logger", { debug: noop, info: noop, warn: noop });
  stub("i18n/index", { t: (key: string) => key });
  stub("plugin-platform-settings", { getPluginPlatformSettings: () => ({}), isInQuietHours: () => false });
  stub("plugin-user-sound-store", { maxUserSoundBytes: 100, userSoundMimeByExtension: {} });
  stub("pet-session-info-window", { closeSessionInfoWindow: noop, refreshSessionInfoWindowIfOpen: noop, showSessionInfoWindow: noop });
  stub("external-url-opener", { openExternalUrl: async () => {} });
  let resolveMedia: (value: string) => void = noop;
  stub("session-media-cache", { resolveSessionMedia: () => new Promise<string>((resolve) => { resolveMedia = resolve; }) });
  const { openPluginSessionOverlay } = await import("../src/pet-session-overlay.js");

  function target(id: number) {
    let state: PetCarrierMode = "collapsed";
    const listeners = new Set<(state: PetCarrierMode) => void>();
    const sent: Array<{ channel: string; value: unknown }> = [];
    const heights: number[] = [];
    const port: SessionOverlayTarget = {
      window: {
        isDestroyed: () => false,
        webContents: {
          id,
          isDestroyed: () => false,
          send: (channel, value) => sent.push({ channel, value }),
        },
      },
      open: () => { state = "expanded-session"; },
      close: () => { state = "collapsed"; },
      isOpen: () => state === "expanded-session",
      setMeasuredHeight: (height) => heights.push(height),
      subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    };
    return {
      port, sent, heights,
      dispose: () => { state = "collapsed"; for (const listener of listeners) listener(state); },
      listenerCount: () => listeners.size,
    };
  }
  const a = target(1);
  const b = target(2);
  const descriptor: PluginPlayerSessionDescriptor = {
    kind: "player", title: "Practice", autoStart: true, countdownSeconds: 0,
    trackId: "track", segmentGapSeconds: 0,
    tracks: [{ id: "track", title: "Track", segments: [{ audioUrl: "https://example.com/audio" }] }],
  };
  const events: PluginSessionEvent[] = [];
  const closed: string[] = [];
  let primary = b.port;
  const handle = openPluginSessionOverlay({
    target: primary, pluginId: "plugin", descriptor,
    callbacks: { onEvent: (event) => events.push(event), onClosed: (reason) => closed.push(reason) },
  });
  primary = a.port;
  await handle.pause();
  handlers.get("openpets:session-overlay-event")?.({ sender: { id: 1 } }, { type: "started", patternId: "track" });
  handlers.get("openpets:session-overlay-event")?.({ sender: { id: 2 } }, { type: "started", patternId: "track" });
  handlers.get("openpets:session-overlay-content-height")?.({ sender: { id: 2 } }, { height: 500 });
  assert.equal(a.sent.length, 0);
  assert.equal(b.sent.at(-1)?.channel, "openpets:session-overlay-control");
  assert.equal(events.length, 1);
  assert.deepEqual(b.heights, [500]);
  assert.equal(handlers.get("openpets:session-overlay-get")?.({ sender: { id: 1 } }), null);

  const media = handlers.get("openpets:session-media-get")?.({ sender: { id: 2 } }, "https://example.com/audio");
  const replacement = openPluginSessionOverlay({
    target: primary, pluginId: "plugin", descriptor,
    callbacks: { onEvent: noop, onClosed: (reason) => closed.push(reason) },
  });
  assert.equal(b.listenerCount(), 0);
  const sentBefore = a.sent.length;
  resolveMedia("cached");
  assert.equal(await media, null);
  assert.equal(a.sent.length, sentBefore);
  b.dispose();
  assert.equal(closed.length, 1);
  a.dispose();
  a.dispose();
  await replacement.close();
  assert.deepEqual(closed, ["replaced", "closed"]);
  assert.equal(a.listenerCount(), 0);

  const breathing: PluginBreathingSessionDescriptor = {
    kind: "breathing", title: "Breathe", autoStart: false, countdownSeconds: 0,
    patternId: "one", patterns: [{ id: "one", name: "One", phases: [{ kind: "in", seconds: 4 }], cycles: 1 }],
  };
  primary = b.port;
  const breathingHandle = openPluginSessionOverlay({
    target: primary, pluginId: "plugin", descriptor: breathing, callbacks: { onEvent: noop },
  });
  primary = a.port;
  const aCount = a.sent.length;
  await breathingHandle.update({ patterns: breathing.patterns });
  assert.equal(a.sent.length, aCount);
  assert.equal(b.sent.at(-1)?.channel, "openpets:session-overlay");
  await breathingHandle.close();
}
