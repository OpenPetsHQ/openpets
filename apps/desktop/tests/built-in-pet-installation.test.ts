import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const globals = globalThis as typeof globalThis & { __builtInUserData?: string; __builtInAppPath?: string };
const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = { getVersion: () => "5.0.0", getPath: () => globalThis.__builtInUserData, getAppPath: () => globalThis.__builtInAppPath, isReady: () => true };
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
  export const getPetsRoot = () => join(globalThis.__builtInUserData, "pets");
  export const getInstalledPetDir = id => join(getPetsRoot(), id);
  export const getTeamPetDir = id => join(globalThis.__builtInUserData, "team-pets", id);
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
const builtIn = await import("../src/built-in-pet-installation.js");
const { builtInPet } = await import("../src/built-in-pet.js");
const { recoverPetInstallTransactions } = await import("../src/pet-install-transaction.js");
const { validateDesktopPetPackageAssets } = await import("../src/pet-atlas-validation.js");
const { validatePetPackageMetadata } = await import("@open-pets/pet-format/package");
const { resolveCompanionAppearance } = await import("@open-pets/pet-format/companion");
globals.__builtInAppPath = resolve(".");

// The bundled package is a complete, valid Motion pet under the built-in id.
const bundleDirectory = join(globals.__builtInAppPath, "assets", "built-in-pet");
const metadata: unknown = JSON.parse(readFileSync(join(bundleDirectory, "pet.json"), "utf8"));
const bundledPackage = validatePetPackageMetadata(metadata, builtInPet.id);
await validateDesktopPetPackageAssets(bundleDirectory, bundledPackage, { exactPackage: true });

// Changing between the bundled outfits keeps care and fetch available.
for (const outfitId of ["default", "amber-raincoat"]) {
  const { capabilities, held, fetch } = resolveCompanionAppearance({
    package: bundledPackage,
    outfitId,
    companionId: builtInPet.id,
    appearanceRevision: outfitId,
  });
  assert.ok(capabilities.actions.includes("eat") && capabilities.actions.includes("petted") && capabilities.actions.includes("error"), outfitId);
  assert.ok(capabilities.states.includes("resting") && capabilities.states.includes("speaking"), outfitId);
  assert.ok(held && fetch, outfitId);
}

async function startup(): Promise<void> {
  state.initializeAppState();
  await recoverPetInstallTransactions({ petsRoot: join(globals.__builtInUserData!, "pets") });
  await builtIn.ensureBuiltInPetInstalled();
  state.refreshInstalledPetAvailability();
}

async function profile(run: (root: string) => Promise<void>): Promise<void> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "openpets-built-in-")));
  globals.__builtInUserData = root;
  try {
    await run(root);
  } finally {
    state.releaseStartupInstallLock();
    rmSync(root, { recursive: true, force: true });
  }
}

// A fresh profile shows the Motion Hoodie Cat as its visible primary pet.
await profile(async (root) => {
  await startup();
  const snapshot = state.getAppStateSnapshot();
  assert.equal(snapshot.preferences.defaultPetId, builtInPet.id);
  assert.equal(snapshot.preferences.openDefaultPetOnLaunch, true);
  assert.ok(existsSync(join(root, "pets", builtInPet.id, "pet.json")));
});

// A matching manifest must not stop startup from repairing missing or damaged artwork.
await profile(async (root) => {
  await startup();
  const installed = join(root, "pets", builtInPet.id);
  const ball = join(installed, "ball.webp");
  rmSync(ball);
  state.releaseStartupInstallLock();
  await startup();
  const expectedBall = readFileSync(join(bundleDirectory, "ball.webp"));
  assert.deepEqual(readFileSync(ball), expectedBall);

  const damagedBall = Buffer.from(expectedBall);
  damagedBall[0] = 0;
  writeFileSync(ball, damagedBall);
  state.releaseStartupInstallLock();
  await startup();
  assert.deepEqual(readFileSync(ball), expectedBall);
  assert.throws(() => state.removePetState(builtInPet.id));
});

// A v4 user's Classic built-in becomes the Motion built-in and keeps its name and primary role.
await profile(async (root) => {
  const sourcePath = join(root, "openpets-state.json");
  const source = JSON.stringify({
    version: 1,
    preferences: { defaultPetId: "builtin", personality: { petName: "Tony" }, petWardrobePreferences: { builtin: { outfit: "weekend" } } },
    activity: { perPetActivityCounts: { builtin: 23 } },
    pets: { installed: [{ id: "builtin", displayName: "Hoodie Cat", builtIn: true, protected: true, installed: true }] },
  });
  writeFileSync(sourcePath, source);
  await startup();
  const snapshot = state.getAppStateSnapshot();
  assert.equal(snapshot.preferences.defaultPetId, builtInPet.id);
  assert.deepEqual(snapshot.pets.installed.map((pet) => pet.id), [builtInPet.id]);
  assert.equal(state.ensureCompanion(builtInPet.id).displayName, "Tony");
  assert.deepEqual(snapshot.activity.perPetActivityCounts, { [builtInPet.id]: 23 });
  assert.equal(snapshot.preferences.petWardrobePreferences?.builtin, undefined);
  assert.equal(readFileSync(sourcePath, "utf8"), source);
});
