import assert from "node:assert/strict";
import { createPluginMediaProvider, type PreparedSound, type PreparedSpeech } from "../../src/plugins/plugin-media-provider.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
const owner = { pluginId: "plugin", generation: 1 };
const next = { pluginId: "plugin", generation: 2 };
let selected = "b";
let available = true;
let targetAvailable = true;
let preparation = deferred<PreparedSound>();
let synthesis = deferred<PreparedSpeech>();
let lateClaim = false;
const delayedClaim = deferred<void>();
const sounds: Array<{ window: string; id: string }> = [];
const stopped: Array<{ window: string; id: string }> = [];
const plays: Array<{ window: string; id: string; start: () => void; finish: () => void }> = [];
const claims: string[] = [];
const releases: string[] = [];
const soundEnds: Array<() => void> = [];
const failures: string[] = [];
let synthesisSignal: AbortSignal | undefined;
const provider = createPluginMediaProvider({
  resolve: () => {
    if (!available) throw new Error("No presenter available");
    const window = selected;
    return { window, isAvailable: () => targetAvailable, engine: {
      capabilities: async () => ({ available: false }),
      perform: async (_owner, actionId) => ({ requestId: "unused", companionId: null, actionId, status: "unsupported" }),
      holdState: async (_owner, state) => {
        claims.push(`${window}:${state}`);
        if (lateClaim) await delayedClaim.promise;
        return { companionId: window, token: "claim", update: async () => undefined, release: async () => { releases.push(window); } };
      },
    } };
  },
  prepareSound: () => preparation.promise,
  synthesize: (_text, _opts, signal) => { synthesisSignal = signal; return synthesis.promise; },
  playSound: async (window, id) => {
    sounds.push({ window, id });
    await new Promise<void>((resolve) => soundEnds.push(resolve));
    return "ended";
  },
  stopSound: (window, id) => { stopped.push({ window, id }); },
  logFailure: (operation) => { failures.push(operation); },
  playSpeech: (window, id, _speech, _text, _opts, signal, start) => new Promise<void>((resolve) => {
    const finish = () => resolve();
    signal.addEventListener("abort", finish, { once: true });
    plays.push({ window, id, start, finish });
  }),
});

const pendingSound = provider.playSound(owner, { kind: "file", path: "sound" }, 1);
selected = "a";
preparation.resolve({ kind: "named", name: "chime", volume: 1 });
await pendingSound;
assert.equal(sounds[0]?.window, "b");
preparation = deferred();
const cancelled = provider.playSound(owner, { kind: "file", path: "later" }, 1);
provider.stopOwner(owner);
preparation.resolve({ kind: "named", name: "chime", volume: 1 });
await cancelled;
assert.equal(sounds.length, 1);
assert.deepEqual(stopped.map((item) => item.window), ["b"]);
preparation = deferred();
const unavailableAfterAdmission = provider.playSound(owner, { kind: "file", path: "hidden" }, 1);
targetAvailable = false;
preparation.resolve({ kind: "named", name: "chime", volume: 1 });
await unavailableAfterAdmission;
assert.equal(sounds.length, 1);
targetAvailable = true;
preparation = deferred();
const newSound = provider.playSound(next, { kind: "file", path: "new" }, 1);
preparation.resolve({ kind: "named", name: "chime", volume: 1 });
await newSound;
provider.stopOwner(owner);
assert.equal(stopped.length, 1, "old generation cannot stop new audio");
selected = "b";
const voice = provider.speak(next, "hello", {});
selected = "a";
synthesis.resolve(null);
await Promise.resolve();
assert.equal(plays[0]?.window, "b");
assert.deepEqual(claims, [], "pending speech is not speaking");
plays[0]!.start();
plays[0]!.start();
await Promise.resolve();
assert.deepEqual(claims, ["b:speaking"]);
plays[0]!.finish();
await voice;
plays[0]!.start();
assert.deepEqual(releases, ["b"]);
synthesis = deferred();
lateClaim = true;
selected = "b";
const lateVoice = provider.speak(next, "late claim", {});
synthesis.resolve(null);
await Promise.resolve();
plays[1]!.start();
plays[1]!.start();
provider.stopOwner(next);
assert.equal(synthesisSignal?.aborted, true);
delayedClaim.resolve();
await lateVoice;
await Promise.resolve();
assert.deepEqual(releases, ["b", "b"], "late speaking claim is released after stop");
lateClaim = false;
synthesis = deferred();
const cancelledVoice = provider.speak(next, "later", {});
let stoppedAndDrained = false;
const drain = provider.stopOwner(next).then(() => { stoppedAndDrained = true; });
assert.equal(synthesisSignal?.aborted, true);
await Promise.resolve();
assert.equal(stoppedAndDrained, false);
synthesis.resolve(null);
await cancelledVoice;
for (const finish of soundEnds) finish();
await drain;
assert.equal(stoppedAndDrained, true);
assert.equal(plays.length, 2);
available = false;
await assert.rejects(() => provider.playSound(owner, { kind: "named", name: "chime" }, 1), /No presenter/);
assert.deepEqual(failures, []);

const observed: string[] = [];
let outcome: "reject" | "error" = "reject";
let throwLog = false;
let rejectClaim = false;
const failuresProvider = createPluginMediaProvider({
  resolve: () => ({ window: "w", isAvailable: () => true, engine: {
    capabilities: async () => ({ available: false }),
    perform: async (_owner, actionId) => ({ requestId: "unused", companionId: null, actionId, status: "unsupported" }),
    holdState: async () => {
      if (rejectClaim) throw new Error("claim");
      return { companionId: "w", token: "t", update: async () => undefined, release: async () => { throw new Error("release"); } };
    },
  } }),
  prepareSound: async () => ({ kind: "named", name: "chime", volume: 1 }),
  synthesize: async () => null,
  playSound: async () => { if (outcome === "reject") throw new Error("play"); return "error"; },
  stopSound: () => undefined,
  playSpeech: async (_window, _id, _speech, _text, _opts, _signal, start) => { start(); await Promise.resolve(); },
  logFailure: (operation) => { observed.push(operation); if (throwLog) throw new Error("logger"); },
});
await failuresProvider.playSound(owner, { kind: "named", name: "chime" }, 1);
await Promise.resolve();
outcome = "error";
await failuresProvider.playSound(owner, { kind: "named", name: "chime" }, 1);
await Promise.resolve();
await failuresProvider.speak(owner, "hello", {});
assert.equal(observed.filter((item) => item === "play sound").length, 2);
assert.ok(observed.includes("release speaking state"));
rejectClaim = true;
await failuresProvider.speak(owner, "hello", {});
assert.ok(observed.includes("acquire speaking state"));
throwLog = true;
await failuresProvider.playSound(owner, { kind: "named", name: "chime" }, 1);
await Promise.resolve();
await failuresProvider.stopOwner(owner);
