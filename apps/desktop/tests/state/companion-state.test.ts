import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { normalizeCompanions, patchCompanion } from "../../src/state/companion-state.js";
import { defaultPetAssistantPersonality } from "../../src/assistant/pet-assistant-personality.js";

const pets = [
  { id: "builtin", displayName: "Cat" },
  { id: "dog", displayName: "Dog" },
];
const legacy = {
  defaultPetId: "dog",
  visible: true,
  pinnedPets: ["builtin"],
  positions: { builtin: { x: 10, y: 20 } },
  defaultPosition: { position: { x: 30, y: 40 } },
  personality: { ...defaultPetAssistantPersonality, petName: "Buddy" },
};
let counter = 0;
const ids = () => `identity-${++counter}`;
const migrated = normalizeCompanions(undefined, pets, legacy, ids);
assert.equal(migrated.companions.length, 2);
// A customised legacy pet name becomes the primary companion's name; every
// other pet speaks as itself rather than as the generic default name.
assert.equal(migrated.companions[1]?.displayName, "Buddy");
assert.equal(migrated.companions[1]?.personality.petName, "Buddy");
assert.equal(migrated.companions[0]?.personality.petName, "Cat");
// Renaming a pet also changes what it calls itself in chat.
const renamed = patchCompanion(migrated, migrated.companions[0]!.id, { displayName: "Mochi" });
assert.equal(renamed.companions[0]?.personality.petName, "Mochi");
assert.deepEqual(migrated.companions.map((item) => item.position), [{ x: 10, y: 20 }, { x: 30, y: 40 }]);
assert.notEqual(migrated.companions[1]?.id, "dog");
const repeated = normalizeCompanions(migrated, pets, legacy, ids);
assert.deepEqual(repeated, migrated);
const hidden = patchCompanion(repeated, repeated.primaryCompanionId, { visible: false });
assert.equal(hidden.companions.length, 2);
assert.equal(hidden.companions[1]?.visible, false);
const removed = normalizeCompanions(hidden, pets.slice(0, 1), legacy, ids);
assert.equal(removed.primaryCompanionId, removed.companions[0]?.id);
const withAssignment = { ...migrated, pluginPresenters: { "example.plugin": migrated.companions[1]!.id } };
const removedAssignment = normalizeCompanions(withAssignment, pets.slice(0, 1), legacy, ids);
assert.deepEqual(removedAssignment.pluginPresenters, {});
const brokenPrimary = normalizeCompanions(migrated, [pets[0]!, { ...pets[1]!, broken: true }], legacy, ids);
assert.equal(brokenPrimary.primaryCompanionId, migrated.companions[0]?.id);
assert.equal(brokenPrimary.companions[1]?.id, migrated.companions[1]?.id);
assert.throws(() => normalizeCompanions({ ...migrated, companions: [migrated.companions[0], migrated.companions[0]] }, pets, legacy, ids));
assert.throws(() => patchCompanion(migrated, migrated.primaryCompanionId, { position: { x: Number.NaN, y: 1 } }));

// A pet's own bubble look survives a restart and unrelated edits, changes one
// field at a time, leaves other pets on the global look, and can be cleared.
{
  const id = migrated.companions[0]!.id;
  const styled = patchCompanion(migrated, id, { bubbleLook: { style: "comic", accent: "pink" } });
  assert.deepEqual(styled.companions[0]?.bubbleLook, { style: "comic", accent: "pink", font: "style" });
  assert.equal(styled.companions[1]?.bubbleLook, undefined);
  const plain = patchCompanion(patchCompanion(styled, id, { bubbleLook: { font: "plain" } }), id, { visible: false });
  assert.deepEqual(plain.companions[0]?.bubbleLook, { style: "comic", accent: "pink", font: "plain" });
  assert.deepEqual(normalizeCompanions(JSON.parse(JSON.stringify(plain)), pets, legacy, ids), plain);
  assert.equal(patchCompanion(plain, id, { bubbleLook: null }).companions[0]?.bubbleLook, undefined);

  // A first partial change keeps what the pet shows now: the default from Settings.
  const fromSettings = { style: "jelly", accent: "green", font: "style" } as const;
  const onlyFont = patchCompanion(migrated, id, { bubbleLook: { font: "plain" } }, fromSettings);
  assert.deepEqual(onlyFont.companions[0]?.bubbleLook, { style: "jelly", accent: "green", font: "plain" });
  assert.throws(() => patchCompanion(migrated, id, { bubbleLook: {} }));

  // A style this version does not know falls back instead of losing the pet.
  const saved = JSON.parse(JSON.stringify(styled));
  saved.companions[0].bubbleLook.style = "from-a-newer-version";
  assert.deepEqual(normalizeCompanions(saved, pets, legacy, ids).companions[0]?.bubbleLook, { style: "classic", accent: "pink", font: "style" });
}

const globals = globalThis as typeof globalThis & { __companionTestData?: string };
const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = { getVersion: () => "4.1.0", getPath: () => globalThis.__companionTestData, isReady: () => true };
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
  ...(await import("../../src/state/preferences-state.js")),
  ...(await import("../../src/state/installed-pets-state.js")),
};
const directory = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "openpets-companions-"));
globals.__companionTestData = directory;
const path = join(directory, "openpets-state.json");
const firstMonitor = "0,0,1920x1080";
const secondMonitor = "1920,0,1920x1080";
const legacyMonitorPosition = { x: 2040, y: 180 };
const source = JSON.stringify({
  version: 1,
  preferences: { defaultPetId: "builtin", openDefaultPetOnLaunch: false, personality: legacy.personality },
  pets: { installed: [{ id: "builtin", displayName: "Hoodie Cat", builtIn: true, protected: true, installed: true }] },
  defaultPet: { position: { x: 3, y: 4 }, perMonitorPositions: { [secondMonitor]: legacyMonitorPosition } },
});
writeFileSync(path, source);
try {
  state.initializeAppState();
  assert.equal(state.getV5DomainOrigin(), "imported");
  const v5Path = join(state.getV5DomainRootPath(), "openpets-state.json");
  assert.equal(readFileSync(path, "utf8"), source);
  const first = state.getCompanionSnapshot();
  const primary = first.companions[0]!;
  assert.equal(primary.visible, false);
  assert.equal(primary.personality.petName, "Buddy");
  assert.deepEqual(primary.position, { x: 3, y: 4 });
  assert.deepEqual(primary.perMonitorPositions?.[secondMonitor], legacyMonitorPosition);
  let notifications = 0;
  const unsubscribe = state.subscribeCompanions(() => { notifications += 1; });
  state.updateCompanion(primary.id, { displayName: "Friend", visible: true });
  assert.equal(state.getAppStateSnapshot().preferences.openDefaultPetOnLaunch, true);
  state.updatePreferences({ personality: { tone: "Calm" } });
  assert.equal(state.getCompanionSnapshot().companions[0]?.personality.tone, "Calm");
  state.setPluginPresenter("example.plugin", primary.id);
  assert.equal(state.getCompanionSnapshot().pluginPresenters["example.plugin"], primary.id);
  state.setPluginPresenter("example.plugin", null);
  unsubscribe();
  assert.equal(notifications, 4);
  const persisted = JSON.parse(readFileSync(v5Path, "utf8")) as { version: number; preferences: Record<string, unknown>; companions: unknown };
  assert.equal(persisted.version, 5);
  assert.equal("personality" in persisted.preferences, false);
  assert.equal("defaultPetId" in persisted.preferences, false);
  assert.equal("pinnedPets" in persisted.preferences, false);
  assert.equal("defaultPet" in persisted, false);
  assert.ok(persisted.companions);

  // Display reconnect must find the right position after primary changes and restarts.
  state.upsertPetState({ id: "dog", displayName: "Dog" });
  const dog = state.ensureCompanion("dog");
  state.setCompanionDesktopPosition(dog.id, { x: 220, y: 280 }, firstMonitor);
  state.updateCompanion(dog.id, { previewScene: "moon" });
  state.setPrimaryCompanion(dog.id);
  state.releaseStartupInstallLock();
  state.initializeAppState();
  assert.equal(state.getCompanionSnapshot().primaryCompanionId, dog.id);
  assert.deepEqual(state.ensureCompanion("dog").perMonitorPositions?.[firstMonitor], { x: 220, y: 280 });
  // A chosen background scene belongs to one pet and survives restarts and later edits.
  state.updateCompanion(dog.id, { displayName: "Rex" });
  assert.equal(state.ensureCompanion("dog").previewScene, "moon");
  assert.equal(state.ensureCompanion(primary.petId).previewScene, undefined);
  state.setPrimaryCompanion(primary.id);
  assert.equal(state.getCompanionSnapshot().primaryCompanionId, primary.id);
  const restored = state.ensureCompanion(primary.petId);
  assert.equal(restored.displayName, "Friend");
  assert.deepEqual(restored.perMonitorPositions?.[secondMonitor], legacyMonitorPosition);
  state.setCompanionDesktopPosition(primary.id, { x: 1, y: 2 });
  assert.equal(state.ensureCompanion(primary.petId).perMonitorPositions, undefined);
  assert.deepEqual(state.ensureCompanion("dog").perMonitorPositions?.[firstMonitor], { x: 220, y: 280 });
  assert.equal(readFileSync(path, "utf8"), source);
  state.releaseStartupInstallLock();
  // Damaged companion field, invalid presenter key, broken extra entry, and wiped pets inventory preserve healthy UUIDs, valid presenters, team ownership, and name.
  writeFileSync(join(directory, "openpets-team-state.json"), JSON.stringify({
    version: 1,
    organizationId: "org_123",
    desiredPack: {
      items: [{
        type: "pet",
        id: "dog",
        itemId: "item_dog",
        versionId: "ver_1",
        releaseId: "rel_1",
      }],
    },
  }));
  const damaged = JSON.parse(readFileSync(v5Path, "utf8")) as {
    pets: { installed: Array<Record<string, unknown>> };
    companions: { companions: Array<Record<string, unknown>>; pluginPresenters: Record<string, unknown> };
  };
  // Damage dog's source on an existing inventory entry so team-ownership repair covers both existing and missing entries.
  const dogEntry = damaged.pets.installed.find((pet) => pet.id === "dog");
  if (dogEntry) dogEntry.source = { kind: "team", organizationId: "" };
  damaged.companions.companions[0]!.visible = "yes";
  damaged.companions.companions.push({ id: "not-a-uuid", petId: "broken-extra" });
  damaged.companions.pluginPresenters = { "BAD KEY!": primary.id, "focus-buddy": primary.id };
  writeFileSync(v5Path, JSON.stringify(damaged));
  state.initializeAppState();
  assert.equal(state.ensureCompanion(primary.petId).id, primary.id);
  assert.equal(state.ensureCompanion(primary.petId).displayName, "Friend");
  assert.equal(state.ensureCompanion("dog").id, dog.id);
  assert.deepEqual(state.getAppStateSnapshot().pets.installed.find((pet) => pet.id === "dog")?.source, {
    kind: "team",
    organizationId: "org_123",
    itemId: "item_dog",
    artifactVersionId: "recovered",
    releaseId: "recovered",
  });
  assert.deepEqual(state.getCompanionSnapshot().pluginPresenters, { "focus-buddy": primary.id });
  assert.equal(readFileSync(path, "utf8"), source);

  // Team-owned recovered pet blocks personal removal, and team removal cleanly deletes both pet and companion.
  assert.throws(() => state.removePetState("dog"), /Team pets/);
  state.removeTeamPetState({
    kind: "team",
    organizationId: "org_123",
    itemId: "item_dog",
    artifactVersionId: "recovered",
    releaseId: "recovered",
  });
  assert.equal(state.getAppStateSnapshot().pets.installed.some((pet) => pet.id === "dog"), false);
  assert.equal(state.getCompanionSnapshot().companions.some((companion) => companion.petId === "dog"), false);
  state.releaseStartupInstallLock();

  // Corrupt JSON in domain-v5 is quarantined and rebuilt cleanly without touching v4 source.
  writeFileSync(v5Path, "{broken");
  state.initializeAppState();
  assert.ok(state.getCompanionSnapshot().companions.length >= 1);
  assert.equal(readFileSync(path, "utf8"), source);
} finally {
  state.releaseStartupInstallLock();
  rmSync(directory, { recursive: true, force: true });
}

const freshDirectory = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "openpets-companions-fresh-"));
globals.__companionTestData = freshDirectory;
try {
  state.initializeAppState();
  assert.equal(state.getV5DomainOrigin(), "fresh");
  assert.equal(state.getCompanionSnapshot().companions.length, 1);
} finally {
  state.releaseStartupInstallLock();
  rmSync(freshDirectory, { recursive: true, force: true });
}

const invalidDirectory = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "openpets-companions-invalid-"));
globals.__companionTestData = invalidDirectory;
const invalidSource = JSON.stringify({ version: 1, preferences: { defaultPetId: "builtin" }, pets: { installed: [null] } });
const invalidPath = join(invalidDirectory, "openpets-state.json");
writeFileSync(invalidPath, invalidSource);
try {
  state.initializeAppState();
  assert.equal(state.getCompanionSnapshot().companions.length, 1);
  assert.equal(readFileSync(invalidPath, "utf8"), invalidSource);
} finally {
  state.releaseStartupInstallLock();
  rmSync(invalidDirectory, { recursive: true, force: true });
}
