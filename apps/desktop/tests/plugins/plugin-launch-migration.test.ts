import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { migratePluginConfig } from "../../src/plugins/plugin-config-migration.js";
import { PluginService } from "../../src/plugins/plugin-service.js";
import type { OpenPetsPluginManifest } from "../../src/plugins/plugin-manifest.js";
import type { PluginStateRecord } from "../../src/plugins/plugin-state.js";

const nextManifest = JSON.parse(await readFile(resolve("../../plugins/official/openpets.launch-buddy/openpets.plugin.json"), "utf8")) as OpenPetsPluginManifest;

function record(root: string, config: Record<string, unknown>): PluginStateRecord {
  const installPath = join(root, "plugins-dev", "openpets.launch-buddy");
  return {
    id: "openpets.launch-buddy", version: "1.0.0", source: "local",
    installPath, manifestPath: join(installPath, "openpets.plugin.json"), sourcePath: join(root, "source"),
    manifestVersion: 3, runtime: "javascript", sdkVersion: "3.0.0", enabled: false,
    approvedPermissions: [], config,
  };
}

test("Launch Buddy migration maps each prior selection and preserves other settings", () => {
  for (const [old, action] of Object.entries({ waving: "greet", celebrating: "celebrate", success: "acknowledge", none: "none", thinking: "none" })) {
    const previous = record("/profile", { reaction: old, enabled: true, soundEnabled: true, customMessage: "saved" });
    const migrated = migratePluginConfig(previous, nextManifest);
    assert.deepEqual(migrated.config, { action, enabled: true, soundEnabled: true, customMessage: "saved" });
    const retried = migratePluginConfig({ ...previous, version: "2.0.0", config: migrated.config }, nextManifest);
    assert.deepEqual(retried.config, migrated.config);
  }
});

test("incompatible replacement preserves old record and retry commits migration once", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "openpets-launch-migration-")));
  try {
    const source = join(root, "source");
    await cp(resolve("../../plugins/official/openpets.launch-buddy"), source, { recursive: true });
    const sourceManifestPath = join(source, "openpets.plugin.json");
    const original = await readFile(sourceManifestPath, "utf8");
    const bad = JSON.parse(original);
    bad.sdkVersion = "3.0.0";
    await writeFile(sourceManifestPath, JSON.stringify(bad));
    const service = new PluginService({
      userDataPath: root, currentAppVersion: "5.0.0", seedBundledPlugins: false, disableCatalog: true,
      petApi: { speak() {}, moveBy() {}, wander() {}, moveToHome() {} },
    });
    await service.start();
    const previous = record(root, { reaction: "thinking", enabled: true, soundEnabled: true, customMessage: "saved" });
    await mkdir(previous.installPath, { recursive: true });
    await writeFile(previous.manifestPath, "previous manifest");
    service.stateStore.upsertRecord(previous);
    assert.equal((await service.loadLocalPath(source, { autoApprove: true })).ok, false);
    const failedReload = service.stateStore.getRecord(previous.id)!;
    const { lastReloadError, ...unchangedRecord } = failedReload;
    assert.deepEqual(unchangedRecord, previous);
    assert.match(lastReloadError ?? "", /older OpenPets SDK/);
    assert.equal(await readFile(previous.manifestPath, "utf8"), "previous manifest");

    await writeFile(sourceManifestPath, original);
    assert.equal((await service.loadLocalPath(source, { autoApprove: true })).ok, true);
    const updated = service.stateStore.getRecord(previous.id)!;
    assert.equal(updated.enabled, false);
    assert.deepEqual(updated.config, { action: "none", enabled: true, soundEnabled: true, customMessage: "saved" });
    assert.equal((await service.loadLocalPath(source, { autoApprove: true })).ok, true);
    assert.deepEqual(service.stateStore.getRecord(previous.id)?.config, updated.config);
    await service.stop();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("bundled replacement migrates existing choices and survives repeated seeding", async () => {
  const root = await mkdtemp(join(tmpdir(), "openpets-launch-bundled-"));
  try {
    const sourceRoot = join(root, "bundled");
    await mkdir(sourceRoot);
    await cp(resolve("../../plugins/official/openpets.launch-buddy"), join(sourceRoot, "openpets.launch-buddy"), { recursive: true });
    const service = new PluginService({
      userDataPath: root, currentAppVersion: "5.0.0", seedBundledPlugins: false,
      bundledPluginSourceDirs: [sourceRoot], disableCatalog: true,
      petApi: { speak() {}, moveBy() {}, wander() {}, moveToHome() {} },
    });
    await service.start();
    const local = record(root, { reaction: "success", enabled: true, soundEnabled: false });
    const installPath = join(root, "plugins", local.id);
    await mkdir(installPath, { recursive: true });
    service.stateStore.upsertRecord({
      ...local, source: "catalog", sourcePath: undefined, bundled: true,
      installPath, manifestPath: join(installPath, "openpets.plugin.json"),
    });
    await service.seedBundledPlugins();
    assert.deepEqual(service.stateStore.getRecord(local.id)?.config, { action: "acknowledge", enabled: true, soundEnabled: false });
    await service.seedBundledPlugins();
    assert.deepEqual(service.stateStore.getRecord(local.id)?.config, { action: "acknowledge", enabled: true, soundEnabled: false });
    await service.stop();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
