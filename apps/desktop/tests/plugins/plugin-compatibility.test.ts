import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { pluginCompatibilityReason } from "../../src/plugins/plugin-manifest.js";
import { PluginService } from "../../src/plugins/plugin-service.js";
import type { PluginJsHost } from "../../src/plugins/plugin-js-host.js";
import type { PluginPetApi } from "../../src/plugins/plugin-pet-api.js";

const manifest = {
  manifestVersion: 3, id: "example.compatible", name: "Example", version: "1.0.0",
  runtime: "javascript", sdkVersion: "4.0.0", minOpenPetsVersion: "5.0.0",
  entry: "index.js", permissions: [],
} as const;

test("protocol and semantic version bounds govern discovery", () => {
  assert.equal(pluginCompatibilityReason(manifest, "5.0.0-beta.1"), undefined);
  assert.equal(pluginCompatibilityReason({ ...manifest, minOpenPetsVersion: "5.1.0" }, "5.1.0-beta.1"), undefined);
  assert.ok(pluginCompatibilityReason({ ...manifest, minOpenPetsVersion: "5.0.1" }, "5.0.0-beta.1"));
  assert.ok(pluginCompatibilityReason({ ...manifest, maxOpenPetsVersion: "5.0.0" }, "5.0.1"));
  const olderSdkReason = pluginCompatibilityReason({ ...manifest, sdkVersion: "3.0.0" }, "5.0.0");
  assert.match(olderSdkReason ?? "", /older OpenPets SDK \(3\.0\.0\)/);
  const newerSdkReason = pluginCompatibilityReason({ ...manifest, sdkVersion: "5.0.0" }, "5.0.0");
  assert.match(newerSdkReason ?? "", /newer OpenPets SDK \(5\.0\.0\)/);
  assert.ok(pluginCompatibilityReason({ ...manifest, minOpenPetsVersion: undefined }, "5.0.0"));
  assert.ok(pluginCompatibilityReason(manifest, "4.1.0"));
});

test("incompatible local replacement and startup preserve data and never start code", async () => {
  const root = await mkdtemp(join(tmpdir(), "openpets-compatibility-"));
  try {
    const source = join(root, "source");
    await mkdir(source);
    await writeFile(join(source, "index.js"), "export default {};");
    await writeFile(join(source, "openpets.plugin.json"), JSON.stringify(manifest));
    let starts = 0;
    const jsHost: PluginJsHost = {
      async startPlugin() {
        starts += 1;
        return { stop() {} };
      },
    };
    const petApi: PluginPetApi = {
      speak() {}, moveBy() {}, wander() {}, moveToHome() {},
    };
    const options = { userDataPath: join(root, "profile"), petApi, jsHost, currentAppVersion: "5.0.0", seedBundledPlugins: false, disableCatalog: true };
    const service = new PluginService(options);
    await service.start();
    assert.equal((await service.loadLocalPath(source, { autoApprove: true })).ok, true);
    service.stateStore.replaceConfig(manifest.id, { saved: "value" });
    const storage = join(options.userDataPath, "plugin-storage", `${manifest.id}.json`);
    await mkdir(join(options.userDataPath, "plugin-storage"), { recursive: true });
    await writeFile(storage, "retained");
    const before = service.stateStore.getRecord(manifest.id)!;
    await writeFile(join(source, "openpets.plugin.json"), JSON.stringify({ ...manifest, version: "2.0.0", sdkVersion: "3.0.0" }));
    assert.equal((await service.loadLocalPath(source, { autoApprove: true })).ok, false);
    assert.equal(service.stateStore.getRecord(manifest.id)?.version, before.version);
    assert.equal(await readFile(storage, "utf8"), "retained");
    await service.stop();

    const oldManifest = { ...manifest, sdkVersion: "3.0.0" };
    await writeFile(before.manifestPath, JSON.stringify(oldManifest));
    const restarted = new PluginService(options);
    await restarted.start();
    assert.equal(starts, 1);
    assert.equal(restarted.stateStore.getRecord(manifest.id)?.enabled, true);
    assert.deepEqual(restarted.stateStore.getRecord(manifest.id)?.config, { saved: "value" });
    assert.ok((await restarted.getSnapshot()).plugins[0]?.brokenReason);
    assert.equal(await readFile(storage, "utf8"), "retained");
    await restarted.stop();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("catalog update rejects an incompatible release before downloading or replacing the package", async () => {
  const root = await mkdtemp(join(tmpdir(), "openpets-catalog-compatibility-"));
  try {
    let downloads = 0;
    const release = {
      id: "release-2", pluginId: manifest.id, version: "2.0.0", status: "approved",
      runtime: "javascript", sdkVersion: "3.0.0", minOpenPetsVersion: "5.0.0",
      permissions: [], downloadUrl: `https://studio-api.openpets.dev/api/marketplace/plugins/${manifest.id}/releases/2.0.0/download`,
      sha256: "a".repeat(64),
    };
    const fetchImpl: typeof fetch = async (input) => {
      if (String(input).endsWith("/download")) {
        downloads += 1;
        throw new Error("unexpected download");
      }
      return Response.json({
        ...release, id: manifest.id, releaseId: release.id, name: "Example",
        description: "Example plugin", category: "tools", tags: [],
        publisher: { id: "author", username: "author", displayName: "Author", publisherType: "community" },
        iconUrl: null, heartCount: 0, ratingAverage: null, ratingCount: 0, downloadCount: 0,
        hearted: false, myRating: null, readme: "", screenshots: [], sourceUrl: null,
        homepageUrl: null, license: null, changelog: "", releases: [release],
      });
    };
    const service = new PluginService({
      userDataPath: root, currentAppVersion: "5.0.0", seedBundledPlugins: false, fetchImpl,
      petApi: { speak() {}, moveBy() {}, wander() {}, moveToHome() {} },
    });
    await service.start();
    const installPath = join(root, "plugins", manifest.id);
    await mkdir(installPath, { recursive: true });
    const manifestPath = join(installPath, "openpets.plugin.json");
    await writeFile(manifestPath, JSON.stringify(manifest));
    await writeFile(join(installPath, "index.js"), "working package");
    service.stateStore.upsertRecord({
      id: manifest.id, version: manifest.version, source: "catalog", installPath, manifestPath,
      manifestVersion: 3, runtime: "javascript", sdkVersion: "4.0.0",
      enabled: false, approvedPermissions: [], config: { saved: "value" },
    });
    const result = await service.updateCatalog(manifest.id);
    assert.equal(result.ok, false);
    assert.equal(downloads, 0);
    assert.equal(await readFile(join(installPath, "index.js"), "utf8"), "working package");
    assert.deepEqual(service.stateStore.getRecord(manifest.id)?.config, { saved: "value" });
    await service.stop();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("marketplace discovery selects a compatible older release without deleting release metadata", async () => {
  const root = await mkdtemp(join(tmpdir(), "openpets-marketplace-discovery-"));
  try {
    const makeRelease = (version: string, sdkVersion: string) => ({
      id: `release-${version}`, pluginId: manifest.id, version, status: "approved",
      runtime: "javascript", sdkVersion, minOpenPetsVersion: "5.0.0",
      permissions: [], downloadUrl: `https://studio-api.openpets.dev/api/marketplace/plugins/${manifest.id}/releases/${version}/download`,
      sha256: "a".repeat(64),
    });
    const incompatible = makeRelease("2.0.0", "3.0.0");
    const compatible = makeRelease("1.0.0", "4.0.0");
    const summary = {
      ...incompatible, id: manifest.id, releaseId: incompatible.id, name: "Example",
      description: "Example plugin", category: "tools", tags: [],
      publisher: { id: "author", username: "author", displayName: "Author", publisherType: "community" },
      iconUrl: null, heartCount: 0, ratingAverage: null, ratingCount: 0, downloadCount: 0,
      hearted: false, myRating: null,
    };
    const requestedUrls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const target = new URL(String(input));
      requestedUrls.push(target.href);
      return target.pathname === "/api/marketplace/plugins"
        ? Response.json({ plugins: [summary], total: 1, offset: 0, limit: 20 })
        : Response.json({
          ...summary, readme: "", screenshots: [], sourceUrl: null,
          homepageUrl: null, license: null, changelog: "", releases: [incompatible, compatible],
        });
    };
    const service = new PluginService({
      userDataPath: root, currentAppVersion: "5.0.0", seedBundledPlugins: false, fetchImpl,
      petApi: { speak() {}, moveBy() {}, wander() {}, moveToHome() {} },
    });
    await service.start();
    const page = await service.getMarketplacePlugins();
    assert.equal(page.plugins[0]?.version, "1.0.0");
    assert.ok(requestedUrls[0]?.includes("sdkMajor=4"));
    assert.ok(requestedUrls[0]?.includes("appVersion=5.0.0"));
    const detail = await service.getMarketplacePlugin(manifest.id);
    assert.equal(detail.version, "1.0.0");
    assert.equal(detail.releases.length, 2);
    await service.stop();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
