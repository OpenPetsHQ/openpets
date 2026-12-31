import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  classifyAppUpdateCapability,
  parseMacCodesignAuthority,
  validateAppUpdateFeedUrl,
} from "../../src/updates/app-update-capability.js";
import { AppUpdaterService, type ElectronAutoUpdaterLike } from "../../src/updates/app-updater.js";
import { UpdateCoordinator, type LaneCheckContext } from "../../src/updates/update-coordinator.js";
import { UpdateStateStore } from "../../src/updates/update-state-store.js";

// 1. Platform & install capability matrix.
assert.equal(
  classifyAppUpdateCapability({ platform: "darwin", isPackaged: false, hasAppUpdateYml: true, isWindowsStore: false, macSigningAuthority: "developer-id" }),
  "dev-disabled",
);
assert.equal(
  classifyAppUpdateCapability({ platform: "win32", isPackaged: true, hasAppUpdateYml: true, isWindowsStore: true }),
  "store-managed",
);
assert.equal(
  classifyAppUpdateCapability({ platform: "win32", isPackaged: true, hasAppUpdateYml: true, isWindowsStore: false }),
  "in-place",
);
assert.equal(
  classifyAppUpdateCapability({ platform: "win32", isPackaged: true, hasAppUpdateYml: false, isWindowsStore: false }),
  "manual-fallback",
);
assert.equal(
  classifyAppUpdateCapability({ platform: "darwin", isPackaged: true, hasAppUpdateYml: true, isWindowsStore: false, macSigningAuthority: "developer-id" }),
  "in-place",
);
assert.equal(
  classifyAppUpdateCapability({ platform: "darwin", isPackaged: true, hasAppUpdateYml: true, isWindowsStore: false, macSigningAuthority: "adhoc" }),
  "manual-fallback",
);
assert.equal(
  classifyAppUpdateCapability({ platform: "linux", isPackaged: true, hasAppUpdateYml: true, isWindowsStore: false, appImagePath: "/opt/OpenPets.AppImage", appImageWritable: true }),
  "in-place",
);
assert.equal(
  classifyAppUpdateCapability({ platform: "linux", isPackaged: true, hasAppUpdateYml: true, isWindowsStore: false, appImagePath: "/opt/OpenPets.AppImage", appImageWritable: false }),
  "manual-fallback",
);
assert.equal(
  classifyAppUpdateCapability({ platform: "linux", isPackaged: true, hasAppUpdateYml: true, isWindowsStore: false }),
  "manual-fallback",
);

// 2. macOS codesign parser & feed URL validation.
assert.equal(
  parseMacCodesignAuthority("Executable=/Applications/OpenPets.app/Contents/MacOS/OpenPets\nSignature=adhoc\n"),
  "adhoc",
);
assert.equal(
  parseMacCodesignAuthority("Executable=/Applications/OpenPets.app/Contents/MacOS/OpenPets\nAuthority=Developer ID Application: Boring Dystopia (TEAMID)\n"),
  "developer-id",
);
assert.equal(parseMacCodesignAuthority("code object is not signed at all"), "unknown");

assert.equal(validateAppUpdateFeedUrl("https://releases.openpets.dev/desktop", false), "https://releases.openpets.dev/desktop");
assert.equal(validateAppUpdateFeedUrl("http://127.0.0.1:8080/feed", false), null);
assert.equal(validateAppUpdateFeedUrl("http://127.0.0.1:8080/feed", true), "http://127.0.0.1:8080/feed");
assert.equal(validateAppUpdateFeedUrl("https://user:pass@releases.openpets.dev/", true), null);

const tempDir = mkdtempSync(join(tmpdir(), "openpets-app-updater-"));
try {
  const makeContext = (
    store: UpdateStateStore,
    overrides: Partial<LaneCheckContext> & { readonly channel?: "stable" | "beta"; readonly autoUpdateApp?: boolean } = {},
  ): LaneCheckContext => ({
    manual: overrides.manual ?? false,
    preferences: {
      autoUpdateApp: overrides.autoUpdateApp ?? true,
      autoUpdatePlugins: true,
      autoUpdatePets: true,
      appUpdateChannel: overrides.channel ?? "stable",
    },
    stateStore: store,
    now: overrides.now ?? (() => 1_000_000),
    shouldSkipBackoff: () => false,
    recordFailure: () => undefined,
    clearFailure: () => undefined,
  });

  // 3. In-place electron-updater lifecycle and restart teardown ordering.
  {
    const events = new EventEmitter();
    const callOrder: string[] = [];
    const fakeUpdater: ElectronAutoUpdaterLike = {
      autoDownload: false,
      autoInstallOnAppQuit: false,
      allowPrerelease: false,
      allowDowngrade: false,
      setFeedURL: () => undefined,
      on: (event, listener) => events.on(event, listener),
      checkForUpdates: async () => {
        events.emit("update-available", { version: "5.1.0" });
      },
      downloadUpdate: async () => {
        events.emit("download-progress", { percent: 55.4 });
        events.emit("update-downloaded", { version: "5.1.0" });
      },
      quitAndInstall: () => {
        callOrder.push("quitAndInstall");
      },
    };

    let downloadedReady = false;
    const store = new UpdateStateStore({ domainRootPath: join(tempDir, "in-place") });
    const updater = new AppUpdaterService({
      currentVersion: "5.0.0",
      isPackaged: true,
      probeCapability: async () => "in-place",
      loadElectronUpdater: async () => fakeUpdater,
      prepareForRestart: async () => {
        callOrder.push("prepareForRestart");
      },
      onDownloadedStateChange: (ready) => {
        downloadedReady = ready;
      },
    });

    const snapshot = await updater.checkForUpdates(makeContext(store));
    assert.equal(snapshot.state, "downloaded");
    assert.equal(snapshot.latestVersion, "5.1.0");
    assert.equal(snapshot.downloadPercent, 100);
    assert.equal(downloadedReady, true);
    assert.equal(fakeUpdater.autoInstallOnAppQuit, true);

    const restartRequests = await Promise.allSettled([
      updater.restartToInstallUpdate(),
      updater.restartToInstallUpdate(),
    ]);
    assert.equal(restartRequests[0].status, "fulfilled");
    assert.equal(restartRequests[1].status, "rejected");
    assert.deepEqual(callOrder, ["prepareForRestart", "quitAndInstall"]);
  }

  // Windows NSIS restart-to-update runs silently so users get a one-click update + relaunch instead of a manual wizard.
  {
    const runPlatformRestart = async (platform: NodeJS.Platform): Promise<[boolean | undefined, boolean | undefined]> => {
      const events = new EventEmitter();
      let received: [boolean | undefined, boolean | undefined] = [undefined, undefined];
      const fakeUpdater: ElectronAutoUpdaterLike = {
        autoDownload: false,
        autoInstallOnAppQuit: false,
        allowPrerelease: false,
        allowDowngrade: false,
        setFeedURL: () => undefined,
        on: (event, listener) => events.on(event, listener),
        checkForUpdates: async () => {
          events.emit("update-available", { version: "5.1.0" });
        },
        downloadUpdate: async () => {
          events.emit("update-downloaded", { version: "5.1.0" });
        },
        quitAndInstall: (isSilent, isForceRunAfter) => {
          received = [isSilent, isForceRunAfter];
        },
      };
      const store = new UpdateStateStore({ domainRootPath: join(tempDir, `restart-${platform}`) });
      const updater = new AppUpdaterService({
        currentVersion: "5.0.0",
        platform,
        isPackaged: true,
        probeCapability: async () => "in-place",
        loadElectronUpdater: async () => fakeUpdater,
      });
      await updater.checkForUpdates(makeContext(store));
      await updater.restartToInstallUpdate();
      return received;
    };

    assert.deepEqual(await runPlatformRestart("win32"), [true, true]);
    assert.deepEqual(await runPlatformRestart("linux"), [false, true]);
  }

  // A native download error is saved once, delays the same automatic offer, and allows explicit retry.
  {
    const events = new EventEmitter();
    let attempts = 0;
    const fakeUpdater: ElectronAutoUpdaterLike = {
      autoDownload: false,
      autoInstallOnAppQuit: false,
      allowPrerelease: false,
      allowDowngrade: false,
      setFeedURL: () => undefined,
      on: (event, listener) => events.on(event, listener),
      checkForUpdates: async () => {
        events.emit("update-available", { version: "5.1.0" });
      },
      downloadUpdate: async () => {
        attempts += 1;
        if (attempts === 1) {
          const failure = new Error("Checksum verification failed.");
          events.emit("error", failure);
          throw failure;
        }
        events.emit("update-downloaded", { version: "5.1.0" });
      },
      quitAndInstall: () => undefined,
    };
    const store = new UpdateStateStore({ domainRootPath: join(tempDir, "download-retry") });
    const updater = new AppUpdaterService({
      currentVersion: "5.0.0",
      isPackaged: true,
      probeCapability: async () => "in-place",
      loadElectronUpdater: async () => fakeUpdater,
    });
    const coordinator = new UpdateCoordinator({
      currentAppVersion: "5.0.0",
      stateStore: store,
      getPreferences: () => makeContext(store).preferences,
      runAppCheck: (context) => updater.checkForUpdates(context),
    });

    await coordinator.checkLane("app");
    assert.equal(Object.values(store.read().backoff)[0]?.failureCount, 1);
    const available = await coordinator.checkLane("app");
    assert.equal(available.app.state, "available");
    assert.equal(attempts, 1);

    const retried = await updater.downloadAvailableUpdate("5.1.0");
    assert.equal(retried.state, "downloaded");
    assert.deepEqual(store.read().backoff, {});
    coordinator.stop();
  }

  // Clicking an old offer during a native check cannot download the new release under the old label.
  {
    const events = new EventEmitter();
    let version = "5.1.0";
    let refreshStarted: (() => void) | undefined;
    let finishRefresh: (() => void) | undefined;
    const downloadedVersions: string[] = [];
    const fakeUpdater: ElectronAutoUpdaterLike = {
      autoDownload: false,
      autoInstallOnAppQuit: false,
      allowPrerelease: false,
      allowDowngrade: false,
      setFeedURL: () => undefined,
      on: (event, listener) => events.on(event, listener),
      checkForUpdates: async () => {
        if (refreshStarted) {
          await new Promise<void>((resolve) => {
            finishRefresh = resolve;
            refreshStarted?.();
          });
          version = "5.2.0";
        }
        events.emit("update-available", { version });
      },
      downloadUpdate: async () => {
        downloadedVersions.push(version);
        events.emit("update-downloaded", { version });
      },
      quitAndInstall: () => undefined,
    };
    const store = new UpdateStateStore({ domainRootPath: join(tempDir, "download-refresh") });
    const updater = new AppUpdaterService({
      currentVersion: "5.0.0",
      isPackaged: true,
      probeCapability: async () => "in-place",
      loadElectronUpdater: async () => fakeUpdater,
    });
    const context = makeContext(store, { autoUpdateApp: false });
    assert.equal((await updater.checkForUpdates(context)).latestVersion, "5.1.0");

    const started = new Promise<void>((resolve) => { refreshStarted = resolve; });
    const refresh = updater.checkForUpdates(context);
    await started;
    const oldAction = updater.downloadAvailableUpdate("5.1.0").then(() => true, () => false);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual(downloadedVersions, []);
    assert.ok(finishRefresh);
    finishRefresh();
    assert.equal((await refresh).latestVersion, "5.2.0");
    assert.equal(await oldAction, false);

    const latest = await updater.downloadAvailableUpdate("5.2.0");
    assert.equal(latest.state, "downloaded");
    assert.deepEqual(downloadedVersions, ["5.2.0"]);
  }

  // 4. Manual fallback uses ETag / 304 and respects GitHub rate limits.
  {
    const store = new UpdateStateStore({ domainRootPath: join(tempDir, "fallback") });
    let now = 2_000_000;
    let fetchCount = 0;
    let sawIfNoneMatch: string | null = null;

    const updater = new AppUpdaterService({
      currentVersion: "5.0.0",
      isPackaged: true,
      probeCapability: async () => "manual-fallback",
      now: () => now,
      fetchImpl: async (_input, init) => {
        fetchCount += 1;
        const headers = new Headers(init?.headers);
        sawIfNoneMatch = headers.get("if-none-match");
        if (fetchCount === 1) {
          return new Response(
            JSON.stringify({
              tag_name: "v5.0.2",
              html_url: "https://github.com/OpenPetsHQ/openpets/releases/tag/v5.0.2",
            }),
            { status: 200, headers: { etag: "\"etag-1\"" } },
          );
        }
        if (fetchCount === 2) {
          return new Response(null, { status: 304 });
        }
        return new Response("rate limited", { status: 403, headers: { "retry-after": "600" } });
      },
    });

    const first = await updater.checkForUpdates(makeContext(store, { now: () => now }));
    assert.equal(first.state, "available");
    assert.equal(first.latestVersion, "5.0.2");

    now += 60_000;
    const second = await updater.checkForUpdates(makeContext(store, { now: () => now }));
    assert.equal(sawIfNoneMatch, "\"etag-1\"", "second check must send cached ETag");
    assert.equal(second.state, "available");
    assert.equal(second.latestVersion, "5.0.2");

    now += 60_000;
    const third = await updater.checkForUpdates(makeContext(store, { now: () => now, manual: false }));
    assert.equal(third.state, "available", "background rate-limit falls back to cached release cleanly");
    assert.equal(fetchCount, 3);

    // Subsequent background check inside rate-limit window skips network completely.
    now += 30_000;
    await updater.checkForUpdates(makeContext(store, { now: () => now, manual: false }));
    assert.equal(fetchCount, 3, "must not hit GitHub while rate-limit reset window is active");
  }

  // 4b. Beta user switching to Stable receives final matching release (fresh + 304 cached).
  {
    const store = new UpdateStateStore({ domainRootPath: join(tempDir, "beta-to-stable") });
    let calls = 0;
    const updater = new AppUpdaterService({
      currentVersion: "5.1.0-beta.2",
      isPackaged: true,
      probeCapability: async () => "manual-fallback",
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) {
          return new Response(
            JSON.stringify({
              tag_name: "v5.1.0",
              html_url: "https://github.com/OpenPetsHQ/openpets/releases/tag/v5.1.0",
            }),
            { status: 200, headers: { etag: "\"etag-final\"" } },
          );
        }
        return new Response(null, { status: 304 });
      },
    });
    const fresh = await updater.checkForUpdates(makeContext(store, { channel: "stable" }));
    assert.equal(fresh.state, "available");
    assert.equal(fresh.latestVersion, "5.1.0");
    const cached = await updater.checkForUpdates(makeContext(store, { channel: "stable" }));
    assert.equal(cached.state, "available");
    assert.equal(cached.latestVersion, "5.1.0");
  }

  // 5. Store-managed Windows builds never poll GitHub or attempt self-update.
  {
    const store = new UpdateStateStore({ domainRootPath: join(tempDir, "store") });
    let fetched = false;
    const updater = new AppUpdaterService({
      currentVersion: "5.0.0",
      isPackaged: true,
      probeCapability: async () => "store-managed",
      fetchImpl: async () => {
        fetched = true;
        return new Response("{}", { status: 200 });
      },
    });
    const result = await updater.checkForUpdates(makeContext(store));
    assert.equal(result.capability, "store-managed");
    assert.equal(result.state, "current");
    assert.equal(fetched, false);
  }

  // 6. SignPath Windows latest.yml generator computes exact signed SHA-512 and size.
  {
    const require = createRequire(import.meta.url);
    const { generateWindowsLatestYml } = require("../../../scripts/generate-windows-latest-yml.cjs") as {
      generateWindowsLatestYml: (input: { installer: string; version: string; releaseDate?: string }) => string;
    };
    const fakeInstaller = join(tempDir, "OpenPets-5.0.0-win-x64-setup.exe");
    const payload = Buffer.from("signed-nsis-installer-bytes");
    writeFileSync(fakeInstaller, payload);
    const expectedSha512 = createHash("sha512").update(payload).digest("base64");
    const yml = generateWindowsLatestYml({ installer: fakeInstaller, version: "5.0.0", releaseDate: "2026-12-11T12:00:00.000Z" });
    assert.match(yml, /^version: 5\.0\.0$/m);
    assert.ok(yml.includes(`sha512: ${expectedSha512}`));
    assert.ok(yml.includes(`size: ${payload.byteLength}`));
    assert.ok(yml.includes("path: OpenPets-5.0.0-win-x64-setup.exe"));
  }

  // 7. Signed macOS latest-mac.yml generator computes exact SHA-512 and size for x64 + arm64 zips/dmgs.
  {
    const require = createRequire(import.meta.url);
    const { generateMacLatestYml } = require("../../../scripts/generate-mac-latest-yml.cjs") as {
      generateMacLatestYml: (input: { files: string[]; version: string; releaseDate?: string }) => string;
    };
    const fakeX64Zip = join(tempDir, "OpenPets-5.0.0-mac-x64.zip");
    const fakeArm64Zip = join(tempDir, "OpenPets-5.0.0-mac-arm64.zip");
    const fakeArm64Dmg = join(tempDir, "OpenPets-5.0.0-mac-arm64.dmg");
    const x64ZipBytes = Buffer.from("signed-mac-x64-zip");
    const arm64ZipBytes = Buffer.from("signed-mac-arm64-zip");
    const arm64DmgBytes = Buffer.from("signed-mac-arm64-dmg");
    writeFileSync(fakeX64Zip, x64ZipBytes);
    writeFileSync(fakeArm64Zip, arm64ZipBytes);
    writeFileSync(fakeArm64Dmg, arm64DmgBytes);

    const expectedX64Sha = createHash("sha512").update(x64ZipBytes).digest("base64");
    const expectedArm64Sha = createHash("sha512").update(arm64ZipBytes).digest("base64");
    const yml = generateMacLatestYml({
      files: [fakeX64Zip, fakeArm64Zip, fakeArm64Dmg],
      version: "5.0.0",
      releaseDate: "2026-12-31T12:00:00.000Z",
    });
    assert.match(yml, /^version: 5\.0\.0$/m);
    assert.ok(yml.includes(`url: OpenPets-5.0.0-mac-x64.zip\n    sha512: ${expectedX64Sha}\n    size: ${x64ZipBytes.byteLength}`));
    assert.ok(yml.includes(`url: OpenPets-5.0.0-mac-arm64.zip\n    sha512: ${expectedArm64Sha}\n    size: ${arm64ZipBytes.byteLength}`));
    assert.ok(yml.includes("url: OpenPets-5.0.0-mac-arm64.dmg"));
    assert.ok(yml.includes("path: OpenPets-5.0.0-mac-x64.zip"));
    assert.ok(yml.includes(`sha512: ${expectedX64Sha}`));
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

console.log("App updater Phase 2 behavior verified.");
