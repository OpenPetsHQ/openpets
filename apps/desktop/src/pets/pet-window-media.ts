import { ipcMain, type BrowserWindow, type IpcMainEvent } from "electron";
import { pathToFileURL } from "node:url";

import { warn } from "../shared/logger.js";
import type { UniversalSpriteState } from "@open-pets/pet-format/animation";
import {
  finishPetActivitySpeech,
  setPetActivityPluginOverride,
  setPetActivityReactionOverride,
  setPetActivityScale,
  startPetActivitySpeech,
} from "./pet-activities.js";
import { setPetGazePluginOverride, setPetGazeReactionState, setPetGazeScale } from "./pet-window-gaze.js";
import { ensurePetWindowRecord, getPetWindowRecord, notifyPetFetchChanged } from "./pet-window-registry.js";
import { rememberPetWindowScaleOverride, restorePetWindowScaleOverride } from "./pet-window-scale-override.js";
import { applyLinuxPetWindowShape } from "./pet-window-shape-linux.js";
import type { PetWindowAudioPayload } from "./pet-window-types.js";

let petWindowSpeechSequence = 0;

export function setPetReactionState(window: BrowserWindow, state: UniversalSpriteState): void {
  if (window.isDestroyed()) return;
  const record = ensurePetWindowRecord(window);
  record.classicReactionState = state;
  setPetActivityReactionOverride(window, state !== "idle");
  setPetGazeReactionState(window, state);
  window.webContents.send("openpets:pet-reaction-state", record.bodyState?.semanticState() ? "idle" : state);
}

/** Override the pet sprite with a plugin-bundled spritesheet strip (§5), or clear with null. */
export function setPetSpriteOverride(
  window: BrowserWindow,
  override: { readonly filePath: string; readonly fps: number; readonly loop: boolean } | null,
): void {
  if (window.isDestroyed()) return;
  setPetActivityPluginOverride(window, override !== null);
  setPetGazePluginOverride(window, override !== null);
  window.webContents.send(
    "openpets:pet-sprite-override",
    override ? { fileUrl: pathToFileURL(override.filePath).toString(), fps: override.fps, loop: override.loop } : null,
  );
}

/** Scale override for a single pet window (plugin setScale). */
export function setPetWindowScale(window: BrowserWindow, scale: number): void {
  if (window.isDestroyed()) return;
  rememberPetWindowScaleOverride(window, scale);
  notifyPetFetchChanged(window);
  applyPetWindowScaleOverride(window);
}

export function applyPetWindowScaleOverride(window: BrowserWindow): void {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return;
  restorePetWindowScaleOverride(window, (scale) => {
    setPetActivityScale(window, scale);
    setPetGazeScale(window, scale);
    window.webContents.send("openpets:pet-scale-override", scale);
    const shapeState = getPetWindowRecord(window)?.shapeState;
    if (shapeState) applyLinuxPetWindowShape(window, shapeState.scale, shapeState.hasBubble, shapeState.hasPinned, shapeState.hasMediaBubble, shapeState.hasReviewableBubble);
  });
}

/** Play a sound through the pet window's WebAudio pipeline. */
export function playPetWindowAudio(
  window: BrowserWindow,
  requestId: string,
  payload: PetWindowAudioPayload,
  onStarted?: () => void,
): Promise<"ended" | "error" | "stopped"> {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return Promise.resolve("stopped");
  const contents = window.webContents;
  return new Promise((resolve) => {
    let settled = false;
    let started = false;
    const finish = (outcome: "ended" | "error" | "stopped") => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      ipcMain.off("openpets:pet-audio-event", handleEvent);
      contents.off("did-start-navigation", lost);
      contents.off("render-process-gone", lost);
      contents.off("destroyed", lost);
      window.off("closed", lost);
      resolve(outcome);
    };
    const lost = () => finish("stopped");
    const handleEvent = (event: IpcMainEvent, value: unknown) => {
      if (event.sender !== contents || typeof value !== "object" || value === null) return;
      const body = value as Record<string, unknown>;
      if (body.requestId !== requestId) return;
      if (body.outcome === "started" && !started) {
        started = true;
        try {
          onStarted?.();
        } catch (error) {
          warn("pet.window", "audio start observer failed", { requestId, reason: error instanceof Error ? error.message : String(error) });
        }
      } else if (body.outcome === "ended" || body.outcome === "error" || body.outcome === "stopped") {
        finish(body.outcome);
      }
    };
    const timeout = setTimeout(() => {
      stopPetWindowAudio(window, requestId);
      finish("error");
    }, 120_000);
    ipcMain.on("openpets:pet-audio-event", handleEvent);
    contents.on("did-start-navigation", lost);
    contents.on("render-process-gone", lost);
    contents.on("destroyed", lost);
    window.on("closed", lost);
    try {
      contents.send("openpets:play-audio", { ...payload, requestId });
    } catch {
      finish("error");
    }
  });
}

export function stopPetWindowAudio(window: BrowserWindow, requestId: string): void {
  if (window.isDestroyed() || window.webContents.isDestroyed()) return;
  window.webContents.send("openpets:stop-audio", { requestId });
}

/** Speak text via the renderer speechSynthesis voice (plugin voice.speak). */
export function speakPetWindowTts(
  window: BrowserWindow,
  text: string,
  opts: { readonly voice?: string; readonly rate?: number; readonly requestId?: string; readonly priority?: "host" | "plugin" },
): void {
  if (window.isDestroyed()) return;
  const requestId = opts.requestId ?? `pet-tts-${window.id}-${++petWindowSpeechSequence}`;
  startPetActivitySpeech(window, requestId);
  window.webContents.send("openpets:tts-speak", { text, voice: opts.voice, rate: opts.rate, requestId, priority: opts.priority ?? "host" });
}

export function stopPetWindowTts(window: BrowserWindow, requestId?: string): void {
  if (window.isDestroyed()) return;
  finishPetActivitySpeech(window, requestId);
  window.webContents.send("openpets:tts-stop", { requestId });
}
