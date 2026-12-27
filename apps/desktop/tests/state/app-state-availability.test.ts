import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";

const globals = globalThis as typeof globalThis & { __availabilityUserData?: string };
const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = { getVersion: () => "4.1.0", getPath: () => globalThis.__availabilityUserData, isReady: () => true };
  export const net = {};
  export const powerMonitor = { on: () => {}, getSystemIdleTime: () => 0 };
  export const screen = { on: () => {}, getAllDisplays: () => [] };
  export const shell = { openPath: async () => "" };
  export default { app, net, powerMonitor, screen, shell };
`)}`;
const pathsMock = `data:text/javascript,${encodeURIComponent(`
  import { join } from "node:path";
  export function assertSafePetId(id) {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) || id === "builtin") throw new Error("Invalid installed pet id");
  }
  export const getInstalledPetDir = id => join(globalThis.__availabilityUserData, "pets", id);
  export const getTeamPetDir = id => join(globalThis.__availabilityUserData, "team-pets", id);
  export const getPetDir = getInstalledPetDir;
  export const getPetsRoot = () => join(globalThis.__availabilityUserData, "pets");
  export function assertInsideRoot() {}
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
  ...(await import("../../src/state/preferences-state.js")),
  ...(await import("../../src/state/installed-pets-state.js")),
  ...(await import("../../src/state/companions-state.js")),
};
const { recoverPetInstallTransactions } = await import("../../src/pets/pet-install-transaction.js");
const builtin = { id: "builtin", displayName: "Hoodie Cat", builtIn: true, protected: true, installed: true };

async function withProfile(run: (directory: string, sourcePath: string) => void | Promise<void>): Promise<void> {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "openpets-availability-")));
  globals.__availabilityUserData = directory;
  const sourcePath = join(directory, "openpets-state.json");
  try {
    await run(directory, sourcePath);
  } finally {
    state.releaseStartupInstallLock();
    rmSync(directory, { recursive: true, force: true });
  }
}

// A previously configured command can be unavailable at import and remain configured.
await withProfile((directory, sourcePath) => {
  const missing = join(directory, "removed-node");
  const source = JSON.stringify({ version: 1, preferences: { defaultPetId: "builtin", nodeCommandPath: missing }, pets: { installed: [builtin] } });
  writeFileSync(sourcePath, source);
  state.initializeAppState();
  assert.equal(state.getAppStateSnapshot().preferences.nodeCommandPath, missing);
  assert.equal(state.getAppStateSnapshot().preferences.speechBubblesEnabled, true);
  assert.equal(readFileSync(sourcePath, "utf8"), source);
  assert.throws(() => state.updatePreferences({ nodeCommandPath: join(directory, "other-missing") }), /unavailable/);
});

// The speech-bubble preference survives V1 normalization and a persisted restart.
await withProfile((_directory, sourcePath) => {
  writeFileSync(sourcePath, JSON.stringify({
    version: 1,
    preferences: { defaultPetId: "builtin", speechBubblesEnabled: false },
    pets: { installed: [builtin] },
  }));
  state.initializeAppState();
  assert.equal(state.getAppStateSnapshot().preferences.speechBubblesEnabled, false);

  state.updatePreferences({ speechBubblesEnabled: true });
  state.updatePreferences({ speechBubblesEnabled: false });
  state.releaseStartupInstallLock();
  state.initializeAppState();
  assert.equal(state.getAppStateSnapshot().preferences.speechBubblesEnabled, false);
});

// A command disappearing after import must not invalidate the committed domain.
await withProfile((directory, sourcePath) => {
  const executable = join(directory, "node");
  writeFileSync(executable, "node");
  writeFileSync(sourcePath, JSON.stringify({ version: 1, preferences: { defaultPetId: "builtin", nodeCommandPath: executable }, pets: { installed: [builtin] } }));
  state.initializeAppState();
  state.releaseStartupInstallLock();
  rmSync(executable);
  state.initializeAppState();
  assert.equal(state.getAppStateSnapshot().preferences.nodeCommandPath, executable);
  state.updatePreferences({ onboardingCompleted: true });
  assert.equal(state.getAppStateSnapshot().preferences.nodeCommandPath, executable);
});

// A staged replacement can leave the installed folder absent until journal recovery.
await withProfile(async (directory, sourcePath) => {
  const dog = { id: "dog", displayName: "Dog", builtIn: false, protected: false, installed: true, broken: true, brokenReason: "previous diagnosis" };
  const source = JSON.stringify({ version: 1, preferences: { defaultPetId: "dog" }, pets: { installed: [builtin, dog] } });
  writeFileSync(sourcePath, source);
  const petsRoot = join(directory, "pets");
  const candidate = ".openpets-pet-candidate-dog-abcdef";
  const backup = ".openpets-pet-backup-dog-0123456789abcdef0123456789abcdef";
  const transaction = join(petsRoot, ".openpets-pet-transactions", "tx-dog-44444444444444444444444444444444");
  mkdirSync(join(petsRoot, backup), { recursive: true, mode: 0o700 });
  mkdirSync(join(petsRoot, candidate), { mode: 0o700 });
  mkdirSync(transaction, { recursive: true, mode: 0o700 });
  writeFileSync(join(petsRoot, backup, "pet.json"), JSON.stringify({ spritesheetPath: "spritesheet.webp" }), { mode: 0o600 });
  writeFileSync(join(petsRoot, backup, "spritesheet.webp"), "sprite", { mode: 0o600 });
  writeFileSync(join(transaction, "journal.json"), JSON.stringify({
    version: 1, phase: "backup-created", petId: "dog", finalBasename: "dog",
    candidateBasename: candidate, backupBasename: backup, hadFinal: true,
  }), { mode: 0o600 });
  state.initializeAppState();
  assert.equal(state.getAppStateSnapshot().preferences.defaultPetId, "dog");
  assert.equal(state.getAppStateSnapshot().pets.installed.find((pet) => pet.id === "dog")?.brokenReason, "previous diagnosis");
  state.updatePreferences({ onboardingCompleted: true });
  assert.equal(state.getAppStateSnapshot().preferences.defaultPetId, "dog");
  const petDir = join(petsRoot, "dog");
  const warnings: string[] = [];
  await recoverPetInstallTransactions({ petsRoot, onWarning: ({ message }) => warnings.push(message) });
  assert.deepEqual(warnings, []);
  state.refreshInstalledPetAvailability();
  assert.equal(state.getAppStateSnapshot().pets.installed.find((pet) => pet.id === "dog")?.broken, undefined);
  assert.equal(state.getAppStateSnapshot().preferences.defaultPetId, "dog");
  assert.equal(readFileSync(sourcePath, "utf8"), source);
  rmSync(petDir, { recursive: true });
  state.refreshInstalledPetAvailability();
  assert.equal(state.getAppStateSnapshot().pets.installed.find((pet) => pet.id === "dog")?.broken, true);
  assert.equal(state.getAppStateSnapshot().preferences.defaultPetId, "hoodie-cat-motion");
});

// An unsafe or invalid legacy command path is dropped during import rather than locking the user out.
await withProfile((_directory, sourcePath) => {
  const source = JSON.stringify({ version: 1, preferences: { defaultPetId: "builtin", nodeCommandPath: "relative\nunsafe" }, pets: { installed: [builtin] } });
  writeFileSync(sourcePath, source);
  state.initializeAppState();
  assert.equal(state.getAppStateSnapshot().preferences.nodeCommandPath, undefined);
  assert.equal(readFileSync(sourcePath, "utf8"), source);
});

// Corrupt legacy state with installed pets on disk recovers and rediscovers pets after install recovery.
await withProfile(async (directory, sourcePath) => {
  writeFileSync(sourcePath, "{not valid json");
  const petsRoot = join(directory, "pets");
  mkdirSync(petsRoot, { mode: 0o700 });
  const foxDir = join(petsRoot, "fox");
  mkdirSync(foxDir, { mode: 0o700 });
  writeFileSync(join(foxDir, "pet.json"), JSON.stringify({ displayName: "Fox", spritesheetPath: "spritesheet.webp" }));
  writeFileSync(join(foxDir, "spritesheet.webp"), "fake-webp");
  // Simulate an uncommitted first-time install promoted right before a crash.
  const ghostDir = join(petsRoot, "ghost");
  const ghostTx = join(petsRoot, ".openpets-pet-transactions", "tx-ghost-55555555555555555555555555555555");
  mkdirSync(ghostDir, { mode: 0o700 });
  mkdirSync(ghostTx, { recursive: true, mode: 0o700 });
  writeFileSync(join(ghostDir, "pet.json"), JSON.stringify({ displayName: "Ghost", spritesheetPath: "spritesheet.webp" }), { mode: 0o600 });
  writeFileSync(join(ghostDir, "spritesheet.webp"), "fake-webp", { mode: 0o600 });
  writeFileSync(join(ghostTx, "journal.json"), JSON.stringify({
    version: 1, phase: "promoted", petId: "ghost", finalBasename: "ghost",
    candidateBasename: ".openpets-pet-candidate-ghost-abcdef",
    backupBasename: ".openpets-pet-backup-ghost-0123456789abcdef0123456789abcdef",
    hadFinal: false,
  }), { mode: 0o600 });

  state.initializeAppState();
  await recoverPetInstallTransactions({ petsRoot });
  state.refreshInstalledPetAvailability();
  assert.ok(state.getAppStateSnapshot().pets.installed.some((pet) => pet.id === "fox" && pet.displayName === "Fox" && !pet.broken));
  assert.equal(state.getAppStateSnapshot().pets.installed.some((pet) => pet.id === "ghost"), false);
  assert.equal(readFileSync(sourcePath, "utf8"), "{not valid json");
});

// Parseable legacy state that drops an unidentifiable pet entry still rediscovers intact pets on disk.
await withProfile(async (directory, sourcePath) => {
  const source = JSON.stringify({
    version: 1,
    preferences: { defaultPetId: "builtin" },
    pets: { installed: [builtin, null] },
  });
  writeFileSync(sourcePath, source);
  const petsRoot = join(directory, "pets");
  mkdirSync(petsRoot, { mode: 0o700 });
  const foxDir = join(petsRoot, "fox");
  mkdirSync(foxDir, { mode: 0o700 });
  writeFileSync(join(foxDir, "pet.json"), JSON.stringify({ displayName: "Fox", spritesheetPath: "spritesheet.webp" }), { mode: 0o600 });
  writeFileSync(join(foxDir, "spritesheet.webp"), "fake-webp", { mode: 0o600 });

  state.initializeAppState();
  await recoverPetInstallTransactions({ petsRoot });
  state.refreshInstalledPetAvailability();
  assert.ok(state.getAppStateSnapshot().pets.installed.some((pet) => pet.id === "fox" && pet.displayName === "Fox" && !pet.broken));
  assert.equal(readFileSync(sourcePath, "utf8"), source);
});

// Interrupted startup after recovery finishes disk pet rediscovery on the next launch.
await withProfile(async (directory, sourcePath) => {
  writeFileSync(sourcePath, "{not valid json");
  const petsRoot = join(directory, "pets");
  mkdirSync(petsRoot, { mode: 0o700 });
  const foxDir = join(petsRoot, "fox");
  mkdirSync(foxDir, { mode: 0o700 });
  writeFileSync(join(foxDir, "pet.json"), JSON.stringify({ displayName: "Fox", spritesheetPath: "spritesheet.webp" }), { mode: 0o600 });
  writeFileSync(join(foxDir, "spritesheet.webp"), "fake-webp", { mode: 0o600 });

  // First launch recovers state, writes marker, then exits before refreshInstalledPetAvailability().
  state.initializeAppState();
  state.releaseStartupInstallLock();

  // Second launch opens committed v5 state (recovered: false) and still completes pet rediscovery.
  state.initializeAppState();
  await recoverPetInstallTransactions({ petsRoot });
  state.refreshInstalledPetAvailability();
  assert.ok(state.getAppStateSnapshot().pets.installed.some((pet) => pet.id === "fox" && pet.displayName === "Fox" && !pet.broken));
});

// Pets with an unresolved (damaged) install transaction are skipped and keep rediscovery pending.
await withProfile(async (directory, sourcePath) => {
  writeFileSync(sourcePath, "{not valid json");
  const petsRoot = join(directory, "pets");
  mkdirSync(petsRoot, { mode: 0o700 });
  const pendingDir = join(petsRoot, "pendingpet");
  const pendingTx = join(petsRoot, ".openpets-pet-transactions", "tx-pendingpet-66666666666666666666666666666666");
  mkdirSync(pendingDir, { mode: 0o700 });
  mkdirSync(pendingTx, { recursive: true, mode: 0o700 });
  writeFileSync(join(pendingDir, "pet.json"), JSON.stringify({ displayName: "Pending", spritesheetPath: "spritesheet.webp" }), { mode: 0o600 });
  writeFileSync(join(pendingDir, "spritesheet.webp"), "fake-webp", { mode: 0o600 });
  writeFileSync(join(pendingTx, "journal.json"), "{corrupt journal", { mode: 0o600 });

  state.initializeAppState();
  await recoverPetInstallTransactions({ petsRoot });
  state.refreshInstalledPetAvailability();
  assert.equal(state.getAppStateSnapshot().pets.installed.some((pet) => pet.id === "pendingpet"), false);

  // Once the unresolved transaction is cleared, a subsequent restart finishes rediscovering the pet.
  rmSync(pendingTx, { recursive: true, force: true });
  state.releaseStartupInstallLock();
  state.initializeAppState();
  state.refreshInstalledPetAvailability();
  assert.ok(state.getAppStateSnapshot().pets.installed.some((pet) => pet.id === "pendingpet" && pet.displayName === "Pending" && !pet.broken));
});

// Malformed legacy pets container (e.g. pets: {}) triggers disk rediscovery so intact pets are not lost.
await withProfile(async (directory, sourcePath) => {
  writeFileSync(sourcePath, JSON.stringify({ version: 1, preferences: { defaultPetId: "builtin" }, pets: {} }));
  const petsRoot = join(directory, "pets");
  mkdirSync(petsRoot, { mode: 0o700 });
  const foxDir = join(petsRoot, "fox");
  mkdirSync(foxDir, { mode: 0o700 });
  writeFileSync(join(foxDir, "pet.json"), JSON.stringify({ displayName: "Fox", spritesheetPath: "spritesheet.webp" }), { mode: 0o600 });
  writeFileSync(join(foxDir, "spritesheet.webp"), "fake-webp", { mode: 0o600 });

  state.initializeAppState();
  await recoverPetInstallTransactions({ petsRoot });
  state.refreshInstalledPetAvailability();
  assert.ok(state.getAppStateSnapshot().pets.installed.some((pet) => pet.id === "fox" && pet.displayName === "Fox" && !pet.broken));
});

// Temporarily unreadable pet.json keeps rediscovery pending until access is restored.
await withProfile(async (directory, sourcePath) => {
  if (process.platform === "win32" || process.getuid?.() === 0) return;
  writeFileSync(sourcePath, "{not valid json");
  const petsRoot = join(directory, "pets");
  mkdirSync(petsRoot, { mode: 0o700 });
  const foxDir = join(petsRoot, "fox");
  mkdirSync(foxDir, { mode: 0o700 });
  const foxManifest = join(foxDir, "pet.json");
  writeFileSync(foxManifest, JSON.stringify({ displayName: "Fox", spritesheetPath: "spritesheet.webp" }), { mode: 0o600 });
  writeFileSync(join(foxDir, "spritesheet.webp"), "fake-webp", { mode: 0o600 });
  chmodSync(foxManifest, 0o000);
  try {
    state.initializeAppState();
    await recoverPetInstallTransactions({ petsRoot });
    state.refreshInstalledPetAvailability();
    assert.equal(state.getAppStateSnapshot().pets.installed.some((pet) => pet.id === "fox"), false);
  } finally {
    chmodSync(foxManifest, 0o600);
  }
  state.releaseStartupInstallLock();
  state.initializeAppState();
  state.refreshInstalledPetAvailability();
  assert.ok(state.getAppStateSnapshot().pets.installed.some((pet) => pet.id === "fox" && pet.displayName === "Fox" && !pet.broken));
});

// V4 profiles with user-selected reaction animations must still open in v5.
await withProfile((_directory, sourcePath) => {
  const source = JSON.stringify({
    version: 1,
    preferences: { defaultPetId: "builtin", reactionAnimationOverrides: { thinking: "waving" } },
    pets: { installed: [builtin] },
  });
  writeFileSync(sourcePath, source);
  state.initializeAppState();

  assert.equal(state.getAppStateSnapshot().preferences.defaultPetId, "hoodie-cat-motion");
  assert.equal(Object.hasOwn(state.getAppStateSnapshot().preferences, "reactionAnimationOverrides"), false);
  assert.equal(readFileSync(sourcePath, "utf8"), source);
});

// A valid localized catalog name must survive import and identify the same pet in chat.
await withProfile((_directory, sourcePath) => {
  const displayName = "帽衫猫".repeat(24);
  const pet = { id: "localized-cat", displayName, builtIn: false, protected: false, installed: true };
  writeFileSync(sourcePath, JSON.stringify({
    version: 1,
    preferences: { defaultPetId: pet.id },
    pets: { installed: [builtin, pet] },
  }));
  state.initializeAppState();

  const companion = state.ensureCompanion(pet.id);
  assert.equal(companion.displayName, displayName);
  assert.equal(companion.personality.petName, displayName);

  state.releaseStartupInstallLock();
  state.initializeAppState();
  assert.equal(state.ensureCompanion(pet.id).personality.petName, displayName);
});

// A state update beyond the startup read limit must leave the valid profile in place.
await withProfile(() => {
  state.initializeAppState();
  const previouslySaved = readFileSync(state.getStateFilePath(), "utf8");
  assert.throws(() => state.upsertPetState({
    id: "too-large",
    displayName: "Too large",
    description: "x".repeat(4 * 1024 * 1024),
  }));
  assert.equal(readFileSync(state.getStateFilePath(), "utf8"), previouslySaved);

  state.releaseStartupInstallLock();
  state.initializeAppState();
  assert.equal(state.getAppStateSnapshot().pets.installed.some((pet) => pet.id === "too-large"), false);
});

// Additive unknown keys from a newer app build must open cleanly on v5 startup without salvage or quarantine.
await withProfile((directory) => {
  state.initializeAppState();
  const stateFilePath = state.getStateFilePath();
  const domainRoot = state.getV5DomainRootPath();
  const persisted = JSON.parse(readFileSync(stateFilePath, "utf8")) as Record<string, unknown>;
  const withAdditiveKeys = {
    ...persisted,
    futureRootFeature: { enabled: true },
    preferences: {
      ...(persisted.preferences as Record<string, unknown>),
      futurePreferenceFlag: true,
    },
    pets: {
      ...(persisted.pets as Record<string, unknown>),
      futurePetsIndex: 42,
      installed: (persisted.pets as { installed: Array<Record<string, unknown>> }).installed.map((pet) => ({
        ...pet,
        futurePetBadge: "beta",
      })),
    },
    companions: {
      ...(persisted.companions as Record<string, unknown>),
      futureCompanionMeta: "v6",
      companions: (persisted.companions as { companions: Array<Record<string, unknown>> }).companions.map((companion) => ({
        ...companion,
        futureMood: "curious",
        personality: {
          ...(companion.personality as Record<string, unknown>),
          futureVoiceStyle: "cheerful",
        },
      })),
    },
    activity: {
      ...(persisted.activity as Record<string, unknown>),
      futureMetric: 7,
    },
  };
  writeFileSync(stateFilePath, `${JSON.stringify(withAdditiveKeys)}\n`, "utf8");
  state.releaseStartupInstallLock();

  state.initializeAppState();
  assert.equal(readdirSync(domainRoot).some((name) => name.startsWith("openpets-state.json.backup-")), false, "additive keys must not trigger v5-salvaged");
  assert.equal(readdirSync(directory).some((name) => name.startsWith("domain-v5.corrupt-")), false, "additive keys must not quarantine domain-v5");
});

// Symlinked userData/pets root and symlinked top-level pet folders are discovered and validated cleanly.
await withProfile((directory, sourcePath) => {
  const externalStorage = realpathSync(mkdtempSync(join(tmpdir(), "openpets-offloaded-pets-")));
  try {
    const externalPetsRoot = join(externalStorage, "pets-library");
    const externalPetTarget = join(externalStorage, "linked-owl-source");
    mkdirSync(externalPetsRoot, { recursive: true, mode: 0o700 });
    mkdirSync(externalPetTarget, { recursive: true, mode: 0o700 });

    const foxDir = join(externalPetsRoot, "fox");
    mkdirSync(foxDir, { mode: 0o700 });
    writeFileSync(join(foxDir, "pet.json"), JSON.stringify({ displayName: "Fox", spritesheetPath: "spritesheet.webp" }), { mode: 0o600 });
    writeFileSync(join(foxDir, "spritesheet.webp"), "fake-webp", { mode: 0o600 });

    writeFileSync(join(externalPetTarget, "pet.json"), JSON.stringify({ displayName: "Owl", spritesheetPath: "spritesheet.webp" }), { mode: 0o600 });
    writeFileSync(join(externalPetTarget, "spritesheet.webp"), "fake-webp", { mode: 0o600 });
    symlinkSync(externalPetTarget, join(externalPetsRoot, "owl"), "dir");

    // Symlink userData/pets -> externalPetsRoot.
    symlinkSync(externalPetsRoot, join(directory, "pets"), "dir");
    writeFileSync(sourcePath, "{not valid json");

    state.initializeAppState();
    state.refreshInstalledPetAvailability();
    const installed = state.getAppStateSnapshot().pets.installed;
    assert.ok(installed.some((pet) => pet.id === "fox" && pet.displayName === "Fox" && !pet.broken));
    assert.ok(installed.some((pet) => pet.id === "owl" && pet.displayName === "Owl" && !pet.broken));
  } finally {
    rmSync(externalStorage, { recursive: true, force: true });
  }
});
