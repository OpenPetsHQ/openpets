import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const userDataPath = mkdtempSync(join(tmpdir(), "openpets-auto-update-contracts-"));
const globals = globalThis as typeof globalThis & { __autoUpdateContractsUserData?: string };
globals.__autoUpdateContractsUserData = userDataPath;

const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = { getVersion: () => "5.0.0", getPath: () => globalThis.__autoUpdateContractsUserData, isReady: () => true };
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

try {
  const {
    getAppStateSnapshot,
    initializeAppState,
    releaseStartupInstallLock,
  } = await import("../../src/state/state-store.js");
  const { installPetState } = await import("../../src/state/installed-pets-state.js");
  const { updatePreferences } = await import("../../src/state/preferences-state.js");
  const { validatePreferencePatch } = await import("../../src/state/preference-patch.js");
  const { PluginStateStore } = await import("../../src/plugins/plugin-state.js");

  try {
    initializeAppState();
    const initialPrefs = getAppStateSnapshot().preferences;
    assert.equal(initialPrefs.autoUpdateApp, true);
    assert.equal(initialPrefs.autoUpdatePlugins, true);
    assert.equal(initialPrefs.autoUpdatePets, true);
    assert.equal(initialPrefs.appUpdateChannel, "stable");

    const patch = validatePreferencePatch({
      autoUpdateApp: false,
      autoUpdatePlugins: false,
      autoUpdatePets: false,
      appUpdateChannel: "beta",
    });
    assert.deepEqual(patch, {
      autoUpdateApp: false,
      autoUpdatePlugins: false,
      autoUpdatePets: false,
      appUpdateChannel: "beta",
    });
    assert.throws(() => validatePreferencePatch({ autoUpdateApp: "yes" }), /auto-update-app/);
    assert.throws(() => validatePreferencePatch({ autoUpdatePlugins: 1 }), /auto-update-plugins/);
    assert.throws(() => validatePreferencePatch({ autoUpdatePets: null }), /auto-update-pets/);
    assert.throws(() => validatePreferencePatch({ appUpdateChannel: "nightly" }), /app update channel/);

    updatePreferences(patch);
    const updatedPrefs = getAppStateSnapshot().preferences;
    assert.equal(updatedPrefs.autoUpdateApp, false);
    assert.equal(updatedPrefs.autoUpdatePlugins, false);
    assert.equal(updatedPrefs.autoUpdatePets, false);
    assert.equal(updatedPrefs.appUpdateChannel, "beta");

    const sha = "a".repeat(64);
    installPetState({
      id: "mochi",
      displayName: "Mochi",
      description: "Test pet",
      source: {
        kind: "catalog",
        catalogVersion: 2,
        zip: "https://zip.openpets.dev/pets/mochi/mochi.zip",
        preview: "https://openpets.dev/pets/mochi/thumb.webp",
        revision: 4,
        zipSha256: sha,
      },
    });

    releaseStartupInstallLock();
    initializeAppState();
    const persistedPet = getAppStateSnapshot().pets.installed.find((pet) => pet.id === "mochi");
    assert.ok(persistedPet?.source && "zip" in persistedPet.source);
    assert.equal(persistedPet.source.revision, 4);
    assert.equal(persistedPet.source.zipSha256, sha);

    const store = new PluginStateStore({ userDataPath });
    store.initialize();
    store.upsertRecord({
      id: "openpets.sample",
      version: "1.0.0",
      manifestPath: join(userDataPath, "plugins", "openpets.sample", "openpets.plugin.json"),
      installPath: join(userDataPath, "plugins", "openpets.sample"),
      source: "catalog",
      enabled: true,
      approvedPermissions: ["pet:speak"],
      config: {},
      update: {
        availableVersion: "1.1.0",
        checkedAt: "2026-12-11T12:00:00Z",
        pendingApproval: {
          version: "1.1.0",
          addedPermissions: ["network", "clipboard"],
          addedNetworkHosts: ["api.example.com", "api.example.com"],
          detectedAt: "2026-12-11T12:00:00Z",
        },
      },
    });
    const reloadedStore = new PluginStateStore({ userDataPath });
    const record = reloadedStore.read().plugins["openpets.sample"];
    assert.ok(record?.update?.pendingApproval);
    assert.equal(record.update.pendingApproval.version, "1.1.0");
    assert.deepEqual(record.update.pendingApproval.addedPermissions, ["network", "clipboard"]);
    assert.deepEqual(record.update.pendingApproval.addedNetworkHosts, ["api.example.com"]);
  } finally {
    releaseStartupInstallLock();
  }
} finally {
  rmSync(userDataPath, { recursive: true, force: true });
}

console.log("Auto-update Phase 0 contracts verified.");
