import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installControlCenterCompanionsIpcHandlers } from "../../src/control-center/control-center-companions-ipc.js";
import { createTypedControlCenterRegistrar } from "../../src/control-center/control-center-ipc-registrar.js";
import type { ControlCenterIpcSenderEvent } from "../../src/ipc/control-center-ipc-contract.js";
import { defaultPetAssistantPersonality } from "../../src/assistant/pet-assistant-personality.js";
import type { CompanionSnapshot } from "../../src/state/companion-state.js";

type Event = ControlCenterIpcSenderEvent;
type Handler = (event: Event, ...args: unknown[]) => unknown | Promise<unknown>;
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
  registerHandle: createTypedControlCenterRegistrar({
    handle: (channel, handler) => { handlers.set(channel, handler); },
    authorizeSender: (event) => { if (event.sender.id !== 1) throw new Error("Not authorized"); },
  }),
  getCompanionSnapshot: () => snapshot,
  setPrimaryCompanion: async (id) => { calls.push(["primary", id]); return snapshot; },
  updateCompanion: (id, patch) => { calls.push(["update", id, patch]); return snapshot; },
  setPluginPresenter: (pluginId, id) => { calls.push(["presenter", pluginId, id]); return snapshot; },
  isPluginInstalled: async (id) => id === "plugin",
  afterMutation: () => { calls.push(["changed"]); },
  afterPresenterMutation: () => { calls.push(["presenter-changed"]); },
});

const allowed = { sender: { id: 1 } };
const denied = { sender: { id: 2 } };
const get = handlers.get("openpets:get-companions")!;
const primary = handlers.get("openpets:set-primary-companion")!;
const update = handlers.get("openpets:update-companion")!;
const presenter = handlers.get("openpets:set-plugin-presenter")!;

// Unauthorized renderers cannot read or mutate companion state.
for (const handler of [get, update]) {
  assert.throws(() => handler(denied, "first", {}), /Not authorized/);
}
await assert.rejects(async () => primary(denied, "first"), /Not authorized/);
await assert.rejects(async () => presenter(denied, "plugin", null), /Not authorized/);
assert.deepEqual(calls, []);

// Reject malformed and unsupported fields before persistence or side effects.
for (const patch of [
  { visible: "yes" },
  { displayName: "" },
  { position: { x: 1, y: Infinity } },
  { position: { x: 1, y: 2, extra: true } },
  { personality: { tone: "" } },
  { personality: { unknown: true } },
  { previewScene: "../scene" },
  { petId: "other" },
  { visible: undefined },
]) {
  assert.throws(() => update(allowed, "first", patch));
}
assert.throws(() => update(allowed, "unknown", { visible: true }));
await assert.rejects(async () => primary(allowed, ""));
await assert.rejects(async () => presenter(allowed, "plugin", undefined));
assert.deepEqual(calls, []);

assert.equal(get(allowed), snapshot);
assert.equal(await primary(allowed, "first"), snapshot);
assert.equal(update(allowed, "first", { visible: false, previewScene: "moon", personality: { tone: "Calm" } }), snapshot);
assert.equal(await presenter(allowed, "plugin", null), snapshot);
assert.deepEqual(calls, [
  ["primary", "first"], ["changed"],
  ["update", "first", { visible: false, previewScene: "moon", personality: { tone: "Calm" } }], ["changed"],
  ["presenter", "plugin", null], ["presenter-changed"],
]);

// Exercise the actual state owner through the IPC boundary, including durable
// assignment and clearing, so rejected identities cannot alter persisted state.
const globals = globalThis as typeof globalThis & { __companionIpcTestData?: string };
const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = { getVersion: () => "4.1.0", getPath: () => globalThis.__companionIpcTestData, isReady: () => true };
  export const net = {};
  export const powerMonitor = { on: () => {}, getSystemIdleTime: () => 0 };
  export const screen = { on: () => {}, getAllDisplays: () => [] };
  export const shell = { openPath: async () => "" };
  export default { app, net, powerMonitor, screen, shell };
`)}`;
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

const state = {
  ...(await import("../../src/state/state-store.js")),
  ...(await import("../../src/state/companions-state.js")),
};
const { updatePreferences } = await import("../../src/state/preferences-state.js");
const directory = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "openpets-companion-ipc-"));
globals.__companionIpcTestData = directory;
try {
  state.initializeAppState();
  const statePath = join(state.getV5DomainRootPath(), "openpets-state.json");
  const identity = state.getCompanionSnapshot().primaryCompanionId;
  state.updateCompanion(identity, { visible: false });
  const realHandlers = new Map<string, Handler>();
  let refreshes = 0;
  installControlCenterCompanionsIpcHandlers({
    registerHandle: createTypedControlCenterRegistrar({
      handle: (channel, handler) => { realHandlers.set(channel, handler); },
      authorizeSender: (event) => { if (event.sender.id !== 1) throw new Error("Not authorized"); },
    }),
    getCompanionSnapshot: state.getCompanionSnapshot,
    setPrimaryCompanion: async (id) => state.setPrimaryCompanion(id),
    updateCompanion: state.updateCompanion,
    setPluginPresenter: state.setPluginPresenter,
    isPluginInstalled: async (id) => id === "example.plugin",
    afterMutation: () => { refreshes += 1; },
    afterPresenterMutation: () => { refreshes += 1; },
  });
  const assign = realHandlers.get("openpets:set-plugin-presenter")!;
  const assigned = await assign(allowed, "example.plugin", identity) as CompanionSnapshot;
  assert.equal(assigned.pluginPresenters["example.plugin"], identity);
  assert.equal(assigned.companions.find((companion) => companion.id === identity)?.visible, false);
  assert.equal(JSON.parse(readFileSync(statePath, "utf8")).companions.pluginPresenters["example.plugin"], identity);
  const persisted = readFileSync(statePath, "utf8");
  await assert.rejects(async () => assign(denied, "example.plugin", null));
  await assert.rejects(async () => assign(allowed, "bad plugin", identity));
  await assert.rejects(async () => assign(allowed, "uninstalled.plugin", identity));
  await assert.rejects(async () => assign(allowed, "example.plugin", "unknown"));
  assert.equal(readFileSync(statePath, "utf8"), persisted);
  assert.equal(refreshes, 1);
  const cleared = await assign(allowed, "example.plugin", null) as CompanionSnapshot;
  assert.equal(cleared.pluginPresenters["example.plugin"], undefined);
  assert.equal(JSON.parse(readFileSync(statePath, "utf8")).companions.pluginPresenters["example.plugin"], undefined);
  assert.equal(refreshes, 2);

  const edit = realHandlers.get("openpets:update-companion")!;
  updatePreferences({ bubbleStyle: "jelly", bubbleAccent: "green" });
  const onlyFont = edit(allowed, identity, { bubbleLook: { font: "plain" } }) as CompanionSnapshot;
  assert.deepEqual(
    onlyFont.companions.find((companion) => companion.id === identity)?.bubbleLook,
    { style: "jelly", accent: "green", font: "plain" },
    "changing one part keeps the rest of the look the pet was showing",
  );
  const styled = edit(allowed, identity, { bubbleLook: { style: "paper", accent: "green", font: "plain" } }) as CompanionSnapshot;
  const look = styled.companions.find((companion) => companion.id === identity)?.bubbleLook;
  assert.deepEqual(look, { style: "paper", accent: "green", font: "plain" });
  const beforeRejected = readFileSync(statePath, "utf8");
  for (const bubbleLook of ["paper", [], { style: "neon" }, { accent: "#fff" }, { css: "body{}" }]) {
    assert.throws(() => edit(allowed, identity, { bubbleLook }));
  }
  assert.equal(readFileSync(statePath, "utf8"), beforeRejected);
} finally {
  state.releaseStartupInstallLock();
  rmSync(directory, { recursive: true, force: true });
}
