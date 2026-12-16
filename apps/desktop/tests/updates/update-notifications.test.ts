import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  applyUpdatePreferences,
  computeEffectiveUrgency,
  createUpdateStatusFromManifest,
  parseUpdatePreferencesState,
  parseUpdatesFeed,
  resolvePlatformDownloadUrl,
} from "../../src/updates/update-contract.js";
import { createTypedControlCenterRegistrar } from "../../src/control-center/control-center-ipc-registrar.js";
import { installControlCenterUpdatesIpcHandlers } from "../../src/control-center/control-center-updates-ipc.js";
import { createInitialUnifiedUpdateSnapshot } from "../../src/updates/update-coordinator-core.js";
import { createParsedUpdateStatus } from "../../src/updates/update-version.js";

const validFeed = {
  schemaVersion: 1,
  latest: {
    version: "5.1.0",
    publishedAt: "2026-12-15T12:00:00Z",
    urgency: "prompt",
    minPromptVersion: "5.0.0",
    maxPromptVersion: "5.0.9",
    eyebrow: "OpenPets 5.1",
    title: "Smarter companions",
    summary: "Faster motion and fresh outfits.",
    highlights: ["Lower CPU usage", "New outfits"],
    image: {
      url: "https://openpets.dev/updates/v5-1.webp",
      alt: "OpenPets 5.1 preview",
      fit: "cover",
    },
    releaseNotesUrl: "https://github.com/OpenPetsHQ/openpets/releases/tag/v5.1.0",
    downloads: {
      darwin: "https://openpets.dev/download/macos",
      win32: "https://openpets.dev/download/windows",
      linux: "https://openpets.dev/download/linux",
      default: "https://openpets.dev/download",
    },
  },
};

test("parses valid updates feed and resolves platform download URLs", () => {
  const manifest = parseUpdatesFeed(validFeed);
  assert.equal(manifest.version, "5.1.0");
  assert.equal(resolvePlatformDownloadUrl(manifest, "darwin"), "https://openpets.dev/download/macos");
  assert.equal(resolvePlatformDownloadUrl(manifest, "win32"), "https://openpets.dev/download/windows");
  assert.equal(resolvePlatformDownloadUrl(manifest, "linux"), "https://openpets.dev/download/linux");
  assert.equal(resolvePlatformDownloadUrl(manifest, "freebsd"), "https://openpets.dev/download");
});

test("rejects malformed feeds, untrusted URLs, and inverted version bounds", () => {
  for (const candidate of [
    { schemaVersion: 2, latest: validFeed.latest },
    { schemaVersion: 1, latest: { ...validFeed.latest, version: "v5.1.0" } },
    { schemaVersion: 1, latest: { ...validFeed.latest, urgency: "critical" } },
    { schemaVersion: 1, latest: { ...validFeed.latest, minPromptVersion: "5.2.0", maxPromptVersion: "5.0.0" } },
    { schemaVersion: 1, latest: { ...validFeed.latest, releaseNotesUrl: "https://evil.example/release" } },
    { schemaVersion: 1, latest: { ...validFeed.latest, image: { url: "https://evil.example/img.png", alt: "x" } } },
    { schemaVersion: 1, latest: { ...validFeed.latest, downloads: { default: "https://evil.example/dl" } } },
  ]) {
    assert.throws(() => parseUpdatesFeed(candidate));
  }
});

test("downgrades prompt urgency to banner when current version is outside prompt bounds", () => {
  const manifest = parseUpdatesFeed(validFeed);
  assert.equal(computeEffectiveUrgency(manifest, "5.0.0"), "prompt");
  assert.equal(computeEffectiveUrgency(manifest, "4.9.0"), "banner");
});

test("offers a final release to users running a beta with the same version number", () => {
  const manifest = parseUpdatesFeed(validFeed);
  const currentVersion = "5.1.0-beta.2";
  const checkedAt = Date.parse("2026-12-16T00:00:00Z");
  const repository = "OpenPetsHQ/openpets";

  const primary = createUpdateStatusFromManifest({
    currentVersion,
    manifest,
    checkedAt,
    platform: "darwin",
    source: "manifest",
  });
  const fallback = createParsedUpdateStatus(
    currentVersion,
    { tag_name: "v5.1.0" },
    checkedAt,
    repository,
    `https://github.com/${repository}/releases`,
  );

  assert.equal(primary.state, "available");
  assert.equal(fallback.state, "available");
});

test("applies snooze and skip preferences per version and resets when a newer release arrives", () => {
  const manifest = parseUpdatesFeed(validFeed);
  const now = Date.parse("2026-12-16T00:00:00Z");
  const status = createUpdateStatusFromManifest({
    currentVersion: "5.0.0",
    manifest,
    checkedAt: now,
    platform: "darwin",
    source: "manifest",
  });

  const unsuppressed = applyUpdatePreferences(status, {}, now);
  assert.equal(unsuppressed.shouldAutoPrompt, true);
  assert.equal(unsuppressed.shouldShowBanner, true);

  const snoozed = applyUpdatePreferences(
    status,
    { snoozedVersion: "5.1.0", snoozedUntil: now + 10_000 },
    now,
  );
  assert.equal(snoozed.shouldAutoPrompt, false);
  assert.equal(snoozed.shouldShowBanner, false);

  const snoozeExpired = applyUpdatePreferences(
    status,
    { snoozedVersion: "5.1.0", snoozedUntil: now - 1 },
    now,
  );
  assert.equal(snoozeExpired.shouldAutoPrompt, true);

  const skipped = applyUpdatePreferences(status, { skippedVersion: "5.1.0" }, now);
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.shouldAutoPrompt, false);
  assert.equal(skipped.shouldShowBanner, false);

  const newerStatus = createUpdateStatusFromManifest({
    currentVersion: "5.0.0",
    manifest: { ...manifest, version: "5.2.0" },
    checkedAt: now,
    platform: "darwin",
    source: "manifest",
  });
  const afterNewRelease = applyUpdatePreferences(newerStatus, { skippedVersion: "5.1.0" }, now);
  assert.equal(afterNewRelease.skipped, false);
  assert.equal(afterNewRelease.shouldAutoPrompt, true);
});

test("sanitizes corrupted update preferences state safely", () => {
  assert.deepEqual(parseUpdatePreferencesState(null), {});
  assert.deepEqual(parseUpdatePreferencesState({ skippedVersion: "not-a-version", snoozedUntil: -5 }), {});
  assert.deepEqual(
    parseUpdatePreferencesState({ skippedVersion: "5.1.0", snoozedVersion: "5.1.0", snoozedUntil: 12345 }),
    { skippedVersion: "5.1.0", snoozedVersion: "5.1.0", snoozedUntil: 12345 },
  );
});

test("updates IPC handlers enforce sender authorization", async () => {
  const handlers = new Map<string, (event: { sender: { id: number } }, ...args: unknown[]) => unknown>();
  let snoozed = 0;
  installControlCenterUpdatesIpcHandlers({
    registerHandle: createTypedControlCenterRegistrar({
      handle: (channel, handler) => handlers.set(channel, handler),
      authorizeSender: (event) => {
        if (event.sender.id !== 7) throw new Error("unauthorized");
      },
    }),
    getStatus: () => ({ state: "idle", currentVersion: "5.0.0" }),
    checkForUpdates: async () => ({ state: "current", currentVersion: "5.0.0" }),
    openReleasePage: async () => {},
    openReleaseNotes: async () => {},
    snoozeUpdate: () => {
      snoozed += 1;
      return { state: "available", currentVersion: "5.0.0" };
    },
    skipUpdateVersion: () => ({ state: "available", currentVersion: "5.0.0" }),
    getUnifiedSnapshot: () => createInitialUnifiedUpdateSnapshot("5.0.0"),
    checkAllUpdates: async () => createInitialUnifiedUpdateSnapshot("5.0.0"),
    downloadAppUpdate: async () => ({ state: "idle", currentVersion: "5.0.0" }),
    restartToInstallAppUpdate: async () => {},
    applyAvailablePetUpdates: async () => createInitialUnifiedUpdateSnapshot("5.0.0"),
  });

  const snooze = handlers.get("openpets:snooze-update")!;
  assert.throws(() => snooze({ sender: { id: 99 } }));
  assert.throws(() => snooze({ sender: { id: 7 } }, "invalid"));
  snooze({ sender: { id: 7 } }, "5.1.0");
  assert.equal(snoozed, 1);

  const download = handlers.get("openpets:download-app-update")!;
  assert.throws(() => download({ sender: { id: 99 } }, "5.1.0"));
  assert.throws(() => download({ sender: { id: 7 } }, "invalid"));
});

test("snooze and skip persist across a background check for the displayed release", async (t) => {
  const userData = mkdtempSync(join(tmpdir(), "openpets-update-notifications-"));
  t.after(() => rmSync(userData, { recursive: true, force: true }));

  const electronMock = `data:text/javascript,${encodeURIComponent(`
    export const app = { getVersion: () => "5.0.0", getPath: () => ${JSON.stringify(userData)}, isPackaged: true };
    export const shell = {};
    export default { app, shell };
  `)}`;
  register(`data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, nextResolve) {
      if (specifier === "electron") return { url: ${JSON.stringify(electronMock)}, shortCircuit: true };
      return nextResolve(specifier, context);
    }
  `)}`, import.meta.url);

  let version = "5.1.0";
  let finishRefresh = (): void => {};
  let backgroundResponse: Promise<void> | undefined;
  t.mock.method(globalThis, "fetch", async () => {
    await backgroundResponse;
    return Response.json({ ...validFeed, latest: { ...validFeed.latest, version } });
  });
  const updater = await import("../../src/updates/update-checker.js");
  const { AppUpdaterService } = await import("../../src/updates/app-updater.js");
  const { initializeUpdateCoordinator, stopUpdateCoordinator } = await import("../../src/updates/update-coordinator.js");
  const { UpdateStateStore } = await import("../../src/updates/update-state-store.js");
  const appUpdater = new AppUpdaterService({
    currentVersion: "5.0.0",
    isPackaged: true,
    probeCapability: async () => "manual-fallback",
    loadReleaseManifest: updater.loadUpdateReleaseManifest,
  });
  const coordinator = initializeUpdateCoordinator({
    currentAppVersion: "5.0.0",
    stateStore: new UpdateStateStore({ domainRootPath: userData }),
    getPreferences: () => ({
      autoUpdateApp: true,
      autoUpdatePlugins: true,
      autoUpdatePets: true,
      appUpdateChannel: "stable",
    }),
    runAppCheck: (context) => appUpdater.checkForUpdates(context),
  });
  t.after(() => stopUpdateCoordinator());
  assert.equal((await updater.checkForAppUpdate()).latestVersion, "5.1.0");

  function startRefresh(): Promise<ReturnType<typeof updater.getUpdateStatus>> {
    backgroundResponse = new Promise((resolve) => {
      finishRefresh = resolve;
    });
    return coordinator.checkLane("app").then(updater.getUpdateStatus);
  }

  let refresh = startRefresh();
  try {
    assert.equal(updater.getUpdateStatus().state, "available");
    updater.snoozeCurrentUpdate("5.1.0");
  } finally {
    finishRefresh();
  }
  const snoozed = await refresh;
  assert.ok(snoozed.snoozedUntil);
  assert.equal(snoozed.shouldAutoPrompt, false);

  refresh = startRefresh();
  try {
    updater.skipCurrentUpdateVersion("5.1.0");
  } finally {
    finishRefresh();
  }
  assert.equal((await refresh).skipped, true);

  version = "5.2.0";
  await updater.checkForAppUpdate();
  assert.throws(() => updater.skipCurrentUpdateVersion("5.1.0"));
  assert.equal(updater.getUpdateStatus().skipped, false);
});
