const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const { join } = require("node:path");

function harness({ deferPlay = false } = {}) {
  const handlers = new Map();
  const events = [];
  const elements = [];
  const oscillators = [];
  const utterances = [];
  const unload = [];
  let resume;
  const ipcRenderer = {
    on: (channel, handler) => handlers.set(channel, handler),
    send: (channel, payload) => events.push({ channel, payload }),
  };
  class FakeAudio {
    constructor() {
      this.listeners = new Map();
      this.paused = false;
      elements.push(this);
    }
    addEventListener(name, fn) { this.listeners.set(name, fn); }
    removeEventListener(name) { this.listeners.delete(name); }
    play() {
      if (!deferPlay) return Promise.resolve();
      return new Promise((resolve) => { this.resolvePlay = resolve; });
    }
    pause() { this.paused = true; }
    removeAttribute() {}
    load() {}
    emit(name) { this.listeners.get(name)?.(); }
  }
  class FakeContext {
    constructor() { this.state = "suspended"; this.currentTime = 0; this.destination = {}; }
    resume() { return new Promise((resolve) => { resume = resolve; }); }
    createOscillator() {
      const oscillator = {
        frequency: {}, connect: () => ({ connect() {} }), start() { this.started = true; },
        stop() {}, disconnect() { this.disconnected = true; },
      };
      oscillators.push(oscillator);
      return oscillator;
    }
    createGain() {
      return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, disconnect() {} };
    }
  }
  class Utterance {
    constructor() { this.listeners = new Map(); utterances.push(this); }
    addEventListener(name, fn) { this.listeners.set(name, fn); }
    removeEventListener(name) { this.listeners.delete(name); }
    emit(name) { this.listeners.get(name)?.(); }
  }
  const noopOwner = new Proxy({}, { get: () => () => {} });
  const modules = {
    electron: { ipcRenderer },
    "./src/pet-content-stage.cjs": { createPetContentStageController: () => noopOwner },
    "./src/pet-motion-player.cjs": { createPetMotionPlayer: () => noopOwner },
    "./src/pet-body-coordinator.cjs": { createPetBodyCoordinator: () => noopOwner },
    "./src/pet-activity-player.cjs": { createNativePetActivityPlayer: () => noopOwner },
    "./pet-tts-helper.cjs": { splitSystemSpeech: (text) => [text] },
  };
  const window = {
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener: (name, fn) => { if (name === "beforeunload") unload.push(fn); },
    AudioContext: FakeContext,
    speechSynthesis: { speak() {}, cancel() {}, getVoices: () => [] },
  };
  const document = { readyState: "loading", addEventListener() {}, documentElement: { dataset: {} } };
  runInNewContext(readFileSync(join(__dirname, "../../pet-preload.cjs"), "utf8"), {
    require: (name) => modules[name] || {},
    window, document, Audio: FakeAudio, SpeechSynthesisUtterance: Utterance,
    console, setTimeout, clearTimeout, performance, URL,
  });
  return {
    events, elements, oscillators, utterances, unload,
    send: (channel, payload) => handlers.get(channel)({}, payload),
    resume: () => resume(),
    outcomes: (id) => events.filter((e) => e.channel === "openpets:pet-audio-event" && e.payload.requestId === id).map((e) => e.payload.outcome),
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
  h.oscillators[0].onended();
  assert.deepEqual(h.outcomes("a"), ["started"]);
  h.oscillators[1].onended();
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
  assert.equal(h.events.find((event) => event.channel === "openpets:tts-speech-finished" && event.payload.requestId === "b")?.payload.outcome, "error");
  h.send("openpets:tts-stop", { requestId: "b" });
  h.utterances[0].emit("start");
  assert.equal(h.events.some((event) => event.channel === "openpets:tts-speech-started" && event.payload.requestId === "a"), true);
  h.send("openpets:tts-speak", { requestId: "host", text: "host", priority: "host" });
  assert.equal(h.events.find((event) => event.channel === "openpets:tts-speech-finished" && event.payload.requestId === "a")?.payload.outcome, "stopped");
  h.send("openpets:tts-speak", { requestId: "c", text: "third", priority: "plugin" });
  assert.equal(h.utterances.length, 2);
  assert.equal(h.events.find((event) => event.channel === "openpets:tts-speech-finished" && event.payload.requestId === "c")?.payload.outcome, "error");
});
