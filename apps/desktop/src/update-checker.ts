import { app } from "electron";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

import { normalizeVersion } from "./update-version.js";
import { openExternalUrl } from "./external-url-opener.js";
import { getAppUpdater } from "./app-updater.js";
import { debug } from "./logger.js";
import { getUpdateCoordinator } from "./update-coordinator.js";
import type { AppUpdateLaneSnapshot } from "./update-coordinator-core.js";
import { fetchNotificationJson } from "./notification-feed.js";
import {
  applyUpdatePreferences,
  createUpdateStatusFromManifest,
  defaultUpdateSnoozeMs,
  isAllowedUpdateUrl,
  parseUpdatePreferencesState,
  parseUpdatesFeed,
  type ReleaseManifest,
  type UpdatePreferencesState,
  type UpdateStatus,
  type UpdateStatusState,
} from "./update-contract.js";

export type { UpdateStatus, UpdateStatusState };

const githubRepository = process.env.OPENPETS_GITHUB_REPOSITORY || "OpenPetsHQ/openpets";
const updatesFeedUrl = "https://openpets.dev/updates/v1.json";
const releasesPageUrl = `https://github.com/${githubRepository}/releases`;
const releaseCheckTimeoutMs = 6_000;
const maxManifestBytes = 128 * 1024;
const maxPreferencesBytes = 16 * 1024;
const staleCheckThresholdMs = 60 * 60 * 1000;

const builtinPreviewManifest: ReleaseManifest = {
  version: "5.1.0",
  publishedAt: "2026-12-15T12:00:00Z",
  urgency: "prompt",
  eyebrow: "OpenPets 5.1 is here",
  title: "Smarter companions & fresh outfits",
  summary: "Update to OpenPets 5.1 for faster Motion playback, new companion themes, and smoother Control Center navigation.",
  highlights: [
    "Improved Motion playback and lower idle CPU usage",
    "New companion outfits and wardrobe schedules",
    "Faster plugin discovery in Control Center",
  ],
  releaseNotesUrl: `https://github.com/${githubRepository}/releases`,
  downloads: {
    default: "https://openpets.dev/download",
  },
};

type UpdatePreviewConfig = false | true | { readonly filePath: string };

let cachedPreferences: UpdatePreferencesState | null = null;

function getPreferencesPath(): string {
  return join(app.getPath("userData"), "update-preferences.json");
}

function loadPreferences(): UpdatePreferencesState {
  if (cachedPreferences) {
    return cachedPreferences;
  }
  try {
    const filePath = getPreferencesPath();
    if (!existsSync(filePath) || statSync(filePath).size > maxPreferencesBytes) {
      cachedPreferences = {};
      return cachedPreferences;
    }
    const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
    cachedPreferences = parseUpdatePreferencesState(parsed);
    return cachedPreferences;
  } catch (error) {
    debug("app", "update preferences read failed", { error: String(error) });
    cachedPreferences = {};
    return cachedPreferences;
  }
}

function savePreferences(next: UpdatePreferencesState): void {
  const userData = app.getPath("userData");
  const filePath = getPreferencesPath();
  mkdirSync(userData, { recursive: true });
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(next), { flag: "wx" });
    renameSync(temporary, filePath);
  } finally {
    if (existsSync(temporary)) {
      unlinkSync(temporary);
    }
  }
  cachedPreferences = next;
}

function resolveUpdatePreviewEnv(): UpdatePreviewConfig {
  if (app.isPackaged) {
    return false;
  }
  const raw = process.env.OPENPETS_UPDATE_PREVIEW?.trim();
  if (!raw || raw === "0" || raw.toLowerCase() === "false") {
    return false;
  }
  if (raw === "1" || raw.toLowerCase() === "true") {
    return true;
  }
  return { filePath: raw };
}

function loadPreviewManifest(preview: Exclude<UpdatePreviewConfig, false>): ReleaseManifest {
  if (preview === true) {
    return builtinPreviewManifest;
  }
  if (!existsSync(preview.filePath) || statSync(preview.filePath).size > maxManifestBytes) {
    throw new Error("Update preview file missing or too large.");
  }
  const parsed: unknown = JSON.parse(readFileSync(preview.filePath, "utf8"));
  return parseUpdatesFeed(parsed, githubRepository);
}

export function getPreviewUpdateStatus(): AppUpdateLaneSnapshot | null {
  const preview = resolveUpdatePreviewEnv();
  if (!preview) {
    return null;
  }

  const currentVersion = app.getVersion();
  const checkedAt = Date.now();
  try {
    const status = createUpdateStatusFromManifest({
      currentVersion,
      manifest: loadPreviewManifest(preview),
      checkedAt,
      platform: process.platform,
      source: "preview",
    });
    return { ...status, capability: "dev-disabled" };
  } catch (error) {
    debug("app", "update preview load failed", { error: String(error) });
    return {
      state: "error",
      capability: "dev-disabled",
      currentVersion,
      checkedAt,
      source: "preview",
      error: error instanceof Error ? error.message : "Update preview failed.",
    };
  }
}

export function getUpdateStatus(): UpdateStatus {
  const status = getPreviewUpdateStatus() ?? getUpdateCoordinator()?.getSnapshot().app ?? {
    state: "idle",
    currentVersion: app.getVersion(),
  };
  return applyUpdatePreferences(status, loadPreferences(), Date.now());
}

export async function checkForAppUpdate(): Promise<UpdateStatus> {
  if (!resolveUpdatePreviewEnv()) {
    await getUpdateCoordinator()?.checkLane("app", { manual: true });
  }
  return getUpdateStatus();
}

export function refreshUpdateStatusIfStale(): void {
  if (resolveUpdatePreviewEnv()) {
    return;
  }
  const coordinator = getUpdateCoordinator();
  const current = coordinator?.getSnapshot().app;
  if (!coordinator || !current || current.refreshing || current.state === "downloaded" ||
      current.state === "downloading" || current.state === "installing") {
    return;
  }
  if (!current.checkedAt || Date.now() - current.checkedAt >= staleCheckThresholdMs) {
    void coordinator.checkLane("app").catch((error: unknown) => {
      debug("app", "background update status refresh failed", { error: String(error) });
    });
  }
}

export function snoozeCurrentUpdate(version: string): UpdateStatus {
  getUpdateActionStatus(version);
  const prefs = loadPreferences();
  const next: UpdatePreferencesState = {
    ...(prefs.skippedVersion && prefs.skippedVersion !== version
      ? { skippedVersion: prefs.skippedVersion }
      : {}),
    snoozedVersion: version,
    snoozedUntil: Date.now() + defaultUpdateSnoozeMs,
  };
  savePreferences(next);
  debug("app", "update snoozed", { version, snoozedUntil: next.snoozedUntil });
  return getUpdateStatus();
}

export function skipCurrentUpdateVersion(version: string): UpdateStatus {
  getUpdateActionStatus(version);
  savePreferences({ skippedVersion: version });
  debug("app", "update version skipped", { version });
  return getUpdateStatus();
}

export async function downloadAvailableAppUpdate(version?: string): Promise<UpdateStatus> {
  const updater = getAppUpdater();
  if (!updater) {
    throw new Error("App updater is not initialized.");
  }
  await updater.downloadAvailableUpdate(version);
  return getUpdateStatus();
}

export async function restartToInstallAppUpdate(): Promise<void> {
  const updater = getAppUpdater();
  if (!updater) {
    throw new Error("App updater is not initialized.");
  }
  await updater.restartToInstallUpdate();
}

function getUpdateActionStatus(expectedVersion?: string): UpdateStatus {
  const status = getUpdateStatus();
  if (expectedVersion !== undefined && (status.state !== "available" || status.latestVersion !== expectedVersion)) {
    throw new Error("The available update has changed.");
  }
  return status;
}

export async function openUpdateReleasePage(expectedVersion?: string): Promise<void> {
  const status = getUpdateActionStatus(expectedVersion);
  const candidate = status.downloadUrl || status.releaseUrl;
  const url = isAllowedUpdateUrl(candidate, githubRepository) ? candidate : releasesPageUrl;
  await openExternalUrl(url);
}

export async function openUpdateReleaseNotes(expectedVersion?: string): Promise<void> {
  const status = getUpdateActionStatus(expectedVersion);
  const url = isAllowedUpdateUrl(status.releaseUrl, githubRepository)
    ? status.releaseUrl
    : releasesPageUrl;
  await openExternalUrl(url);
}

export function getCurrentAppVersion(): string {
  return normalizeVersion(app.getVersion()) || "0.0.0";
}

export async function loadUpdateReleaseManifest(): Promise<ReleaseManifest | null> {
  try {
    const feed = await fetchNotificationJson(updatesFeedUrl, {
      maxBytes: maxManifestBytes,
      timeoutMs: releaseCheckTimeoutMs,
      headers: {
        Accept: "application/json",
        "User-Agent": `OpenPets/${app.getVersion()}`,
      },
    });
    return parseUpdatesFeed(feed, githubRepository);
  } catch (error) {
    debug("app", "updates manifest unavailable", { error: String(error) });
    return null;
  }
}
