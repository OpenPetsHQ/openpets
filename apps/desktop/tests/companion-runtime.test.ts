import assert from "node:assert/strict";
import { adoptCompanionReplacement, reconcileCompanionRuntime, startCompanionRuntime } from "../src/companion-runtime.js";
import type { CompanionRecord, CompanionSnapshot } from "../src/companion-state.js";
import { defaultPetAssistantPersonality } from "../src/pet-assistant-personality.js";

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
const events: unknown[][] = [];
const stop = startCompanionRuntime({
  getSnapshot: () => snapshot,
  subscribe: (callback) => {
    listener = callback;
    return () => { listener = undefined; };
  },
  syncSecondary: (phase) => {
    events.push([phase, snapshot.companions.filter((item) => item.visible && item.id !== snapshot.primaryCompanionId).map((item) => item.petId)]);
  },
  syncPrimary: (current, previous, isAway) => {
    events.push(["primary", current.id, current.visible, current.position, previous?.id ?? null, isAway]);
  },
  isAway: () => away,
});
assert.deepEqual(events, [
  ["close", ["builtin"]],
  ["primary", "one", true, { x: 1, y: 2 }, null, false],
  ["spawn", ["builtin"]],
]);
events.length = 0;
snapshot = { ...snapshot, primaryCompanionId: "two", companions: [snapshot.companions[0]!, { ...snapshot.companions[1]!, visible: false }] };
listener!(snapshot);
assert.deepEqual(events, [
  ["close", ["cat"]],
  ["primary", "two", false, { x: 3, y: 4 }, "one", false],
  ["spawn", ["cat"]],
]);
away = true;
events.length = 0;
reconcileCompanionRuntime();
assert.equal(events[1]![5], true);
const staleListener = listener!;
stop();
events.length = 0;
staleListener(snapshot);
reconcileCompanionRuntime();
assert.deepEqual(events, []);

const oldWindow = {};
const replacement = {};
let adopted = false;
let discarded = false;
adoptCompanionReplacement(oldWindow, undefined, replacement, () => { adopted = true; }, () => { discarded = true; });
assert.equal(adopted, false);
assert.equal(discarded, true);
