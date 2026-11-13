import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const globals = globalThis as typeof globalThis & { __starterUserData?: string; __starterAppPath?: string };
const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = { getVersion: () => "5.0.0", getPath: () => globalThis.__starterUserData, getAppPath: () => globalThis.__starterAppPath, isReady: () => true };
  export const net = {};
  export const powerMonitor = { on: () => {}, getSystemIdleTime: () => 0 };
  export const screen = { on: () => {}, getAllDisplays: () => [] };
  export const shell = { openPath: async () => "" };
  export default { app, net, powerMonitor, screen, shell };
`)}`;
const pathsMock = `data:text/javascript,${encodeURIComponent(`
  import { join, resolve, sep } from "node:path";
  export function assertSafePetId(id) {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) || id === "builtin") throw new Error("Invalid pet id");
  }
  export const getPetsRoot = () => join(globalThis.__starterUserData, "pets");
  export const getInstalledPetDir = id => join(getPetsRoot(), id);
  export const getTeamPetDir = id => join(globalThis.__starterUserData, "team-pets", id);
  export const getPetDir = (id, source) => source === "team" ? getTeamPetDir(id) : getInstalledPetDir(id);
  export function assertInsideRoot(root, target) {
    if (!resolve(target).startsWith(resolve(root) + sep)) throw new Error("Outside root");
  }
`)}`;
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    if (specifier === "./pet-paths.js") return { url: ${JSON.stringify(pathsMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

const state = await import("../src/app-state.js");
const install = await import("../src/pet-installation.js");
const starter = await import("../src/offline-starter.js");
const { recoverPetInstallTransactions } = await import("../src/pet-install-transaction.js");
const { validateDesktopPetPackageAssets } = await import("../src/pet-atlas-validation.js");
const { validatePetPackageMetadata } = await import("@open-pets/pet-format/package");
globals.__starterAppPath = resolve(".");

const starterDirectory = join(globals.__starterAppPath, "assets", "v5-starter");
const metadata: unknown = JSON.parse(readFileSync(join(starterDirectory, "pet.json"), "utf8"));
await validateDesktopPetPackageAssets(starterDirectory, validatePetPackageMetadata(metadata, starter.offlineStarterPetId), { exactPackage: true });

async function startup(): Promise<void> {
  state.initializeAppState();
  await recoverPetInstallTransactions({ petsRoot: join(globals.__starterUserData!, "pets") });
  state.refreshInstalledPetAvailability();
}

async function profile(run: (root: string) => Promise<void>): Promise<void> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "openpets-starter-")));
  globals.__starterUserData = root;
  try {
    await run(root);
  } finally {
    state.releaseStartupInstallLock();
    rmSync(root, { recursive: true, force: true });
  }
}

await profile(async () => {
  await startup();
  assert.equal(state.getAppStateSnapshot().starterPetInitialization, "pending");
  await Promise.all([starter.initializeOfflineStarter(), starter.initializeOfflineStarter()]);
  const snapshot = state.getAppStateSnapshot();
  assert.equal(snapshot.preferences.defaultPetId, starter.offlineStarterPetId);
  assert.equal(snapshot.starterPetInitialization, "complete");
  assert.equal(snapshot.companions.companions.filter((item) => item.petId === starter.offlineStarterPetId).length, 1);
});

// A transaction committed before completion is resumed without replacement or a second identity.
await profile(async () => {
  await startup();
  const source = join(globals.__starterAppPath!, "assets", "v5-starter");
  await install.installPetFromFolderWithResult(source, starter.offlineStarterPetId);
  const id = state.ensureCompanion(starter.offlineStarterPetId).id;
  state.releaseStartupInstallLock();
  await startup();
  assert.equal(state.getAppStateSnapshot().starterPetInitialization, "pending");
  await Promise.all([starter.initializeOfflineStarter(), starter.initializeOfflineStarter()]);
  assert.equal(state.getAppStateSnapshot().preferences.defaultPetId, starter.offlineStarterPetId);
  assert.equal(state.ensureCompanion(starter.offlineStarterPetId).id, id);
  assert.equal(state.getAppStateSnapshot().starterPetInitialization, "complete");
  state.setDefaultPet("builtin");
  state.releaseStartupInstallLock();
  await startup();
  await starter.initializeOfflineStarter();
  assert.equal(state.getAppStateSnapshot().preferences.defaultPetId, "builtin");
  state.removePetState(starter.offlineStarterPetId);
  state.releaseStartupInstallLock();
  await startup();
  await starter.initializeOfflineStarter();
  assert.equal(state.getAppStateSnapshot().pets.installed.some((pet) => pet.id === starter.offlineStarterPetId), false);
});

// A Pass 2 fresh-origin profile has no starter intent even after years of use.
await profile(async (root) => {
  await startup();
  const source = join(root, "existing-pet-source");
  cpSync(starterDirectory, source, { recursive: true });
  const metadataPath = join(source, "pet.json");
  const oldPet = JSON.parse(readFileSync(metadataPath, "utf8")) as Record<string, unknown>;
  writeFileSync(metadataPath, JSON.stringify({ ...oldPet, id: "existing-pet" }));
  await install.installPetFromFolderWithResult(source, "existing-pet");
  const existing = state.ensureCompanion("existing-pet");
  const builtin = state.ensureCompanion("builtin");
  state.setPrimaryCompanion(existing.id);
  state.updateCompanion(existing.id, { visible: false, displayName: "My companion" });
  state.updateCompanion(builtin.id, { visible: true });
  state.updatePreferences({ appearanceTheme: "dark", petScale: 1.5 });
  state.releaseStartupInstallLock();

  const statePath = join(root, "domain-v5", "openpets-state.json");
  const persisted = JSON.parse(readFileSync(statePath, "utf8")) as Record<string, unknown>;
  delete persisted.starterPetInitialization;
  writeFileSync(statePath, JSON.stringify(persisted));
  await startup();
  const before = state.getAppStateSnapshot();
  assert.equal(before.starterPetInitialization, undefined);
  await starter.initializeOfflineStarter();
  const after = state.getAppStateSnapshot();
  assert.equal(after.starterPetInitialization, "complete");
  assert.deepEqual(after.companions, before.companions);
  assert.deepEqual(after.preferences, before.preferences);
  assert.deepEqual(after.pets, before.pets);
  assert.equal(after.companions.primaryCompanionId, existing.id);
  assert.equal(after.companions.companions.find((item) => item.id === existing.id)?.visible, false);
  assert.equal(after.companions.companions.find((item) => item.id === builtin.id)?.visible, true);
  assert.equal(after.pets.installed.some((pet) => pet.id === starter.offlineStarterPetId), false);
  state.releaseStartupInstallLock();
  await startup();
  await starter.initializeOfflineStarter();
  assert.deepEqual(state.getAppStateSnapshot().companions, before.companions);
});

// An imported user's original primary and source are untouched.
await profile(async (root) => {
  const sourcePath = join(root, "openpets-state.json");
  const source = JSON.stringify({ version: 1, preferences: { defaultPetId: "builtin" }, pets: { installed: [{ id: "builtin", displayName: "Hoodie Cat", builtIn: true, protected: true, installed: true }] } });
  writeFileSync(sourcePath, source);
  await startup();
  await starter.initializeOfflineStarter();
  assert.equal(state.getAppStateSnapshot().starterPetInitialization, undefined);
  assert.equal(state.getAppStateSnapshot().preferences.defaultPetId, "builtin");
  assert.equal(state.getAppStateSnapshot().pets.installed.length, 1);
  assert.equal(readFileSync(sourcePath, "utf8"), source);
});
