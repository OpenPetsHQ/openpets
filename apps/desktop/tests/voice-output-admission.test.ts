import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { spawnSync } from "node:child_process";
import { mock } from "node:test";
import { fileURLToPath } from "node:url";
import type { BrowserWindow } from "electron";

if (!process.execArgv.includes("--experimental-test-module-mocks")) {
  const result = spawnSync(process.execPath, ["--experimental-test-module-mocks", fileURLToPath(import.meta.url)], { stdio: "inherit", timeout: 5_000 });
  assert.equal(result.status, 0);
} else {
  const sent: string[] = [];
  const stops: string[] = [];
  const starts = new Set<(event: { window: BrowserWindow; requestId: string; kind: "system" }) => void>();
  const ends = new Set<(event: { window: BrowserWindow; requestId: string; kind: "system"; outcome: "ended" | "stopped" | "error" }) => void>();
  const contents = Object.assign(new EventEmitter(), { isDestroyed: () => false });
  const window = Object.assign(new EventEmitter(), { isDestroyed: () => false, webContents: contents }) as unknown as BrowserWindow;
  const modules: Record<string, Record<string, unknown>> = {
    "default-pet-controller": { applyExternalPetSay() {}, getDefaultPetWindowForPlugins: () => window },
    "app-state": { getCompanionSnapshot() {} },
    "v5-conversation-store": { companionConversationId() {} },
    "default-pet-chat": { isDefaultPetChatExpanded() {} },
    "logger": { info() {}, warn() {} },
    "pet-assistant-host": { beforePetAssistantConversationSwitch() {}, getPetAssistantConversationController() {}, getPetAssistantConversationId() {}, getPetAssistantModalityCoordinator() {}, isPetAssistantConversationSwitching() {} },
    "pet-assistant-feedback": { createHostStateProjection: () => ({ setActivity() {} }), PetAssistantFeedbackReducer: class {} },
    "pet-window": {
      getCompanionPresentation() {},
      speakPetWindowTts: (_window: BrowserWindow, _text: string, opts: { requestId: string }) => { sent.push(opts.requestId); },
      stopPetWindowTts: (_window: BrowserWindow, id: string) => { stops.push(id); },
      subscribePetWindowSpeechStart: (fn: typeof starts extends Set<infer F> ? F : never) => { starts.add(fn); return () => starts.delete(fn); },
      subscribePetWindowSpeechCompletion: (fn: typeof ends extends Set<infer F> ? F : never) => { ends.add(fn); return () => ends.delete(fn); },
    },
    "voice-assistant-session": { VoiceAssistantSession: class {} },
    "voice-assistant-host-core": { HostVoiceInput: class {}, PetAssistantVoiceAdapter: class {}, ProviderVoiceSynthesizer: class {}, VoiceAssistantHostController: class {} },
    "plugin-voice": { getSharedVoiceCaptureService() {}, getSharedVoiceMicrophoneArbiter() {}, getSharedVoicePrivacyIndicator() {} },
    "voice-assistant-shortcut": { getVoiceAssistantShortcutSnapshot() {} },
    "voice-assistant-host-cleanup": { shutdownVoiceAssistantResources() {}, shutdownVoiceAssistantWithCleanup() {} },
    "plugin-platform-settings": { getPluginPlatformSettings() {} },
    "voice-realtime-electron": { createElectronVoiceRealtimeTransportFactory() {} },
    "voice-realtime-assistant": { OpenAIRealtimeVoiceAssistantSession: class {} },
    "voice-device-service": { getSharedVoiceDeviceService() {} },
    "voice-media-player": { getSharedVoiceMediaPlayer: () => ({ stop: async () => {} }) },
  };
  for (const [name, namedExports] of Object.entries(modules)) {
    mock.module(new URL(`../src/${name}.js`, import.meta.url), { namedExports });
  }
  const { PetWindowVoicePlayer } = await import("../src/voice-assistant-host.js");
  const { playPluginSystemSpeech } = await import("../src/plugin-system-speech.js");
  const player = new PetWindowVoicePlayer();
  const plugin = playPluginSystemSpeech(window, "plugin", "prior", {}, new AbortController().signal, () => {});
  const firstController = new AbortController();
  const first = player.play("first", { kind: "system", text: "first" }, firstController.signal);
  const firstRejected = assert.rejects(first, /cancelled|stopped/);
  const second = player.play("second", { kind: "system", text: "second" }, new AbortController().signal);
  const secondRejected = assert.rejects(second, /cancelled|stopped/);
  firstController.abort();
  await firstRejected;
  await player.stop("second");
  await secondRejected;
  const third = player.play("third", { kind: "system", text: "third" }, new AbortController().signal);
  const thirdRejected = assert.rejects(third, /cancelled|stopped/);
  await player.dispose();
  await thirdRejected;
  await assert.rejects(() => playPluginSystemSpeech(window, "busy", "busy", {}, new AbortController().signal, () => {}), /busy/i);
  const nextPlayer = new PetWindowVoicePlayer();
  const next = nextPlayer.play("next", { kind: "system", text: "next" }, new AbortController().signal);
  await Promise.resolve();
  assert.deepEqual(sent, ["plugin"]);
  assert.deepEqual(stops, ["plugin"]);
  for (const end of ends) end({ window, requestId: "plugin", kind: "system", outcome: "stopped" });
  await plugin;
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(sent, ["plugin", "next"]);
  for (const end of ends) end({ window, requestId: "next", kind: "system", outcome: "ended" });
  await next;
  await nextPlayer.dispose();
}
