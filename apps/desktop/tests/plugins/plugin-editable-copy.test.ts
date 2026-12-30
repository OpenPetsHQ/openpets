import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { PluginService } from "../../src/plugins/plugin-service.js";
import { PluginStateStore } from "../../src/plugins/plugin-state.js";

const pluginId = "openpets.water";

function setup() {
  const root = mkdtempSync(join(tmpdir(), "openpets-plugin-copy-"));
  const userDataPath = join(root, "user-data");
  const copiesFolder = join(root, "openpets-plugins");
  const installPath = join(userDataPath, "plugins", pluginId);
  mkdirSync(join(installPath, "assets"), { recursive: true });
  mkdirSync(join(installPath, "locales"), { recursive: true });
  const manifestPath = join(installPath, "openpets.plugin.json");
  writeFileSync(manifestPath, JSON.stringify({
    manifestVersion: 3,
    id: pluginId,
    name: "$t:plugin.name",
    version: "2.3.0",
    runtime: "javascript",
    sdkVersion: "4.0.0",
    minOpenPetsVersion: "5.0.0",
    entry: "index.js",
    assets: { icons: { drop: "assets/drop.svg" } },
    permissions: ["pet:speak"],
  }));
  writeFileSync(join(installPath, "index.js"), "export default {};\n");
  writeFileSync(join(installPath, "assets", "drop.svg"), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  writeFileSync(join(installPath, "locales", "en.json"), JSON.stringify({ "plugin.name": "Water" }));
  writeFileSync(join(installPath, "LICENSE"), "MIT");

  const stateStore = new PluginStateStore({ userDataPath });
  stateStore.initialize();
  stateStore.upsertRecord({
    id: pluginId,
    version: "2.3.0",
    source: "catalog",
    bundled: true,
    installPath,
    manifestPath,
    manifestVersion: 3,
    runtime: "javascript",
    sdkVersion: "4.0.0",
    enabled: true,
    approvedPermissions: ["pet:speak"],
    config: { cups: 8 },
  });
  const runtime = {
    reloadPlugin: async () => undefined,
    getPublicState: () => ({ commands: [] }),
  };
  const service = new PluginService({
    userDataPath,
    stateStore,
    runtime: runtime as never,
    currentAppVersion: "5.0.0",
    editableCopiesFolder: copiesFolder,
    confirmPermissions: async () => {
      throw new Error("The user already approved this plugin.");
    },
  });
  return { service, stateStore, copiesFolder, installPath };
}

test("editing an installed plugin replaces it with an editable copy that can be undone", async () => {
  const { service, stateStore, copiesFolder, installPath } = setup();

  const result = await service.createEditableCopy(pluginId);

  assert.equal(result.ok, true);
  const record = stateStore.getRecord(pluginId);
  assert.equal(record?.source, "local");
  assert.deepEqual(record?.config, { cups: 8 });
  const folder = record?.sourcePath ?? "";
  assert.equal(folder.endsWith(join("openpets-plugins", "water")), true);
  for (const file of ["index.js", "assets/drop.svg", "locales/en.json", "LICENSE", "package.json"]) {
    assert.equal(existsSync(join(folder, file)), true, file);
  }

  assert.equal((await service.stopLocalOverride(pluginId)).ok, true);
  assert.equal(stateStore.getRecord(pluginId)?.installPath, installPath);
  assert.equal(existsSync(join(copiesFolder, "water", "index.js")), true, "the user's edits are kept");

  // Editing again must not write over the earlier edits.
  assert.equal((await service.createEditableCopy(pluginId)).ok, true);
  assert.notEqual(stateStore.getRecord(pluginId)?.sourcePath, folder);
});

test("a separate version runs beside the original under its own id and name", async () => {
  const { service, stateStore } = setup();

  const first = await service.createEditableCopy(pluginId, { separateName: "Tea Time" });
  const second = await service.createEditableCopy(pluginId, { separateName: "Tea Time" });

  assert.ok(first.ok && first.pluginId && second.ok && second.pluginId);
  assert.notEqual(first.pluginId, second.pluginId);
  assert.equal(stateStore.getRecord(pluginId)?.source, "catalog");
  const folder = stateStore.getRecord(first.pluginId)?.sourcePath ?? "";
  const manifest = JSON.parse(readFileSync(join(folder, "openpets.plugin.json"), "utf8"));
  assert.equal(manifest.id, first.pluginId);
  assert.equal(manifest.name, "Tea Time");
});

test("a separate version accepts names without Latin letters", async () => {
  const { service } = setup();
  const result = await service.createEditableCopy(pluginId, { separateName: "お茶の時間" });
  assert.equal(result.ok, true);
});

test("a plugin the catalog switched off cannot come back as a copy", async () => {
  const { service, stateStore, copiesFolder } = setup();
  const record = stateStore.getRecord(pluginId);
  assert.ok(record);
  stateStore.upsertRecord({ ...record, catalogDisabled: true, enabled: false });

  assert.equal((await service.createEditableCopy(pluginId)).ok, false);
  assert.equal(existsSync(copiesFolder), false);
});
