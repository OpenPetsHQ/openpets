import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";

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
    if (specifier === "./pet-paths.js" || specifier.endsWith("/pet-paths.js")) return { url: ${JSON.stringify(pathsMock)}, shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

const state = {
  ...(await import("../../src/state/state-store.js")),
  ...(await import("../../src/state/companions-state.js")),
  ...(await import("../../src/state/installed-pets-state.js")),
};
const builtIn = await import("../../src/pets/built-in-pet-installation.js");
const { installPet, removePet } = await import("../../src/pets/pet-installation.js");
const { builtInPet } = await import("../../src/pets/built-in-pet.js");
const { recoverPetInstallTransactions } = await import("../../src/pets/pet-install-transaction.js");
const { validateDesktopPetPackageAssets } = await import("../../src/pets/pet-atlas-validation.js");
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

async function createSyntheticBuiltInAppBundle(): Promise<{ readonly appPath: string; readonly bundleDirectory: string }> {
  const appPath = realpathSync(mkdtempSync(join(tmpdir(), "openpets-synthetic-app-")));
  const bundleDir = join(appPath, "assets", "built-in-pet");
  mkdirSync(join(bundleDir, "clips"), { recursive: true });

  const singleFrame = Buffer.alloc(16 * 16 * 4, 255);
  singleFrame[3] = 0;
  const twoFrames = Buffer.alloc(16 * 32 * 4, 255);
  twoFrames[3] = 0;
  for (let offset = 16 * 16 * 4; offset < twoFrames.length; offset += 4) twoFrames[offset] = 0;
  twoFrames[16 * 16 * 4 + 3] = 0;

  const [clipBytes, thumbBytes, ballBytes] = await Promise.all([
    sharp(twoFrames, { raw: { width: 16, height: 32, channels: 4, pageHeight: 16 } })
      .webp({ loop: 0, delay: [100, 120] })
      .toBuffer(),
    sharp(singleFrame, { raw: { width: 16, height: 16, channels: 4 } })
      .webp()
      .toBuffer(),
    sharp(singleFrame, { raw: { width: 16, height: 16, channels: 4 } })
      .webp()
      .toBuffer(),
  ]);

  writeFileSync(join(bundleDir, "clips", "idle.webp"), clipBytes);
  writeFileSync(join(bundleDir, "thumbnail.webp"), thumbBytes);
  writeFileSync(join(bundleDir, "ball.webp"), ballBytes);

  writeFileSync(join(bundleDir, "pet.json"), `${JSON.stringify({
    format: "motion",
    version: 2,
    id: builtInPet.id,
    displayName: "Hoodie Cat",
    description: "Synthetic built-in test package.",
    geometry: { width: 16, height: 16, pixelsPerUnit: 1, footAnchor: { x: 8, y: 16 } },
    clips: { idle: { file: "clips/idle.webp", frames: 2 } },
    animations: {
      idle: { play: "loop", loop: "idle" },
      "idle-once": { play: "once", clip: "idle" },
    },
    bindings: {
      idle: [{ animation: "idle" }],
      movement: { left: "idle", right: "idle" },
      fetch: {
        pickup: "idle-once",
        carryLeft: "idle",
        carryRight: "idle",
        release: "idle-once",
        ball: {
          file: "ball.webp",
          width: 16,
          height: 16,
          pickup: { x: 8, y: 8 },
          release: { x: 8, y: 8 },
        },
      },
    },
  }, null, 2)}\n`, "utf8");

  return { appPath, bundleDirectory: bundleDir };
}

const syntheticApp = await createSyntheticBuiltInAppBundle();
globals.__builtInAppPath = syntheticApp.appPath;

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

try {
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
    const expectedBall = readFileSync(join(syntheticApp.bundleDirectory, "ball.webp"));
    assert.deepEqual(readFileSync(ball), expectedBall);

    const damagedBall = Buffer.from(expectedBall);
    damagedBall[0] = 0;
    writeFileSync(ball, damagedBall);
    state.releaseStartupInstallLock();
    await startup();
    assert.deepEqual(readFileSync(ball), expectedBall);
  });

  const dog = { id: "dog", displayName: "Dog" };
  const installedIds = (): string[] => state.getAppStateSnapshot().pets.installed.map((pet) => pet.id);
  const restart = async (): Promise<void> => {
    state.releaseStartupInstallLock();
    await startup();
  };
  const addDog = (root: string): void => {
    cpSync(syntheticApp.bundleDirectory, join(root, "pets", dog.id), { recursive: true });
    const manifestPath = join(root, "pets", dog.id, "pet.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
    writeFileSync(manifestPath, JSON.stringify({ ...manifest, id: dog.id, displayName: dog.displayName }));
    state.upsertPetState(dog);
  };

  // A removed built-in pet stays away over restarts and artwork updates, until the user adds it back.
  await profile(async (root) => {
    await startup();
    await assert.rejects(() => removePet(builtInPet.id), /only pet/);
    addDog(root);
    await removePet(builtInPet.id);
    assert.deepEqual(installedIds(), [dog.id]);
    assert.equal(state.getAppStateSnapshot().preferences.defaultPetId, dog.id);

    const ball = join(root, "pets", builtInPet.id, "ball.webp");
    rmSync(ball);
    await restart();
    assert.deepEqual(installedIds(), [dog.id]);
    assert.ok(existsSync(ball), "its files are kept ready");
    assert.throws(() => state.removePetState(dog.id), /only pet/);

    await installPet(builtInPet.id);
    await restart();
    assert.deepEqual(installedIds(), [builtInPet.id, dog.id]);
    assert.equal(state.getAppStateSnapshot().preferences.defaultPetId, dog.id);
  });

  // When the last other pet breaks, the built-in pet returns so there is always one that works.
  await profile(async (root) => {
    await startup();
    addDog(root);
    await removePet(builtInPet.id);
    state.markPetBroken(dog.id, "Artwork is missing.");
    assert.ok(installedIds().includes(builtInPet.id));
    assert.equal(state.getAppStateSnapshot().preferences.defaultPetId, builtInPet.id);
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
} finally {
  rmSync(syntheticApp.appPath, { recursive: true, force: true });
}
