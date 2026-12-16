import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { register } from "node:module";
import type { BrowserWindow } from "electron";

type FakeWindow = {
  readonly loadStarted: Promise<void>;
  resolveLoad(): void;
  resolveWait(): void;
  readonly scripts: string[];
};

const electronMock = `
  const sessions = new Map();
  export const app = { getAppPath: () => "/openpets" };
  export class BrowserWindow {
    static instances = [];
    destroyed = false;
    scripts = [];
    loadStarted;
    resolveLoad;
    webContents = {
      setWindowOpenHandler: () => {},
      on: () => {},
      executeJavaScript: async (script) => {
        this.scripts.push(script);
        if (script.includes("__openPetsVoicePlayer.play(")) return { output: "system-default", reason: "no-selection" };
        if (script.includes("__openPetsVoicePlayer.wait()")) return new Promise((resolve) => { this.resolveWait = resolve; });
        if (script.includes("__openPetsVoicePlayer.stop()")) { this.resolveWait?.(); return true; }
        return true;
      },
    };
    constructor() {
      this.loadStarted = new Promise((resolve) => { this.resolveLoad = resolve; });
      BrowserWindow.instances.push(this);
    }
    loadFile() { return this.loadStarted; }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; this.resolveLoad?.(); this.resolveWait?.(); }
  }
  export const session = { fromPartition: (partition) => sessions.get(partition) ?? (() => { const value = { setPermissionRequestHandler: () => {}, setPermissionCheckHandler: () => {} }; sessions.set(partition, value); return value; })() };
  export default { app, BrowserWindow, session, shell: {} };
`;
const electronUrl = `data:text/javascript,${encodeURIComponent(electronMock)}`;
const petWindowUrl = `data:text/javascript,${encodeURIComponent(`
  export const completions = new Set();
  export const stopped = [];
  export function speakPetWindowTts() {}
  export function stopPetWindowTts(window, id) { stopped.push(id); }
  export function subscribePetWindowSpeechStart() { return () => {}; }
  export function subscribePetWindowSpeechCompletion(fn) { completions.add(fn); return () => completions.delete(fn); }
`)}`;
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronUrl)}, shortCircuit: true };
    if (specifier.endsWith("/pet-window.js") && context.parentURL.includes("plugin-system-speech.js")) return { url: ${JSON.stringify(petWindowUrl)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

const { getSharedVoiceDeviceService } = await import("../../src/voice/voice-device-service.js");
let enumerate: (signal?: AbortSignal) => Promise<readonly never[]>;
getSharedVoiceDeviceService({ enumerate: (signal) => enumerate(signal) });
const { VoiceMediaPlayer } = await import("../../src/voice/voice-media-player.js");

let resolveEnumeration: (() => void) | null = null;
let enumerationBlocked = false;
enumerate = async (signal) => {
  if (!enumerationBlocked) return [];
  await new Promise<void>((resolve, reject) => {
    resolveEnumeration = resolve;
    signal?.addEventListener("abort", () => reject(new Error("enumeration cancelled")), { once: true });
  });
  return [];
};

const player = new VoiceMediaPlayer();
const initializationPlay = player.play("initializing", new Uint8Array([1]), "audio/mpeg");
await new Promise<void>((resolve) => setImmediate(resolve));
const stopInitialization = player.stop("initializing");
const firstWindow = ((await import("electron")).BrowserWindow as unknown as { instances: FakeWindow[] }).instances[0];
firstWindow.resolveLoad();
await stopInitialization;
await assert.rejects(initializationPlay, /cancelled|replaced/);
assert.equal(firstWindow.scripts.some((script) => script.includes("__openPetsVoicePlayer.play(")), false, "stop during setup must prevent playback");

const replacementA = player.play("replacement-a", new Uint8Array([1]), "audio/mpeg");
await new Promise<void>((resolve) => setImmediate(resolve));
const replacementB = player.play("replacement-b", new Uint8Array([1]), "audio/mpeg");
const windows = (await import("electron")).BrowserWindow as unknown as { instances: FakeWindow[] };
windows.instances[1]?.resolveLoad();
await assert.rejects(replacementA, /cancelled|replaced/);
await new Promise<void>((resolve) => setImmediate(resolve));
const replacementWindow = windows.instances[2];
replacementWindow.resolveLoad();
await player.stop("replacement-b");
await assert.rejects(replacementB, /cancelled|replaced/);
assert.equal(replacementWindow.scripts.some((script) => script.includes("__openPetsVoicePlayer.play(")), false, "replacement during setup must prevent the replaced start");

enumerationBlocked = true;
const windowCountBeforeAbort = windows.instances.length;
const controller = new AbortController();
const abortedPlay = player.play("aborted", new Uint8Array([1]), "audio/mpeg", controller.signal);
controller.abort();
const releaseBlockedEnumeration = resolveEnumeration as (() => void) | null;
releaseBlockedEnumeration?.();
await assert.rejects(abortedPlay, /cancelled|replaced/);
assert.equal(((await import("electron")).BrowserWindow as unknown as { instances: FakeWindow[] }).instances.length, windowCountBeforeAbort, "aborting device resolution must not create a player window");

enumerationBlocked = false;
const reusablePlayer = new VoiceMediaPlayer();
const firstTalk = reusablePlayer.play("talk-completed", new Uint8Array([1]), "audio/mpeg");
await new Promise<void>((resolve) => setImmediate(resolve));
const reusableWindow = windows.instances[windows.instances.length - 1];
reusableWindow.resolveLoad();
await new Promise<void>((resolve) => setImmediate(resolve));
reusableWindow.resolveWait();
await firstTalk;

const secondTalkOrPreview = reusablePlayer.play("generated-audio-after-talk", new Uint8Array([2]), "audio/mpeg");
await new Promise<void>((resolve) => setImmediate(resolve));
reusableWindow.resolveWait();
await secondTalkOrPreview;

const pluginFirst = reusablePlayer.play("plugin-first", new Uint8Array([1]), "audio/mpeg", undefined, undefined, "plugin");
await new Promise<void>((resolve) => setImmediate(resolve));
const stopsBeforeBusy = reusableWindow.scripts.filter((script) => script.includes("__openPetsVoicePlayer.stop()")).length;
await assert.rejects(() => reusablePlayer.play("plugin-second", new Uint8Array([2]), "audio/mpeg", undefined, undefined, "plugin"), /busy/i);
assert.equal(reusableWindow.scripts.filter((script) => script.includes("__openPetsVoicePlayer.stop()")).length, stopsBeforeBusy);
const hostPreemption = reusablePlayer.play("host-preemption", new Uint8Array([3]), "audio/mpeg");
await assert.rejects(pluginFirst, /cancelled|replaced/);
await new Promise<void>((resolve) => setImmediate(resolve));
await assert.rejects(() => reusablePlayer.play("plugin-during-host", new Uint8Array([4]), "audio/mpeg", undefined, undefined, "plugin"), /busy/i);
await reusablePlayer.stop("plugin-first");
reusableWindow.resolveWait();
await hostPreemption;

const { playPluginSystemSpeech } = await import("../../src/plugins/plugin-system-speech.js");
const petMock = await import(petWindowUrl) as {
  completions: Set<(event: { window: BrowserWindow; requestId: string; kind: "system"; outcome: "stopped" }) => void>;
  stopped: string[];
};
const contents = Object.assign(new EventEmitter(), { isDestroyed: () => false });
const petWindow = Object.assign(new EventEmitter(), { isDestroyed: () => false, webContents: contents }) as unknown as BrowserWindow;
const priorOutput = playPluginSystemSpeech(petWindow, "prior-plugin", "prior", {}, new AbortController().signal, () => {});
const waitingPlayer = new VoiceMediaPlayer();
const waitingAbort = new AbortController();
const waiting = waitingPlayer.play("waiting-abort", new Uint8Array([1]), "audio/mpeg", waitingAbort.signal);
const waitingRejected = assert.rejects(waiting, /cancelled|replaced/);
const waitingStop = waitingPlayer.play("waiting-stop", new Uint8Array([1]), "audio/mpeg");
const waitingStopRejected = assert.rejects(waitingStop, /cancelled|replaced/);
waitingAbort.abort();
await waitingPlayer.stop("waiting-stop");
await waitingRejected;
await waitingStopRejected;
assert.deepEqual(petMock.stopped, ["prior-plugin"]);
const waitingShutdown = waitingPlayer.play("waiting-shutdown", new Uint8Array([1]), "audio/mpeg");
const waitingShutdownRejected = assert.rejects(waitingShutdown, /cancelled|replaced/);
await waitingPlayer.shutdown();
await waitingShutdownRejected;
await assert.rejects(() => playPluginSystemSpeech(petWindow, "busy", "busy", {}, new AbortController().signal, () => {}), /busy/i);
const nextPlayer = new VoiceMediaPlayer();
const countBeforeRelease = windows.instances.length;
const next = nextPlayer.play("waiting-next", new Uint8Array([1]), "audio/mpeg");
await new Promise<void>((resolve) => setImmediate(resolve));
assert.equal(countBeforeRelease, windows.instances.length);
for (const complete of petMock.completions) complete({ window: petWindow, requestId: "prior-plugin", kind: "system", outcome: "stopped" });
await priorOutput;
await new Promise<void>((resolve) => setImmediate(resolve));
const nextWindow = windows.instances[windows.instances.length - 1];
assert.equal(windows.instances.length, countBeforeRelease + 1);
nextWindow.resolveLoad();
await new Promise<void>((resolve) => setImmediate(resolve));
nextWindow.resolveWait();
await next;
await nextPlayer.shutdown();

console.log("Voice media player initialization cancellation and completed-talk reuse behavior verified.");
