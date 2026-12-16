import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { spawnSync } from "node:child_process";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";
import type { BrowserWindow } from "electron";

if (!process.execArgv.includes("--experimental-test-module-mocks")) {
  const result = spawnSync(process.execPath, ["--experimental-test-module-mocks", fileURLToPath(import.meta.url)], { stdio: "inherit" });
  assert.equal(result.status, 0);
} else {
  const sent: string[] = [];
  const stopped: string[] = [];
  const starts = new Set<(event: { window: BrowserWindow; requestId: string; kind: "system" }) => void>();
  const ends = new Set<(event: { window: BrowserWindow; requestId: string; kind: "system"; outcome: "ended" | "stopped" | "error" }) => void>();
  mock.module(new URL("../../src/pets/pet-window.js", import.meta.url), { namedExports: {
    speakPetWindowTts: (_window: BrowserWindow, _text: string, opts: { requestId: string }) => { sent.push(opts.requestId); },
    stopPetWindowTts: (_window: BrowserWindow, id: string) => { stopped.push(id); },
    subscribePetWindowSpeechStart: (fn: typeof starts extends Set<infer F> ? F : never) => { starts.add(fn); return () => starts.delete(fn); },
    subscribePetWindowSpeechCompletion: (fn: typeof ends extends Set<infer F> ? F : never) => { ends.add(fn); return () => ends.delete(fn); },
  } });
  const { playPluginSystemSpeech } = await import("../../src/plugins/plugin-system-speech.js");
  const { acquireVoiceOutput } = await import("../../src/voice/voice-output-owner.js");
  const contents = Object.assign(new EventEmitter(), { isDestroyed: () => false });
  const window = Object.assign(new EventEmitter(), { isDestroyed: () => false, webContents: contents }) as unknown as BrowserWindow;
  const controller = new AbortController();
  const first = playPluginSystemSpeech(window, "plugin-a", "hello", {}, controller.signal, () => undefined);
  await assert.rejects(() => playPluginSystemSpeech(window, "plugin-b", "hello", {}, new AbortController().signal, () => undefined), /busy/i);
  assert.deepEqual(sent, ["plugin-a"]);
  assert.deepEqual(stopped, []);
  const host = acquireVoiceOutput("host", () => undefined);
  let ready = false;
  void host.ready.then(() => { ready = true; });
  await Promise.resolve();
  assert.equal(ready, false, "host waits for the old system voice to stop");
  for (const end of ends) end({ window, requestId: "plugin-a", kind: "system", outcome: "stopped" });
  await host.ready;
  await first;
  assert.deepEqual(stopped, ["plugin-a"]);
  await assert.rejects(() => playPluginSystemSpeech(window, "plugin-c", "hello", {}, new AbortController().signal, () => undefined), /busy/i);
  controller.abort();
  assert.deepEqual(stopped, ["plugin-a"]);
  host.release();
  const next = playPluginSystemSpeech(window, "plugin-next", "hello", {}, new AbortController().signal, () => undefined);
  for (const end of ends) end({ window, requestId: "plugin-next", kind: "system", outcome: "ended" });
  await next;
  assert.equal(starts.size, 0);
  assert.equal(ends.size, 0);
}
