import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";

import sharp from "sharp";
import type { PetActivity } from "@open-pets/pet-format/activities";
import { createPetActivityEmptyFramePixels, createPetActivityPixels, petActivityFixture } from "./pet-activity-fixtures.js";
import { hasCatalogPetExtrasUpdate } from "../../src/renderer/src/pets/wardrobe-state.js";
import type { PetZipUrlInstallOptions } from "../../src/pets/pet-installation.js";

const testRoot = realpathSync(mkdtempSync(join(tmpdir(), "openpets-wardrobe-install-")));
const userDataPath = join(testRoot, "user-data");
const petsRoot = join(userDataPath, "pets");
const fakeHome = join(testRoot, "home");
const catalogZipUrl = "https://zip.openpets.dev/pets/zip-wardrobe/zip-wardrobe.zip";
const catalogWardrobeZipUrl = "https://zip.openpets.dev/pets/zip-wardrobe/zip-wardrobe.wardrobe.zip";
const catalogModule = `data:text/javascript,${encodeURIComponent(`
  export async function getCatalogPet(petId) {
    if (petId !== "zip-wardrobe") throw new Error("Unexpected catalog pet request.");
    return {
      id: "zip-wardrobe",
      displayName: "ZIP Wardrobe",
      description: "Catalog wardrobe pet",
      preview: "https://openpets.dev/pets/zip-wardrobe/thumb.webp",
      zip: ${JSON.stringify(catalogZipUrl)},
      ...(globalThis.__offerWardrobeZip ? { wardrobeZip: ${JSON.stringify(catalogWardrobeZipUrl)} } : {}),
    };
  }
`)}`;
const electronMock = `data:text/javascript,${encodeURIComponent(`
  export const app = { getVersion: () => "4.1.0", getPath: (name) => name === "userData" ? ${JSON.stringify(userDataPath)} : "" };
  export const net = {};
  export const powerMonitor = { on: () => {}, getSystemIdleTime: () => 0 };
  export const screen = { on: () => {}, getAllDisplays: () => [] };
  export const shell = { openPath: async () => "" };
  export default { app, net, powerMonitor, screen, shell };
`)}`;
const petPathsMock = `data:text/javascript,${encodeURIComponent(`
  import { join, resolve, sep } from "node:path";
  export function getPetsRoot() { return ${JSON.stringify(petsRoot)}; }
  export function getPetDir(petId, source) {
    const root = source === "team" ? join(${JSON.stringify(petsRoot)}, "..", "team-pets") : ${JSON.stringify(petsRoot)};
    return resolve(root, petId);
  }
  export function getInstalledPetDir(petId) { return getPetDir(petId, "personal"); }
  export function getTeamPetDir(petId) { return getPetDir(petId, "team"); }
  export function assertSafePetId(petId) {
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(petId) || petId === "builtin") throw new Error("Invalid installed pet id.");
  }
  export function assertInsideRoot(root, target) {
    const resolvedRoot = resolve(root);
    const resolvedTarget = resolve(target);
    if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(resolvedRoot + sep)) throw new Error("Resolved path escapes pets root.");
  }
`)}`;

register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
    if ((specifier === "./pet-paths.js" || specifier === "../pets/pet-paths.js") && (context.parentURL.includes("/apps/desktop/.test-dist/src/") || context.parentURL.includes("/apps/desktop/src/"))) {
      return { url: ${JSON.stringify(petPathsMock)}, shortCircuit: true };
    }
    if (specifier === "./catalog.js" && (context.parentURL.endsWith("/pet-installation.js") || context.parentURL.endsWith("/pet-installation.ts"))) {
      return { url: ${JSON.stringify(catalogModule)}, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

const originalHome = process.env.HOME;
process.env.HOME = fakeHome;
const originalFetch = globalThis.fetch;
let releaseStartupInstallLock = (): void => {};

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createStoredZip(files: readonly { readonly name: string; readonly contents: Buffer }[]): Buffer {
  const localEntries: Buffer[] = [];
  const centralEntries: Buffer[] = [];
  let localOffset = 0;

  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const checksum = crc32(file.contents);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(file.contents.length, 18);
    localHeader.writeUInt32LE(file.contents.length, 22);
    localHeader.writeUInt16LE(name.length, 26);
    localEntries.push(localHeader, name, file.contents);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(file.contents.length, 20);
    centralHeader.writeUInt32LE(file.contents.length, 24);
    centralHeader.writeUInt16LE(name.length, 28);
    centralHeader.writeUInt32LE(localOffset, 42);
    centralEntries.push(centralHeader, name);
    localOffset += localHeader.length + name.length + file.contents.length;
  }

  const centralDirectory = Buffer.concat(centralEntries);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...localEntries, centralDirectory, end]);
}

try {
  mkdirSync(fakeHome, { recursive: true });
  const appState = {
    ...(await import("../../src/state/state-store.js")),
    ...(await import("../../src/state/preferences-state.js")),
  };
  releaseStartupInstallLock = appState.releaseStartupInstallLock;
  const { installPetFromFolderWithResult, installPetFromZipFileWithResult, installPet } = await import("../../src/pets/pet-installation.js");
  const { importCodexPet } = await import("../../src/pets/codex-pets.js");
  const { readInstalledPetMetadata, readInstalledPetPackage, readInstalledPetPresentation, readInstalledPetPreview, readInstalledPetSpritesheet } = await import("../../src/pets/installed-pet-layout.js");

  appState.initializeAppState();
  const atlas = async (red: number): Promise<Buffer> => sharp({
    create: { width: 1536, height: 2288, channels: 4, background: { r: red, g: 0, b: 0, alpha: 0 } },
  }).webp().toBuffer();
  const base = await atlas(0);
  const pajamas = await atlas(10);
  const svgOutfit = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="2288" viewBox="0 0 1536 2288"><circle cx="20" cy="20" r="10" fill="red"/></svg>');
  const metadata = (id: string) => ({
    id,
    displayName: "Wardrobe Pet",
    description: "Pet with outfits",
    spritesheetPath: "spritesheet.webp",
    spriteVersionNumber: 2,
    wardrobe: {
      outfits: [
        { id: "pajamas", displayName: "Pajamas", spritesheetPath: "outfits/pajamas.webp" },
        { id: "santa", displayName: "Santa", spritesheetPath: "outfits/santa.svg" },
      ],
      schedule: [{ outfit: "pajamas", when: { time: { from: "22:00", to: "07:00" } } }],
    },
  });
  const writePetFolder = (dir: string, id: string): void => {
    mkdirSync(join(dir, "outfits"), { recursive: true });
    writeFileSync(join(dir, "pet.json"), JSON.stringify(metadata(id)));
    writeFileSync(join(dir, "spritesheet.webp"), base);
    writeFileSync(join(dir, "outfits", "pajamas.webp"), pajamas);
    writeFileSync(join(dir, "outfits", "santa.svg"), svgOutfit);
  };
  const assertInstalledWardrobe = async (id: string): Promise<void> => {
    assert.deepEqual((await readInstalledPetMetadata(id)).wardrobe?.outfits.map((outfit) => outfit.id), ["pajamas", "santa"], `${id} keeps its wardrobe manifest`);
    assert.deepEqual((await readInstalledPetSpritesheet(id)).bytes, base, `${id} base atlas is unchanged`);
    assert.deepEqual((await readInstalledPetSpritesheet(id, "personal", "pajamas")).bytes, pajamas, `${id} serves its WebP outfit`);
    const santa = await readInstalledPetSpritesheet(id, "personal", "santa");
    assert.equal(santa.mimeType, "image/svg+xml", `${id} serves its SVG outfit`);
    await assert.rejects(() => readInstalledPetSpritesheet(id, "personal", "missing"), `${id} rejects undeclared outfits`);
  };

  // Every install route carries the outfits along with the base atlas.
  const folder = join(testRoot, "folder-wardrobe");
  writePetFolder(folder, "folder-wardrobe");
  await installPetFromFolderWithResult(folder);
  await assertInstalledWardrobe("folder-wardrobe");

  // Motion imports use the same transaction: an invalid replacement must not
  // destroy the prior working package or the user's saved preferences.
  const motionFolder = join(testRoot, "motion-pet");
  mkdirSync(join(motionFolder, "clips"), { recursive: true });
  const motionPixels = Buffer.alloc(16 * 32 * 4, 255);
  motionPixels[3] = 0;
  motionPixels[16 * 16 * 4 + 3] = 0;
  for (let offset = 16 * 16 * 4; offset < motionPixels.length; offset += 4) motionPixels[offset] = 0;
  const motionBytes = await sharp(motionPixels, {
    raw: { width: 16, height: 32, channels: 4, pageHeight: 16 },
  }).webp({ loop: 0, delay: [100, 120] }).toBuffer();
  const motionMetadata = {
    format: "motion", version: 1, id: "motion-pet", displayName: "Motion Pet", description: "Motion test pet",
    geometry: { width: 16, height: 16, pixelsPerUnit: 1, footAnchor: { x: 8, y: 16 } },
    clips: { idle: { file: "clips/idle.webp", frames: 2 } },
    animations: { idle: { play: "loop", loop: "idle" } },
    bindings: { idle: [{ animation: "idle" }], movement: { left: "idle", right: "idle" } },
  };
  writeFileSync(join(motionFolder, "pet.json"), JSON.stringify(motionMetadata));
  writeFileSync(join(motionFolder, "clips", "idle.webp"), motionBytes);
  await installPetFromFolderWithResult(motionFolder);
  assert.equal((await readInstalledPetPackage("motion-pet")).format, "motion");
  const presentation = await readInstalledPetPresentation("motion-pet");
  assert.ok(presentation.format === "motion");
  const { changedAt, ...motionFacts } = presentation;
  assert.deepEqual(motionFacts, {
    format: "motion", previewFormat: "image", previewWidth: 16, previewHeight: 16,
    capabilities: { outfits: false, activities: false, gaze: false },
    motionCapabilities: { outfitsCount: 1, fetch: false, tricksCount: 0, care: false },
    is3d: false,
    isPixel: false,
  });
  // The same pet installed again looks new to an open page.
  await installPetFromFolderWithResult(motionFolder);
  const reinstalled = await readInstalledPetPresentation("motion-pet");
  assert.ok(reinstalled.format === "motion" && reinstalled.changedAt > changedAt);
  // Artwork drawn smaller than it is shown makes the same package a Pixel pet.
  writeFileSync(join(motionFolder, "pet.json"), JSON.stringify({ ...motionMetadata, geometry: { ...motionMetadata.geometry, pixelsPerUnit: 1 / 12 } }));
  await installPetFromFolderWithResult(motionFolder);
  const pixel = await readInstalledPetPresentation("motion-pet");
  assert.ok(pixel.format === "motion" && pixel.isPixel);
  writeFileSync(join(motionFolder, "pet.json"), JSON.stringify(motionMetadata));
  await installPetFromFolderWithResult(motionFolder);
  const motionPreview = await readInstalledPetPreview("motion-pet");
  assert.equal(motionPreview.mimeType, "image/png");
  const previewFacts = await sharp(motionPreview.bytes).metadata();
  assert.equal(previewFacts.width, 16);
  assert.equal(previewFacts.height, 16);
  assert.deepEqual((await readInstalledPetPreview("folder-wardrobe")).bytes, base);
  await assert.rejects(() => readInstalledPetPreview("missing-pet"));
  appState.setPetWardrobePreference("motion-pet", { outfit: "pajamas" });
  writeFileSync(join(motionFolder, "clips", "idle.webp"), Buffer.from("invalid"));
  await assert.rejects(() => installPetFromFolderWithResult(motionFolder));
  assert.deepEqual(readFileSync(join(petsRoot, "motion-pet", "clips", "idle.webp")), motionBytes);
  assert.equal(appState.getPetWardrobePreference("motion-pet")?.outfit, "pajamas");

  // A bounded wrapper ZIP uses the same validated Motion install path.
  const motionZipPath = join(testRoot, "motion.zip");
  writeFileSync(motionZipPath, createStoredZip([
    { name: "wrapper/pet.json", contents: Buffer.from(JSON.stringify(motionMetadata)) },
    { name: "wrapper/clips/idle.webp", contents: motionBytes },
  ]));
  await installPetFromZipFileWithResult(motionZipPath);
  assert.equal((await readInstalledPetPackage("motion-pet")).format, "motion");

  writePetFolder(join(fakeHome, ".codex", "pets", "codex-wardrobe"), "codex-wardrobe");
  await importCodexPet("codex-wardrobe");
  await assertInstalledWardrobe("codex-wardrobe");

  const zipFiles = (id: string, prefix: string) => [
    { name: `${prefix}pet.json`, contents: Buffer.from(JSON.stringify(metadata(id))) },
    { name: `${prefix}spritesheet.webp`, contents: base },
    { name: `${prefix}outfits/pajamas.webp`, contents: pajamas },
    { name: `${prefix}outfits/santa.svg`, contents: svgOutfit },
  ];
  const zipPath = join(testRoot, "wardrobe.zip");
  writeFileSync(zipPath, createStoredZip(zipFiles("root-zip-wardrobe", "")));
  await installPetFromZipFileWithResult(zipPath);
  await assertInstalledWardrobe("root-zip-wardrobe");
  writeFileSync(zipPath, createStoredZip([{ name: "nested/outfits/", contents: Buffer.alloc(0) }, ...zipFiles("nested-zip-wardrobe", "nested/")]));
  await installPetFromZipFileWithResult(zipPath);
  await assertInstalledWardrobe("nested-zip-wardrobe");

  // Catalog: an old-style entry installs the outfit-free base `zip`; once the
  // catalog offers `wardrobeZip`, "Get outfits" swaps in the full package and
  // keeps the user's wardrobe preferences, and fresh installs prefer it.
  const { installPetWardrobe } = await import("../../src/pets/pet-installation.js");
  const baseZip = createStoredZip([
    { name: "zip-wardrobe/pet.json", contents: Buffer.from(JSON.stringify({ ...metadata("zip-wardrobe"), wardrobe: undefined })) },
    { name: "zip-wardrobe/spritesheet.webp", contents: base },
  ]);
  const wardrobeZipBytes = createStoredZip(zipFiles("zip-wardrobe", "zip-wardrobe/"));
  const served = new Map([[catalogZipUrl, baseZip], [catalogWardrobeZipUrl, wardrobeZipBytes]]);
  const requested: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    requested.push(url);
    const body = served.get(url);
    assert.ok(body, `unexpected download ${url}`);
    const response = new Response(body, { status: 200, headers: { "content-length": String(body.length) } });
    Object.defineProperty(response, "url", { value: url });
    return response;
  };
  const offer = (enabled: boolean): void => { (globalThis as { __offerWardrobeZip?: boolean }).__offerWardrobeZip = enabled; };
  offer(false);
  await installPet("zip-wardrobe");
  assert.equal((await readInstalledPetMetadata("zip-wardrobe")).wardrobe, undefined, "the base package installs without outfits");
  await assert.rejects(() => installPetWardrobe("zip-wardrobe"), /no extras/, "no upgrade without a catalog full package");
  appState.setPetWardrobePreference("zip-wardrobe", { outfit: "pajamas" });
  offer(true);
  await installPetWardrobe("zip-wardrobe");
  await assertInstalledWardrobe("zip-wardrobe");
  // A local import with the same id as a catalog pet keeps its local files.
  await assert.rejects(() => installPetWardrobe("folder-wardrobe"), /installed from the catalog/, "local imports are never replaced by catalog packages");
  assert.equal(appState.getPetWardrobePreference("zip-wardrobe")?.outfit, "pajamas", "preferences survive the package swap");
  const upgraded = appState.getAppStateSnapshot().pets.installed.find((pet) => pet.id === "zip-wardrobe");
  assert.equal(upgraded?.source && "zip" in upgraded.source ? upgraded.source.zip : undefined, catalogWardrobeZipUrl, "the installed source records the wardrobe package");
  const { removePet } = await import("../../src/pets/pet-installation.js");
  await removePet("zip-wardrobe");
  requested.length = 0;
  await installPet("zip-wardrobe");
  assert.deepEqual(requested, [catalogWardrobeZipUrl], "fresh installs prefer the wardrobe package");
  await assertInstalledWardrobe("zip-wardrobe");

  // A Studio pet remembers its project, so Get pets and Community know it is already added. One that
  // was imported from an official pet shares its id and must not replace the installed official pet.
  const { installPetFromZipUrlWithResult } = await import("../../src/pets/pet-installation.js");
  const { normalizeInstalledPets } = await import("../../src/state/installed-pets-disk.js");
  const installFromStudio = async (
    projectId: string,
    petId: string,
    options: Pick<PetZipUrlInstallOptions, "studioVersion" | "replacesOfficialPet"> = {},
  ): Promise<void> => {
    const url = `https://studio-api.openpets.dev/api/community/${projectId}/download`;
    served.set(url, createStoredZip(zipFiles(petId, "")));
    await installPetFromZipUrlWithResult(url, { maxBytes: 25 * 1024 * 1024, validateUrl: () => {}, studioProjectId: projectId, ...options });
  };
  await installFromStudio("f9ca2c16cfe1", "pebble-f9ca");
  await installFromStudio("f9ca2c16cfe1", "pebble-f9ca");
  const saved = JSON.parse(JSON.stringify(appState.getAppStateSnapshot())) as Record<string, unknown>;
  assert.deepEqual(
    normalizeInstalledPets(saved).pets.find((pet) => pet.id === "pebble-f9ca")?.source,
    { kind: "studio", projectId: "f9ca2c16cfe1" },
    "the Studio project survives a restart",
  );
  await assert.rejects(() => installFromStudio("7f280ee21182", "zip-wardrobe"), /already have/);
  assert.equal(
    appState.getAppStateSnapshot().pets.installed.find((pet) => pet.id === "zip-wardrobe")?.source?.kind,
    "catalog",
  );

  // The user's own copy takes the official pet's place when they add it, and keeps the outfit they chose.
  const ownVersion = { atlasVersion: 3, outfitVersions: ["proj_rain:1"] };
  await installFromStudio("7f280ee21182", "zip-wardrobe", { studioVersion: ownVersion, replacesOfficialPet: true });
  const withOwnCopy = JSON.parse(JSON.stringify(appState.getAppStateSnapshot())) as Record<string, unknown>;
  assert.deepEqual(
    normalizeInstalledPets(withOwnCopy).pets.find((pet) => pet.id === "zip-wardrobe")?.source,
    { kind: "studio", projectId: "7f280ee21182", ...ownVersion },
    "what the copy came with survives a restart",
  );
  assert.equal(appState.getPetWardrobePreference("zip-wardrobe")?.outfit, "pajamas");

  // A package must contain exactly the outfits its manifest declares, each a valid atlas.
  const rejected: Array<[string, readonly { readonly name: string; readonly contents: Buffer }[]]> = [
    ["missing declared outfit", zipFiles("bad-wardrobe", "").filter((file) => file.name !== "outfits/santa.svg")],
    ["undeclared outfit", [...zipFiles("bad-wardrobe", ""), { name: "outfits/extra.webp", contents: pajamas }]],
    ["outfit with the wrong atlas size", zipFiles("bad-wardrobe", "").map((file) => file.name === "outfits/pajamas.webp" ? { ...file, contents: svgOutfit } : file)],
    ["outfits without a wardrobe", [
      { name: "pet.json", contents: Buffer.from(JSON.stringify({ ...metadata("bad-wardrobe"), wardrobe: undefined })) },
      { name: "spritesheet.webp", contents: base },
      { name: "outfits/pajamas.webp", contents: pajamas },
    ]],
    ["outfit nested too deep", [...zipFiles("bad-wardrobe", "").filter((file) => file.name !== "outfits/santa.svg"), { name: "outfits/deep/santa.svg", contents: svgOutfit }]],
  ];
  for (const [label, files] of rejected) {
    writeFileSync(zipPath, createStoredZip(files));
    await assert.rejects(() => installPetFromZipFileWithResult(zipPath), Error, label);
    assert.equal(existsSync(join(petsRoot, "bad-wardrobe")), false, `${label}: a rejected package never promotes assets`);
  }

  // Legacy V1 base atlases are not decoded, but a V1 outfit is new content: an
  // undecodable outfit would render a blank pet, so it is rejected at install.
  const v1Folder = join(testRoot, "v1-wardrobe");
  mkdirSync(join(v1Folder, "outfits"), { recursive: true });
  writeFileSync(join(v1Folder, "pet.json"), JSON.stringify({ ...metadata("v1-wardrobe"), spriteVersionNumber: undefined, wardrobe: { outfits: [{ id: "pajamas", displayName: "Pajamas", spritesheetPath: "outfits/pajamas.webp" }] } }));
  writeFileSync(join(v1Folder, "spritesheet.webp"), Buffer.from("legacy v1 bytes are not decoded"));
  writeFileSync(join(v1Folder, "outfits", "pajamas.webp"), Buffer.from("not a webp"));
  await assert.rejects(() => installPetFromFolderWithResult(v1Folder), /Outfit spritesheet/, "an undecodable V1 outfit is rejected");
  assert.equal(existsSync(join(petsRoot, "v1-wardrobe")), false);
  writeFileSync(join(v1Folder, "outfits", "pajamas.webp"), await sharp({ create: { width: 1536, height: 1872, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).webp().toBuffer());
  await installPetFromFolderWithResult(v1Folder);
  assert.equal((await readInstalledPetMetadata("v1-wardrobe")).wardrobe?.outfits.length, 1, "a decodable V1 outfit installs");

  // Pets without a wardrobe keep installing exactly as before.
  const plainFolder = join(testRoot, "plain-pet");
  mkdirSync(plainFolder);
  writeFileSync(join(plainFolder, "pet.json"), JSON.stringify({ ...metadata("plain-pet"), wardrobe: undefined }));
  writeFileSync(join(plainFolder, "spritesheet.webp"), base);
  await installPetFromFolderWithResult(plainFolder);
  assert.equal((await readInstalledPetMetadata("plain-pet")).wardrobe, undefined);
  assert.equal(existsSync(join(petsRoot, "plain-pet", "outfits")), false);

  // Activities belong to a full pet snapshot, including folder/Codex copies and
  // both ZIP layouts. Re-import replaces the same id rather than merging files.
  const dance = petActivityFixture;
  const wave = { ...dance, id: "wave", displayName: "Wave", spritesheetPath: "activities/wave.webp" };
  const stripPixels = createPetActivityPixels();
  const strip = await sharp(stripPixels, {
    raw: { width: 1536, height: 208, channels: 4 },
  }).webp().toBuffer();
  const opaqueStrip = await sharp(strip).removeAlpha().webp().toBuffer();
  const emptyFrameStrip = await sharp(createPetActivityEmptyFramePixels(), {
    raw: { width: 1536, height: 208, channels: 4 },
  }).webp().toBuffer();
  const invalidArtwork: ReadonlyArray<readonly [string, Buffer]> = [
    ["opaque strip", opaqueStrip],
    ["empty final frame", emptyFrameStrip],
  ];
  const activityMetadata = (id: string, activities: readonly PetActivity[] = [dance]) => ({ ...metadata(id), wardrobe: undefined, activities });
  const activityFiles = (id: string, prefix: string, activities: readonly PetActivity[] = [dance]) => [
    { name: `${prefix}pet.json`, contents: Buffer.from(JSON.stringify(activityMetadata(id, activities))) },
    { name: `${prefix}spritesheet.webp`, contents: base },
    ...activities.map((activity) => ({ name: `${prefix}${activity.spritesheetPath}`, contents: strip })),
  ];
  // An older base-only catalog install can upgrade to an activity-only full package.
  await removePet("zip-wardrobe");
  offer(false);
  await installPet("zip-wardrobe");
  appState.setEnabledPetActivityIds("zip-wardrobe", [dance.id]);
  const beforeExtras = appState.getAppStateSnapshot().pets.installed.find((pet) => pet.id === "zip-wardrobe");
  const beforeZip = beforeExtras?.source && "zip" in beforeExtras.source ? beforeExtras.source.zip : undefined;
  assert.equal(hasCatalogPetExtrasUpdate(beforeZip, catalogWardrobeZipUrl), true);
  served.set(catalogWardrobeZipUrl, createStoredZip(activityFiles("zip-wardrobe", "zip-wardrobe/")));
  offer(true);
  await installPetWardrobe("zip-wardrobe");
  assert.equal((await readInstalledPetMetadata("zip-wardrobe")).wardrobe, undefined);
  assert.deepEqual((await readInstalledPetMetadata("zip-wardrobe")).activities?.map((entry) => entry.id), [dance.id]);
  assert.deepEqual(readFileSync(join(petsRoot, "zip-wardrobe", dance.spritesheetPath)), strip);
  assert.deepEqual(appState.getEnabledPetActivityIds("zip-wardrobe"), [dance.id]);
  const afterExtras = appState.getAppStateSnapshot().pets.installed.find((pet) => pet.id === "zip-wardrobe");
  const afterZip = afterExtras?.source && "zip" in afterExtras.source ? afterExtras.source.zip : undefined;
  assert.equal(hasCatalogPetExtrasUpdate(afterZip, catalogWardrobeZipUrl), false, "installed full package retires the offer");
  assert.equal(hasCatalogPetExtrasUpdate(undefined, catalogWardrobeZipUrl), false, "local pets do not get catalog replacement offers");
  const activityFolder = join(testRoot, "activity-folder");
  mkdirSync(join(activityFolder, "activities"), { recursive: true });
  writeFileSync(join(activityFolder, "pet.json"), JSON.stringify(activityMetadata("activity-pet", [dance, wave])));
  writeFileSync(join(activityFolder, "spritesheet.webp"), base);
  writeFileSync(join(activityFolder, dance.spritesheetPath), strip);
  writeFileSync(join(activityFolder, wave.spritesheetPath), strip);
  await installPetFromFolderWithResult(activityFolder);
  assert.deepEqual((await readInstalledPetMetadata("activity-pet")).activities?.map((entry) => entry.id), ["dance", "wave"]);
  assert.deepEqual(readFileSync(join(petsRoot, "activity-pet", wave.spritesheetPath)), strip);
  appState.setDefaultPet("activity-pet");

  const codexActivityFolder = join(fakeHome, ".codex", "pets", "codex-activity");
  mkdirSync(join(codexActivityFolder, "activities"), { recursive: true });
  for (const file of activityFiles("codex-activity", "")) {
    writeFileSync(join(codexActivityFolder, file.name), file.contents);
  }
  await importCodexPet("codex-activity");
  assert.deepEqual(readFileSync(join(petsRoot, "codex-activity", dance.spritesheetPath)), strip);

  for (const prefix of ["", "wrapper/"]) {
    writeFileSync(zipPath, createStoredZip([
      { name: `${prefix}activities/`, contents: Buffer.alloc(0) },
      ...activityFiles("activity-pet", prefix),
    ]));
    const installed = await installPetFromZipFileWithResult(zipPath);
    assert.equal(installed.petId, "activity-pet");
    assert.equal(appState.getAppStateSnapshot().preferences.defaultPetId, "activity-pet", "replacement preserves selection and identity");
    assert.equal(existsSync(join(petsRoot, "activity-pet", wave.spritesheetPath)), false, "old activity assets are not merged into a new snapshot");
    assert.deepEqual((await readInstalledPetMetadata("activity-pet")).activities?.map((entry) => entry.id), ["dance"]);
  }

  const installedMetadata = readFileSync(join(petsRoot, "activity-pet", "pet.json"));
  const installedState = appState.getAppStateSnapshot();
  const activityZipFiles = activityFiles("activity-pet", "");
  const invalidActivityPackages: Array<[string, typeof activityZipFiles]> = [
    ["missing activity", activityZipFiles.filter((file) => file.name !== dance.spritesheetPath)],
    ["activity-only packages have no standalone install root", activityZipFiles.filter((file) => file.name !== "spritesheet.webp")],
    ["extra activity", [...activityZipFiles, { name: "activities/extra.webp", contents: strip }]],
    ["undecodable activity", activityZipFiles.map((file) => {
      if (file.name === dance.spritesheetPath) return { ...file, contents: Buffer.from("not webp") };
      return file;
    })],
    ["wrong strip dimensions", activityZipFiles.map((file) => {
      if (file.name === dance.spritesheetPath) return { ...file, contents: base };
      return file;
    })],
    ["unsafe activity path", [...activityZipFiles, { name: "activities/../extra.webp", contents: strip }]],
    ["activities without declarations", activityZipFiles.map((file) => {
      if (file.name !== "pet.json") return file;
      const withoutActivities = { ...activityMetadata("activity-pet"), activities: undefined };
      return { ...file, contents: Buffer.from(JSON.stringify(withoutActivities)) };
    })],
  ];
  for (const [label, contents] of invalidArtwork) {
    invalidActivityPackages.push([label, activityZipFiles.map((file) => {
      if (file.name === dance.spritesheetPath) return { ...file, contents };
      return file;
    })]);
  }
  for (const [label, files] of invalidActivityPackages) {
    writeFileSync(zipPath, createStoredZip(files));
    await assert.rejects(() => installPetFromZipFileWithResult(zipPath), Error, label);
    assert.deepEqual(readFileSync(join(petsRoot, "activity-pet", "pet.json")), installedMetadata, `${label}: previous metadata survives`);
    assert.deepEqual(readFileSync(join(petsRoot, "activity-pet", dance.spritesheetPath)), strip, `${label}: previous activity survives`);
    assert.deepEqual(appState.getAppStateSnapshot(), installedState, `${label}: state stays unchanged`);
  }
  for (const [label, contents] of [["undecodable strip", Buffer.from("broken replacement")], ...invalidArtwork] as const) {
    writeFileSync(join(activityFolder, dance.spritesheetPath), contents);
    await assert.rejects(() => installPetFromFolderWithResult(activityFolder), Error, label);
    assert.deepEqual(readFileSync(join(petsRoot, "activity-pet", "pet.json")), installedMetadata, `${label}: failed folder replacement preserves metadata`);
    assert.deepEqual(readFileSync(join(petsRoot, "activity-pet", dance.spritesheetPath)), strip, `${label}: failed folder replacement preserves assets`);
    assert.deepEqual(appState.getAppStateSnapshot(), installedState, `${label}: failed folder replacement preserves state`);
  }

  // Replacing with an existing-format pet intentionally removes all activities.
  writeFileSync(zipPath, createStoredZip([
    { name: "pet.json", contents: Buffer.from(JSON.stringify({ ...activityMetadata("activity-pet"), activities: undefined })) },
    { name: "spritesheet.webp", contents: base },
  ]));
  await installPetFromZipFileWithResult(zipPath);
  assert.equal((await readInstalledPetMetadata("activity-pet")).activities, undefined);
  assert.equal(existsSync(join(petsRoot, "activity-pet", "activities")), false);
} finally {
  releaseStartupInstallLock();
  globalThis.fetch = originalFetch;
  if (originalHome === undefined) delete process.env.HOME;
  else process.env.HOME = originalHome;
  rmSync(testRoot, { recursive: true, force: true });
}

console.error("Pet wardrobe installation contract passed.");
