import { app } from "electron";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

import { createParsedUpdateStatus, normalizeVersion } from "./update-version.js";
import { openExternalUrl } from "./external-url-opener.js";
import { debug } from "./logger.js";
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

interface GitHubReleaseResponse {
  readonly tag_name?: unknown;
  readonly name?: unknown;
  readonly html_url?: unknown;
}

const githubRepository = process.env.OPENPETS_GITHUB_REPOSITORY || "OpenPetsHQ/openpets";
const updatesFeedUrl = "https://openpets.dev/updates/v1.json";
const latestReleaseApiUrl = `https://api.github.com/repos/${githubRepository}/releases/latest`;
const releasesPageUrl = `https://github.com/${githubRepository}/releases`;
const releaseCheckTimeoutMs = 6_000;
const maxManifestBytes = 128 * 1024;
const maxPreferencesBytes = 16 * 1024;
const periodicCheckIntervalMs = 6 * 60 * 60 * 1000;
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

let rawUpdateStatus: UpdateStatus = { state: "idle", currentVersion: app.getVersion() };
let checkInFlight: Promise<UpdateStatus> | null = null;
let periodicTimer: ReturnType<typeof setInterval> | null = null;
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

function loadPreviewManifest(preview: UpdatePreviewConfig): ReleaseManifest | null {
  if (preview === true) {
    return builtinPreviewManifest;
  }
  if (typeof preview === "object") {
    try {
      if (!existsSync(preview.filePath) || statSync(preview.filePath).size > maxManifestBytes) {
        throw new Error("Update preview file missing or too large.");
      }
      const parsed: unknown = JSON.parse(readFileSync(preview.filePath, "utf8"));
      return parseUpdatesFeed(parsed, githubRepository);
    } catch (error) {
      debug("app", "update preview load failed", { filePath: preview.filePath, error: String(error) });
      return null;
    }
  }
  return null;
}

export function getUpdateStatus(): UpdateStatus {
  const preview = resolveUpdatePreviewEnv();
  if (preview) {
    const manifest = loadPreviewManifest(preview);
    if (manifest) {
      const status = createUpdateStatusFromManifest({
        currentVersion: app.getVersion(),
        manifest,
        checkedAt: Date.now(),
        platform: process.platform,
        source: "preview",
      });
      return applyUpdatePreferences(status, loadPreferences(), Date.now());
    }
  }
  const status = applyUpdatePreferences(rawUpdateStatus, loadPreferences(), Date.now());
  return checkInFlight ? { ...status, refreshing: true } : status;
}

export async function checkForGitHubReleaseUpdate(): Promise<UpdateStatus> {
  const preview = resolveUpdatePreviewEnv();
  if (preview) {
    return getUpdateStatus();
  }
  if (checkInFlight) {
    return checkInFlight;
  }
  const currentVersion = app.getVersion();
  if (rawUpdateStatus.state !== "available") {
    rawUpdateStatus = { ...rawUpdateStatus, state: "checking", currentVersion };
  }
  checkInFlight = resolveLatestUpdate(currentVersion)
    .then((status) => {
      rawUpdateStatus = status;
    })
    .catch((error: unknown) => {
      rawUpdateStatus = createUpdateErrorStatus(currentVersion, error, Date.now());
    })
    .finally(() => {
      checkInFlight = null;
    })
    .then(getUpdateStatus);
  return checkInFlight;
}

export async function refreshUpdateStatusIfStale(): Promise<UpdateStatus> {
  if (checkInFlight) {
    return checkInFlight;
  }
  const current = getUpdateStatus();
  if (current.source === "preview") {
    return current;
  }
  const now = Date.now();
  const isStale =
    current.state === "idle" ||
    current.state === "error" ||
    !current.checkedAt ||
    now - current.checkedAt >= staleCheckThresholdMs;
  if (!isStale) {
    return current;
  }
  return checkForGitHubReleaseUpdate();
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

export function startPeriodicUpdateChecks(onStatusUpdated?: (status: UpdateStatus) => void): void {
  stopPeriodicUpdateChecks();
  periodicTimer = setInterval(() => {
    void checkForGitHubReleaseUpdate().then((status) => {
      onStatusUpdated?.(status);
    });
  }, periodicCheckIntervalMs);
  periodicTimer.unref?.();
}

export function stopPeriodicUpdateChecks(): void {
  if (periodicTimer) {
    clearInterval(periodicTimer);
    periodicTimer = null;
  }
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

export function createUpdateStatusFromLatestRelease(
  currentVersion: string,
  release: GitHubReleaseResponse,
  checkedAt: number,
): UpdateStatus {
  const parsed = createParsedUpdateStatus(
    currentVersion,
    release,
    checkedAt,
    githubRepository,
    releasesPageUrl,
  );
  return {
    ...parsed,
    downloadUrl: parsed.releaseUrl,
    source: "github",
    urgency: "quiet",
    effectiveUrgency: "quiet",
  };
}

export function createUpdateErrorStatus(
  currentVersion: string,
  error: unknown,
  checkedAt: number,
): UpdateStatus {
  return {
    state: "error",
    currentVersion,
    checkedAt,
    error: error instanceof Error ? error.message : "Update check failed.",
  };
}

export function getCurrentAppVersion(): string {
  return normalizeVersion(app.getVersion()) || "0.0.0";
}

async function resolveLatestUpdate(currentVersion: string): Promise<UpdateStatus> {
  try {
    const manifest = await fetchUpdatesManifest();
    debug("app", "updates manifest fetched", { version: manifest.version, urgency: manifest.urgency });
    return createUpdateStatusFromManifest({
      currentVersion,
      manifest,
      checkedAt: Date.now(),
      platform: process.platform,
      source: "manifest",
    });
  } catch (error) {
    debug("app", "updates manifest unavailable; falling back to GitHub releases", {
      error: String(error),
    });
    const release = await fetchLatestGitHubRelease();
    return createUpdateStatusFromLatestRelease(currentVersion, release, Date.now());
  }
}

async function fetchUpdatesManifest(): Promise<ReleaseManifest> {
  const feed = await fetchReleaseJson(updatesFeedUrl, "application/json");
  return parseUpdatesFeed(feed, githubRepository);
}

async function fetchLatestGitHubRelease(): Promise<GitHubReleaseResponse> {
  const release = await fetchReleaseJson(latestReleaseApiUrl, "application/vnd.github+json");
  if (typeof release !== "object" || release === null || Array.isArray(release)) {
    throw new Error("GitHub release check returned an invalid release.");
  }
  return {
    tag_name: "tag_name" in release ? release.tag_name : undefined,
    name: "name" in release ? release.name : undefined,
    html_url: "html_url" in release ? release.html_url : undefined,
  };
}

function fetchReleaseJson(url: string, accept: string): Promise<unknown> {
  return fetchNotificationJson(url, {
    maxBytes: maxManifestBytes,
    timeoutMs: releaseCheckTimeoutMs,
    headers: {
      Accept: accept,
      "User-Agent": `OpenPets/${app.getVersion()}`,
    },
  });
}
