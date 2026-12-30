import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";

import { safeCommandError, safeDetailedError, safeError, safeSoundError } from "../../src/plugins/plugin-service-helpers.js";

import { OPENPETS_PLUGIN_MANIFEST_FILENAME, type OpenPetsDeclarativePluginManifest, type OpenPetsJavascriptPluginManifest } from "../../src/plugins/plugin-manifest.js";
import { PluginService, executeDefaultPetPluginCommand, formatPluginAccessSummary, getDefaultPetPluginCommands, getDefaultPetPluginMenuItems, setPluginServiceForTests, stopPluginService } from "../../src/plugins/plugin-service.js";
import { PluginStateStore, type PluginStateRecord } from "../../src/plugins/plugin-state.js";
import { makePluginTestZip } from "./plugin-test-zip.js";

let lastRoot = "";

class FakeRuntime {
  active = true;
  reloads: string[] = [];
  logs: Array<{ level: string; message: string; fields?: Record<string, unknown> }> = [];
  commandState: Record<string, Array<{ id: string; title: string; description?: string; form?: { submitLabel?: string; fields: Array<{ id: string; type: string; label: string }> } }>> = {};
  executed: Array<{ pluginId: string; commandId: string }> = [];
  commandError: Error | null = null;
  stopped = false;
  async start(): Promise<void> {}
  stop(): void { this.stopped = true; }
  async reloadPlugin(id: string): Promise<void> { this.reloads.push(id); }
  isPluginActive(): boolean { return this.active; }
  async suspendPlugin(): Promise<void> {}
  getPluginState(id: string): { commands: Array<{ id: string; title: string; description?: string; form?: { submitLabel?: string; fields: Array<{ id: string; type: string; label: string }> } }> } { return { commands: this.commandState[id] ?? [] }; }
  async executeCommand(pluginId: string, commandId: string): Promise<void> { this.executed.push({ pluginId, commandId }); if (this.commandError) throw this.commandError; }
  log(level: string, message: string, fields?: Record<string, unknown>): void { this.logs.push({ level, message, fields }); }
}

class ThrowingStateStore extends PluginStateStore {
  failNextUpsert = false;
  override upsertRecord(record: PluginStateRecord): PluginStateRecord {
    if (this.failNextUpsert) {
      this.failNextUpsert = false;
      throw new Error("state write failed");
    }
    return super.upsertRecord(record);
  }
}

await scenario("initializes store and roots", async ({ userData }) => {
  const service = new PluginService({ userDataPath: userData, petApi: { speak() {}, moveBy() {}, wander() {}, moveToHome() {} } });
  await service.start();
  assert.equal(existsSync(join(userData, "plugins")), true);
  assert.equal(existsSync(join(userData, "plugins-dev")), true);
  assert.deepEqual(await service.getSnapshot(), { plugins: [] });
  service.stop();
});

await scenario("snapshot omits paths and includes manifest config", async ({ service, store }) => {
  addPlugin(store, { config: { interval: 7 } }, manifest({ configSchema: { interval: { type: "number", default: 5 } }, everyMinutes: { config: "interval" } }));
  const snapshot = await service.getSnapshot();
  assert.equal(snapshot.plugins[0].name, "Plug");
  assert.deepEqual(snapshot.plugins[0].effectiveConfig, { interval: 7 });
  assert.equal("manifestPath" in snapshot.plugins[0], false);
  assert.equal("installPath" in snapshot.plugins[0], false);
});

await scenario("snapshot exposes declared v3 svg icon data url", async ({ root, service, store }) => {
  const installPath = join(root, "openpets.reminders");
  mkdirSync(join(installPath, "assets"), { recursive: true });
  writeFileSync(join(installPath, "index.js"), "export default {};", "utf8");
  writeFileSync(join(installPath, "assets", "reminders.svg"), "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><circle cx=\"12\" cy=\"12\" r=\"10\"/></svg>", "utf8");
  addPlugin(store, { id: "openpets.reminders", version: "1.0.0", installPath }, { manifestVersion: 3, id: "openpets.reminders", name: "Reminders", version: "1.0.0", runtime: "javascript", sdkVersion: "3.0.0", entry: "index.js", icon: "bell", permissions: [], assets: { icons: { reminders: "assets/reminders.svg" } } });
  const snapshot = await service.getSnapshot();
  assert.match(snapshot.plugins[0].iconDataUrl ?? "", /^data:image\/svg\+xml;base64,/);
  assert.equal(Buffer.from((snapshot.plugins[0].iconDataUrl ?? "").split(",")[1] ?? "", "base64").toString("utf8").includes("<svg"), true);
});

await scenario("invalid manifest appears safe broken", async ({ service, store }) => {
  addPlugin(store, {}, { bad: true });
  const snapshot = await service.getSnapshot();
  assert.match(snapshot.plugins[0].brokenReason ?? "", /Plugin manifest validation failed: .*unknown_field/);
});

await scenario("missing manifest reports error and preserves non-home slash strings", async ({ service, store, root }) => {
  const missingPath = join(root, "missing", OPENPETS_PLUGIN_MANIFEST_FILENAME);
  store.upsertRecord({ id: "missing", version: "1.0.0", manifestPath: missingPath, installPath: join(root, "missing"), source: "local", enabled: true, approvedPermissions: ["timer"], config: {} });
  const snapshot = await service.getSnapshot();
  const reason = snapshot.plugins[0].brokenReason ?? "";
  assert.match(reason, /ENOENT/);
});

await scenario("error helpers collapse home dir and preserve slash prose without wiping", async ({ store, root, runtime }) => {
  const home = homedir();
  const service = new PluginService({ stateStore: store, runtime: runtime as never, allowedPluginRoots: [root], currentAppVersion: "5.0.0" });
  const homeReason = home && home !== "/" && home !== "\\"
    ? `Failed to read ${home}/plugins/demo at 30/min`
    : "Rate limit 30/min exceeded";
  addPlugin(store, { brokenReason: homeReason }, { manifestVersion: 3, id: "plug", name: "Plug", version: "1.0.0", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", entry: "index.js", permissions: [] });
  const snapshot = await service.getSnapshot();
  const reason = snapshot.plugins[0].brokenReason ?? "";
  if (home && home !== "/" && home !== "\\") {
    assert.equal(reason.includes(home), false);
    assert.equal(reason.includes("~/plugins/demo"), true);
  }
  assert.equal(reason.includes("30/min"), true);

  for (const text of ["Rate limit 30/min", "Choose yes/no", "1/3 failed", "Invalid id/version", "Invalid icons/bell", "Fetch failed https://api.example.com/v1"]) {
    assert.equal(safeError(new Error(text)), text);
    assert.equal(safeDetailedError(new Error(text)), text);
    assert.equal(safeCommandError(new Error(text), "plug"), text);
    assert.equal(safeSoundError(new Error(text)), text);
  }
  assert.equal(safeCommandError(new Error("Missing icons/bell"), "plug"), "Missing icons/bell");
});

await scenario("config save rejects unknown and non plain", async ({ service, store }) => {
  addPlugin(store, {}, manifest({ configSchema: { interval: { type: "number", default: 5 } }, everyMinutes: { config: "interval" } }));
  assert.equal((await service.saveConfig("plug", { unknown: true })).ok, false);
  assert.equal((await service.saveConfig("plug", new Date())).ok, false);
});

await scenario("config save replaces and reloads", async ({ service, store, runtime }) => {
  addPlugin(store, { config: { text: "old", keep: true } }, manifest({ configSchema: { text: { type: "text" } } }));
  const result = await service.saveConfig("plug", { text: "new" });
  assert.equal(result.ok, true);
  assert.deepEqual(store.getRecord("plug")?.config, { text: "new" });
  assert.deepEqual(runtime.reloads, ["plug"]);
});


await scenario("config save reload preserves plugin user sounds", async ({ root, userData, store, runtime }) => {
  const service = new PluginService({ userDataPath: userData, stateStore: store, runtime: runtime as never, allowedPluginRoots: [root] });
  addPlugin(store, { manifestVersion: 3, runtime: "javascript", sdkVersion: "3.0.0", config: { customSound: { kind: "user-sound", id: "a".repeat(32), name: "Bell" } } }, { manifestVersion: 3, id: "plug", name: "Plug", version: "1.0.0", runtime: "javascript", sdkVersion: "3.0.0", entry: "index.js", permissions: [], configSchema: { customSound: { type: "sound" } } });
  const soundDir = join(userData, "plugin-user-sounds", "plug");
  const soundPath = join(soundDir, `${"a".repeat(32)}.ogg`);
  mkdirSync(soundDir, { recursive: true });
  writeFileSync(soundPath, "sound");
  const result = await service.saveConfig("plug", { customSound: { kind: "user-sound", id: "a".repeat(32), name: "Bell" } });
  assert.equal(result.ok, true);
  assert.deepEqual(runtime.reloads, ["plug"]);
  assert.equal(existsSync(soundPath), true);
});

await scenario("pickConfigSound logs stages and useful unsupported format error", async ({ root, store, runtime }) => {
  const selectedPath = join(root, "tone.flac");
  writeFileSync(selectedPath, "sound");
  const service = new PluginService({
    stateStore: store,
    runtime: runtime as never,
    allowedPluginRoots: [root],
    showSoundOpenDialog: async () => ({ canceled: false, filePaths: [selectedPath] }),
    capabilities: { audio: { importUserSoundFromPath: async () => { throw new Error("Plugin sound format is not supported."); } } } as never,
  });
  addPlugin(store, { manifestVersion: 3, runtime: "javascript", sdkVersion: "3.0.0" }, { manifestVersion: 3, id: "plug", name: "Plug", version: "1.0.0", runtime: "javascript", sdkVersion: "3.0.0", entry: "index.js", permissions: [], configSchema: { customSound: { type: "sound" } } });
  const result = await service.pickConfigSound("plug");
  assert.equal(result.ok, false);
  assert.equal(result.error, "Plugin sound format is not supported.");
  assert.equal(runtime.logs.some((entry) => entry.message === "Plugin config sound pick requested." && entry.fields?.pluginId === "plug"), true);
  assert.equal(runtime.logs.some((entry) => entry.message === "Plugin config sound picker opened."), true);
  const selectedLog = runtime.logs.find((entry) => entry.message === "Plugin config sound file selected.");
  assert.equal(selectedLog?.fields?.basename, basename(selectedPath));
  assert.equal(selectedLog?.fields?.ext, ".flac");
  assert.equal(selectedLog?.fields?.sizeBytes, 5);
  assert.equal(Object.values(selectedLog?.fields ?? {}).some((value) => typeof value === "string" && value.includes(root)), false);
  assert.equal(runtime.logs.some((entry) => entry.message === "Plugin config sound import failed." && entry.fields?.reason === "Plugin sound format is not supported."), true);
});

await scenario("pickConfigSound returns opaque sound and logs success", async ({ root, store, runtime }) => {
  const selectedPath = join(root, "ding.ogg");
  writeFileSync(selectedPath, "sound");
  const service = new PluginService({
    stateStore: store,
    runtime: runtime as never,
    allowedPluginRoots: [root],
    showSoundOpenDialog: async () => ({ canceled: false, filePaths: [selectedPath] }),
    capabilities: { audio: { importUserSoundFromPath: async (pluginId: string, path: string) => ({ kind: "user-sound", id: "abc123", name: basename(path) }) } } as never,
  });
  addPlugin(store, { manifestVersion: 3, runtime: "javascript", sdkVersion: "3.0.0" }, { manifestVersion: 3, id: "plug", name: "Plug", version: "1.0.0", runtime: "javascript", sdkVersion: "3.0.0", entry: "index.js", permissions: [], configSchema: { customSound: { type: "sound" } } });
  const result = await service.pickConfigSound("plug");
  assert.equal(result.ok, true);
  assert.equal("sound" in result, true);
  if (!("sound" in result)) throw new Error("Expected picked sound result.");
  assert.deepEqual(result.sound, { kind: "user-sound", id: "abc123", name: "ding.ogg" });
  assert.equal(runtime.logs.some((entry) => entry.message === "Plugin config sound import succeeded." && entry.fields?.pluginId === "plug" && entry.fields?.soundId === "abc123" && entry.fields?.name === "ding.ogg"), true);
});

await scenario("enable disable persists and reloads", async ({ service, store, runtime }) => {
  addPlugin(store, { enabled: false });
  const result = await service.setEnabled("plug", true);
  assert.equal(result.ok, true);
  assert.equal(store.getRecord("plug")?.enabled, true);
  assert.deepEqual(runtime.reloads, ["plug"]);
});

await scenario("a plugin that failed to start can be turned off and tried again", async ({ service, store, runtime }) => {
  addPlugin(store, { enabled: true, brokenReason: "failed to start" });

  const off = await service.setEnabled("plug", false);
  assert.equal(off.ok, true);
  assert.equal(store.getRecord("plug")?.enabled, false);
  assert.equal(store.getRecord("plug")?.brokenReason, undefined);

  store.setBrokenReason("plug", "failed to start");
  const on = await service.setEnabled("plug", true);
  assert.equal(on.ok, true);
  assert.equal(store.getRecord("plug")?.enabled, true);
  assert.deepEqual(runtime.reloads, ["plug", "plug"]);
});

await scenario("reload unknown is safe error", async ({ service }) => {
  const result = await service.reload("missing");
  assert.equal(result.ok, false);
  assert.match(result.error, /not installed/);
});

await scenario("uninstall clears plugin user sounds", async ({ userData, root, store }) => {
  mkdirSync(join(userData, "plugins"), { recursive: true });
  mkdirSync(join(userData, "plugins-dev"), { recursive: true });
  const runtime = new FakeRuntime();
  const service = new PluginService({ userDataPath: userData, stateStore: store, runtime: runtime as never, allowedPluginRoots: [root] });
  addPlugin(store, { source: "catalog", installPath: join(userData, "plugins", "plug") });
  const soundDir = join(userData, "plugin-user-sounds", "plug");
  mkdirSync(soundDir, { recursive: true });
  writeFileSync(join(soundDir, "a".repeat(32) + ".ogg"), "sound");
  const result = await service.uninstall("plug");
  assert.equal(result.ok, true);
  assert.equal(existsSync(soundDir), false);
});

await scenario("stop cancels runtime", async ({ service, runtime }) => {
  service.stop();
  assert.equal(runtime.stopped, true);
});

await localScenario("loadLocal snapshots manifest enabled", async ({ service, store, runtime, source }) => {
  writeManifest(source, manifest({ id: "local-plug", permissions: ["timer", "pet:speak"] }));
  const result = await service.loadLocal();
  assert.equal(result.ok, true);
  const record = store.getRecord("local-plug");
  assert.equal(record?.enabled, true);
  assert.equal(record?.source, "local");
  assert.deepEqual(record?.approvedPermissions, ["pet:speak", "schedule"]);
  assert.deepEqual(runtime.reloads, ["local-plug"]);
  assert.equal(existsSync(join(record?.installPath ?? "", OPENPETS_PLUGIN_MANIFEST_FILENAME)), true);
  assert.equal("installPath" in result.snapshot.plugins[0], false);
});

await localScenario("loadLocal picker cancel does not install", async ({ service, store }) => {
  service["__cancelPicker"] = true;
  const result = await service.loadLocal();
  assert.equal(result.ok, true);
  assert.deepEqual(store.listRecords(), []);
});

await localScenario("loadLocal permission cancel does not install", async ({ service, store, source }) => {
  writeManifest(source, manifest({ id: "cancel-plug" }));
  service["__denyPermissions"] = true;
  const result = await service.loadLocal();
  assert.equal(result.ok, true);
  assert.deepEqual(store.listRecords(), []);
  assert.equal(existsSync(join(service["__userData"] as string, "plugins-dev", "cancel-plug", OPENPETS_PLUGIN_MANIFEST_FILENAME)), false);
});

await localScenario("loadLocal permission cancel preserves previous snapshot", async ({ service, store, source, userData }) => {
  writeManifest(source, manifest({ id: "keep-plug", version: "2.0.0", permissions: ["timer", "pet:speak", "pet:reaction"], triggers: [{ on: "timer", everyMinutes: 5, actions: [{ type: "pet.react", reaction: "celebrating" }] }] }));
  const install = join(userData, "plugins-dev", "keep-plug");
  const oldManifestPath = writeManifest(install, manifest({ id: "keep-plug", version: "1.0.0", permissions: ["timer", "pet:speak"] }));
  store.upsertRecord({ id: "keep-plug", version: "1.0.0", installPath: install, manifestPath: oldManifestPath, source: "local", enabled: true, approvedPermissions: ["timer", "pet:speak"], config: {} });
  service["__denyPermissions"] = true;
  const result = await service.loadLocal();
  assert.equal(result.ok, true);
  assert.equal(store.getRecord("keep-plug")?.version, "1.0.0");
  assert.equal(JSON.parse(readFileSync(oldManifestPath, "utf8")).version, "1.0.0");
});

await localScenario("loadLocal rejects invalid manifest safely", async ({ service, source, root }) => {
  writeManifest(source, { bad: true });
  const result = await service.loadLocal();
  assert.equal(result.ok, false);
  assert.equal(result.error.includes(root), false);
  assert.match(result.error, /Plugin manifest validation failed: .*unknown_field/);
});

await localScenario("loadLocal accepts symlinked source folder and canonicalizes sourcePath", async ({ service, store, source, root }) => {
  writeManifest(source, manifest({ id: "symlink-folder" }));
  const link = join(root, "source-link");
  symlinkSync(source, link, "dir");
  service["__source"] = link;
  const result = await service.loadLocal();
  assert.equal(result.ok, true);
  assert.equal(store.getRecord("symlink-folder")?.sourcePath, realpathSync(source));
});

await localScenario("loadLocal rejects manifest symlink", async ({ service, source, root }) => {
  const real = join(root, "real-manifest.json");
  writeFileSync(real, JSON.stringify(manifest({ id: "symlink-manifest" })), "utf8");
  symlinkSync(real, join(source, OPENPETS_PLUGIN_MANIFEST_FILENAME));
  const result = await service.loadLocal();
  assert.equal(result.ok, false);
});

await localScenario("loadLocal reload preserves enabled for subset permissions", async ({ service, store, runtime, source, userData }) => {
  writeManifest(source, manifest({ id: "reload-plug", version: "2.0.0", permissions: ["timer", "pet:speak"] }));
  const existingInstall = join(userData, "plugins-dev", "reload-plug");
  const existingManifest = writeManifest(existingInstall, manifest({ id: "reload-plug", permissions: ["timer", "pet:speak"] }));
  store.upsertRecord({ id: "reload-plug", version: "1.0.0", installPath: existingInstall, manifestPath: existingManifest, source: "local", enabled: true, approvedPermissions: ["timer", "pet:speak"], config: {} });
  const result = await service.loadLocal();
  assert.equal(result.ok, true);
  assert.equal(store.getRecord("reload-plug")?.enabled, true);
  assert.equal(store.getRecord("reload-plug")?.version, "2.0.0");
  assert.deepEqual(runtime.reloads, ["reload-plug"]);
});

await localScenario("loadLocal creates a restorable local override over a catalog plugin", async ({ service, store, source, userData }) => {
  writeManifest(source, manifest({ id: "catalog-plug", version: "2.0.0" }));
  const install = join(userData, "plugins", "catalog-plug");
  const manifestPath = writeManifest(install, manifest({ id: "catalog-plug", version: "1.0.0" }));
  store.upsertRecord({ id: "catalog-plug", version: "1.0.0", installPath: install, manifestPath, source: "catalog", enabled: false, approvedPermissions: ["timer", "pet:speak"], config: { saved: true } });
  const result = await service.loadLocal();
  assert.equal(result.ok, true);
  assert.equal(store.getRecord("catalog-plug")?.source, "local");
  assert.equal(store.getRecord("catalog-plug")?.localOverrideOf?.version, "1.0.0");
  assert.equal(existsSync(join(userData, "plugins-dev", "catalog-plug", OPENPETS_PLUGIN_MANIFEST_FILENAME)), true);
  const restored = await service.stopLocalOverride("catalog-plug");
  assert.equal(restored.ok, true);
  assert.equal(store.getRecord("catalog-plug")?.source, "catalog");
  assert.equal(store.getRecord("catalog-plug")?.version, "1.0.0");
  assert.deepEqual(store.getRecord("catalog-plug")?.config, { saved: true });
});

await localScenario("loadLocal rejects destination symlink before write", async ({ service, source, userData, root }) => {
  writeManifest(source, manifest({ id: "dest-link" }));
  const outside = join(root, "outside-target");
  mkdirSync(outside, { recursive: true });
  symlinkSync(outside, join(userData, "plugins-dev", "dest-link"), "dir");
  const result = await service.loadLocal();
  assert.equal(result.ok, false);
  assert.equal(existsSync(join(outside, OPENPETS_PLUGIN_MANIFEST_FILENAME)), false);
});

await localScenario("loadLocal permission change preserves enabled after approval", async ({ service, store, source, userData }) => {
  writeManifest(source, manifest({ id: "perm-plug", permissions: ["timer", "pet:speak", "pet:reaction"], triggers: [{ on: "timer", everyMinutes: 5, actions: [{ type: "pet.react", reaction: "celebrating" }] }] }));
  const install = join(userData, "plugins-dev", "perm-plug");
  const manifestPath = writeManifest(install, manifest({ id: "perm-plug", permissions: ["timer", "pet:speak"] }));
  store.upsertRecord({ id: "perm-plug", version: "1.0.0", installPath: install, manifestPath, source: "local", enabled: true, approvedPermissions: ["timer", "pet:speak"], config: {} });
  const result = await service.loadLocal();
  assert.equal(result.ok, true);
  assert.equal(store.getRecord("perm-plug")?.enabled, true);
  assert.deepEqual(store.getRecord("perm-plug")?.approvedPermissions, ["pet:speak", "pet:reaction", "schedule"]);
  assert.deepEqual(service["__runtimeReloads"], ["perm-plug"]);
});

await localScenario("loadLocal uses real source path", async ({ service, source }) => {
  writeManifest(source, manifest({ id: "realpath-plug" }));
  const result = await service.loadLocal();
  assert.equal(result.ok, true);
  assert.equal(result.snapshot.plugins[0].id, "realpath-plug");
});

await localScenario("loadLocal copies only manifest", async ({ service, source, store, userData }) => {
  writeManifest(source, manifest({ id: "only-manifest" }));
  writeFileSync(join(source, "extra.txt"), "extra", "utf8");
  const result = await service.loadLocal();
  assert.equal(result.ok, true);
  const install = store.getRecord("only-manifest")?.installPath ?? join(userData, "plugins-dev", "only-manifest");
  assert.equal(existsSync(join(install, OPENPETS_PLUGIN_MANIFEST_FILENAME)), true);
  assert.equal(existsSync(join(install, "extra.txt")), false);
});

await localScenario("loadLocal snapshots javascript entry", async ({ service, source, store, userData }) => {
  writeManifest(source, { manifestVersion: 3, id: "js-local", name: "JS Local", version: "1.0.0", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", entry: "index.mjs", permissions: ["pet:speak"] });
  writeFileSync(join(source, "index.mjs"), "export default {};\n", "utf8");
  const result = await service.loadLocal();
  assert.equal(result.ok, true);
  const install = store.getRecord("js-local")?.installPath ?? join(userData, "plugins-dev", "js-local");
  assert.equal(existsSync(join(install, OPENPETS_PLUGIN_MANIFEST_FILENAME)), true);
  assert.equal(readFileSync(join(install, "index.mjs"), "utf8"), "export default {};\n");
});

await localScenario("loadLocal snapshots v3 locale catalogs for translated UI", async ({ service, source, store, userData, runtime }) => {
  writeManifest(source, {
    manifestVersion: 3,
    id: "i18n-local",
    name: "$t:plugin.name",
    description: "$t:plugin.description",
    version: "1.0.0",
    runtime: "javascript",
    sdkVersion: "4.0.0",
    minOpenPetsVersion: "5.0.0",
    entry: "index.js",
    permissions: ["pet:speak"],
    configSchema: {
      enabled: { type: "boolean", default: true, label: "$t:config.enabled.label", description: "$t:config.enabled.description" },
    },
  });
  writeFileSync(join(source, "index.js"), "OpenPetsPlugin.register({ start() {} });\n", "utf8");
  mkdirSync(join(source, "locales"), { recursive: true });
  writeFileSync(join(source, "locales", "en.json"), JSON.stringify({
    "plugin.name": "Translated Plugin",
    "plugin.description": "Translated description.",
    "config.enabled.label": "Translated toggle",
    "config.enabled.description": "Translated toggle description.",
    "command.run.title": "Translated command",
    "command.run.description": "Translated command description.",
    "command.run.submit": "Translated submit",
    "form.message.label": "Translated message",
  }), "utf8");

  const result = await service.loadLocal();
  assert.equal(result.ok, true);
  const install = store.getRecord("i18n-local")?.installPath ?? join(userData, "plugins-dev", "i18n-local");
  assert.equal(existsSync(join(install, "locales", "en.json")), true);
  const plugin = result.snapshot.plugins[0];
  assert.equal(plugin.name, "Translated Plugin");
  assert.equal(plugin.description, "Translated description.");
  assert.equal(plugin.configSchema?.enabled?.label, "Translated toggle");
  assert.equal(plugin.configSchema?.enabled?.description, "Translated toggle description.");

  runtime.commandState["i18n-local"] = [{ id: "run", title: "$t:command.run.title", description: "$t:command.run.description", form: { submitLabel: "$t:command.run.submit", fields: [{ id: "message", type: "text", label: "$t:form.message.label" }] } } as never];
  const refreshed = (await service.getSnapshot()).plugins[0];
  assert.equal(refreshed.commands?.[0]?.title, "Translated command");
  assert.equal(refreshed.commands?.[0]?.description, "Translated command description.");
  assert.equal(refreshed.commands?.[0]?.form?.submitLabel, "Translated submit");
  assert.equal(refreshed.commands?.[0]?.form?.fields[0]?.label, "Translated message");
});

await localScenario("bundled seeding copies manifest and preserves user choices", async ({ userData, root, store }) => {
  const official = join(root, "official");
  const source = join(official, "openpets.reminders");
  writeManifest(source, { manifestVersion: 3, id: "openpets.reminders", name: "Quick Reminders", version: "1.0.0", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", entry: "index.js", permissions: ["pet:speak"], configSchema: { minutes: { type: "number", default: 30 } } });
  writeFileSync(join(source, "index.js"), "OpenPetsPlugin.register({ start() {} });\n", "utf8");
  const service = new PluginService({ userDataPath: userData, stateStore: store, runtime: new FakeRuntime() as never, currentAppVersion: "5.0.0", bundledPluginSourceDirs: [official] });
  await service.start();
  let record = store.getRecord("openpets.reminders");
  assert.equal(record?.source, "catalog");
  assert.equal(record?.bundled, true);
  assert.equal(record?.enabled, true);
  assert.equal(readFileSync(join(record?.installPath ?? "", "index.js"), "utf8"), "OpenPetsPlugin.register({ start() {} });\n");
  store.replaceConfig("openpets.reminders", { minutes: 45 });
  store.setEnabled("openpets.reminders", false);
  writeManifest(source, { manifestVersion: 3, id: "openpets.reminders", name: "Quick Reminders", version: "2.0.0", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", entry: "index.js", permissions: ["pet:speak", "pet:reaction"] });
  await service.seedBundledPlugins();
  record = store.getRecord("openpets.reminders");
  assert.equal(record?.version, "2.0.0");
  assert.equal(record?.enabled, false);
  assert.deepEqual(record?.config, { minutes: 45 });
  assert.deepEqual(record?.approvedPermissions, ["pet:speak", "pet:reaction"]);
});

await localScenario("fresh installs enable quiet starters but leave optional plugins disabled", async ({ userData, root, store }) => {
  const official = join(root, "official");
  const enabledIds = ["openpets.reminders", "openpets.simple-timer", "openpets.anxiety-aid-tools"];
  const optionalIds = ["openpets.focus-buddy", "openpets.launch-buddy", "openpets.fortune-cookie", "openpets.virtual-pet"];
  for (const id of [...enabledIds, ...optionalIds]) {
    const source = join(official, id);
    writeManifest(source, { manifestVersion: 3, id, name: id, version: "1.0.0", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", entry: "index.js", permissions: ["pet:speak"] });
    writeFileSync(join(source, "index.js"), "OpenPetsPlugin.register({ start() {} });\n", "utf8");
  }
  const service = new PluginService({ userDataPath: userData, stateStore: store, runtime: new FakeRuntime() as never, currentAppVersion: "5.0.0", bundledPluginSourceDirs: [official] });

  await service.start();

  for (const id of enabledIds) assert.equal(store.getRecord(id)?.enabled, true, `${id} is enabled on a fresh install`);
  for (const id of optionalIds) assert.equal(store.getRecord(id)?.enabled, false);
});

await localScenario("upgrades do not enable an absent starter plugin", async ({ userData, root, store }) => {
  const official = join(root, "official");
  const source = join(official, "openpets.reminders");
  writeManifest(source, { manifestVersion: 3, id: "openpets.reminders", name: "Quick Reminders", version: "1.0.0", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", entry: "index.js", permissions: ["pet:speak"] });
  writeFileSync(join(source, "index.js"), "OpenPetsPlugin.register({ start() {} });\n", "utf8");
  const service = new PluginService({ userDataPath: userData, stateStore: store, runtime: new FakeRuntime() as never, currentAppVersion: "5.0.0", bundledPluginSourceDirs: [official], applyFreshInstallDefaults: false });
  await service.start();
  assert.equal(store.getRecord("openpets.reminders")?.enabled, false);
});

await localScenario("fresh origin retries interrupted starter seeding without overriding choices", async ({ userData, root }) => {
  const official = join(root, "official");
  const ids = ["openpets.reminders", "openpets.simple-timer", "openpets.anxiety-aid-tools"];
  for (const id of ids) {
    const source = join(official, id);
    writeManifest(source, { manifestVersion: 3, id, name: id, version: "1.0.0", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", entry: "index.js", permissions: ["pet:speak"] });
    if (id !== "openpets.simple-timer") {
      writeFileSync(join(source, "index.js"), "OpenPetsPlugin.register({ start() {} });\n", "utf8");
    } else {
      rmSync(join(source, "index.js"));
    }
  }
  const options = { userDataPath: userData, runtime: new FakeRuntime() as never, currentAppVersion: "5.0.0", bundledPluginSourceDirs: [official], applyFreshInstallDefaults: true };

  // A committed fresh domain can outlive a process that never seeded plugins.
  await new PluginService({ ...options, seedBundledPlugins: false }).start();
  const partial = new PluginService(options);
  await partial.start();
  assert.equal(partial.stateStore.getRecord(ids[0])?.enabled, true);
  assert.equal(partial.stateStore.getRecord(ids[1]), undefined);
  partial.stateStore.setEnabled(ids[0], false);
  partial.stateStore.replaceConfig(ids[0], { minutes: 45 });

  writeFileSync(join(official, ids[1], "index.js"), "OpenPetsPlugin.register({ start() {} });\n", "utf8");
  const retry = new PluginService(options);
  await retry.start();
  assert.equal(retry.stateStore.getRecord(ids[0])?.enabled, false);
  assert.deepEqual(retry.stateStore.getRecord(ids[0])?.config, { minutes: 45 });
  assert.equal(retry.stateStore.getRecord(ids[1])?.enabled, true);
  assert.equal(retry.stateStore.getRecord(ids[2])?.enabled, true);

  retry.stateStore.removeRecord(ids[1]);
  const later = new PluginService(options);
  await later.start();
  assert.equal(later.stateStore.getRecord(ids[1])?.enabled, false);
});

await localScenario("bundled Focus Buddy keeps the user's choices across restarts", async ({ userData, root, store }) => {
  const official = join(root, "official");
  const source = join(official, "openpets.focus-buddy");
  writeManifest(source, { manifestVersion: 3, id: "openpets.focus-buddy", name: "Focus Buddy", version: "1.0.0", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", entry: "index.js", permissions: ["pet:speak"], configSchema: { minutes: { type: "number", default: 25 } } });
  writeFileSync(join(source, "index.js"), "OpenPetsPlugin.register({ start() {} });\n", "utf8");
  const options = { userDataPath: userData, stateStore: store, runtime: new FakeRuntime() as never, currentAppVersion: "5.0.0", bundledPluginSourceDirs: [official] };
  await new PluginService(options).start();
  store.replaceConfig("openpets.focus-buddy", { minutes: 50 });
  store.setEnabled("openpets.focus-buddy", false);

  await new PluginService(options).start();

  const record = store.getRecord("openpets.focus-buddy");
  assert.equal(record?.enabled, false, "a disabled Focus Buddy stays disabled after restart");
  assert.deepEqual(record?.config, { minutes: 50 }, "Focus Buddy settings survive restart");
});

await localScenario("bundled seeding preserves incompatible old ids and blocks bundled uninstall", async ({ userData, root, store }) => {
  const oldInstall = join(userData, "plugins", "openpets.pomodoro");
  const oldManifest = writeManifest(oldInstall, { manifestVersion: 1, id: "openpets.pomodoro", name: "Old", version: "1.0.0", runtime: "declarative", permissions: ["timer"], triggers: [] });
  store.upsertRecord({ id: "openpets.pomodoro", version: "1.0.0", installPath: oldInstall, manifestPath: oldManifest, source: "catalog", enabled: true, approvedPermissions: ["timer"], config: { retained: true } });
  const official = join(root, "official");
  const source = join(official, "openpets.reminders");
  writeManifest(source, { manifestVersion: 3, id: "openpets.reminders", name: "Quick Reminders", version: "1.0.0", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", entry: "index.js", permissions: ["network"], network: { hosts: ["api.github.com"] } });
  writeFileSync(join(source, "index.js"), "OpenPetsPlugin.register({ start() {} });\n", "utf8");
  const service = new PluginService({ userDataPath: userData, stateStore: store, petApi: { speak() {}, moveBy() {}, wander() {}, moveToHome() {} }, jsHost: { async startPlugin() { return { stop() {} }; } }, currentAppVersion: "5.0.0", bundledPluginSourceDirs: [official] });
  await service.start();
  assert.equal(store.getRecord("openpets.pomodoro")?.enabled, true);
  assert.deepEqual(store.getRecord("openpets.pomodoro")?.config, { retained: true });
  assert.equal(existsSync(oldManifest), true);
  assert.equal(service.runtime.isPluginActive("openpets.pomodoro", "1.0.0"), false);
  assert.equal(store.getRecord("openpets.reminders")?.enabled, true);
  assert.deepEqual(store.getRecord("openpets.reminders")?.approvedNetworkHosts, ["api.github.com"]);
  assert.equal((await service.uninstall("openpets.reminders")).ok, false);
  const duplicateInstall = await service.installCatalog("openpets.reminders");
  assert.equal(duplicateInstall.ok, false);
  assert.match(duplicateInstall.error, /bundled plugin/);
  await service.stop();
});

await localScenario("bundled seeding preserves incompatible local old ids", async ({ userData, store }) => {
  const oldInstall = join(userData, "plugins-dev", "openpets.daily-reminders");
  const oldManifest = writeManifest(oldInstall, { manifestVersion: 1, id: "openpets.daily-reminders", name: "Old", version: "1.0.0", runtime: "declarative", permissions: ["timer"], triggers: [] });
  store.upsertRecord({ id: "openpets.daily-reminders", version: "1.0.0", installPath: oldInstall, manifestPath: oldManifest, source: "local", enabled: true, approvedPermissions: ["timer"], config: { retained: true } });
  const service = new PluginService({ userDataPath: userData, stateStore: store, petApi: { speak() {}, moveBy() {}, wander() {}, moveToHome() {} }, currentAppVersion: "5.0.0", bundledPluginSourceDirs: [] });
  await service.start();
  assert.equal(store.getRecord("openpets.daily-reminders")?.enabled, true);
  assert.deepEqual(store.getRecord("openpets.daily-reminders")?.config, { retained: true });
  assert.equal(existsSync(oldInstall), true);
  assert.equal(service.runtime.isPluginActive("openpets.daily-reminders", "1.0.0"), false);
  await service.stop();
});

await localScenario("bundled seeding preserves a stale unsafe path without touching its target", async ({ userData, root, store }) => {
  const outside = join(root, "outside-stale");
  mkdirSync(outside, { recursive: true });
  const link = join(userData, "plugins", "openpets.pomodoro");
  symlinkSync(outside, link, "dir");
  store.upsertRecord({ id: "openpets.pomodoro", version: "1.0.0", installPath: link, manifestPath: join(link, OPENPETS_PLUGIN_MANIFEST_FILENAME), source: "catalog", enabled: true, approvedPermissions: ["timer", "pet:speak"], config: {} });
  const service = new PluginService({ userDataPath: userData, stateStore: store, petApi: { speak() {}, moveBy() {}, wander() {}, moveToHome() {} }, currentAppVersion: "5.0.0", bundledPluginSourceDirs: [] });
  await service.start();
  assert.equal(store.getRecord("openpets.pomodoro")?.id, "openpets.pomodoro");
  assert.equal(existsSync(outside), true);
  assert.equal(store.getRecord("openpets.pomodoro")?.enabled, true);
  assert.equal(service.runtime.isPluginActive("openpets.pomodoro", "1.0.0"), false);
  await service.stop();
});

await localScenario("bundled seeding rejects plugins root symlink", async ({ userData, root, store }) => {
  rmSync(join(userData, "plugins"), { recursive: true, force: true });
  const outsideRoot = join(root, "outside-plugins");
  mkdirSync(outsideRoot, { recursive: true });
  symlinkSync(outsideRoot, join(userData, "plugins"), "dir");
  const official = join(root, "official");
  const source = join(official, "openpets.reminders");
  writeManifest(source, { manifestVersion: 3, id: "openpets.reminders", name: "Quick Reminders", version: "1.0.0", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", entry: "index.js", permissions: ["pet:speak"] });
  writeFileSync(join(source, "index.js"), "OpenPetsPlugin.register({ start() {} });\n", "utf8");
  const runtime = new FakeRuntime();
  const service = new PluginService({ userDataPath: userData, stateStore: store, runtime: runtime as never, currentAppVersion: "5.0.0", bundledPluginSourceDirs: [official] });
  await service.seedBundledPlugins();
  assert.equal(store.getRecord("openpets.reminders"), undefined);
  assert.equal(existsSync(join(outsideRoot, "openpets.reminders")), false);
  assert.equal(runtime.logs.some((entry) => entry.message.includes("Bundled plugin seed failed")), true);
});

await localScenario("start skips bundled seeding when disabled", async ({ userData, root, store }) => {
  const official = join(root, "official");
  const source = join(official, "openpets.reminders");
  writeManifest(source, { manifestVersion: 3, id: "openpets.reminders", name: "Quick Reminders", version: "1.0.0", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", entry: "index.js", permissions: ["pet:speak"] });
  writeFileSync(join(source, "index.js"), "OpenPetsPlugin.register({ start() {} });\n", "utf8");
  const service = new PluginService({ userDataPath: userData, stateStore: store, runtime: new FakeRuntime() as never, currentAppVersion: "5.0.0", bundledPluginSourceDirs: [official], seedBundledPlugins: false });
  await service.start();
  assert.equal(store.getRecord("openpets.reminders"), undefined);
});

await scenario("catalog metadata ignores bundled records", async ({ userData, store, runtime }) => {
  const install = join(userData, "plugins", "openpets.break-buddy");
  const manifestPath = writeManifest(install, manifest({ id: "openpets.break-buddy" }));
  store.upsertRecord({ id: "openpets.break-buddy", version: "1.0.0", installPath: install, manifestPath, source: "catalog", bundled: true, enabled: true, approvedPermissions: ["timer", "pet:speak"], config: {} });
  const fetchImpl = async (): Promise<Response> => new Response(JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), plugins: [{ ...catalogEntry("openpets.break-buddy", "1.0.0"), disabled: true, statusReason: "disabled" }] }), { status: 200 });
  const service = new PluginService({ userDataPath: userData, stateStore: store, runtime: runtime as never, fetchImpl });
  await service.getCatalogSnapshot(true);
  assert.equal(store.getRecord("openpets.break-buddy")?.enabled, true);
  assert.equal(store.getRecord("openpets.break-buddy")?.catalogDisabled, undefined);
});

await localScenario("loadLocalPath auto-approves explicit dev path", async ({ service, source, store }) => {
  writeManifest(source, { manifestVersion: 3, id: "dev-js", name: "Dev JS", version: "1.0.0", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", entry: "index.js", permissions: ["network"], network: { hosts: ["api.github.com"] } });
  writeFileSync(join(source, "index.js"), "OpenPetsPlugin.register({ start() {} });\n", "utf8");
  service["__denyPermissions"] = true;
  const result = await service.loadLocalPath(source, { autoApprove: true });
  assert.equal(result.ok, true);
  assert.deepEqual(store.getRecord("dev-js")?.approvedPermissions, ["network"]);
  assert.deepEqual(store.getRecord("dev-js")?.approvedNetworkHosts, ["api.github.com"]);
});

await localScenario("loadLocalRoots loads children including symlinked subdirs and reports bad plugins", async ({ service, root, store }) => {
  const pluginsRoot = join(root, "official");
  const good = join(pluginsRoot, "good");
  const bad = join(pluginsRoot, "bad");
  const external = join(root, "external-linked-plugin");
  writeManifest(good, manifest({ id: "root-good" }));
  writeManifest(bad, { bad: true });
  writeManifest(external, manifest({ id: "root-linked" }));
  symlinkSync(external, join(pluginsRoot, "linked"), "dir");
  const results = await service.loadLocalRoots([pluginsRoot], { autoApprove: true });
  assert.equal(results.length, 3);
  assert.equal(results.filter((result) => result.ok).length, 2);
  assert.equal(results.filter((result) => !result.ok).length, 1);
  assert.equal(store.getRecord("root-good")?.source, "local");
  assert.equal(store.getRecord("root-linked")?.source, "local");
});

await localScenario("loadLocal allows intra-folder symlinks but rejects escaping asset and locale symlinks", async ({ service, source, root, userData }) => {
  mkdirSync(join(source, "dist"), { recursive: true });
  mkdirSync(join(source, "src", "icons"), { recursive: true });
  mkdirSync(join(source, "src", "locales"), { recursive: true });
  mkdirSync(join(source, "assets"), { recursive: true });
  mkdirSync(join(source, "locales"), { recursive: true });
  writeFileSync(join(source, "dist", "index.mjs"), "export default {};\n", "utf8");
  writeFileSync(join(source, "src", "icons", "bell.svg"), "<svg></svg>", "utf8");
  writeFileSync(join(source, "src", "locales", "en.json"), JSON.stringify({ title: "Hello" }), "utf8");
  symlinkSync(join(source, "dist", "index.mjs"), join(source, "index.mjs"));
  symlinkSync(join(source, "src", "icons", "bell.svg"), join(source, "assets", "bell.svg"));
  symlinkSync(join(source, "src", "locales", "en.json"), join(source, "locales", "en.json"));
  writeManifest(source, {
    manifestVersion: 3,
    id: "intra-links",
    name: "Intra Links",
    version: "1.0.0",
    runtime: "javascript",
    sdkVersion: "4.0.0",
    minOpenPetsVersion: "5.0.0",
    entry: "index.mjs",
    permissions: [],
    assets: { icons: { bell: "assets/bell.svg" } },
  });
  const okResult = await service.loadLocal();
  assert.equal(okResult.ok, true);
  assert.equal(existsSync(join(userData, "plugins-dev", "intra-links", "assets", "bell.svg")), true);
  assert.equal(existsSync(join(userData, "plugins-dev", "intra-links", "locales", "en.json")), true);

  // Escaping asset symlink must be rejected.
  const secretFile = join(root, "outside-secret.svg");
  writeFileSync(secretFile, "<svg>secret</svg>", "utf8");
  rmSync(join(source, "assets", "bell.svg"));
  symlinkSync(secretFile, join(source, "assets", "bell.svg"));
  const badAsset = await service.loadLocal();
  assert.equal(badAsset.ok, false);

  // Restore valid asset, break locale symlink to escape sourceFolder -> must be rejected.
  rmSync(join(source, "assets", "bell.svg"));
  symlinkSync(join(source, "src", "icons", "bell.svg"), join(source, "assets", "bell.svg"));
  const outsideLocale = join(root, "outside-en.json");
  writeFileSync(outsideLocale, JSON.stringify({ title: "Leaked" }), "utf8");
  rmSync(join(source, "locales", "en.json"));
  symlinkSync(outsideLocale, join(source, "locales", "en.json"));
  const badLocale = await service.loadLocal();
  assert.equal(badLocale.ok, false);
});

await localScenario("loadLocalRoots prunes stale plugins-dev records", async ({ service, root, userData, store }) => {
  const pluginsRoot = join(root, "official");
  const good = join(pluginsRoot, "good");
  writeManifest(good, manifest({ id: "root-good" }));
  const staleInstall = join(userData, "plugins-dev", "old-sample");
  const staleManifest = writeManifest(staleInstall, manifest({ id: "old-sample" }));
  store.upsertRecord({ id: "old-sample", version: "1.0.0", installPath: staleInstall, manifestPath: staleManifest, source: "local", enabled: true, approvedPermissions: ["timer", "pet:speak"], config: {} });
  const results = await service.loadLocalRoots([pluginsRoot], { autoApprove: true, pruneStale: true });
  assert.equal(results.some((result) => result.ok && result.id === "root-good"), true);
  assert.equal(store.getRecord("root-good")?.source, "local");
  assert.equal(store.getRecord("old-sample"), undefined);
  assert.equal(existsSync(staleInstall), false);
});

await localScenario("loadLocal rejects javascript nested entry symlink", async ({ service, source, root }) => {
  writeManifest(source, { manifestVersion: 3, id: "js-entry-link", name: "JS Entry Link", version: "1.0.0", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", entry: "nested/index.mjs", permissions: ["pet:speak"] });
  mkdirSync(join(source, "nested"), { recursive: true });
  const real = join(root, "real-entry.mjs");
  writeFileSync(real, "export default {};\n", "utf8");
  symlinkSync(real, join(source, "nested", "index.mjs"));
  const result = await service.loadLocal();
  assert.equal(result.ok, false);
});

await localScenario("loadLocal rejects javascript symlinked entry parent", async ({ service, source, root }) => {
  writeManifest(source, { manifestVersion: 3, id: "js-parent-link", name: "JS Parent Link", version: "1.0.0", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", entry: "nested/index.mjs", permissions: ["pet:speak"] });
  const realNested = join(root, "real-nested");
  mkdirSync(realNested, { recursive: true });
  writeFileSync(join(realNested, "index.mjs"), "export default {};\n", "utf8");
  symlinkSync(realNested, join(source, "nested"), "dir");
  const result = await service.loadLocal();
  assert.equal(result.ok, false);
});

await localScenario("uninstall removes state reloads and rejects symlink deletion", async ({ service, store, runtime, userData, root }) => {
  const install = join(userData, "plugins", "remove-plug");
  const manifestPath = writeManifest(install, manifest({ id: "remove-plug" }));
  store.upsertRecord({ id: "remove-plug", version: "1.0.0", installPath: install, manifestPath, source: "catalog", enabled: true, approvedPermissions: ["timer", "pet:speak"], config: {} });
  const result = await service.uninstall("remove-plug");
  assert.equal(result.ok, true);
  assert.equal(store.getRecord("remove-plug"), undefined);
  assert.deepEqual(runtime.reloads, ["remove-plug"]);

  const outside = join(root, "outside-remove");
  mkdirSync(outside, { recursive: true });
  const link = join(userData, "plugins", "link-plug");
  symlinkSync(outside, link, "dir");
  store.upsertRecord({ id: "link-plug", version: "1.0.0", installPath: link, manifestPath: join(link, OPENPETS_PLUGIN_MANIFEST_FILENAME), source: "catalog", enabled: true, approvedPermissions: ["timer", "pet:speak"], config: {} });
  const rejected = await service.uninstall("link-plug");
  assert.equal(rejected.ok, false);
  assert.equal(store.getRecord("link-plug")?.id, "link-plug");
  assert.equal(existsSync(outside), true);

  const rootOutside = join(root, "outside-root");
  mkdirSync(rootOutside, { recursive: true });
  rmSync(join(userData, "plugins"), { recursive: true, force: true });
  symlinkSync(rootOutside, join(userData, "plugins"), "dir");
  store.upsertRecord({ id: "root-link", version: "1.0.0", installPath: join(userData, "plugins", "root-link"), manifestPath: join(userData, "plugins", "root-link", OPENPETS_PLUGIN_MANIFEST_FILENAME), source: "catalog", enabled: true, approvedPermissions: ["timer", "pet:speak"], config: {} });
  const rootRejected = await service.uninstall("root-link");
  assert.equal(rootRejected.ok, false);
  assert.equal(store.getRecord("root-link")?.id, "root-link");
});

await localScenario("uninstall removes stale local record when dev snapshot is missing", async ({ service, store, runtime, userData }) => {
  const install = join(userData, "plugins-dev", "stale-local");
  store.upsertRecord({ id: "stale-local", version: "1.0.0", installPath: install, manifestPath: join(install, OPENPETS_PLUGIN_MANIFEST_FILENAME), source: "local", enabled: true, brokenReason: "ENOENT: missing manifest", approvedPermissions: ["pet:speak", "schedule"], config: {} });
  const result = await service.uninstall("stale-local");
  assert.equal(result.ok, true);
  assert.equal(store.getRecord("stale-local"), undefined);
  assert.deepEqual(runtime.reloads, ["stale-local"]);

  store.upsertRecord({ id: "outside-missing", version: "1.0.0", installPath: join(userData, "plugins-dev", "..", "outside-missing"), manifestPath: join(userData, "plugins-dev", "..", "outside-missing", OPENPETS_PLUGIN_MANIFEST_FILENAME), source: "local", enabled: true, brokenReason: "missing", approvedPermissions: ["pet:speak"], config: {} });
  const rejected = await service.uninstall("outside-missing");
  assert.equal(rejected.ok, false);
  assert.equal(store.getRecord("outside-missing")?.id, "outside-missing");
});

await catalogRollbackScenario("catalog update rolls back manifest if state write fails", async ({ service, store, runtime, userData }) => {
  const oldManifest = manifest({ id: "rollback-plug", version: "1.0.0" });
  const install = join(userData, "plugins", "rollback-plug");
  const manifestPath = writeManifest(install, oldManifest);
  store.upsertRecord({ id: "rollback-plug", version: "1.0.0", installPath: install, manifestPath, source: "catalog", enabled: true, approvedPermissions: ["timer", "pet:speak"], config: {} });

  store.failNextUpsert = true;
  const result = await service.updateCatalog("rollback-plug");
  assert.equal(result.ok, false);
  assert.equal(store.getRecord("rollback-plug")?.version, "1.0.0");
  assert.equal(JSON.parse(readFileSync(manifestPath, "utf8")).version, "1.0.0");
  assert.deepEqual(runtime.reloads, ["rollback-plug"]);
});

await catalogRollbackScenario("failed activation restores the previous approved plugin", async ({ service, store, runtime, userData }) => {
  const oldManifest = manifest({ id: "rollback-plug", version: "1.0.0" });
  const install = join(userData, "plugins", "rollback-plug");
  const manifestPath = writeManifest(install, oldManifest);
  store.upsertRecord({ id: "rollback-plug", version: "1.0.0", installPath: install, manifestPath, source: "catalog", enabled: true, approvedPermissions: ["timer", "pet:speak"], config: { preserved: true } });
  runtime.active = false;
  const result = await service.updateCatalog("rollback-plug");
  assert.equal(result.ok, false);
  assert.equal(store.getRecord("rollback-plug")?.version, "1.0.0");
  assert.deepEqual(store.getRecord("rollback-plug")?.config, { preserved: true });
  assert.deepEqual(store.getRecord("rollback-plug")?.approvedPermissions, ["pet:speak", "timer"]);
  assert.equal(JSON.parse(readFileSync(manifestPath, "utf8")).version, "1.0.0");
});

await catalogRollbackScenario("install selects the highest compatible approved release", async ({ service, store }) => {
  const result = await service.installCatalog("rollback-plug");
  assert.equal(result.ok, true);
  assert.equal(store.getRecord("rollback-plug")?.version, "2.0.0");
});

await catalogRollbackScenario("catalog update does not downgrade an installed plugin", async ({ service, store, userData }) => {
  const oldManifest = manifest({ id: "rollback-plug", version: "3.0.0" });
  const install = join(userData, "plugins", "rollback-plug");
  const manifestPath = writeManifest(install, oldManifest);
  store.upsertRecord({ id: "rollback-plug", version: "3.0.0", installPath: install, manifestPath, source: "catalog", enabled: false, approvedPermissions: ["timer"], config: { retained: true } });
  const result = await service.updateCatalog("rollback-plug");
  assert.equal(result.ok, false);
  assert.equal(store.getRecord("rollback-plug")?.version, "3.0.0");
  assert.equal(JSON.parse(readFileSync(manifestPath, "utf8")).version, "3.0.0");
});

await catalogRollbackScenario("cancelled permission escalation retains old plugin", async ({ service, store, userData }) => {
  const oldManifest = manifest({ id: "rollback-plug", version: "1.0.0" });
  const install = join(userData, "plugins", "rollback-plug");
  const manifestPath = writeManifest(install, oldManifest);
  store.upsertRecord({ id: "rollback-plug", version: "1.0.0", installPath: install, manifestPath, source: "catalog", enabled: false, approvedPermissions: ["timer"], config: { retained: true } });
  const result = await service.updateCatalog("rollback-plug");
  assert.equal(result.ok, true);
  assert.equal(store.getRecord("rollback-plug")?.version, "1.0.0");
  assert.deepEqual(store.getRecord("rollback-plug")?.config, { retained: true });
  assert.equal(JSON.parse(readFileSync(manifestPath, "utf8")).version, "1.0.0");
}, false);

await catalogCompatibilityScenario("catalog filters and blocks incompatible plugins", async ({ service }) => {
  const snapshot = await service.getCatalogSnapshot(true);
  assert.deepEqual(snapshot.plugins.map((plugin) => plugin.id), ["compatible-plug"]);
  const result = await service.installCatalog("future-plug");
  assert.equal(result.ok, false);
  assert.match(result.error, /compatible approved plugin release/);
});

await scenario("disabled catalog returns no discover plugins", async ({ userData, store, runtime }) => {
  const fetchImpl = async (): Promise<Response> => new Response(JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), plugins: [catalogEntry("hidden-plug", "1.0.0")] }), { status: 200 });
  const service = new PluginService({ userDataPath: userData, stateStore: store, runtime: runtime as never, fetchImpl, disableCatalog: true });
  const snapshot = await service.getCatalogSnapshot(true);
  assert.deepEqual(snapshot.plugins, []);
});

await scenario("right-click command helper keeps explicit caps while exposing every plugin by default", async ({ runtime }) => {
  setPluginServiceForTests({
    getSnapshot: async () => ({ plugins: [
      { id: "zeta", name: "Zeta", version: "1.0.0", source: "catalog", enabled: true, approvedPermissions: [], commands: [{ id: "b", title: "Beta" }, { id: "a", title: "Alpha" }, { id: "c", title: "Gamma" }] },
      { id: "alpha", name: "Alpha", version: "1.0.0", source: "catalog", enabled: true, approvedPermissions: [], commands: [{ id: "run", title: "Run" }] },
      { id: "disabled", name: "Disabled", version: "1.0.0", source: "catalog", enabled: false, approvedPermissions: [], commands: [{ id: "run", title: "Run" }] },
      { id: "broken", name: "Broken", version: "1.0.0", source: "catalog", enabled: true, brokenReason: "broken", approvedPermissions: [], commands: [{ id: "run", title: "Run" }] },
    ] }),
    executeCommand: async (pluginId: string, commandId: string) => { runtime.executed.push({ pluginId, commandId }); },
    stop() {},
  } as unknown as PluginService);
  const commands = await getDefaultPetPluginCommands(2, 2);
  assert.deepEqual(commands.map((command) => `${command.pluginId}:${command.commandId}`), ["alpha:run", "zeta:b", "zeta:a"]);
  const manyPlugins = Array.from({ length: 9 }, (_, index) => {
    const suffix = String(index + 1).padStart(2, "0");
    return { id: `plugin-${suffix}`, name: `Plugin ${suffix}`, version: "1.0.0", source: "catalog", enabled: true, approvedPermissions: [], commands: [{ id: "run", title: "Run" }] };
  });
  setPluginServiceForTests({ getSnapshot: async () => ({ plugins: manyPlugins }), executeCommand: async () => undefined, stop() {} } as unknown as PluginService);
  assert.deepEqual((await getDefaultPetPluginCommands()).map((command) => command.pluginId), manyPlugins.map((plugin) => plugin.id));
  assert.deepEqual((await getDefaultPetPluginCommands(2)).map((command) => command.pluginId), ["plugin-01", "plugin-02"]);
  setPluginServiceForTests({
    getSnapshot: async () => ({ plugins: manyPlugins.map(({ commands: _commands, ...plugin }) => ({ ...plugin, commands: [] })) }),
    runtime: { getPluginState: (pluginId: string) => ({ commands: [], menuItems: [{ id: "open", title: `${pluginId} action` }] }) },
    stop() {},
  } as unknown as PluginService);
  assert.deepEqual((await getDefaultPetPluginMenuItems()).map((item) => item.pluginId), manyPlugins.map((plugin) => plugin.id));
  assert.deepEqual((await getDefaultPetPluginMenuItems(2)).map((item) => item.pluginId), ["plugin-01", "plugin-02"]);
  setPluginServiceForTests({ getSnapshot: async () => ({ plugins: [{ id: "alpha", name: "Alpha", version: "1.0.0", source: "catalog", enabled: true, approvedPermissions: [], commands: [{ id: "run", title: "Run" }] }, { id: "zeta", name: "Zeta", version: "1.0.0", source: "catalog", enabled: true, approvedPermissions: [], commands: [] }] }), executeCommand: async (pluginId: string, commandId: string) => { runtime.executed.push({ pluginId, commandId }); }, stop() {} } as unknown as PluginService);
  assert.deepEqual((await getDefaultPetPluginCommands()).map((command) => command.pluginId), ["alpha"]);
  await executeDefaultPetPluginCommand("alpha", "run");
  assert.deepEqual(runtime.executed, [{ pluginId: "alpha", commandId: "run" }]);
  stopPluginService();
});

await scenario("executeCommand returns plugin command validation errors", async ({ service, store, runtime }) => {
  addPlugin(store);
  runtime.commandError = new Error("Message is required.");
  const result = await service.executeCommand("plug", "set-reminder");
  assert.equal(result.ok, false);
  assert.equal(result.error, "Message is required.");
});

await localScenario("Phase 4 local override, lastReloadError, resetPluginData, and pruneStale isolation", async ({ service, source, store, userData, root }) => {
  // 1. Seed a catalog plugin and override it locally; config and storage survive and stopLocalOverride restores it.
  const catalogInstall = join(userData, "plugins", "demo.override");
  const catalogManifest = writeManifest(catalogInstall, {
    manifestVersion: 3, id: "demo.override", name: "Catalog Demo", version: "1.0.0",
    runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0",
    entry: "index.js", permissions: ["pet:speak"],
  });
  store.upsertRecord({
    id: "demo.override", version: "1.0.0", source: "catalog", bundled: true,
    installPath: catalogInstall, manifestPath: catalogManifest, manifestVersion: 3,
    runtime: "javascript", sdkVersion: "4.0.0", enabled: true,
    approvedPermissions: ["pet:speak"], config: { tone: "warm" },
  });
  writeManifest(source, {
    manifestVersion: 3, id: "demo.override", name: "Local Demo", version: "1.1.0",
    runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0",
    entry: "index.js", permissions: ["pet:speak"],
  });
  const overrideResult = await service.loadLocal();
  assert.equal(overrideResult.ok, true);
  assert.equal(overrideResult.pluginId, "demo.override");
  assert.equal(store.getRecord("demo.override")?.source, "local");
  assert.equal(store.getRecord("demo.override")?.localOverrideOf?.version, "1.0.0");
  assert.deepEqual(store.getRecord("demo.override")?.config, { tone: "warm" });
  const snapOverride = overrideResult.snapshot.plugins.find((p) => p.id === "demo.override");
  assert.equal(snapOverride?.localOverride, true);

  // 2. Corrupting manifest on save records lastReloadError inline, and fixing it clears lastReloadError.
  writeFileSync(join(source, OPENPETS_PLUGIN_MANIFEST_FILENAME), "{ broken json", "utf8");
  const badReload = await service.loadLocalPath(source, { autoApprove: true });
  assert.equal(badReload.ok, false);
  assert.ok(store.getRecord("demo.override")?.lastReloadError);
  writeManifest(source, {
    manifestVersion: 3, id: "demo.override", name: "Local Demo", version: "1.1.1",
    runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0",
    entry: "index.js", permissions: ["pet:speak"],
  });
  const fixedReload = await service.loadLocalPath(source, { autoApprove: true });
  assert.equal(fixedReload.ok, true);
  assert.equal(store.getRecord("demo.override")?.lastReloadError, undefined);
  assert.equal(store.getRecord("demo.override")?.version, "1.1.1");

  // 3. loadLocalRoots with pruneStale ONLY prunes dev-root plugins, never UI-loaded local plugins.
  const devRoot = join(root, "dev-root");
  const rootPlugin = join(devRoot, "root.plug");
  writeManifest(rootPlugin, {
    manifestVersion: 3, id: "root.plug", name: "Root Plug", version: "1.0.0",
    runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0",
    entry: "index.js", permissions: [],
  });
  await service.loadLocalRoots([devRoot], { autoApprove: true, pruneStale: true });
  assert.equal(store.getRecord("root.plug")?.loadedFromDevRoot, true);
  assert.ok(store.getRecord("demo.override"), "UI-loaded local plugin must survive dev-root pruning");

  // 4. stopLocalOverride restores the original bundled catalog record with config intact.
  const restored = await service.stopLocalOverride("demo.override");
  assert.equal(restored.ok, true);
  assert.equal(store.getRecord("demo.override")?.source, "catalog");
  assert.equal(store.getRecord("demo.override")?.version, "1.0.0");
  assert.equal(store.getRecord("demo.override")?.bundled, true);
  assert.deepEqual(store.getRecord("demo.override")?.config, { tone: "warm" });

  // 5. resetPluginData clears config and storage JSON.
  mkdirSync(join(userData, "plugin-storage"), { recursive: true });
  const storageFile = join(userData, "plugin-storage", "demo.override.json");
  writeFileSync(storageFile, JSON.stringify({ count: 3 }), "utf8");
  const reset = await service.resetPluginData("demo.override");
  assert.equal(reset.ok, true);
  assert.deepEqual(store.getRecord("demo.override")?.config, {});
  assert.equal(existsSync(storageFile), false);

  // 6. Overriding a catalogDisabled plugin and stopping the override must preserve catalogDisabled and keep it disabled.
  const blockedInstall = join(userData, "plugins", "demo.blocked");
  const blockedManifest = writeManifest(blockedInstall, {
    manifestVersion: 3, id: "demo.blocked", name: "Blocked", version: "1.0.0",
    runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0",
    entry: "index.js", permissions: [],
  });
  store.upsertRecord({
    id: "demo.blocked", version: "1.0.0", source: "catalog",
    installPath: blockedInstall, manifestPath: blockedManifest, manifestVersion: 3,
    runtime: "javascript", sdkVersion: "4.0.0", enabled: false,
    catalogDisabled: true, catalogStatusReason: "Withdrawn",
    approvedPermissions: [], config: {},
  });
  const blockedSource = join(root, "blocked-local");
  writeManifest(blockedSource, {
    manifestVersion: 3, id: "demo.blocked", name: "Blocked Local", version: "1.1.0",
    runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0",
    entry: "index.js", permissions: [],
  });
  assert.equal((await service.loadLocalPath(blockedSource, { autoApprove: true })).ok, true);
  store.setEnabled("demo.blocked", true);
  assert.equal((await service.stopLocalOverride("demo.blocked")).ok, true);
  assert.equal(store.getRecord("demo.blocked")?.catalogDisabled, true, "catalogDisabled must be preserved on override restore");
  assert.equal(store.getRecord("demo.blocked")?.enabled, false, "blocked catalog plugin must remain disabled on restore");

  // 7. Cancelling picker returns cancelled: true so UI does not show a false toast.
  service["__cancelPicker"] = true;
  const cancelled = await service.loadLocal();
  assert.equal(cancelled.ok, true);
  assert.equal("cancelled" in cancelled && cancelled.cancelled, true);
});

await scenario("mergeConfig serializes concurrent patches and preserves dynamic defaults", async ({ service, store, root }) => {
  const pluginDir = join(root, "merge-plug");
  mkdirSync(join(pluginDir, "locales"), { recursive: true });
  writeFileSync(
    join(pluginDir, "locales", "en.json"),
    JSON.stringify({ greetingDefault: "Hello friend!" }),
    "utf8",
  );
  const manifestData = manifest({
    id: "merge-plug",
    configSchema: {
      intervalMinutes: { type: "number", label: "Interval", min: 1, max: 120, default: 25 },
      tone: { type: "text", label: "Tone", default: "gentle" },
      greeting: { type: "text", label: "Greeting", default: "$t:greetingDefault" },
    },
  });
  addPlugin(
    store,
    {
      id: "merge-plug",
      installPath: pluginDir,
      config: { legacyRemovedKey: "stale" } as Record<string, string>,
    },
    manifestData,
  );

  const [first, second] = await Promise.all([
    service.mergeConfig("merge-plug", { intervalMinutes: 45 }),
    service.mergeConfig("merge-plug", { tone: "playful" }),
  ]);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);

  const persisted = store.getRecord("merge-plug")?.config;
  assert.deepEqual(persisted, { intervalMinutes: 45, tone: "playful" });
  assert.equal(Object.prototype.hasOwnProperty.call(persisted ?? {}, "greeting"), false);

  const rejected = await service.mergeConfig("merge-plug", { unknownField: true });
  assert.equal(rejected.ok, false);
});

console.error("Plugin service validation passed.");

async function scenario(name: string, fn: (ctx: { root: string; userData: string; store: PluginStateStore; service: PluginService; runtime: FakeRuntime }) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "openpets-plugin-service-root-"));
  lastRoot = root;
  const userData = mkdtempSync(join(tmpdir(), "openpets-plugin-service-user-"));
  const store = new PluginStateStore({ statePath: join(userData, "state.json") });
  store.initialize();
  const runtime = new FakeRuntime();
  const service = new PluginService({ stateStore: store, runtime: runtime as never, allowedPluginRoots: [root] });
  try { await fn({ root, userData, store, service, runtime }); } catch (error) { throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

async function localScenario(name: string, fn: (ctx: { root: string; userData: string; source: string; store: PluginStateStore; service: PluginService & Record<string, unknown>; runtime: FakeRuntime }) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "openpets-plugin-local-root-"));
  const userData = mkdtempSync(join(tmpdir(), "openpets-plugin-local-user-"));
  const source = join(root, "source");
  mkdirSync(source, { recursive: true });
  mkdirSync(join(userData, "plugins"), { recursive: true });
  mkdirSync(join(userData, "plugins-dev"), { recursive: true });
  const store = new PluginStateStore({ statePath: join(userData, "state.json") });
  store.initialize();
  const runtime = new FakeRuntime();
  let service: PluginService & Record<string, unknown>;
  service = new PluginService({ userDataPath: userData, stateStore: store, runtime: runtime as never, currentAppVersion: "5.0.0", showOpenDialog: async () => service["__cancelPicker"] ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [String(service["__source"] ?? source)] }, confirmPermissions: async () => !service["__denyPermissions"] }) as PluginService & Record<string, unknown>;
  service["__userData"] = userData;
  service["__runtimeReloads"] = runtime.reloads;
  try { await fn({ root, userData, source, store, service, runtime }); } catch (error) { throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

async function catalogRollbackScenario(name: string, fn: (ctx: { root: string; userData: string; store: ThrowingStateStore; service: PluginService; runtime: FakeRuntime }) => Promise<void>, approve = true): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "openpets-plugin-catalog-root-"));
  const userData = mkdtempSync(join(tmpdir(), "openpets-plugin-catalog-user-"));
  mkdirSync(join(userData, "plugins"), { recursive: true });
  mkdirSync(join(userData, "plugins-dev"), { recursive: true });
  const store = new ThrowingStateStore({ statePath: join(userData, "state.json") });
  store.initialize();
  const runtime = new FakeRuntime();
  const nextManifest = manifest({ id: "rollback-plug", version: "2.0.0" });
  const zip = makePluginTestZip([
    { name: OPENPETS_PLUGIN_MANIFEST_FILENAME, data: Buffer.from(JSON.stringify(nextManifest), "utf8") },
    { name: "index.js", data: Buffer.from("export default {};\n") },
  ]);
  const downloadUrl = "https://studio-api.openpets.dev/api/marketplace/plugins/rollback-plug/releases/2.0.0/download";
  const catalog = { version: 1, generatedAt: new Date().toISOString(), plugins: [{ id: nextManifest.id, name: nextManifest.name, version: nextManifest.version, description: "Rollback", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", permissions: nextManifest.permissions, downloadUrl, sha256: createHash("sha256").update(zip).digest("hex") }] };
  const fetchImpl = async (url: string | URL | Request): Promise<Response> => {
    const value = String(url);
    if (value === downloadUrl) return new Response(new Uint8Array(zip), { status: 200 });
    const detail = marketplaceDetail(catalog.plugins[0]);
    return Response.json({ ...detail, releases: [...detail.releases, { ...detail.releases[0], id: "release-3", version: "3.0.0", minOpenPetsVersion: "99.0.0", downloadUrl: "https://studio-api.openpets.dev/api/marketplace/plugins/rollback-plug/releases/3.0.0/download" }] });
  };
  const service = new PluginService({ userDataPath: userData, stateStore: store, runtime: runtime as never, currentAppVersion: "5.0.0", fetchImpl, confirmPermissions: async () => approve });
  try { await fn({ root, userData, store, service, runtime }); } catch (error) { throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

async function catalogCompatibilityScenario(name: string, fn: (ctx: { service: PluginService }) => Promise<void>): Promise<void> {
  const userData = mkdtempSync(join(tmpdir(), "openpets-plugin-compat-user-"));
  const store = new PluginStateStore({ statePath: join(userData, "state.json") });
  store.initialize();
  const catalog = { version: 2, generatedAt: new Date().toISOString(), plugins: [catalogEntry("compatible-plug", "5.0.0"), catalogEntry("future-plug", "9.0.0")] };
  const fetchImpl = async (url: string | URL | Request): Promise<Response> => String(url).includes("catalog.v2.json") ? Response.json(catalog) : Response.json(marketplaceDetail(catalog.plugins[1]));
  const service = new PluginService({ userDataPath: userData, stateStore: store, runtime: new FakeRuntime() as never, fetchImpl, currentAppVersion: "5.0.0", confirmPermissions: async () => true });
  try { await fn({ service }); } catch (error) { throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

function catalogEntry(id: string, minOpenPetsVersion: string) {
  return { id, name: id, version: "1.0.0", description: "Test", runtime: "javascript", sdkVersion: "4.0.0", permissions: ["schedule", "pet:speak"], downloadUrl: `https://studio-api.openpets.dev/api/marketplace/plugins/${id}/releases/1.0.0/download`, sha256: "0".repeat(64), minOpenPetsVersion };
}

function marketplaceDetail(entry: { id: string; name: string; description: string; version: string; runtime: string; sdkVersion?: string; permissions: readonly string[]; downloadUrl: string; sha256: string; minOpenPetsVersion?: string }) {
  return { ...entry, releaseId: "release-1", category: "tools", tags: [], publisher: { id: "author", username: "author", displayName: "Author", publisherType: "community" }, iconUrl: null, heartCount: 0, ratingAverage: null, ratingCount: 0, downloadCount: 0, hearted: false, myRating: null, readme: "", screenshots: [], sourceUrl: null, homepageUrl: null, license: null, changelog: "", releases: [{ ...entry, id: "release-1", pluginId: entry.id, status: "approved" }] };
}

function addPlugin(store: PluginStateStore, patch: Partial<PluginStateRecord> = {}, data: unknown = manifest()): void {
  const id = patch.id ?? "plug";
  const installPath = patch.installPath ?? join(currentRootFromStore(store), id);
  const manifestPath = patch.manifestPath ?? writeManifest(installPath, data);
  store.upsertRecord({ id, version: patch.version ?? "1.0.0", manifestPath, installPath, source: patch.source ?? "local", bundled: patch.bundled, enabled: patch.enabled ?? true, approvedPermissions: patch.approvedPermissions ?? ["timer", "pet:speak"], config: patch.config ?? {}, brokenReason: patch.brokenReason });
}

function addCommandPlugin(store: PluginStateStore, userData: string, id: string, name: string, _commands: Array<{ id: string; title: string }>, patch: Partial<PluginStateRecord> = {}): void {
  const data = manifest({ id, permissions: ["timer", "pet:speak"] });
  data.name = name;
  const installPath = join(userData, "plugins", id);
  const manifestPath = writeManifest(installPath, data);
  store.upsertRecord({ id, version: "1.0.0", manifestPath, installPath, source: "catalog", enabled: patch.enabled ?? true, approvedPermissions: ["timer", "pet:speak"], config: {}, brokenReason: patch.brokenReason });
}

function currentRootFromStore(_store: PluginStateStore): string { return lastRoot; }

function manifest(patch: Partial<OpenPetsDeclarativePluginManifest> & { everyMinutes?: OpenPetsDeclarativePluginManifest["triggers"][number]["everyMinutes"] } = {}): OpenPetsJavascriptPluginManifest {
  return { manifestVersion: 3, id: patch.id ?? "plug", name: "Plug", version: patch.version ?? "1.0.0", runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0", entry: "index.js", permissions: (patch.permissions ?? ["timer", "pet:speak"]).map((permission) => permission === "timer" ? "schedule" : permission), configSchema: patch.configSchema };
}

function writeManifest(dir: string, data: unknown): string {
  mkdirSync(dir, { recursive: true });
  if (typeof data === "object" && data !== null && "entry" in data && data.entry === "index.js" && !existsSync(join(dir, "index.js"))) writeFileSync(join(dir, "index.js"), "export default {};\n");
  const path = join(dir, OPENPETS_PLUGIN_MANIFEST_FILENAME);
  writeFileSync(path, JSON.stringify(data), "utf8");
  return path;
}

// The approval dialog names the access worth knowing about and stays quiet about harmless permissions.
{
  const jsManifest = {
    manifestVersion: 3,
    id: "plug.access",
    name: "Access",
    version: "1.0.0",
    runtime: "javascript",
    sdkVersion: "4.0.0",
    minOpenPetsVersion: "5.0.0",
    entry: "index.js",
  } as const;

  const harmless = formatPluginAccessSummary({ ...jsManifest, permissions: ["pet:speak", "pet:pin", "schedule", "storage"] });
  assert.equal(harmless, "Needs no special access.");

  const opensLinks = formatPluginAccessSummary({ ...jsManifest, permissions: ["pet:speak", "system:openExternal"] });
  assert.match(opensLinks, /browser/, "opening web pages is disclosed even when the plugin has no network hosts");

  const connected = { ...jsManifest, network: { hosts: ["api.example.com"] } };
  const readOnlySummary = formatPluginAccessSummary({ ...connected, permissions: ["network"] });
  const writeSummary = formatPluginAccessSummary({ ...connected, permissions: ["network", "network:write"] });
  assert.doesNotMatch(readOnlySummary, /change data/);
  assert.match(writeSummary, /change data/, "an update that adds write access to the same hosts is visible");

  const full = formatPluginAccessSummary({
    ...jsManifest,
    permissions: ["pet:speak", "network", "network:write", "network:local", "auth", "voice:listen", "clipboard", "files", "ai"],
    network: { hosts: ["127.0.0.1:8765", "api.spotify.com", "lrclib.net"] },
    auth: { spotify: { scopes: ["user-read-playback-state"] } },
  });
  const lines = full.split("\n");
  assert.equal(lines.length, 8, "one line per kind of access, with no line for pet:speak");
  assert.match(full, /api\.spotify\.com, lrclib\.net/);
  assert.ok(lines.some((entry) => entry.includes("127.0.0.1:8765") && !entry.includes("api.spotify.com")), "local services are listed apart from internet hosts");
  assert.match(full, /Spotify \(user-read-playback-state\)/);
  assert.match(full, /microphone/);
  assert.match(full, /clipboard/);
  assert.doesNotMatch(full, /network:(write|local)|voice:listen|pet:speak/, "raw permission ids never reach the user");
}

// Regression test: PluginService.#log must forward to options.runtimeLogger when using a real PluginRuntime (which has no .log() method).
{
  const realRuntimeRoot = mkdtempSync(join(tmpdir(), "openpets-plugin-logger-"));
  const logged: Array<{ level: string; message: string; fields?: Record<string, unknown> }> = [];
  const service = new PluginService({
    userDataPath: realRuntimeRoot,
    petApi: {
      speak: () => undefined,
      moveBy: () => undefined,
      wander: () => undefined,
      moveToHome: () => undefined,
    },
    seedBundledPlugins: false,
    disableCatalog: true,
    runtimeLogger: (level, message, fields) => {
      logged.push({ level, message, fields });
    },
  });
  await service.start();
  const pickResult = await service.pickConfigSound("missing.plugin");
  assert.equal(pickResult.ok, false);
  await service.stop();
  rmSync(realRuntimeRoot, { recursive: true, force: true });
  assert.ok(
    logged.some((entry) => entry.level === "warn" && entry.message === "Plugin config sound pick unavailable."),
    "expected PluginService.#log to invoke options.runtimeLogger even without runtime.log()",
  );
}
