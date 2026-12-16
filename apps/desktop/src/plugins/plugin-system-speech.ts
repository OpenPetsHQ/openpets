import type { BrowserWindow } from "electron";
import { speakPetWindowTts, stopPetWindowTts, subscribePetWindowSpeechCompletion, subscribePetWindowSpeechStart } from "../pets/pet-window.js";
import { acquireVoiceOutput } from "../voice/voice-output-owner.js";

/** A request-scoped system voice; completion and loss retire all listeners. */
export function playPluginSystemSpeech(window: BrowserWindow, id: string, text: string, opts: { voice?: string; rate?: number }, signal: AbortSignal, started: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let output: ReturnType<typeof acquireVoiceOutput> | undefined;
    let sent = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      window.removeListener("closed", lost);
      window.webContents.removeListener("destroyed", lost);
      window.webContents.removeListener("render-process-gone", lost);
      window.webContents.removeListener("did-start-navigation", lost);
      unsubscribeStart();
      unsubscribeCompletion();
      output?.release();
      if (error) reject(error); else resolve();
    };
    const abort = () => {
      if (!sent) { finish(); return; }
      try { stopPetWindowTts(window, id); } catch { finish(); }
    };
    const lost = () => finish(new Error("Companion speech surface is unavailable."));
    const unsubscribeStart = subscribePetWindowSpeechStart((event) => {
      if (event.window === window && event.requestId === id) started();
    });
    const unsubscribeCompletion = subscribePetWindowSpeechCompletion((event) => {
      if (event.window !== window || event.requestId !== id) return;
      finish(event.outcome === "error" ? new Error("Companion speech playback failed.") : undefined);
    });
    const timeout = setTimeout(() => { stopPetWindowTts(window, id); finish(new Error("Companion speech playback timed out.")); }, 120_000);
    signal.addEventListener("abort", abort, { once: true });
    window.once("closed", lost);
    window.webContents.once("destroyed", lost);
    window.webContents.once("render-process-gone", lost);
    window.webContents.once("did-start-navigation", lost);
    if (signal.aborted) { abort(); return; }
    if (window.isDestroyed() || window.webContents.isDestroyed()) { lost(); return; }
    try {
      output = acquireVoiceOutput("plugin", abort);
      sent = true;
      speakPetWindowTts(window, text, { ...opts, requestId: id, priority: "plugin" });
    }
    catch (error) { finish(error instanceof Error ? error : new Error(String(error))); }
  });
}
