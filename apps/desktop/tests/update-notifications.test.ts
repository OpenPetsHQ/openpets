import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  applyUpdatePreferences,
  computeEffectiveUrgency,
  createUpdateStatusFromManifest,
  parseUpdatePreferencesState,
  parseUpdatesFeed,
  resolvePlatformDownloadUrl,
} from "../src/update-contract.js";
import { installControlCenterUpdatesIpcHandlers } from "../src/control-center-updates-ipc.js";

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
    registerHandle: (channel, handler) => handlers.set(channel, handler),
    authorizeSender: (event) => {
      if (event.sender.id !== 7) throw new Error("unauthorized");
    },
    getStatus: () => ({ state: "idle", currentVersion: "5.0.0" }),
    checkForUpdates: async () => ({ state: "current", currentVersion: "5.0.0" }),
    openReleasePage: async () => {},
    openReleaseNotes: async () => {},
    snoozeUpdate: () => {
      snoozed += 1;
      return { state: "available", currentVersion: "5.0.0" };
    },
    skipUpdateVersion: () => ({ state: "available", currentVersion: "5.0.0" }),
  });

  const snooze = handlers.get("openpets:snooze-update")!;
  assert.throws(() => snooze({ sender: { id: 99 } }));
  snooze({ sender: { id: 7 } });
  assert.equal(snoozed, 1);
});
