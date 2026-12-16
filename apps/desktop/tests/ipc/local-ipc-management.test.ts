import assert from "node:assert/strict";
import test from "node:test";

import { createLocalIpcRequestHandler, type LocalIpcRequestHandlerDeps } from "../../src/ipc/local-ipc-request-handler.js";
import { validatePetActivityIdSelection } from "../../src/ipc/local-ipc-protocol.js";
import type { LocalIpcManagementHandlers } from "../../src/ipc/local-ipc-management.js";

function createTestDeps(overrides: Partial<LocalIpcManagementHandlers> = {}): {
  readonly deps: LocalIpcRequestHandlerDeps;
  readonly calls: string[];
} {
  const calls: string[] = [];
  const management: LocalIpcManagementHandlers = {
    guide: async () => { calls.push("guide"); return { ok: true, appRunning: true }; },
    context: async () => { calls.push("context"); return { ok: true, pets: [], plugins: [] }; },
    diagnostics: async () => { calls.push("diagnostics"); return { ok: true, brokenPets: [], pluginIssues: [] }; },
    listPetsEnriched: async () => { calls.push("listPetsEnriched"); return { ok: true, pets: [], defaultPetId: "builtin" }; },
    searchPetCatalog: async (q) => { calls.push(`searchPetCatalog:${q.query ?? ""}:${q.format ?? "all"}`); return { ok: true, total: 0, pets: [] }; },
    finalizePetInstall: async (petId, opts) => {
      calls.push(`finalizePetInstall:${petId}:show=${opts.show}:primary=${opts.primary}`);
      return { companionId: "comp-1", visible: opts.show ?? false, primary: opts.primary ?? false };
    },
    removePet: async (petId) => { calls.push(`removePet:${petId}`); return { ok: true, petId, removed: true }; },
    listCompanions: async () => { calls.push("listCompanions"); return { ok: true, companions: [] }; },
    updateCompanion: async (target) => { calls.push(`updateCompanion:${target}`); return { ok: true }; },
    setPrimaryCompanion: async (target) => { calls.push(`setPrimaryCompanion:${target}`); return { ok: true }; },
    getPetWardrobe: async (target) => { calls.push(`getPetWardrobe:${target}`); return { ok: true }; },
    updatePetWardrobe: async (target) => { calls.push(`updatePetWardrobe:${target}`); return { ok: true }; },
    getPetActivities: async (target) => { calls.push(`getPetActivities:${target}`); return { ok: true }; },
    setPetActivities: async (target) => { calls.push(`setPetActivities:${target}`); return { ok: true }; },
    playPetActivity: async (target, activityId) => { calls.push(`playPetActivity:${target}:${activityId}`); return { ok: true }; },
    resetPetPosition: async () => { calls.push("resetPetPosition"); return { ok: true }; },
    searchPluginMarketplace: async (q) => { calls.push(`searchPluginMarketplace:${q.query ?? ""}`); return { ok: true, plugins: [] }; },
    inspectPlugin: async (pluginId) => { calls.push(`inspectPlugin:${pluginId}`); return { ok: true }; },
    installPlugin: async (pluginId) => { calls.push(`installPlugin:${pluginId}`); return { ok: true }; },
    updatePlugin: async (pluginId) => { calls.push(`updatePlugin:${pluginId}`); return { ok: true }; },
    uninstallPlugin: async (pluginId) => { calls.push(`uninstallPlugin:${pluginId}`); return { ok: true }; },
    setPluginEnabled: async (pluginId, enabled) => { calls.push(`setPluginEnabled:${pluginId}:${enabled}`); return { ok: true }; },
    setPluginConfig: async (pluginId, _cfg, mode) => { calls.push(`setPluginConfig:${pluginId}:${mode}`); return { ok: true }; },
    setPluginPresenter: async (pluginId, target) => { calls.push(`setPluginPresenter:${pluginId}:${target}`); return { ok: true }; },
    runPluginCommand: async (pluginId, commandId) => { calls.push(`runPluginCommand:${pluginId}:${commandId}`); return { ok: true }; },
    resetPluginData: async (pluginId) => { calls.push(`resetPluginData:${pluginId}`); return { ok: true }; },
    getSettings: async () => { calls.push("getSettings"); return { ok: true, settings: {} }; },
    setSettings: async () => { calls.push("setSettings"); return { ok: true, settings: {} }; },
    listProviders: async () => { calls.push("listProviders"); return { ok: true, profiles: [] }; },
    saveProvider: async () => { calls.push("saveProvider"); return { ok: true }; },
    selectProvider: async (role, id) => { calls.push(`selectProvider:${role}:${id}`); return { ok: true }; },
    testProvider: async (id) => { calls.push(`testProvider:${id}`); return { ok: true }; },
    deleteProvider: async (id) => { calls.push(`deleteProvider:${id}`); return { ok: true }; },
    ...overrides,
  };

  const state = {
    preferences: { defaultPetId: "builtin", openDefaultPetOnLaunch: true, speechBubblesEnabled: true },
    pets: {
      installed: [
        { id: "builtin", displayName: "Built-in", builtIn: true },
        { id: "hoodie-cat", displayName: "Hoodie Cat", builtIn: false },
      ],
    },
  };

  const deps: LocalIpcRequestHandlerDeps = {
    getAppVersion: () => "5.0.0",
    getAppStateSnapshot: () => state,
    builtInPet: { id: "builtin", displayName: "Built-in", builtIn: true },
    getDefaultPetPaused: () => false,
    isDefaultPetVisible: () => true,
    installPet: async () => state,
    installPetFromFolderWithResult: async () => ({ state, petId: "hoodie-cat" }),
    installPetFromZipFileWithResult: async () => ({ state, petId: "hoodie-cat" }),
    stat: async () => ({ size: 100, isDirectory: () => false, isFile: () => true }),
    acquireLease: () => { throw new Error("unused"); },
    getLease: () => null,
    heartbeatLease: () => { throw new Error("unused"); },
    releaseLease: () => ({ released: false }),
    onLeaseAcquired: () => {},
    applyAgentPetReaction: () => ({ shown: true }),
    applyAgentPetSay: () => ({ shown: true }),
    applyAgentPetShowMedia: () => ({ shown: true }),
    applyExternalPetReaction: () => ({ shown: true }),
    applyExternalPetSay: () => ({ shown: true }),
    applyExternalPetShowMedia: () => ({ shown: true }),
    broadcastLanPetActivity: () => {},
    recordOpenPetsActivity: () => {},
    management,
    debug: () => {},
    logError: () => {},
  };

  return { deps, calls };
}

function send(handler: ReturnType<typeof createLocalIpcRequestHandler>, method: string, params: unknown = {}) {
  return handler(JSON.stringify({ id: "req-1", version: 1, token: "tok", method, params }), "tok");
}

test("management IPC routes bootstrap, catalog, plugin config merge/replace, settings, and providers", async () => {
  const { deps, calls } = createTestDeps();
  const handler = createLocalIpcRequestHandler(deps);

  const guide = await send(handler, "app.guide");
  assert.equal(guide.ok, true);

  const catalog = await send(handler, "pets.catalog", { query: "cat", format: "motion", sort: "downloads", limit: 10 });
  assert.equal(catalog.ok, true);

  const installed = await send(handler, "pets.install", { petId: "hoodie-cat", show: true, primary: true });
  assert.equal(installed.ok, true);
  assert.deepEqual(installed.result, {
    ok: true,
    petId: "hoodie-cat",
    displayName: "Hoodie Cat",
    installed: true,
    companionId: "comp-1",
    visible: true,
    primary: true,
  });

  const cfgDefault = await send(handler, "plugins.config.set", { pluginId: "openpets.reminders", config: { enabled: true } });
  assert.equal(cfgDefault.ok, true);

  const cfgReplace = await send(handler, "plugins.config.set", { pluginId: "openpets.reminders", config: { enabled: false }, mode: "replace" });
  assert.equal(cfgReplace.ok, true);

  const presenter = await send(handler, "plugins.presenter.set", { pluginId: "openpets.reminders", target: null });
  assert.equal(presenter.ok, true);

  const providerSelect = await send(handler, "providers.select", { role: "text", profileId: "ollama" });
  assert.equal(providerSelect.ok, true);

  assert.deepEqual(calls, [
    "guide",
    "searchPetCatalog:cat:motion",
    "finalizePetInstall:hoodie-cat:show=true:primary=true",
    "setPluginConfig:openpets.reminders:merge",
    "setPluginConfig:openpets.reminders:replace",
    "setPluginPresenter:openpets.reminders:null",
    "selectProvider:text:ollama",
  ]);
});

test("management IPC validates malformed params cleanly", async () => {
  const { deps } = createTestDeps();
  const handler = createLocalIpcRequestHandler(deps);

  const badPlugin = await send(handler, "plugins.install", { pluginId: "../bad" });
  assert.equal(badPlugin.ok, false);
  assert.equal(badPlugin.error?.code, "invalid_params");

  const badConfig = await send(handler, "plugins.config.set", { pluginId: "openpets.reminders", config: ["not-object"] });
  assert.equal(badConfig.ok, false);
  assert.equal(badConfig.error?.code, "invalid_params");

  const badEnable = await send(handler, "plugins.set-enabled", { pluginId: "openpets.reminders", enabled: "yes" });
  assert.equal(badEnable.ok, false);
  assert.equal(badEnable.error?.code, "invalid_params");
});

test("validatePetActivityIdSelection flags unknown activity ids before mutating preferences", () => {
  assert.deepEqual(validatePetActivityIdSelection(["stretch", "nap"], ["stretch", "nap", "play"]), []);
  assert.deepEqual(validatePetActivityIdSelection([], ["stretch", "nap"]), []);
  assert.deepEqual(validatePetActivityIdSelection(["strecth", "stretch", "strecth"], ["stretch", "nap"]), ["strecth"]);
});
