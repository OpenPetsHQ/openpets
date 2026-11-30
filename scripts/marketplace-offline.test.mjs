import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

const publisher = resolve("scripts/marketplace-publish.mjs");
const validator = resolve("scripts/validate-plugin-release.mjs");

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "openpets-offline-release-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, "source");
  const output = join(root, "output");
  await mkdir(join(source, "locales"), { recursive: true });
  await writeFile(join(source, "openpets.plugin.json"), JSON.stringify({
    manifestVersion: 3, id: "example.offline", name: "$t:name", description: "$t:description",
    version: "1.0.0", runtime: "javascript", sdkVersion: "4.0.0",
    minOpenPetsVersion: "5.0.0", entry: "index.js", permissions: [],
  }));
  await writeFile(join(source, "index.js"), "export function register() {}\n");
  await writeFile(join(source, "locales/en.json"), JSON.stringify({ name: "Example", description: "Example plugin" }));
  return { root, source, output, index: join(output, "release-index.json"), archive: join(output, "example.offline", "1.0.0.zip") };
}

function run(script, ...args) {
  return spawnSync(process.execPath, [script, ...args], { encoding: "utf8", timeout: 120_000 });
}

test("offline batch writes validated immutable releases and refuses changed bytes", async (t) => {
  const f = await fixture(t);
  let result = run(publisher, "offline-batch", f.output, f.source);
  assert.equal(result.status, 0, result.stderr);
  const original = await readFile(f.archive);
  result = run(validator, "--v5-index", f.index);
  assert.equal(result.status, 0, result.stderr);
  result = run(publisher, "offline-batch", f.output, f.source);
  assert.equal(result.status, 0, result.stderr);
  await writeFile(join(f.source, "index.js"), "export function register() { return 1; }\n");
  result = run(publisher, "offline-batch", f.output, f.source);
  assert.notEqual(result.status, 0);
  assert.deepEqual(await readFile(f.archive), original);
  assert.equal(run(validator, "--v5-index", f.index).status, 0);
});

test("local package and check commands leave legacy artifacts untouched and reject collisions", async (t) => {
  const f = await fixture(t);
  const sourceRoot = join(f.root, "plugins");
  const legacy = join(f.root, "web", ".data", "plugin-zips", "example.offline.zip");
  await mkdir(sourceRoot);
  await cp(f.source, join(sourceRoot, "first"), { recursive: true });
  await mkdir(join(f.root, "web", ".data", "plugin-zips"), { recursive: true });
  await writeFile(legacy, "released legacy bytes");

  let result = run(publisher, "offline-check", sourceRoot);
  assert.equal(result.status, 0, result.stderr);
  result = run(publisher, "offline-local", f.output, sourceRoot);
  assert.equal(result.status, 0, result.stderr);
  const archive = await readFile(f.archive);
  const index = await readFile(f.index);
  await writeFile(join(sourceRoot, "first", "index.js"), "export function register() { return 1; }\n");
  result = run(publisher, "offline-local", f.output, sourceRoot);
  assert.notEqual(result.status, 0);
  assert.deepEqual(await readFile(f.archive), archive);
  assert.deepEqual(await readFile(f.index), index);
  assert.equal(await readFile(legacy, "utf8"), "released legacy bytes");
  await cp(join(sourceRoot, "first"), join(sourceRoot, "second"), { recursive: true });
  result = run(publisher, "offline-check", sourceRoot);
  assert.notEqual(result.status, 0);
  assert.equal(await readFile(legacy, "utf8"), "released legacy bytes");
});

test("release validator rejects corruption and index metadata drift", async (t) => {
  const f = await fixture(t);
  const result = run(publisher, "offline-batch", f.output, f.source);
  assert.equal(result.status, 0, result.stderr);
  const index = JSON.parse(await readFile(f.index, "utf8"));
  index.releases[0].name = "Wrong";
  await writeFile(f.index, JSON.stringify(index));
  assert.notEqual(run(validator, "--v5-index", f.index).status, 0);
  const bytes = Buffer.from("not a zip");
  await writeFile(f.archive, bytes);
  assert.notEqual(run(validator, "--v5-index", f.index).status, 0);
  index.releases[0].sha256 = createHash("sha256").update(bytes).digest("hex");
  await writeFile(f.index, JSON.stringify(index));
  assert.notEqual(run(validator, "--v5-index", f.index).status, 0);
});

test("offline batch rejects legacy protocol and missing localized metadata", async (t) => {
  const f = await fixture(t);
  const manifestPath = join(f.source, "openpets.plugin.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.sdkVersion = "3.0.0";
  await writeFile(manifestPath, JSON.stringify(manifest));
  assert.notEqual(run(publisher, "offline-batch", f.output, f.source).status, 0);
  manifest.sdkVersion = "4.0.0";
  manifest.minOpenPetsVersion = "4.0.0";
  await writeFile(manifestPath, JSON.stringify(manifest));
  assert.notEqual(run(publisher, "offline-batch", f.output, f.source).status, 0);
  manifest.minOpenPetsVersion = "5.0.0";
  manifest.assets = { icons: { missing: "assets/missing.svg" } };
  await writeFile(manifestPath, JSON.stringify(manifest));
  assert.notEqual(run(publisher, "offline-batch", f.output, f.source).status, 0);
  delete manifest.assets;
  await writeFile(manifestPath, JSON.stringify(manifest));
  await rm(join(f.source, "index.js"));
  assert.notEqual(run(publisher, "offline-batch", f.output, f.source).status, 0);
  await writeFile(join(f.source, "index.js"), "export function register() {}\n");
  await rm(join(f.source, "locales/en.json"));
  assert.notEqual(run(publisher, "offline-batch", f.output, f.source).status, 0);
});
