import { splitSystemSpeech } from "./pet-tts-helper.js";

type MediaIpcListener = (event: unknown, payload: unknown) => void;

export interface MediaIpcRendererLike {
  on(channel: string, listener: MediaIpcListener): unknown;
  send(channel: string, payload: unknown): void;
}

export interface MediaElementLike {
  id: string;
  className: string;
  textContent: string | null;
  readonly isConnected?: boolean;
  readonly style: {
    cssText: string;
    visibility: string;
  };
  appendChild(child: MediaElementLike): unknown;
  querySelector(selector: string): MediaElementLike | null;
  remove(): void;
}

export interface MediaDocumentLike {
  readonly head: MediaElementLike | null;
  querySelector(selector: string): MediaElementLike | null;
  getElementById(id: string): MediaElementLike | null;
  createElement(tagName: "div" | "style"): MediaElementLike;
}

export interface MediaAudioElementLike {
  volume: number;
  addEventListener(type: "ended" | "error", listener: () => void): void;
  removeEventListener(type: "ended" | "error", listener: () => void): void;
  pause(): void;
  removeAttribute(name: string): void;
  load(): void;
  play(): Promise<void>;
}

export interface MediaOscillatorNodeLike {
  type: string;
  readonly frequency: { value: number };
  onended: (() => void) | null;
  connect(destination: unknown): { connect(dest: unknown): unknown };
  start(when?: number): void;
  stop(when?: number): void;
  disconnect(): void;
}

export interface MediaGainNodeLike {
  readonly gain: {
    setValueAtTime(value: number, startTime: number): void;
    linearRampToValueAtTime(value: number, endTime: number): void;
    exponentialRampToValueAtTime(value: number, endTime: number): void;
  };
  disconnect(): void;
}

export interface MediaAudioContextLike {
  readonly state: string;
  readonly currentTime: number;
  readonly destination: unknown;
  resume(): Promise<void>;
  createOscillator(): MediaOscillatorNodeLike;
  createGain(): MediaGainNodeLike;
}

export interface MediaSpeechUtteranceLike {
  rate: number;
  voice: unknown;
  addEventListener(type: "start" | "end" | "error", listener: () => void): void;
  removeEventListener(type: "start" | "end" | "error", listener: () => void): void;
}

export interface MediaSpeechSynthesisLike {
  getVoices(): readonly { readonly name?: string; readonly lang?: string }[];
  speak(utterance: MediaSpeechUtteranceLike): void;
  cancel(): void;
}

export interface MediaWindowLike {
  readonly AudioContext?: new () => MediaAudioContextLike;
  readonly webkitAudioContext?: new () => MediaAudioContextLike;
  readonly speechSynthesis?: MediaSpeechSynthesisLike;
  addEventListener(type: "beforeunload", listener: () => void, options?: { readonly once?: boolean }): void;
}

export interface MediaImageProbeLike {
  src: string;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  onload: (() => void) | null;
}

export interface MediaBodyCoordinatorLike {
  setPlugin(active: boolean): void;
}

export interface MediaStageLike {
  setScaleOverride(scale: unknown): void;
}

export interface PetMediaAndOverridesOptions {
  readonly ipcRenderer: MediaIpcRendererLike;
  readonly bodyCoordinator: MediaBodyCoordinatorLike;
  readonly petContentStage: MediaStageLike;
  readonly getSpriteOverrideElement: () => MediaElementLike | null;
  readonly setSpriteOverrideElement: (element: MediaElementLike | null) => void;
  readonly document?: MediaDocumentLike;
  readonly window?: MediaWindowLike;
  readonly createAudio?: (dataUrl: string) => MediaAudioElementLike;
  readonly createUtterance?: (text: string) => MediaSpeechUtteranceLike;
  readonly createImage?: () => MediaImageProbeLike;
  readonly console?: {
    warn(message: string, fields: Record<string, unknown>): void;
    debug(message: string, fields: Record<string, unknown>): void;
  };
}

interface SoundNote {
  readonly freq: number;
  readonly type: string;
  readonly start: number;
  readonly duration: number;
}

interface AudioRequestState {
  readonly id: string;
  readonly nodes: { readonly oscillator: MediaOscillatorNodeLike; readonly gain: MediaGainNodeLike }[];
  element: MediaAudioElementLike | null;
  onEnded: (() => void) | null;
  onError: (() => void) | null;
}

interface TtsRequestState {
  readonly requestId: string;
  readonly kind: "system";
  started?: boolean;
  readonly media: {
    readonly chunks: readonly string[];
    index: number;
    cleanup: (() => void) | null;
  };
}

interface BrowserMediaGlobals {
  readonly document?: MediaDocumentLike;
  readonly window?: MediaWindowLike;
  readonly Audio?: new (src: string) => MediaAudioElementLike;
  readonly SpeechSynthesisUtterance?: new (text: string) => MediaSpeechUtteranceLike;
  readonly Image?: new () => MediaImageProbeLike;
}

const namedSoundRecipes: Readonly<Record<string, readonly SoundNote[]>> = {
  chime: [
    { freq: 880, type: "sine", start: 0, duration: 0.35 },
    { freq: 1318.5, type: "sine", start: 0.12, duration: 0.4 },
  ],
  pop: [{ freq: 420, type: "square", start: 0, duration: 0.08 }],
  nom: [
    { freq: 220, type: "triangle", start: 0, duration: 0.1 },
    { freq: 180, type: "triangle", start: 0.12, duration: 0.1 },
  ],
  alert: [
    { freq: 660, type: "sawtooth", start: 0, duration: 0.18 },
    { freq: 660, type: "sawtooth", start: 0.26, duration: 0.18 },
  ],
  "level-up": [
    { freq: 523.25, type: "sine", start: 0, duration: 0.12 },
    { freq: 659.25, type: "sine", start: 0.12, duration: 0.12 },
    { freq: 783.99, type: "sine", start: 0.24, duration: 0.22 },
  ],
  tick: [{ freq: 1000, type: "square", start: 0, duration: 0.03 }],
  success: [
    { freq: 587.33, type: "sine", start: 0, duration: 0.14 },
    { freq: 880, type: "sine", start: 0.14, duration: 0.24 },
  ],
  error: [
    { freq: 311.13, type: "sine", start: 0, duration: 0.18 },
    { freq: 233.08, type: "sine", start: 0.2, duration: 0.28 },
  ],
};

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Installs plugin sprite/scale overrides, named WebAudio + data-URL sound
 * playback, and Web Speech API TTS handlers for the pet preload window.
 */
export function installPetMediaAndOverrides(options: PetMediaAndOverridesOptions): void {
  const globals = globalThis as unknown as BrowserMediaGlobals;
  const doc = options.document ?? globals.document;
  const win = options.window ?? globals.window;
  const logger = options.console ?? console;
  const createAudio = options.createAudio ?? ((dataUrl: string) => {
    if (!globals.Audio) throw new Error("Audio constructor unavailable.");
    return new globals.Audio(dataUrl);
  });
  const createUtterance = options.createUtterance ?? ((text: string) => {
    if (!globals.SpeechSynthesisUtterance) throw new Error("SpeechSynthesisUtterance unavailable.");
    return new globals.SpeechSynthesisUtterance(text);
  });
  const createImage = options.createImage ?? (() => {
    if (!globals.Image) throw new Error("Image constructor unavailable.");
    return new globals.Image();
  });

  if (!doc || !win) {
    throw new Error("Pet media installer requires document and window environments.");
  }

  let spriteOverrideGeneration = 0;
  options.ipcRenderer.on("openpets:pet-sprite-override", (_event, rawOverride: unknown) => {
    const generation = ++spriteOverrideGeneration;
    const shell = doc.querySelector(".pet-shell");
    if (!shell) return;
    const base = shell.querySelector(".sprite, .installed-card");
    const existingOverride = options.getSpriteOverrideElement();
    if (existingOverride) {
      existingOverride.remove();
      options.setSpriteOverrideElement(null);
    }
    options.bodyCoordinator.setPlugin(false);
    if (!isObjectRecord(rawOverride) || typeof rawOverride.fileUrl !== "string" || !rawOverride.fileUrl.startsWith("file://")) {
      if (base) base.style.visibility = "";
      options.bodyCoordinator.setPlugin(false);
      return;
    }
    const fileUrl = rawOverride.fileUrl;
    const probe = createImage();
    probe.onload = () => {
      if (generation !== spriteOverrideGeneration || !shell.isConnected) return;
      const frame = probe.naturalHeight;
      const frames = Math.max(1, Math.floor(probe.naturalWidth / Math.max(1, frame)));
      const fps = Math.min(30, Math.max(1, Number(rawOverride.fps) || 8));
      const el = doc.createElement("div");
      el.className = "plugin-sprite-override";
      el.style.cssText = `position:absolute;left:50%;bottom:0;transform:translateX(-50%);width:${frame}px;height:${frame}px;background-image:url("${fileUrl.replace(/"/g, "%22")}");background-repeat:no-repeat;background-size:${probe.naturalWidth}px ${frame}px;animation:plugin-sprite-frames ${(frames / fps).toFixed(3)}s steps(${frames}) ${rawOverride.loop === false ? "1" : "infinite"};pointer-events:none;`;
      let style = doc.getElementById("plugin-sprite-override-style");
      if (!style) {
        style = doc.createElement("style");
        style.id = "plugin-sprite-override-style";
        doc.head?.appendChild(style);
      }
      style.textContent = `@keyframes plugin-sprite-frames { from { background-position: 0 0; } to { background-position: -${frames * frame}px 0; } }`;
      if (base) base.style.visibility = "hidden";
      shell.appendChild(el);
      options.setSpriteOverrideElement(el);
      options.bodyCoordinator.setPlugin(true);
    };
    probe.src = fileUrl;
  });

  options.ipcRenderer.on("openpets:pet-scale-override", (_event, scale: unknown) => {
    options.petContentStage.setScaleOverride(scale);
  });

  // --- Plugin audio (named WebAudio recipes + bundled data URLs) -------------
  let audioContext: MediaAudioContextLike | null = null;
  const activeAudioRequests = new Map<string, AudioRequestState>();

  const audioLog = (level: "warn" | "debug", message: string, fields?: Record<string, unknown>): void => {
    try {
      const safeFields = fields
        ? Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))
        : {};
      const line = `[openpets:pet-audio] ${message}`;
      if (level === "warn") logger.warn(line, safeFields);
      else logger.debug(line, safeFields);
    } catch {
      // Diagnostics must never affect playback.
      return;
    }
  };

  const getAudioContext = (): MediaAudioContextLike => {
    if (!audioContext) {
      const Ctor = win.AudioContext ?? win.webkitAudioContext;
      if (!Ctor) throw new Error("WebAudio AudioContext is unavailable.");
      audioContext = new Ctor();
    }
    return audioContext;
  };

  const sendAudioEvent = (request: { readonly id: string }, outcome: string): void => {
    try {
      options.ipcRenderer.send("openpets:pet-audio-event", { requestId: request.id, outcome });
    } catch {
      // Renderer loss is handled by the main process.
      return;
    }
  };

  const settleAudio = (request: AudioRequestState, outcome: string): void => {
    if (activeAudioRequests.get(request.id) !== request) return;
    activeAudioRequests.delete(request.id);
    for (const { oscillator, gain } of request.nodes) {
      oscillator.onended = null;
      if (outcome !== "ended") {
        try {
          oscillator.stop();
        } catch {
          // Oscillator already stopped.
          oscillator.onended = null;
        }
      }
      oscillator.disconnect();
      gain.disconnect();
    }
    if (request.element) {
      if (request.onEnded) request.element.removeEventListener("ended", request.onEnded);
      if (request.onError) request.element.removeEventListener("error", request.onError);
      request.element.pause();
      request.element.removeAttribute("src");
      request.element.load();
    }
    sendAudioEvent(request, outcome);
  };

  options.ipcRenderer.on("openpets:play-audio", async (_event, rawPayload: unknown) => {
    if (!isObjectRecord(rawPayload) || typeof rawPayload.requestId !== "string" || !rawPayload.requestId) return;
    const previous = activeAudioRequests.get(rawPayload.requestId);
    if (previous) settleAudio(previous, "stopped");
    const request: AudioRequestState = {
      id: rawPayload.requestId,
      nodes: [],
      element: null,
      onEnded: null,
      onError: null,
    };
    activeAudioRequests.set(request.id, request);
    try {
      const volume = typeof rawPayload.volume === "number" ? Math.min(1, Math.max(0, rawPayload.volume)) : 0.6;
      if (rawPayload.kind === "named" && typeof rawPayload.name === "string") {
        const recipe = Object.hasOwn(namedSoundRecipes, rawPayload.name)
          ? namedSoundRecipes[rawPayload.name]
          : undefined;
        if (!recipe) throw new Error("Unknown sound");
        const ctxAudio = getAudioContext();
        if (ctxAudio.state === "suspended") await ctxAudio.resume();
        if (activeAudioRequests.get(request.id) !== request) return;
        const now = ctxAudio.currentTime;
        let remaining = recipe.length;
        for (const note of recipe) {
          const oscillator = ctxAudio.createOscillator();
          const gain = ctxAudio.createGain();
          request.nodes.push({ oscillator, gain });
          oscillator.type = note.type;
          oscillator.frequency.value = note.freq;
          gain.gain.setValueAtTime(0, now + note.start);
          gain.gain.linearRampToValueAtTime(volume * 0.35, now + note.start + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + note.duration);
          oscillator.connect(gain).connect(ctxAudio.destination);
          oscillator.onended = () => {
            if (--remaining === 0) settleAudio(request, "ended");
          };
          oscillator.start(now + note.start);
          oscillator.stop(now + note.start + note.duration + 0.05);
        }
        sendAudioEvent(request, "started");
      } else if (
        rawPayload.kind === "data"
        && typeof rawPayload.dataUrl === "string"
        && rawPayload.dataUrl.startsWith("data:audio/")
      ) {
        const element = createAudio(rawPayload.dataUrl);
        request.element = element;
        element.volume = volume;
        request.onEnded = () => settleAudio(request, "ended");
        request.onError = () => settleAudio(request, "error");
        element.addEventListener("ended", request.onEnded);
        element.addEventListener("error", request.onError);
        await element.play();
        if (activeAudioRequests.get(request.id) === request) sendAudioEvent(request, "started");
        else element.pause();
      } else {
        throw new Error("Invalid audio payload");
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      audioLog("warn", "playback failed", { reason });
      settleAudio(request, "error");
    }
  });

  options.ipcRenderer.on("openpets:stop-audio", (_event, payload: unknown) => {
    if (!isObjectRecord(payload) || typeof payload.requestId !== "string") return;
    const request = activeAudioRequests.get(payload.requestId);
    if (request) settleAudio(request, "stopped");
  });

  // --- Plugin TTS ------------------------------------------------------------
  let generatedTtsRequest = 0;
  let activeTts: TtsRequestState | null = null;

  const sendTtsCompletion = (request: { readonly requestId: string }, outcome: string): void => {
    try {
      options.ipcRenderer.send("openpets:tts-speech-finished", {
        requestId: request.requestId,
        kind: "system",
        outcome,
      });
    } catch {
      // Main process observes renderer loss separately.
      return;
    }
  };

  const stopTtsMedia = (request: TtsRequestState | null): void => {
    if (!request) return;
    if (request.media.cleanup) request.media.cleanup();
    try {
      win.speechSynthesis?.cancel();
    } catch {
      // Speech synthesis cancellation can fail if runtime tears down.
      return;
    }
  };

  const settleTts = (request: TtsRequestState | null, outcome: string): boolean => {
    if (!request || activeTts !== request) return false;
    activeTts = null;
    stopTtsMedia(request);
    sendTtsCompletion(request, outcome);
    return true;
  };

  const stopMatchingTts = (requestId: string | undefined, kind: "system"): boolean => {
    const request = activeTts;
    if (!request) return false;
    if (requestId !== undefined && requestId !== request.requestId) return false;
    if (request.kind !== kind) return false;
    return settleTts(request, "stopped");
  };

  options.ipcRenderer.on("openpets:tts-speak", (_event, payload: unknown) => {
    try {
      if (!isObjectRecord(payload) || typeof payload.text !== "string") return;
      const incomingId = typeof payload.requestId === "string"
        ? payload.requestId
        : `renderer-tts-${++generatedTtsRequest}`;
      if (payload.priority === "plugin" && activeTts) {
        sendTtsCompletion({ requestId: incomingId }, "error");
        return;
      }
      settleTts(activeTts, "stopped");
      const request: TtsRequestState = {
        requestId: incomingId,
        kind: "system",
        media: { chunks: splitSystemSpeech(payload.text), index: 0, cleanup: null },
      };
      activeTts = request;
      const speechSynthesis = win.speechSynthesis;
      if (!speechSynthesis) {
        settleTts(request, "error");
        return;
      }
      const speakNext = (): void => {
        if (activeTts !== request) return;
        const text = request.media.chunks[request.media.index];
        if (typeof text !== "string") {
          settleTts(request, "ended");
          return;
        }
        const utterance = createUtterance(text);
        const onStart = (): void => {
          if (activeTts !== request || request.started) return;
          request.started = true;
          try {
            options.ipcRenderer.send("openpets:tts-speech-started", {
              requestId: request.requestId,
              kind: "system",
            });
          } catch {
            // Renderer loss is handled by the main process.
            return;
          }
        };
        if (typeof payload.rate === "number" && payload.rate >= 0.5 && payload.rate <= 2) {
          utterance.rate = payload.rate;
        }
        if (typeof payload.voice === "string" && payload.voice) {
          const match = speechSynthesis
            .getVoices()
            .find((voice) => voice.name === payload.voice || voice.lang === payload.voice);
          if (match) utterance.voice = match;
        }
        const onEnd = (): void => {
          if (activeTts !== request) return;
          request.media.cleanup?.();
          request.media.index += 1;
          if (request.media.index >= request.media.chunks.length) settleTts(request, "ended");
          else speakNext();
        };
        const onError = (): void => {
          settleTts(request, "error");
        };
        request.media.cleanup = () => {
          utterance.removeEventListener("start", onStart);
          utterance.removeEventListener("end", onEnd);
          utterance.removeEventListener("error", onError);
          request.media.cleanup = null;
        };
        utterance.addEventListener("start", onStart);
        utterance.addEventListener("end", onEnd);
        utterance.addEventListener("error", onError);
        try {
          speechSynthesis.speak(utterance);
        } catch {
          settleTts(request, "error");
        }
      };
      speakNext();
    } catch {
      settleTts(activeTts, "error");
    }
  });

  options.ipcRenderer.on("openpets:tts-stop", (_event, payload: unknown) => {
    const requestId = isObjectRecord(payload) && typeof payload.requestId === "string"
      ? payload.requestId
      : undefined;
    stopMatchingTts(requestId, "system");
  });

  win.addEventListener("beforeunload", () => {
    for (const request of activeAudioRequests.values()) settleAudio(request, "stopped");
    settleTts(activeTts, "stopped");
  }, { once: true });
}
