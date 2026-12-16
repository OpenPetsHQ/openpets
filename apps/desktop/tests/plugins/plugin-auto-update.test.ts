import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { commitPluginInstall, recoverPluginInstallTransactions } from "../../src/plugins/plugin-install-transaction.js";
import { loadPluginLocales } from "../../src/plugins/plugin-i18n.js";

import type { PluginJsHost, PluginJsHostStartOptions } from "../../src/plugins/plugin-js-host.js";
import { effectiveCatalogAuthScopeEntries, type PluginPermission } from "../../src/plugins/plugin-manifest.js";
import { PluginService } from "../../src/plugins/plugin-service.js";
import { diffPluginApprovals, resolveBundledSeedAction } from "../../src/plugins/plugin-update-policy.js";
import { makePluginTestZip } from "./plugin-test-zip.js";

// 1. Pure approval diffing & bundled seed policy.
{
  const same = diffPluginApprovals({
    approvedPermissions: ["pet:speak", "network"],
    approvedNetworkHosts: ["api.example.com"],
    candidatePermissions: ["pet:speak"],
    candidateNetworkHosts: [],
  });
  assert.equal(same.expanded, false);

  const addedPerm = diffPluginApprovals({
    approvedPermissions: ["pet:speak"],
    approvedNetworkHosts: [],
    candidatePermissions: ["pet:speak", "clipboard"],
    candidateNetworkHosts: [],
  });
  assert.equal(addedPerm.expanded, true);
  assert.deepEqual(addedPerm.addedPermissions, ["clipboard"]);

  // Bare hostname approval must NEVER cover an explicit host:port addition.
  const addedPort = diffPluginApprovals({
    approvedPermissions: ["network"],
    approvedNetworkHosts: ["api.example.com"],
    candidatePermissions: ["network"],
    candidateNetworkHosts: ["api.example.com:8443"],
  });
  assert.equal(addedPort.expanded, true);
  assert.deepEqual(addedPort.addedNetworkHosts, ["api.example.com:8443"]);

  // Adding a new OAuth scope must expand approvals and block silent auto-updates.
  const addedScope = diffPluginApprovals({
    approvedPermissions: ["auth"],
    approvedAuthScopes: ["google:https://www.googleapis.com/auth/calendar.events.readonly"],
    candidatePermissions: ["auth"],
    candidateAuthScopes: [
      "google:https://www.googleapis.com/auth/calendar.events.readonly",
      "google:https://www.googleapis.com/auth/gmail.readonly",
    ],
  });
  assert.equal(addedScope.expanded, true);
  assert.deepEqual(addedScope.addedAuthScopes, ["google:https://www.googleapis.com/auth/gmail.readonly"]);

  const sameScopes = diffPluginApprovals({
    approvedPermissions: ["auth"],
    approvedAuthScopes: ["google:https://www.googleapis.com/auth/gmail.readonly", "google:email"],
    candidatePermissions: ["auth"],
    candidateAuthScopes: ["google:https://www.googleapis.com/auth/gmail.readonly"],
  });
  assert.equal(sameScopes.expanded, false);
  assert.deepEqual(sameScopes.addedAuthScopes, []);

  // Dropping the manifest `auth` block while keeping `"auth"` permission falls back to
  // legacy defaults and must count as an approval expansion for narrowly approved plugins.
  const droppedAuthBlock = diffPluginApprovals({
    approvedPermissions: ["auth"],
    approvedAuthScopes: ["spotify:user-read-playback-state"],
    candidatePermissions: ["auth"],
    candidateAuthScopes: effectiveCatalogAuthScopeEntries(["auth"], undefined),
  });
  assert.equal(droppedAuthBlock.expanded, true);
  assert.deepEqual(droppedAuthBlock.addedAuthScopes, [
    "google:https://www.googleapis.com/auth/calendar.events.readonly",
    "spotify:user-modify-playback-state",
    "spotify:user-read-currently-playing",
  ]);

  assert.equal(
    resolveBundledSeedAction({
      bundledVersion: "1.0.0",
      existingVersion: "1.1.0",
      existingIsBundled: true,
      existingSource: "catalog",
      overlayValidOnDisk: true,
    }),
    "keep-overlay",
  );
  assert.equal(
    resolveBundledSeedAction({
      bundledVersion: "1.0.0",
      existingVersion: "1.1.0",
      existingIsBundled: true,
      existingSource: "catalog",
      overlayValidOnDisk: false,
    }),
    "seed-bundled",
  );
  assert.equal(
    resolveBundledSeedAction({
      bundledVersion: "1.2.0",
      existingVersion: "1.1.0",
      existingIsBundled: true,
      existingSource: "catalog",
      overlayValidOnDisk: true,
    }),
    "seed-bundled",
  );
  assert.equal(
    resolveBundledSeedAction({
      bundledVersion: "1.2.0",
      existingVersion: "1.0.0",
      existingIsBundled: false,
      existingSource: "local",
      overlayValidOnDisk: true,
    }),
    "skip-local",
  );
}

// 2. End-to-end PluginService background auto-update, revocation, deferral, and bundled overlays.
interface MockReleaseSpec {
  readonly id: string;
  readonly version: string;
  readonly permissions: readonly PluginPermission[];
  readonly networkHosts?: readonly string[];
  readonly minOpenPetsVersion?: string;
  readonly disabled?: boolean;
  readonly withdrawnVersions?: readonly string[];
}

function buildPluginZip(spec: MockReleaseSpec): { readonly zip: Buffer; readonly sha256: string; readonly downloadUrl: string } {
  const manifest = {
    manifestVersion: 3,
    id: spec.id,
    name: spec.id,
    version: spec.version,
    runtime: "javascript",
    sdkVersion: "4.0.0",
    minOpenPetsVersion: spec.minOpenPetsVersion ?? "5.0.0",
    entry: "index.js",
    permissions: spec.permissions,
    ...(spec.networkHosts && spec.networkHosts.length > 0 ? { network: { hosts: spec.networkHosts } } : {}),
  };
  const zip = makePluginTestZip([
    { name: "openpets.plugin.json", data: Buffer.from(JSON.stringify(manifest)) },
    { name: "index.js", data: Buffer.from("OpenPetsPlugin.register({ start() {} });\n") },
  ]);
  return {
    zip,
    sha256: createHash("sha256").update(zip).digest("hex"),
    downloadUrl: `https://studio-api.openpets.dev/api/marketplace/plugins/${spec.id}/releases/${spec.version}/download`,
  };
}

const tempRoot = mkdtempSync(join(tmpdir(), "openpets-plugin-auto-update-"));
const userDataPath = join(tempRoot, "userData");
const bundledRoot = join(tempRoot, "bundled");
mkdirSync(userDataPath, { recursive: true });

function writeBundledSource(id: string, version: string, permissions: readonly PluginPermission[]): void {
  const dir = join(bundledRoot, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "openpets.plugin.json"),
    JSON.stringify({
      manifestVersion: 3,
      id,
      name: id,
      version,
      runtime: "javascript",
      sdkVersion: "4.0.0",
      minOpenPetsVersion: "5.0.0",
      entry: "index.js",
      permissions,
    }),
  );
  writeFileSync(join(dir, "index.js"), "OpenPetsPlugin.register({ start() {} });\n");
}

try {
  // Seed bundled official plugin openpets.reminders at 1.0.0.
  writeBundledSource("openpets.reminders", "1.0.0", ["pet:speak"]);

  const startedIds: string[] = [];
  const jsHost: PluginJsHost = {
    async startPlugin(options: PluginJsHostStartOptions) {
      startedIds.push(`${options.record.id}@${options.record.version}`);
      return { stop() {} };
    },
  };

  let catalogSpecs: MockReleaseSpec[] = [];
  let detailReleasesById = new Map<string, MockReleaseSpec[]>();
  const zipByUrl = new Map<string, Buffer>();

  const registerCatalog = (specs: MockReleaseSpec[], extraDetails: Record<string, MockReleaseSpec[]> = {}) => {
    catalogSpecs = specs;
    detailReleasesById = new Map(Object.entries(extraDetails));
    zipByUrl.clear();
    for (const spec of [...specs, ...Object.values(extraDetails).flat()]) {
      const built = buildPluginZip(spec);
      zipByUrl.set(built.downloadUrl, built.zip);
    }
  };

  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    const parsed = new URL(url);
    const zip = zipByUrl.get(url);
    if (zip) {
      return new Response(new Uint8Array(zip));
    }
    if (parsed.pathname === "/api/marketplace/catalog.v2.json") {
      return Response.json({
        version: 2,
        generatedAt: "2026-12-11T12:00:00Z",
        plugins: catalogSpecs.map((spec) => {
          const built = buildPluginZip(spec);
          return {
            id: spec.id,
            name: spec.id,
            version: spec.version,
            description: "Test plugin",
            runtime: "javascript",
            sdkVersion: "4.0.0",
            minOpenPetsVersion: spec.minOpenPetsVersion ?? "5.0.0",
            permissions: spec.permissions,
            ...(spec.networkHosts && spec.networkHosts.length > 0 ? { network: { hosts: spec.networkHosts } } : {}),
            downloadUrl: built.downloadUrl,
            sha256: built.sha256,
            publisherType: "official",
            ...(spec.disabled ? { disabled: true } : {}),
            ...(spec.withdrawnVersions ? { withdrawnVersions: spec.withdrawnVersions } : {}),
          };
        }),
      });
    }
    const detailMatch = parsed.pathname.match(/\/api\/marketplace\/plugins\/([^/]+)$/);
    if (detailMatch) {
      const pluginId = decodeURIComponent(detailMatch[1]);
      const specs = detailReleasesById.get(pluginId) ?? catalogSpecs.filter((s) => s.id === pluginId);
      const releases = specs.map((spec) => {
        const built = buildPluginZip(spec);
        return {
          id: `rel-${spec.version}`,
          pluginId: spec.id,
          version: spec.version,
          status: "approved",
          runtime: "javascript",
          sdkVersion: "4.0.0",
          minOpenPetsVersion: spec.minOpenPetsVersion ?? "5.0.0",
          permissions: spec.permissions,
          ...(spec.networkHosts && spec.networkHosts.length > 0 ? { network: { hosts: spec.networkHosts } } : {}),
          downloadUrl: built.downloadUrl,
          sha256: built.sha256,
        };
      });
      const primary = releases[0];
      return Response.json({
        ...primary,
        id: pluginId,
        releaseId: primary.id,
        name: pluginId,
        description: "Test plugin",
        category: "tools",
        tags: [],
        publisher: { id: "official", username: "openpets", displayName: "OpenPets", publisherType: "official" },
        iconUrl: null,
        heartCount: 0,
        ratingAverage: null,
        ratingCount: 0,
        downloadCount: 0,
        hearted: false,
        myRating: null,
        readme: "",
        screenshots: [],
        sourceUrl: null,
        homepageUrl: null,
        license: null,
        changelog: "",
        releases,
      });
    }
    return new Response("not found", { status: 404 });
  };

  let busyPluginId: string | null = null;
  let busyOnZipDownloadForId: string | null = null;
  let onZipDownload: (() => Promise<void>) | undefined;
  const fetchImplWithHook: typeof fetch = async (input, init) => {
    const url = String(input);
    if (busyOnZipDownloadForId && url.includes(`/plugins/${busyOnZipDownloadForId}/releases/`)) {
      busyPluginId = busyOnZipDownloadForId;
    }
    const response = await fetchImpl(input, init);
    if (url.includes("/plugins/test.narrow/releases/")) {
      await onZipDownload?.();
    }
    return response;
  };
  const service = new PluginService({
    userDataPath,
    bundledPluginSourceDirs: [bundledRoot],
    seedBundledPlugins: true,
    jsHost,
    fetchImpl: fetchImplWithHook,
    currentAppVersion: "5.0.0",
    petApi: { speak() {}, moveBy() {}, wander() {}, moveToHome() {} },
    isPluginBusy: (id) => id === busyPluginId,
  });

  try {
    await service.start();
    assert.equal(service.stateStore.getRecord("openpets.reminders")?.version, "1.0.0");
    assert.equal(service.stateStore.getRecord("openpets.reminders")?.bundled, true);

    // Install a catalog plugin with [network, pet:speak] plus a disabled plugin and an incompatible-latest plugin.
    const installMockPlugin = (id: string, version: string, permissions: readonly PluginPermission[], enabled: boolean, networkHosts?: readonly string[]) => {
      const installPath = join(userDataPath, "plugins", id);
      mkdirSync(installPath, { recursive: true });
      const manifest = {
        manifestVersion: 3,
        id,
        name: id,
        version,
        runtime: "javascript",
        sdkVersion: "4.0.0",
        minOpenPetsVersion: "5.0.0",
        entry: "index.js",
        permissions,
        ...(networkHosts && networkHosts.length > 0 ? { network: { hosts: networkHosts } } : {}),
      };
      const manifestPath = join(installPath, "openpets.plugin.json");
      writeFileSync(manifestPath, JSON.stringify(manifest));
      writeFileSync(join(installPath, "index.js"), "OpenPetsPlugin.register({ start() {} });\n");
      service.stateStore.upsertRecord({
        id,
        version,
        source: "catalog",
        installPath,
        manifestPath,
        manifestVersion: 3,
        runtime: "javascript",
        sdkVersion: "4.0.0",
        enabled,
        approvedPermissions: [...permissions],
        approvedNetworkHosts: networkHosts ? [...networkHosts] : undefined,
        config: { custom: true },
      });
    };

    installMockPlugin("test.narrow", "1.0.0", ["network", "pet:speak"], true, ["api.example.com"]);
    installMockPlugin("test.expand", "1.0.0", ["pet:speak"], true);
    installMockPlugin("test.disabled", "1.0.0", ["pet:speak"], false);
    installMockPlugin("test.compat", "1.0.0", ["pet:speak"], true);

    // First pass: bundled plugin is busy (deferred!), test.narrow drops network (auto-updates & revokes!),
    // test.expand requests clipboard (held for approval!), test.disabled updates files only (stays disabled!),
    // test.compat has latest 2.0.0 requiring 5.2.0 so falls back to intermediate 1.1.0!
    busyPluginId = "openpets.reminders";
    registerCatalog(
      [
        { id: "openpets.reminders", version: "1.1.0", permissions: ["pet:speak"] },
        { id: "test.narrow", version: "1.1.0", permissions: ["pet:speak"] },
        { id: "test.expand", version: "1.1.0", permissions: ["pet:speak", "clipboard"] },
        { id: "test.disabled", version: "1.1.0", permissions: ["pet:speak"] },
        { id: "test.compat", version: "2.0.0", permissions: ["pet:speak"], minOpenPetsVersion: "5.2.0" },
      ],
      {
        "test.compat": [
          { id: "test.compat", version: "2.0.0", permissions: ["pet:speak"], minOpenPetsVersion: "5.2.0" },
          { id: "test.compat", version: "1.1.0", permissions: ["pet:speak"], minOpenPetsVersion: "5.0.0" },
        ],
      },
    );

    const pass1 = await service.checkAndApplyPluginUpdates({
      manual: false,
      autoUpdatePlugins: true,
      shouldSkipBackoff: () => false,
      recordFailure: () => undefined,
      clearFailure: () => undefined,
      now: () => 10_000,
    });

    assert.equal(pass1.state, "pending-approval");
    assert.deepEqual(pass1.deferredIds, ["openpets.reminders"]);
    assert.deepEqual(pass1.pendingApprovalIds, ["test.expand"]);
    assert.ok(pass1.updatedIds.includes("test.narrow"));
    assert.ok(pass1.updatedIds.includes("test.disabled"));
    assert.ok(pass1.updatedIds.includes("test.compat"));

    // test.narrow updated AND revoked dropped "network" permission.
    const narrowRecord = service.stateStore.getRecord("test.narrow");
    assert.equal(narrowRecord?.version, "1.1.0");
    assert.deepEqual(narrowRecord?.approvedPermissions, ["pet:speak"]);
    assert.equal(narrowRecord?.approvedNetworkHosts, undefined);

    // test.disabled updated files to 1.1.0 without starting runtime.
    const disabledRecord = service.stateStore.getRecord("test.disabled");
    assert.equal(disabledRecord?.version, "1.1.0");
    assert.equal(disabledRecord?.enabled, false);
    assert.equal(startedIds.includes("test.disabled@1.1.0"), false);

    // test.compat picked intermediate compatible 1.1.0.
    assert.equal(service.stateStore.getRecord("test.compat")?.version, "1.1.0");

    // test.expand stayed at 1.0.0 with pendingApproval recorded.
    const expandRecord = service.stateStore.getRecord("test.expand");
    assert.equal(expandRecord?.version, "1.0.0");
    assert.equal(expandRecord?.update?.pendingApproval?.version, "1.1.0");
    assert.deepEqual(expandRecord?.update?.pendingApproval?.addedPermissions, ["clipboard"]);

    // Even a shared manual "Check for updates" must still respect busy plugin sessions (only explicit per-plugin update bypasses).
    const manualBusyPass = await service.checkAndApplyPluginUpdates({
      manual: true,
      autoUpdatePlugins: true,
      shouldSkipBackoff: () => false,
      recordFailure: () => undefined,
      clearFailure: () => undefined,
      now: () => 12_000,
    });
    assert.deepEqual(manualBusyPass.deferredIds, ["openpets.reminders"]);

    // Second pass: test.narrow tries to re-add "network" -> MUST be blocked because 1.1.0 revoked it!
    // Also clear busyPluginId so bundled openpets.reminders auto-updates to overlay 1.1.0.
    busyPluginId = null;
    registerCatalog([
      { id: "openpets.reminders", version: "1.1.0", permissions: ["pet:speak"] },
      { id: "test.narrow", version: "1.2.0", permissions: ["network", "pet:speak"], networkHosts: ["api.example.com"] },
    ]);

    const pass2 = await service.checkAndApplyPluginUpdates({
      manual: false,
      autoUpdatePlugins: true,
      shouldSkipBackoff: () => false,
      recordFailure: () => undefined,
      clearFailure: () => undefined,
      now: () => 20_000,
    });
    assert.deepEqual(pass2.updatedIds, ["openpets.reminders"]);
    assert.deepEqual(pass2.pendingApprovalIds, ["test.narrow"]);
    assert.equal(service.stateStore.getRecord("test.narrow")?.version, "1.1.0", "re-added permission must require fresh approval");

    // Bundled overlay retained bundled: true and survives restart seeding!
    const overlayRecord = service.stateStore.getRecord("openpets.reminders");
    assert.equal(overlayRecord?.version, "1.1.0");
    assert.equal(overlayRecord?.bundled, true);

    await service.seedBundledPlugins();
    assert.equal(service.stateStore.getRecord("openpets.reminders")?.version, "1.1.0", "startup seed must keep newer valid overlay");

    // If the plugin becomes busy mid-download, the staged swap must be deferred without interrupting the session.
    busyPluginId = null;
    busyOnZipDownloadForId = "openpets.reminders";
    registerCatalog([{ id: "openpets.reminders", version: "1.1.5", permissions: ["pet:speak"] }]);
    const midDownloadPass = await service.checkAndApplyPluginUpdates({
      manual: false,
      autoUpdatePlugins: true,
      shouldSkipBackoff: () => false,
      recordFailure: () => undefined,
      clearFailure: () => undefined,
      now: () => 25_000,
    });
    busyOnZipDownloadForId = null;
    busyPluginId = null;
    assert.deepEqual(midDownloadPass.deferredIds, ["openpets.reminders"]);
    assert.equal(service.stateStore.getRecord("openpets.reminders")?.version, "1.1.0", "mid-download busy session must defer swap");

    // If a newer overlay loses its entry file on disk, startup seed must restore the immutable bundled copy.
    rmSync(join(overlayRecord!.installPath, "index.js"));
    await service.seedBundledPlugins();
    assert.equal(service.stateStore.getRecord("openpets.reminders")?.version, "1.0.0", "damaged overlay must restore bundled copy");

    // When a newer bundled version 1.2.0 ships with OpenPets, startup seed supersedes any older overlay.
    writeBundledSource("openpets.reminders", "1.2.0", ["pet:speak"]);
    await service.seedBundledPlugins();
    assert.equal(service.stateStore.getRecord("openpets.reminders")?.version, "1.2.0", "newer bundled version must supersede older overlay");

    // An interrupted bundled overlay transaction (or deferred cleanup) must recover cleanly on next launch.
    const bundledBeforeInterrupt = service.stateStore.getRecord("openpets.reminders")!;
    const stagePath = join(userDataPath, "plugins", ".tmp-openpets.reminders-interrupt");
    mkdirSync(stagePath, { recursive: true });
    writeFileSync(
      join(stagePath, "openpets.plugin.json"),
      JSON.stringify({
        manifestVersion: 3,
        id: "openpets.reminders",
        name: "openpets.reminders",
        version: "1.3.0",
        runtime: "javascript",
        sdkVersion: "4.0.0",
        minOpenPetsVersion: "5.0.0",
        entry: "index.js",
        permissions: ["pet:speak"],
      }),
    );
    writeFileSync(join(stagePath, "index.js"), "OpenPetsPlugin.register({ start() {} });\n");
    let deferredCleanupLogged = false;
    await commitPluginInstall({
      userDataPath,
      id: "openpets.reminders",
      stagePath,
      previous: bundledBeforeInterrupt,
      store: service.stateStore,
      cleanupCommitted: async () => {
        throw new Error("simulated deferred cleanup");
      },
      onCleanupWarning: () => {
        deferredCleanupLogged = true;
      },
      activate: async () => {
        service.stateStore.upsertRecord({
          ...bundledBeforeInterrupt,
          version: "1.3.0",
        });
      },
    });
    assert.equal(deferredCleanupLogged, true);
    await recoverPluginInstallTransactions(userDataPath, service.stateStore, () => undefined);
    assert.equal(service.stateStore.getRecord("openpets.reminders")?.version, "1.3.0");
    assert.equal(service.stateStore.getRecord("openpets.reminders")?.bundled, true);

    // If the marketplace disables a bundled plugin while an overlay is running, revert immediately to the immutable bundled copy (1.2.0).
    registerCatalog([{ id: "openpets.reminders", version: "1.3.0", permissions: ["pet:speak"], disabled: true }]);
    await service.checkAndApplyPluginUpdates({
      manual: false,
      autoUpdatePlugins: true,
      shouldSkipBackoff: () => false,
      recordFailure: () => undefined,
      clearFailure: () => undefined,
      now: () => 30_000,
    });
    assert.equal(
      service.stateStore.getRecord("openpets.reminders")?.version,
      "1.2.0",
      "disabled marketplace entry must revert bundled overlay back to immutable bundled copy",
    );

    // A catalog disable during a ZIP download wins over activation of the replacement.
    const offeredPlugin = { id: "test.narrow", version: "1.2.0", permissions: ["pet:speak"] } as const;
    registerCatalog([{ ...offeredPlugin, permissions: [...offeredPlugin.permissions] }]);
    let catalogDisable: ReturnType<typeof service.getCatalogSnapshot> | undefined;
    onZipDownload = async () => {
      registerCatalog([{ ...offeredPlugin, permissions: [...offeredPlugin.permissions], disabled: true }]);
      catalogDisable = service.getCatalogSnapshot(true);
      await new Promise<void>((resolve) => setImmediate(resolve));
    };
    const raced = await service.checkAndApplyPluginUpdates({
      manual: false,
      autoUpdatePlugins: true,
      shouldSkipBackoff: () => false,
      recordFailure: () => undefined,
      clearFailure: () => undefined,
      now: () => 35_000,
    });
    onZipDownload = undefined;
    assert.ok(catalogDisable);
    await catalogDisable;
    assert.equal(raced.updatedIds.includes("test.narrow"), false);
    assert.equal(service.stateStore.getRecord("test.narrow")?.enabled, false);
    assert.equal(service.stateStore.getRecord("test.narrow")?.catalogDisabled, true);
    assert.equal(startedIds.includes("test.narrow@1.2.0"), false);

    // A plugin whose installed version was withdrawn (marked catalogDisabled) still auto-updates to a newer approved release.
    const installedNarrowVersion = service.stateStore.getRecord("test.narrow")!.version;
    registerCatalog([
      {
        id: "test.narrow",
        version: "1.3.0",
        permissions: ["pet:speak"],
        withdrawnVersions: [installedNarrowVersion],
      },
    ]);
    const replacedWithdrawn = await service.checkAndApplyPluginUpdates({
      manual: false,
      autoUpdatePlugins: true,
      shouldSkipBackoff: () => false,
      recordFailure: () => undefined,
      clearFailure: () => undefined,
      now: () => 40_000,
    });
    assert.ok(
      replacedWithdrawn.updatedIds.includes("test.narrow"),
      "withdrawn installed version must auto-update to newer approved replacement",
    );
    assert.equal(service.stateStore.getRecord("test.narrow")?.version, "1.3.0");
    assert.equal(service.stateStore.getRecord("test.narrow")?.catalogDisabled, undefined);

    // Nested locale JSON objects flatten cleanly at desktop load time to match the marketplace validator.
    const nestedLocaleDir = join(tempRoot, "nested-locale-plugin");
    mkdirSync(join(nestedLocaleDir, "locales"), { recursive: true });
    writeFileSync(
      join(nestedLocaleDir, "locales", "en.json"),
      JSON.stringify({ plugin: { name: "Nested Title", description: "Nested Body" } }),
    );
    const loadedLocales = await loadPluginLocales(nestedLocaleDir);
    assert.equal(loadedLocales.en?.["plugin.name"], "Nested Title");
    assert.equal(loadedLocales.en?.["plugin.description"], "Nested Body");

    // If a retained bundled overlay fails runtime startup on launch, service.start() restores and starts the immutable bundled copy immediately.
    const crashRoot = mkdtempSync(join(tmpdir(), "openpets-bundled-overlay-crash-"));
    try {
      const crashUserData = join(crashRoot, "userData");
      const crashBundled = join(crashRoot, "bundled");
      mkdirSync(crashUserData, { recursive: true });
      const bundledDir = join(crashBundled, "openpets.reminders");
      mkdirSync(bundledDir, { recursive: true });
      writeFileSync(
        join(bundledDir, "openpets.plugin.json"),
        JSON.stringify({
          manifestVersion: 3,
          id: "openpets.reminders",
          name: "Quick Reminders",
          version: "1.0.0",
          runtime: "javascript",
          sdkVersion: "4.0.0",
          minOpenPetsVersion: "5.0.0",
          entry: "index.js",
          permissions: ["pet:speak"],
        }),
      );
      writeFileSync(join(bundledDir, "index.js"), "OpenPetsPlugin.register({ start() {} });\n");

      // Pre-populate a syntactically valid 1.5.0 overlay on disk that throws inside startPlugin.
      const overlayInstall = join(crashUserData, "plugins", "openpets.reminders");
      mkdirSync(overlayInstall, { recursive: true });
      const overlayManifestPath = join(overlayInstall, "openpets.plugin.json");
      writeFileSync(
        overlayManifestPath,
        JSON.stringify({
          manifestVersion: 3,
          id: "openpets.reminders",
          name: "Quick Reminders",
          version: "1.5.0",
          runtime: "javascript",
          sdkVersion: "4.0.0",
          minOpenPetsVersion: "5.0.0",
          entry: "index.js",
          permissions: ["pet:speak"],
        }),
      );
      writeFileSync(join(overlayInstall, "index.js"), "OpenPetsPlugin.register({ start() {} });\n");

      const crashHost: PluginJsHost = {
        async startPlugin(options: PluginJsHostStartOptions) {
          if (options.record.version === "1.5.0") {
            throw new Error("overlay runtime crash on startup");
          }
          return { stop() {} };
        },
      };
      const crashService = new PluginService({
        userDataPath: crashUserData,
        bundledPluginSourceDirs: [crashBundled],
        seedBundledPlugins: true,
        jsHost: crashHost,
        currentAppVersion: "5.0.0",
        petApi: { speak() {}, moveBy() {}, wander() {}, moveToHome() {} },
      });
      crashService.stateStore.initialize();
      crashService.stateStore.upsertRecord({
        id: "openpets.reminders",
        version: "1.5.0",
        source: "catalog",
        bundled: true,
        installPath: overlayInstall,
        manifestPath: overlayManifestPath,
        manifestVersion: 3,
        runtime: "javascript",
        sdkVersion: "4.0.0",
        enabled: true,
        approvedPermissions: ["pet:speak"],
        config: {},
      });
      const revertedOverlays: Array<{ id: string; version: string; reason: string }> = [];
      crashService.setOnOverlayReverted((id, version, reason) => {
        revertedOverlays.push({ id, version, reason });
      });
      try {
        await crashService.start();
        assert.equal(crashService.stateStore.getRecord("openpets.reminders")?.version, "1.0.0", "failed overlay startup must immediately restore bundled base");
        assert.equal(crashService.runtime.isPluginActive("openpets.reminders", "1.0.0"), true, "restored bundled base must be active on the same launch");
        assert.equal(revertedOverlays.length, 1, "overlay revert must notify backoff hook");
        assert.equal(revertedOverlays[0]?.id, "openpets.reminders");
        assert.equal(revertedOverlays[0]?.version, "1.5.0");

        // Second restart at identical bundled version preserves pendingApproval metadata and skips rewrite.
        crashService.stateStore.upsertRecord({
          ...crashService.stateStore.getRecord("openpets.reminders")!,
          update: {
            availableVersion: "2.0.0",
            checkedAt: "2026-12-12T12:00:00Z",
            pendingApproval: {
              version: "2.0.0",
              addedPermissions: ["notify"],
              addedNetworkHosts: [],
              detectedAt: "2026-12-12T12:00:00Z",
            },
          },
        });
        await crashService.stop();
        await crashService.start();
        assert.equal(
          crashService.stateStore.getRecord("openpets.reminders")?.update?.pendingApproval?.version,
          "2.0.0",
          "startup bundled seeding must preserve pendingApproval metadata on unchanged version",
        );

        // Corrupting the bundled plugin's entry file triggers automatic repair on next startup.
        writeFileSync(join(overlayInstall, "index.js"), "");
        await crashService.stop();
        await crashService.start();
        assert.equal(
          readFileSync(join(overlayInstall, "index.js"), "utf8"),
          "OpenPetsPlugin.register({ start() {} });\n",
          "startup bundled check must detect and repair damaged entry bytes even at the same version",
        );

        // Removed bundled plugin IDs clear bundled flag on restart so they become uninstallable.
        crashService.stateStore.upsertRecord({
          id: "openpets.former-bundled",
          version: "1.0.0",
          source: "catalog",
          bundled: true,
          installPath: overlayInstall,
          manifestPath: overlayManifestPath,
          manifestVersion: 3,
          runtime: "javascript",
          sdkVersion: "4.0.0",
          enabled: false,
          approvedPermissions: [],
          config: {},
        });
        await crashService.stop();
        await crashService.start();
        assert.equal(crashService.stateStore.getRecord("openpets.former-bundled")?.bundled, undefined);
      } finally {
        await crashService.stop();
      }
    } finally {
      rmSync(crashRoot, { recursive: true, force: true });
    }
  } finally {
    await service.stop();
  }
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}

console.log("Plugin auto-update Phase 3 behavior verified.");
