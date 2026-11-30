import { randomUUID } from "node:crypto";
import type { CompanionStateHandle } from "@open-pets/plugin-sdk/companion";
import type { PresentationOwnerToken } from "./companion-presentation.js";
import type { PluginPresentationEngine } from "./plugin-sdk-companion.js";

export type PluginSound = { kind: "named"; name: string } | { kind: "file"; path: string } | { kind: "user-sound"; pluginId: string; id: string };
export type PreparedSound = { kind: "named"; name: string; volume: number } | { kind: "data"; dataUrl: string; volume: number };
export type PreparedSpeech = { bytes: Uint8Array; mimeType: string } | null;

export function createPluginMediaProvider<Window>(ports: {
  resolve(owner: PresentationOwnerToken): { window: Window; engine: PluginPresentationEngine; isAvailable(): boolean };
  prepareSound(sound: PluginSound, volume: number): Promise<PreparedSound>;
  synthesize(text: string, opts: { voice?: string; rate?: number }, signal: AbortSignal): Promise<PreparedSpeech>;
  playSound(window: Window, id: string, sound: PreparedSound): Promise<"ended" | "error" | "stopped">;
  stopSound(window: Window, id: string): void;
  playSpeech(window: Window, id: string, speech: PreparedSpeech, text: string, opts: { voice?: string; rate?: number }, signal: AbortSignal, started: () => void): Promise<void>;
  logFailure(operation: string, requestId: string, error: unknown): void;
}) {
  type Request = { owner: PresentationOwnerToken; window: Window; id: string; controller: AbortController; kind: "sound" | "voice"; playing: boolean; started: boolean; finished: boolean; handle?: CompanionStateHandle; cleanup: Promise<void>[]; done: Promise<void>; resolveDone(): void };
  const requests = new Set<Request>();
  function logFailure(operation: string, request: Request, error: unknown): void {
    try { ports.logFailure(operation, request.id, error); } catch { /* diagnostics cannot block cleanup */ }
  }
  function release(request: Request, handle: CompanionStateHandle): Promise<void> {
    return Promise.resolve().then(() => handle.release()).catch((error: unknown) => logFailure("release speaking state", request, error));
  }
  function admit(owner: PresentationOwnerToken, kind: Request["kind"]) {
    const target = ports.resolve(owner);
    let resolveDone!: () => void;
    const done = new Promise<void>((resolve) => { resolveDone = resolve; });
    const request: Request = { owner: { ...owner }, window: target.window, id: `plugin-${kind}-${randomUUID()}`, controller: new AbortController(), kind, playing: false, started: false, finished: false, cleanup: [], done, resolveDone };
    requests.add(request);
    return { request, engine: target.engine, isAvailable: target.isAvailable };
  }
  function finish(request: Request): void {
    if (request.finished) return;
    request.finished = true;
    const handle = request.handle;
    request.handle = undefined;
    if (handle) request.cleanup.push(release(request, handle));
    void Promise.allSettled(request.cleanup).then(() => { requests.delete(request); request.resolveDone(); });
  }
  function stop(owner: PresentationOwnerToken, kind?: Request["kind"]): Promise<void> {
    const draining: Promise<void>[] = [];
    for (const request of requests) {
      if (request.owner.pluginId !== owner.pluginId || request.owner.generation !== owner.generation || (kind && request.kind !== kind)) continue;
      draining.push(request.done);
      if (request.controller.signal.aborted || request.finished) continue;
      request.controller.abort();
      if (request.kind === "sound" && request.playing) {
        try { ports.stopSound(request.window, request.id); } catch (error) { logFailure("stop sound", request, error); }
      }
      const handle = request.handle;
      request.handle = undefined;
      if (handle) request.cleanup.push(release(request, handle));
    }
    return Promise.all(draining).then(() => undefined);
  }
  return {
    async playSound(owner: PresentationOwnerToken, sound: PluginSound, volume: number): Promise<void> {
      const { request, isAvailable } = admit(owner, "sound");
      try {
        const prepared = await ports.prepareSound(sound, volume);
        if (request.controller.signal.aborted || !isAvailable()) { finish(request); return; }
        request.playing = true;
        void ports.playSound(request.window, request.id, prepared).then(
          (outcome) => { if (outcome === "error") logFailure("play sound", request, new Error("Audio playback failed.")); },
          (error: unknown) => { if (!request.controller.signal.aborted) logFailure("play sound", request, error); },
        ).finally(() => finish(request));
      } catch (error) {
        finish(request);
        if (!request.controller.signal.aborted) throw error;
      }
    },
    async speak(owner: PresentationOwnerToken, text: string, opts: { voice?: string; rate?: number }): Promise<void> {
      const { request, engine, isAvailable } = admit(owner, "voice");
      const targetAvailable = () => {
        try { return isAvailable(); }
        catch (error) { logFailure("check speaking target", request, error); return false; }
      };
      try {
        const speech = await ports.synthesize(text, opts, request.controller.signal);
        if (request.controller.signal.aborted || !targetAvailable()) return;
        request.playing = true;
        await ports.playSpeech(request.window, request.id, speech, text, opts, request.controller.signal, () => {
          if (request.started || request.finished) return;
          request.started = true;
          if (request.controller.signal.aborted || !targetAvailable()) { request.controller.abort(); return; }
          const claim = Promise.resolve().then(() => engine.holdState(owner, "speaking")).then(async (handle) => {
            if (request.controller.signal.aborted || request.finished || !targetAvailable()) await release(request, handle);
            else request.handle = handle;
          }).catch((error: unknown) => {
            if (!request.controller.signal.aborted && targetAvailable()) logFailure("acquire speaking state", request, error);
          });
          request.cleanup.push(claim);
        });
      } catch (error) {
        if (!request.controller.signal.aborted) throw error;
      } finally {
        finish(request);
        await request.done;
      }
    },
    stopSounds: (owner: PresentationOwnerToken) => { void stop(owner, "sound"); },
    stopOwner: (owner: PresentationOwnerToken) => stop(owner),
    shutdown() {
      for (const request of [...requests]) void stop(request.owner);
    },
  };
}
