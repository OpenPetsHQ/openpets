import assert from "node:assert/strict";
import { reconcileCompanionRuntime, startCompanionRuntime } from "../../src/pets/companion-runtime.js";
import type { CompanionRecord, CompanionSnapshot } from "../../src/state/companion-state.js";
import { defaultPetAssistantPersonality } from "../../src/assistant/pet-assistant-personality.js";

const companion = (id: string, petId: string, visible: boolean, position: { x: number; y: number } | null): CompanionRecord => ({
  id, petId, visible, position, displayName: petId, roamingEnabled: false, personality: defaultPetAssistantPersonality,
});
let snapshot: CompanionSnapshot = {
  primaryCompanionId: "one",
  companions: [companion("one", "cat", true, { x: 1, y: 2 }), companion("two", "builtin", true, { x: 3, y: 4 })],
  pluginPresenters: {},
};
let listener: ((value: CompanionSnapshot) => void) | undefined;
let away = false;
let lastSnapshot: CompanionSnapshot | undefined;
let lastAway = false;
let disposed = 0;
const stop = startCompanionRuntime({
  getSnapshot: () => snapshot,
  subscribe: (callback) => {
    listener = callback;
    return () => { listener = undefined; };
  },
  sync: (current, isAway) => {
    lastSnapshot = current;
    lastAway = isAway;
  },
  dispose: () => { disposed += 1; },
  isAway: () => away,
});
assert.equal(lastSnapshot, snapshot);
snapshot = { ...snapshot, primaryCompanionId: "two", companions: [snapshot.companions[0]!, { ...snapshot.companions[1]!, visible: false }] };
listener!(snapshot);
assert.equal(lastSnapshot, snapshot);
away = true;
reconcileCompanionRuntime();
assert.equal(lastAway, true);
const staleListener = listener!;
stop();
lastSnapshot = undefined;
staleListener(snapshot);
reconcileCompanionRuntime();
assert.equal(lastSnapshot, undefined);
stop();
assert.equal(disposed, 1);
