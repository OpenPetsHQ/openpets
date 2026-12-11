import { app } from "electron";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import https from "node:https";
import { join } from "node:path";

import { createParsedUpdateStatus, normalizeVersion } from "./update-version.js";
import { openExternalUrl } from "./external-url-opener.js";
import { debug } from "./logger.js";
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

let rawUpdateStatus: UpdateStatus = { state: "idle", currentVersion: getCurrentAppVersion() };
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
        currentVersion: getCurrentAppVersion(),
        manifest,
        checkedAt: Date.now(),
        platform: process.platform,
        source: "preview",
      });
      return applyUpdatePreferences(status, loadPreferences(), Date.now());
    }
  }
  return applyUpdatePreferences(rawUpdateStatus, loadPreferences(), Date.now());
}

export async function checkForGitHubReleaseUpdate(): Promise<UpdateStatus> {
  const preview = resolveUpdatePreviewEnv();
  if (preview) {
    return getUpdateStatus();
  }
  if (checkInFlight) {
    return checkInFlight;
  }
  const currentVersion = getCurrentAppVersion();
  rawUpdateStatus = { ...rawUpdateStatus, state: "checking", currentVersion };
  checkInFlight = resolveLatestUpdate(currentVersion)
    .then((status) => {
      rawUpdateStatus = status;
      return getUpdateStatus();
    })
    .catch((error: unknown) => {
      rawUpdateStatus = createUpdateErrorStatus(getCurrentAppVersion(), error, Date.now());
      return getUpdateStatus();
    })
    .finally(() => {
      checkInFlight = null;
    });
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

export function snoozeCurrentUpdate(durationMs = defaultUpdateSnoozeMs): UpdateStatus {
  const current = getUpdateStatus();
  if (current.state !== "available" || !current.latestVersion) {
    return current;
  }
  const prefs = loadPreferences();
  const boundedMs = Math.max(60_000, Math.min(durationMs, 30 * 24 * 60 * 60 * 1000));
  const next: UpdatePreferencesState = {
    ...(prefs.skippedVersion && prefs.skippedVersion !== current.latestVersion
      ? { skippedVersion: prefs.skippedVersion }
      : {}),
    snoozedVersion: current.latestVersion,
    snoozedUntil: Date.now() + boundedMs,
  };
  savePreferences(next);
  debug("app", "update snoozed", { version: current.latestVersion, snoozedUntil: next.snoozedUntil });
  return getUpdateStatus();
}

export function skipCurrentUpdateVersion(): UpdateStatus {
  const current = getUpdateStatus();
  if (current.state !== "available" || !current.latestVersion) {
    return current;
  }
  const next: UpdatePreferencesState = {
    skippedVersion: current.latestVersion,
  };
  savePreferences(next);
  debug("app", "update version skipped", { version: current.latestVersion });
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

export async function openUpdateReleasePage(): Promise<void> {
  const status = getUpdateStatus();
  const candidate = status.downloadUrl || status.releaseUrl;
  const url = isAllowedUpdateUrl(candidate, githubRepository) ? candidate : releasesPageUrl;
  await openExternalUrl(url);
}

export async function openUpdateReleaseNotes(): Promise<void> {
  const status = getUpdateStatus();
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
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => {
        controller.abort();
        reject(new Error("Updates manifest request timed out."));
      }, releaseCheckTimeoutMs);
    });
    const load = async (): Promise<ReleaseManifest> => {
      const response = await fetch(updatesFeedUrl, {
        signal: controller.signal,
        redirect: "error",
        headers: {
          Accept: "application/json",
          "User-Agent": `OpenPets/${getCurrentAppVersion()}`,
        },
      });
      if (!response.ok || !response.body) {
        throw new Error(`Updates manifest request failed with HTTP ${response.status}.`);
      }
      const declared = Number(response.headers.get("content-length"));
      if (declared > maxManifestBytes) {
        throw new Error("Updates manifest response too large.");
      }
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      let completed = false;
      let cancelled = false;
      const cancelReader = () => {
        if (cancelled) return;
        cancelled = true;
        void reader.cancel().catch(() => undefined);
      };
      controller.signal.addEventListener("abort", cancelReader, { once: true });
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            completed = true;
            break;
          }
          length += value.byteLength;
          if (length > maxManifestBytes) {
            throw new Error("Updates manifest response too large.");
          }
          chunks.push(value);
        }
      } finally {
        controller.signal.removeEventListener("abort", cancelReader);
        if (!completed) {
          cancelReader();
        }
        reader.releaseLock();
      }
      const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      return parseUpdatesFeed(parsed, githubRepository);
    };
    return await Promise.race([load(), deadline]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
    controller.abort();
  }
}

function fetchLatestGitHubRelease(): Promise<GitHubReleaseResponse> {
  return new Promise((resolve, reject) => {
    const request = https.get(
      latestReleaseApiUrl,
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": `OpenPets/${getCurrentAppVersion()}`,
        },
        timeout: releaseCheckTimeoutMs,
      },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          body += chunk;
          if (Buffer.byteLength(body, "utf8") > maxManifestBytes) {
            request.destroy(new Error("GitHub release response is too large."));
          }
        });
        response.on("end", () => {
          if (response.statusCode === 404) {
            reject(new Error("No public OpenPets releases found yet."));
            return;
          }
          if ((response.statusCode ?? 0) < 200 || (response.statusCode ?? 0) >= 300) {
            reject(new Error(`GitHub release check failed with HTTP ${response.statusCode ?? "unknown"}.`));
            return;
          }
          try {
            resolve(JSON.parse(body) as GitHubReleaseResponse);
          } catch {
            reject(new Error("GitHub release response was not valid JSON."));
          }
        });
      },
    );
    request.on("timeout", () => request.destroy(new Error("GitHub release check timed out.")));
    request.on("error", reject);
  });
}
