import assert from "node:assert/strict";
import { installControlCenterCompanionsIpcHandlers } from "../src/control-center-companions-ipc.js";
import { defaultPetAssistantPersonality } from "../src/pet-assistant-personality.js";
import type { CompanionSnapshot } from "../src/companion-state.js";

type Event = { readonly sender: { readonly id: number } };
type Handler = (event: Event, ...args: unknown[]) => CompanionSnapshot | Promise<CompanionSnapshot>;
const handlers = new Map<string, Handler>();
const calls: unknown[][] = [];
const snapshot: CompanionSnapshot = {
  primaryCompanionId: "first",
  companions: [{
    id: "first",
    petId: "cat",
    displayName: "Cat",
    visible: true,
    roamingEnabled: false,
    position: null,
    personality: defaultPetAssistantPersonality,
  }],
  pluginPresenters: {},
};

installControlCenterCompanionsIpcHandlers({
  registerHandle: (channel, handler) => { handlers.set(channel, handler); },
  authorizeSender: (event) => { if (event.sender.id !== 1) throw new Error("Not authorized"); },
  getCompanionSnapshot: () => snapshot,
  setPrimaryCompanion: async (id) => { calls.push(["primary", id]); return snapshot; },
  updateCompanion: (id, patch) => { calls.push(["update", id, patch]); return snapshot; },
  setPluginPresenter: (pluginId, id) => { calls.push(["presenter", pluginId, id]); return snapshot; },
  afterMutation: () => { calls.push(["changed"]); },
});

const allowed = { sender: { id: 1 } };
const denied = { sender: { id: 2 } };
const get = handlers.get("openpets:get-companions")!;
const primary = handlers.get("openpets:set-primary-companion")!;
const update = handlers.get("openpets:update-companion")!;
const presenter = handlers.get("openpets:set-plugin-presenter")!;

// Unauthorized renderers cannot read or mutate companion state.
for (const handler of [get, update, presenter]) {
  assert.throws(() => handler(denied, "first", {}), /Not authorized/);
}
await assert.rejects(async () => primary(denied, "first"), /Not authorized/);
assert.deepEqual(calls, []);

// Reject malformed and unsupported fields before persistence or side effects.
for (const patch of [
  { visible: "yes" },
  { displayName: "" },
  { position: { x: 1, y: Infinity } },
  { position: { x: 1, y: 2, extra: true } },
  { personality: { tone: "" } },
  { personality: { unknown: true } },
  { petId: "other" },
  { visible: undefined },
]) {
  assert.throws(() => update(allowed, "first", patch));
}
assert.throws(() => update(allowed, "unknown", { visible: true }));
await assert.rejects(async () => primary(allowed, ""));
assert.throws(() => presenter(allowed, "plugin", undefined));
assert.deepEqual(calls, []);

assert.equal(get(allowed), snapshot);
assert.equal(await primary(allowed, "first"), snapshot);
assert.equal(update(allowed, "first", { visible: false, personality: { tone: "Calm" } }), snapshot);
assert.equal(presenter(allowed, "plugin", null), snapshot);
assert.deepEqual(calls, [
  ["primary", "first"], ["changed"],
  ["update", "first", { visible: false, personality: { tone: "Calm" } }], ["changed"],
  ["presenter", "plugin", null], ["changed"],
]);
