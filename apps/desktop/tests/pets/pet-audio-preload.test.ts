import { test } from "node:test";
import assert from "node:assert/strict";
import {
  installPetMediaAndOverrides,
  type MediaAudioContextLike,
  type MediaAudioElementLike,
  type MediaDocumentLike,
  type MediaElementLike,
  type MediaGainNodeLike,
  type MediaIpcRendererLike,
  type MediaOscillatorNodeLike,
  type MediaSpeechUtteranceLike,
  type MediaWindowLike,
} from "../../src/preload/pet/pet-media-and-overrides.js";

interface RecordedEvent {
  readonly channel: string;
  readonly payload: Record<string, unknown>;
}

class FakeAudio implements MediaAudioElementLike {
  readonly listeners = new Map<"ended" | "error", () => void>();
  paused = false;
  volume = 1;
  resolvePlay: () => void = () => undefined;

  constructor(
    private readonly deferPlay: boolean,
    private readonly elements: FakeAudio[],
  ) {
    this.elements.push(this);
  }

  addEventListener(name: "ended" | "error", fn: () => void): void {
    this.listeners.set(name, fn);
  }

  removeEventListener(name: "ended" | "error"): void {
    this.listeners.delete(name);
  }

  play(): Promise<void> {
    if (!this.deferPlay) return Promise.resolve();
    return new Promise((resolve) => {
      this.resolvePlay = resolve;
    });
  }

  pause(): void {
    this.paused = true;
  }

  removeAttribute(_name: string): void {}

  load(): void {}

  emit(name: "ended" | "error"): void {
    this.listeners.get(name)?.();
  }
}

interface FakeOscillator extends MediaOscillatorNodeLike {
  started?: boolean;
  disconnected?: boolean;
}

class FakeUtterance implements MediaSpeechUtteranceLike {
  readonly listeners = new Map<"start" | "end" | "error", () => void>();
  rate = 1;
  voice: unknown = null;

  constructor(private readonly utterances: FakeUtterance[]) {
    this.utterances.push(this);
  }

  addEventListener(name: "start" | "end" | "error", fn: () => void): void {
    this.listeners.set(name, fn);
  }

  removeEventListener(name: "start" | "end" | "error"): void {
    this.listeners.delete(name);
  }

  emit(name: "start" | "end" | "error"): void {
    this.listeners.get(name)?.();
  }
}

function harness({ deferPlay = false }: { readonly deferPlay?: boolean } = {}) {
  const handlers = new Map<string, (event: unknown, payload: unknown) => unknown>();
  const events: RecordedEvent[] = [];
  const elements: FakeAudio[] = [];
  const oscillators: FakeOscillator[] = [];
  const utterances: FakeUtterance[] = [];
  const unload: Array<() => void> = [];
  let resume: () => void = () => undefined;

  const ipcRenderer: MediaIpcRendererLike = {
    on: (channel, handler) => {
      handlers.set(channel, handler);
    },
    send: (channel, payload) => {
      events.push({ channel, payload: payload as Record<string, unknown> });
    },
  };

  class FakeContext implements MediaAudioContextLike {
    state = "suspended";
    currentTime = 0;
    destination = {};

    resume(): Promise<void> {
      return new Promise((resolve) => {
        resume = resolve;
      });
    }

    createOscillator(): MediaOscillatorNodeLike {
      const oscillator: FakeOscillator = {
        type: "",
        frequency: { value: 0 },
        onended: null,
        connect: () => ({ connect: () => undefined }),
        start() {
          this.started = true;
        },
        stop() {},
        disconnect() {
          this.disconnected = true;
        },
      };
      oscillators.push(oscillator);
      return oscillator;
    }

    createGain(): MediaGainNodeLike {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        disconnect() {},
      };
    }
  }

  const fakeWindow: MediaWindowLike = {
    AudioContext: FakeContext,
    speechSynthesis: {
      speak() {},
      cancel() {},
      getVoices: () => [],
    },
    addEventListener: (name, fn) => {
      if (name === "beforeunload") unload.push(fn);
    },
  };

  const fakeElement: MediaElementLike = {
    id: "",
    className: "",
    textContent: null,
    style: { cssText: "", visibility: "" },
    appendChild: () => undefined,
    querySelector: () => null,
    remove: () => undefined,
  };

  const fakeDocument: MediaDocumentLike = {
    head: fakeElement,
    querySelector: () => null,
    getElementById: () => null,
    createElement: () => fakeElement,
  };

  let spriteOverride: MediaElementLike | null = null;
  installPetMediaAndOverrides({
    ipcRenderer,
    bodyCoordinator: { setPlugin: () => undefined },
    petContentStage: { setScaleOverride: () => undefined },
    getSpriteOverrideElement: () => spriteOverride,
    setSpriteOverrideElement: (el) => {
      spriteOverride = el;
    },
    document: fakeDocument,
    window: fakeWindow,
    createAudio: () => new FakeAudio(deferPlay, elements),
    createUtterance: () => new FakeUtterance(utterances),
  });

  return {
    events,
    elements,
    oscillators,
    utterances,
    unload,
    send: (channel: string, payload: unknown) => handlers.get(channel)?.({}, payload),
    resume: () => resume(),
    outcomes: (id: string) =>
      events
        .filter((e) => e.channel === "openpets:pet-audio-event" && e.payload.requestId === id)
        .map((e) => e.payload.outcome),
  };
}

test("request-scoped audio stop and completion clean up independently", async () => {
  const h = harness();
  await h.send("openpets:play-audio", { requestId: "a", kind: "data", dataUrl: "data:audio/mp3;base64,AA==" });
  await h.send("openpets:play-audio", { requestId: "b", kind: "data", dataUrl: "data:audio/mp3;base64,AA==" });
  h.send("openpets:stop-audio", { requestId: "a" });
  assert.equal(h.elements[0].paused, true);
  assert.equal(h.elements[1].paused, false);
  h.elements[1].emit("ended");
  assert.equal(h.elements[1].listeners.size, 0);
  h.send("openpets:stop-audio", { requestId: "b" });
  assert.deepEqual(h.outcomes("a"), ["started", "stopped"]);
  assert.deepEqual(h.outcomes("b"), ["started", "ended"]);
});

test("cancelled context resume cannot schedule a sound", async () => {
  const h = harness();
  const play = h.send("openpets:play-audio", { requestId: "a", kind: "named", name: "chime" });
  h.send("openpets:stop-audio", { requestId: "a" });
  h.resume();
  await play;
  assert.equal(h.oscillators.length, 0);
  assert.deepEqual(h.outcomes("a"), ["stopped"]);
});

test("cancelled pending media play cannot report a late start", async () => {
  const h = harness({ deferPlay: true });
  const play = h.send("openpets:play-audio", { requestId: "a", kind: "data", dataUrl: "data:audio/mp3;base64,AA==" });
  h.send("openpets:stop-audio", { requestId: "a" });
  h.elements[0].resolvePlay();
  await play;
  assert.equal(h.elements[0].paused, true);
  assert.deepEqual(h.outcomes("a"), ["stopped"]);
});

test("named sound ends only after every oscillator ends", async () => {
  const h = harness();
  const play = h.send("openpets:play-audio", { requestId: "a", kind: "named", name: "chime" });
  h.resume();
  await play;
  h.oscillators[0].onended?.();
  assert.deepEqual(h.outcomes("a"), ["started"]);
  h.oscillators[1].onended?.();
  assert.deepEqual(h.outcomes("a"), ["started", "ended"]);
  assert.ok(h.oscillators.every((node) => node.disconnected));
});

test("system speech reports start only on utterance start", () => {
  const h = harness();
  h.send("openpets:tts-speak", { requestId: "s", text: "hello" });
  assert.equal(h.events.filter((event) => event.channel === "openpets:tts-speech-started").length, 0);
  h.utterances[0].emit("start");
  assert.equal(h.events.filter((event) => event.channel === "openpets:tts-speech-started").length, 1);
});

test("plugin speech cannot replace another voice while host can preempt", () => {
  const h = harness();
  h.send("openpets:tts-speak", { requestId: "a", text: "first", priority: "plugin" });
  h.send("openpets:tts-speak", { requestId: "b", text: "second", priority: "plugin" });
  assert.equal(h.utterances.length, 1);
  assert.equal(
    h.events.find((event) => event.channel === "openpets:tts-speech-finished" && event.payload.requestId === "b")?.payload.outcome,
    "error",
  );
  h.send("openpets:tts-stop", { requestId: "b" });
  h.utterances[0].emit("start");
  assert.equal(
    h.events.some((event) => event.channel === "openpets:tts-speech-started" && event.payload.requestId === "a"),
    true,
  );
  h.send("openpets:tts-speak", { requestId: "host", text: "host", priority: "host" });
  assert.equal(
    h.events.find((event) => event.channel === "openpets:tts-speech-finished" && event.payload.requestId === "a")?.payload.outcome,
    "stopped",
  );
  h.send("openpets:tts-speak", { requestId: "c", text: "third", priority: "plugin" });
  assert.equal(h.utterances.length, 2);
  assert.equal(
    h.events.find((event) => event.channel === "openpets:tts-speech-finished" && event.payload.requestId === "c")?.payload.outcome,
    "error",
  );
});
