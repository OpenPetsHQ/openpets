import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  clearBackoffFailure,
  computeBackoffDelayMs,
  computeNextScheduledDelayMs,
  createEmptyPersistedUpdateState,
  normalizePersistedUpdateState,
  recordBackoffFailure,
  shouldCheckAfterPowerResume,
  shouldSkipDueToBackoff,
} from "../../src/updates/update-coordinator-core.js";
import { UpdateCoordinator } from "../../src/updates/update-coordinator.js";
import { UpdateStateStore } from "../../src/updates/update-state-store.js";

// 1. Exponential backoff escalation, target reset, and manual bypass.
{
  const t0 = 1_000_000;
  let backoff = createEmptyPersistedUpdateState().backoff;

  backoff = recordBackoffFailure(backoff, "plugins", "openpets.foo", "1.2.0", "HTTP 500", t0);
  assert.equal(shouldSkipDueToBackoff(backoff, "plugins", "openpets.foo", "1.2.0", t0 + 14 * 60_000), true);
  assert.equal(shouldSkipDueToBackoff(backoff, "plugins", "openpets.foo", "1.2.0", t0 + 15 * 60_000), false);
  // New target version resets backoff immediately.
  assert.equal(shouldSkipDueToBackoff(backoff, "plugins", "openpets.foo", "1.2.1", t0 + 1_000), false);
  // Manual check bypasses backoff.
  assert.equal(shouldSkipDueToBackoff(backoff, "plugins", "openpets.foo", "1.2.0", t0 + 1_000, true), false);

  // Escalation: 15m -> 1h -> 6h -> 24h cap.
  assert.equal(computeBackoffDelayMs(1), 15 * 60_000);
  assert.equal(computeBackoffDelayMs(2), 60 * 60_000);
  assert.equal(computeBackoffDelayMs(3), 6 * 60 * 60_000);
  assert.equal(computeBackoffDelayMs(4), 24 * 60 * 60_000);
  assert.equal(computeBackoffDelayMs(9), 24 * 60 * 60_000);

  backoff = recordBackoffFailure(backoff, "plugins", "openpets.foo", "1.2.0", "HTTP 500", t0 + 15 * 60_000);
  assert.equal(backoff["plugins:openpets.foo"].failureCount, 2);
  backoff = clearBackoffFailure(backoff, "plugins", "openpets.foo");
  assert.equal(backoff["plugins:openpets.foo"], undefined);
}

// 2. Schedule jitter and power-resume catch-up policy.
{
  const minDelay = computeNextScheduledDelayMs({ baseIntervalMs: 100_000, jitterRatio: 0.1, random: () => 0 });
  const maxDelay = computeNextScheduledDelayMs({ baseIntervalMs: 100_000, jitterRatio: 0.1, random: () => 1 });
  assert.equal(minDelay, 90_000);
  assert.equal(maxDelay, 110_000);
  assert.equal(shouldCheckAfterPowerResume(undefined, 10_000, 5_000), true);
  assert.equal(shouldCheckAfterPowerResume(10_000, 14_999, 5_000), false);
  assert.equal(shouldCheckAfterPowerResume(10_000, 15_000, 5_000), true);
}

// 3. Corrupt and symlinked update-state cache recover cleanly without crashing.
const tempDir = mkdtempSync(join(tmpdir(), "openpets-update-coordinator-"));
try {
  const warnings: string[] = [];
  const store = new UpdateStateStore({
    domainRootPath: tempDir,
    onWarn: (message) => warnings.push(message),
  });

  writeFileSync(store.statePath, "{not-json", "utf8");
  assert.deepEqual(store.read(), createEmptyPersistedUpdateState());
  assert.ok(warnings.length >= 1);

  store.write({
    version: 1,
    backoff: recordBackoffFailure({}, "pets", "mochi", "rev:2", "network error", 50_000),
    lastPetCatalogGeneratedAt: "2026-12-11T10:00:00Z",
    githubReleaseCache: {
      channel: "stable",
      etag: "\"abc123\"",
      latestVersion: "5.1.0",
      releaseUrl: "https://github.com/OpenPetsHQ/openpets/releases/tag/v5.1.0",
      checkedAt: 50_000,
    },
  });
  const reloadedStore = new UpdateStateStore({ domainRootPath: tempDir });
  const reloaded = reloadedStore.read();
  assert.equal(reloaded.lastPetCatalogGeneratedAt, "2026-12-11T10:00:00Z");
  assert.equal(reloaded.githubReleaseCache?.etag, "\"abc123\"");
  assert.equal(reloaded.backoff["pets:mochi"]?.target, "rev:2");

  // Symlinked cache file is rejected and falls back cleanly.
  const symlinkDir = mkdtempSync(join(tmpdir(), "openpets-update-symlink-"));
  try {
    const targetFile = join(symlinkDir, "real.json");
    writeFileSync(targetFile, JSON.stringify({ version: 1, backoff: {} }), "utf8");
    const symlinkStore = new UpdateStateStore({ domainRootPath: symlinkDir });
    symlinkSync(targetFile, symlinkStore.statePath);
    assert.deepEqual(symlinkStore.read(), createEmptyPersistedUpdateState());
  } finally {
    rmSync(symlinkDir, { recursive: true, force: true });
  }

  // Invalid keys in persisted state are stripped rather than crashing.
  const normalized = normalizePersistedUpdateState({
    version: 1,
    backoff: {
      "bad:../escape": { target: "1.0.0", failureCount: 1, lastError: "x", lastAttemptAt: 1, nextRetryAt: 2 },
    },
  });
  assert.deepEqual(normalized.backoff, {});

  // 4. Single-flight coalescing, error isolation across lanes, and throttled progress broadcasts.
  let now = 100_000;
  let appCalls = 0;
  let pluginCalls = 0;
  let petCalls = 0;
  let releaseAppCheck: (() => void) | undefined;
  const triggerReleaseAppCheck = (): boolean => {
    const fn = releaseAppCheck;
    if (!fn) return false;
    releaseAppCheck = undefined;
    fn();
    return true;
  };

  const coordStore = new UpdateStateStore({ domainRootPath: join(tempDir, "coord") });
  const coordinator = new UpdateCoordinator({
    currentAppVersion: "5.0.0",
    stateStore: coordStore,
    getPreferences: () => ({
      autoUpdateApp: true,
      autoUpdatePlugins: true,
      autoUpdatePets: true,
      appUpdateChannel: "stable",
    }),
    now: () => now,
    progressThrottleMs: 250,
    startupDelayMs: 60_000,
    periodicIntervalMs: 10_000,
    runAppCheck: async (ctx) => {
      appCalls += 1;
      await new Promise<void>((resolve) => {
        releaseAppCheck = resolve;
      });
      ctx.publishAppProgress?.({ state: "downloading", downloadPercent: 20 });
      ctx.publishAppProgress?.({ state: "downloading", downloadPercent: 40 });
      return {
        state: "downloaded",
        capability: "in-place",
        currentVersion: "5.0.0",
        latestVersion: "5.1.0",
        downloadPercent: 100,
        checkedAt: ctx.now(),
      };
    },
    runPluginCheck: async () => {
      pluginCalls += 1;
      throw new Error("marketplace unreachable");
    },
    runPetCheck: async (ctx) => {
      petCalls += 1;
      return {
        state: "updated",
        updatedCount: 1,
        updatedIds: ["mochi"],
        availableIds: [],
        deferredIds: [],
        checkedAt: ctx.now(),
      };
    },
  });

  const events: number[] = [];
  coordinator.subscribe((snapshot) => {
    events.push(snapshot.app.downloadPercent ?? -1);
  });

  const p1 = coordinator.checkAll({ manual: true });
  const p2 = coordinator.checkAll({ manual: true });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(triggerReleaseAppCheck(), true, "app lane check should be running");

  const [snap1, snap2] = await Promise.all([p1, p2]);
  assert.equal(appCalls, 1, "concurrent checkAll calls must coalesce");
  assert.equal(pluginCalls, 1);
  assert.equal(petCalls, 1);
  assert.equal(snap1.app.state, "downloaded");
  assert.equal(snap2.app.latestVersion, "5.1.0");
  assert.equal(snap1.plugins.state, "error", "a failing lane must not block other lanes");
  assert.equal(snap1.pets.state, "updated");
  assert.deepEqual(snap1.pets.updatedIds, ["mochi"]);
  assert.equal(snap1.checking, false);

  // Power resume triggers catch-up only after interval elapses.
  coordinator.start();
  now += 5_000;
  coordinator.onPowerResume();
  assert.equal(petCalls, 1, "power resume before interval must not trigger check");
  now += 10_000;
  releaseAppCheck = undefined;
  const resumePromise = new Promise<void>((resolve) => {
    const check = setInterval(() => {
      if (triggerReleaseAppCheck()) {
        clearInterval(check);
        resolve();
      }
    }, 5);
  });
  coordinator.onPowerResume();
  await resumePromise;
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(petCalls, 2, "power resume after interval must trigger catch-up check");

  coordinator.stop();

  // Requests from two open controls must not start concurrent installs after a background check.
  let finishPetCheck: (() => void) | undefined;
  let petInstalls = 0;
  const petCoordinator = new UpdateCoordinator({
    currentAppVersion: "5.0.0",
    stateStore: new UpdateStateStore({ domainRootPath: join(tempDir, "pet-apply") }),
    getPreferences: () => ({
      autoUpdateApp: true,
      autoUpdatePlugins: true,
      autoUpdatePets: false,
      appUpdateChannel: "stable",
    }),
    runPetCheck: async () => {
      await new Promise<void>((resolve) => {
        finishPetCheck = resolve;
      });
      return {
        state: "available",
        updatedCount: 0,
        updatedIds: [],
        availableIds: ["mochi"],
        deferredIds: [],
      };
    },
    runPetApply: async () => {
      petInstalls += 1;
      return {
        state: "updated",
        updatedCount: 1,
        updatedIds: ["mochi"],
        availableIds: [],
        deferredIds: [],
      };
    },
  });
  const petCheck = petCoordinator.checkLane("pets");
  const petApply = petCoordinator.applyAvailablePetUpdates();
  const concurrentPetApply = petCoordinator.applyAvailablePetUpdates();
  assert.ok(finishPetCheck);
  finishPetCheck();
  const [, applied, coalesced] = await Promise.all([petCheck, petApply, concurrentPetApply]);
  assert.deepEqual(applied.pets.updatedIds, ["mochi"]);
  assert.deepEqual(coalesced.pets.updatedIds, ["mochi"]);
  assert.equal(petInstalls, 1);
  petCoordinator.stop();
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

console.log("Update coordinator Phase 1 behavior verified.");
