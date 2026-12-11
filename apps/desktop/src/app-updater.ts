/**
 * Desktop App Update Lane:
 * - In-place updates via `electron-updater` on eligible packaged installs
 *   (Windows NSIS, writable Linux AppImage, Developer-ID signed macOS).
 * - Graceful ETag/304/beta-aware GitHub Releases fallback on unmanaged or
 *   ad-hoc signed builds.
 * - Clean quit/restart handoff coordinated with `lifecycle.ts`.
 */

import { execFile } from "node:child_process";
import { accessSync, constants, existsSync } from "node:fs";
import { dirname, join } from "node:path";

import type { AppUpdateChannel } from "./app-state-core.js";
import {
  classifyAppUpdateCapability,
  parseMacCodesignAuthority,
  validateAppUpdateFeedUrl,
  type MacSigningAuthority,
} from "./app-update-capability.js";
import {
  summarizeUpdateError,
  type AppUpdateCapabilityMode,
  type AppUpdateLaneSnapshot,
} from "./update-coordinator-core.js";
import { createUpdateStatusFromManifest, type ReleaseManifest } from "./update-contract.js";
import type { LaneCheckContext } from "./update-coordinator.js";
import {
  compareSemver,
  createParsedUpdateStatus,
  normalizeSemver,
  normalizeVersion,
  selectBestGitHubRelease,
  validateGitHubReleaseUrl,
  type UpdateStatusFromReleaseInput,
} from "./update-version.js";

const defaultGitHubRepository = "OpenPetsHQ/openpets";
const fallbackTimeoutMs = 6_000;
const maxGitHubResponseBytes = 256 * 1024;
const macCodesignTimeoutMs = 2_000;
const appDownloadItemId = "desktop-app";

type AppDownload = { readonly version: string; readonly context: LaneCheckContext };

export interface ElectronAutoUpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  allowPrerelease: boolean;
  allowDowngrade: boolean;
  setFeedURL(options: { readonly provider: "generic"; readonly url: string }): void;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}

export interface AppUpdaterOptions {
  readonly currentVersion: string;
  readonly repository?: string;
  readonly isPackaged: boolean;
  readonly platform?: NodeJS.Platform;
  readonly isWindowsStore?: boolean;
  readonly resourcesPath?: string;
  readonly executablePath?: string;
  readonly appImagePath?: string;
  readonly feedUrlOverride?: string;
  readonly fetchImpl?: typeof fetch;
  readonly loadReleaseManifest?: () => Promise<ReleaseManifest | null>;
  readonly probeCapability?: () => Promise<AppUpdateCapabilityMode>;
  readonly loadElectronUpdater?: () => Promise<ElectronAutoUpdaterLike>;
  readonly prepareForRestart?: () => Promise<void>;
  readonly onDownloadedStateChange?: (downloaded: boolean) => void;
  readonly onStatusChange?: (snapshot: AppUpdateLaneSnapshot, throttle: boolean) => void;
  readonly now?: () => number;
  readonly log?: (level: "debug" | "info" | "warn", message: string, fields?: Record<string, unknown>) => void;
}

export class AppUpdaterService {
  readonly #currentVersion: string;
  readonly #repository: string;
  readonly #releasesPageUrl: string;
  readonly #isPackaged: boolean;
  readonly #platform: NodeJS.Platform;
  readonly #isWindowsStore: boolean;
  readonly #resourcesPath: string;
  readonly #executablePath: string;
  readonly #appImagePath?: string;
  readonly #feedUrlOverride?: string;
  readonly #fetchImpl: typeof fetch;
  readonly #loadReleaseManifest?: () => Promise<ReleaseManifest | null>;
  readonly #probeCapabilityOverride?: () => Promise<AppUpdateCapabilityMode>;
  readonly #loadElectronUpdaterOverride?: () => Promise<ElectronAutoUpdaterLike>;
  readonly #prepareForRestart?: () => Promise<void>;
  readonly #onDownloadedStateChange?: (downloaded: boolean) => void;
  readonly #onStatusChange?: (snapshot: AppUpdateLaneSnapshot, throttle: boolean) => void;
  readonly #now: () => number;
  readonly #log?: (level: "debug" | "info" | "warn", message: string, fields?: Record<string, unknown>) => void;

  #cachedCapability: AppUpdateCapabilityMode | null = null;
  #updater: ElectronAutoUpdaterLike | null = null;
  #updaterBound = false;
  #releaseManifest: ReleaseManifest | null = null;
  #offerContext: LaneCheckContext | undefined;
  #nativeCheck: Promise<AppUpdateLaneSnapshot> | undefined;
  #download: AppDownload | undefined;
  #snapshot: AppUpdateLaneSnapshot;

  constructor(options: AppUpdaterOptions) {
    this.#currentVersion = normalizeSemver(options.currentVersion)
      ?? normalizeVersion(options.currentVersion)
      ?? "0.0.0";
    this.#repository = options.repository || defaultGitHubRepository;
    this.#releasesPageUrl = `https://github.com/${this.#repository}/releases`;
    this.#isPackaged = options.isPackaged;
    this.#platform = options.platform ?? process.platform;
    this.#isWindowsStore = options.isWindowsStore === true;
    this.#resourcesPath = options.resourcesPath ?? process.resourcesPath ?? "";
    this.#executablePath = options.executablePath ?? process.execPath;
    this.#appImagePath = options.appImagePath ?? process.env.APPIMAGE;
    this.#feedUrlOverride = options.feedUrlOverride;
    this.#fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.#loadReleaseManifest = options.loadReleaseManifest;
    this.#probeCapabilityOverride = options.probeCapability;
    this.#loadElectronUpdaterOverride = options.loadElectronUpdater;
    this.#prepareForRestart = options.prepareForRestart;
    this.#onDownloadedStateChange = options.onDownloadedStateChange;
    this.#onStatusChange = options.onStatusChange;
    this.#now = options.now ?? Date.now;
    this.#log = options.log;
    this.#snapshot = {
      state: "idle",
      capability: options.isPackaged ? "manual-fallback" : "dev-disabled",
      currentVersion: this.#currentVersion,
    };
  }

  getSnapshot(): AppUpdateLaneSnapshot {
    const snapshot = this.#snapshot;
    const manifest = this.#releaseManifest;
    if (!manifest || manifest.version !== snapshot.latestVersion || snapshot.checkedAt === undefined) {
      return { ...snapshot };
    }

    const presentation = createUpdateStatusFromManifest({
      currentVersion: snapshot.currentVersion,
      manifest,
      checkedAt: snapshot.checkedAt,
      platform: this.#platform,
      source: "manifest",
    });
    return { ...presentation, ...snapshot, releaseUrl: presentation.releaseUrl };
  }

  async resolveCapability(): Promise<AppUpdateCapabilityMode> {
    if (this.#cachedCapability !== null) {
      return this.#cachedCapability;
    }
    if (this.#probeCapabilityOverride) {
      this.#cachedCapability = await this.#probeCapabilityOverride();
      return this.#cachedCapability;
    }

    const hasAppUpdateYml = this.#resourcesPath !== ""
      && existsSync(join(this.#resourcesPath, "app-update.yml"));
    const appImageWritable = this.#platform === "linux" && Boolean(this.#appImagePath)
      ? isPathWritable(this.#appImagePath!)
      : false;
    const macSigningAuthority = this.#platform === "darwin" && this.#isPackaged && hasAppUpdateYml
      ? await probeMacSigningAuthority(this.#executablePath)
      : undefined;

    const mode = classifyAppUpdateCapability({
      platform: this.#platform,
      isPackaged: this.#isPackaged,
      hasAppUpdateYml,
      isWindowsStore: this.#isWindowsStore,
      macSigningAuthority,
      appImagePath: this.#appImagePath,
      appImageWritable,
    });
    this.#cachedCapability = mode;
    this.#log?.("info", "resolved app update capability", {
      mode,
      platform: this.#platform,
      packaged: this.#isPackaged,
      hasAppUpdateYml,
      ...(macSigningAuthority ? { macSigningAuthority } : {}),
    });
    return mode;
  }

  async checkForUpdates(context: LaneCheckContext): Promise<AppUpdateLaneSnapshot> {
    const capability = await this.resolveCapability();
    const checkedAt = context.now();

    if (capability === "store-managed") {
      return this.#commitSnapshot({
        state: "current",
        capability,
        currentVersion: this.#currentVersion,
        checkedAt,
      });
    }

    if (this.#isApplyingUpdate()) {
      return this.getSnapshot();
    }

    this.#releaseManifest = (await this.#loadReleaseManifest?.()) ?? null;
    if (this.#isApplyingUpdate()) {
      return this.getSnapshot();
    }
    if (capability === "in-place") {
      this.#nativeCheck ??= this.#checkInPlace(context, capability).finally(() => {
        this.#nativeCheck = undefined;
      });
      return this.#nativeCheck;
    }

    if (context.preferences.appUpdateChannel === "stable" && this.#releaseManifest) {
      const status = createUpdateStatusFromManifest({
        currentVersion: this.#currentVersion,
        manifest: this.#releaseManifest,
        checkedAt: context.now(),
        platform: this.#platform,
        source: "manifest",
      });
      return this.#commitSnapshot({ ...status, capability });
    }

    return this.#checkGitHubFallback(context, capability);
  }

  #isApplyingUpdate(): boolean {
    const state = this.#snapshot.state;
    return state === "downloading" || state === "downloaded" || state === "installing";
  }

  async downloadAvailableUpdate(expectedVersion?: string): Promise<AppUpdateLaneSnapshot> {
    const capability = await this.resolveCapability();
    if (capability !== "in-place") {
      throw new Error("In-place app update download is not available for this installation.");
    }
    const updater = await this.#ensureElectronUpdater();
    while (this.#nativeCheck) {
      await this.#nativeCheck;
    }
    if (expectedVersion !== undefined && this.#snapshot.latestVersion !== expectedVersion) {
      throw new Error("The available update has changed.");
    }
    if (this.#snapshot.state === "downloading" || this.#snapshot.state === "downloaded") {
      return this.getSnapshot();
    }
    if (this.#snapshot.state !== "available" || !this.#snapshot.latestVersion) {
      throw new Error("No OpenPets update is available to download.");
    }
    if (!this.#offerContext) {
      throw new Error("Check for updates before downloading OpenPets.");
    }
    await this.#downloadUpdate(updater, {
      version: this.#snapshot.latestVersion,
      context: this.#offerContext,
    });
    return this.getSnapshot();
  }

  async #downloadUpdate(updater: ElectronAutoUpdaterLike, download: AppDownload): Promise<void> {
    this.#download = download;
    this.#commitSnapshot({
      ...this.#snapshot,
      state: "downloading",
      downloadPercent: 0,
      error: undefined,
    });
    try {
      await updater.downloadUpdate();
    } catch (error) {
      this.#failDownload(download, error);
      throw error;
    }
  }

  #failDownload(download: AppDownload, error: unknown): void {
    if (this.#download !== download) {
      return;
    }
    this.#download = undefined;
    const reason = summarizeUpdateError(error instanceof Error ? error.message : String(error ?? "Download failed."));
    try {
      download.context.recordFailure(appDownloadItemId, download.version, reason);
    } catch (persistError) {
      this.#log?.("warn", "could not save app download retry state", { reason: String(persistError) });
    }
    this.#log?.("warn", "app update download failed", { version: download.version, reason });
    this.#commitSnapshot({
      ...this.#snapshot,
      state: "available",
      downloadPercent: undefined,
      error: reason,
    });
  }

  async restartToInstallUpdate(): Promise<void> {
    const updater = await this.#ensureElectronUpdater();
    if (this.#snapshot.state !== "downloaded") {
      throw new Error("No downloaded OpenPets update is ready to install.");
    }
    this.#commitSnapshot({
      ...this.#snapshot,
      state: "installing",
      error: undefined,
    });
    this.#log?.("info", "preparing application teardown before update restart", {
      latestVersion: this.#snapshot.latestVersion,
    });
    await this.#prepareForRestart?.();
    updater.quitAndInstall(false, true);
  }

  async #checkInPlace(
    context: LaneCheckContext,
    capability: AppUpdateCapabilityMode,
  ): Promise<AppUpdateLaneSnapshot> {
    const updater = await this.#ensureElectronUpdater();
    // Select the native release before deciding whether its download can retry.
    updater.autoDownload = false;
    this.#offerContext = context;
    updater.autoInstallOnAppQuit = true;
    updater.allowPrerelease = context.preferences.appUpdateChannel === "beta";
    updater.allowDowngrade = false;

    const validatedFeedUrl = validateAppUpdateFeedUrl(this.#feedUrlOverride, !this.#isPackaged);
    if (validatedFeedUrl) {
      updater.setFeedURL({ provider: "generic", url: validatedFeedUrl });
    } else if (this.#feedUrlOverride) {
      this.#log?.("warn", "ignored invalid OPENPETS_APP_UPDATE_URL override");
    }

    try {
      await updater.checkForUpdates();
      const checkedAt = context.now();
      const version = this.#snapshot.latestVersion;
      if (this.#snapshot.state === "available" && version &&
          context.preferences.autoUpdateApp && !context.shouldSkipBackoff(appDownloadItemId, version)) {
        // The download reports its own outcome and can outlast the check.
        void this.#downloadUpdate(updater, { version, context }).catch(() => undefined);
      }
      if (this.#snapshot.state === "checking" || this.#snapshot.state === "idle") {
        return this.#commitSnapshot({
          ...this.#snapshot,
          state: "current",
          capability,
          checkedAt,
          error: undefined,
        });
      }
      return this.#commitSnapshot({
        ...this.#snapshot,
        capability,
        checkedAt,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "In-place update check failed.";
      this.#log?.("warn", "in-place app update check failed", { reason });
      return this.#commitSnapshot({
        state: "error",
        capability,
        currentVersion: this.#currentVersion,
        checkedAt: context.now(),
        error: reason,
      });
    }
  }

  async #checkGitHubFallback(
    context: LaneCheckContext,
    capability: AppUpdateCapabilityMode,
  ): Promise<AppUpdateLaneSnapshot> {
    const channel: AppUpdateChannel = context.preferences.appUpdateChannel;
    const now = context.now();
    const persisted = context.stateStore.read();
    const cached = persisted.githubReleaseCache?.channel === channel
      ? persisted.githubReleaseCache
      : undefined;

    if (!context.manual && cached?.rateLimitResetAt && now < cached.rateLimitResetAt) {
      if (cached.latestVersion) {
        return this.#snapshotFromCachedRelease(cached.latestVersion, cached.releaseUrl, channel, capability, now);
      }
      return this.#commitSnapshot({
        state: "current",
        capability,
        currentVersion: this.#currentVersion,
        checkedAt: now,
      });
    }

    const endpoint = channel === "beta"
      ? `https://api.github.com/repos/${this.#repository}/releases?per_page=10`
      : `https://api.github.com/repos/${this.#repository}/releases/latest`;

    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": `OpenPets/${this.#currentVersion}`,
    };
    if (cached?.etag) {
      headers["If-None-Match"] = cached.etag;
    }

    try {
      const response = await this.#fetchImpl(endpoint, {
        headers,
        signal: AbortSignal.timeout(fallbackTimeoutMs),
      });

      if (response.status === 304 && cached?.latestVersion) {
        context.stateStore.update((current) => ({
          ...current,
          githubReleaseCache: {
            ...cached,
            checkedAt: now,
            rateLimitResetAt: undefined,
          },
        }));
        return this.#snapshotFromCachedRelease(cached.latestVersion, cached.releaseUrl, channel, capability, now);
      }

      if (response.status === 403 || response.status === 429) {
        const rateLimitResetAt = parseRateLimitResetMs(response.headers, now);
        context.stateStore.update((current) => ({
          ...current,
          githubReleaseCache: {
            channel,
            ...(cached?.etag ? { etag: cached.etag } : {}),
            ...(cached?.latestVersion ? { latestVersion: cached.latestVersion } : {}),
            ...(cached?.releaseUrl ? { releaseUrl: cached.releaseUrl } : {}),
            ...(cached?.checkedAt ? { checkedAt: cached.checkedAt } : {}),
            rateLimitResetAt,
          },
        }));
        if (!context.manual && cached?.latestVersion) {
          return this.#snapshotFromCachedRelease(cached.latestVersion, cached.releaseUrl, channel, capability, now);
        }
        throw new Error(`GitHub release check was rate-limited (HTTP ${response.status}).`);
      }

      if (response.status === 404) {
        throw new Error("No public OpenPets releases found yet.");
      }

      if (!response.ok) {
        throw new Error(`GitHub release check failed with HTTP ${response.status}.`);
      }

      const rawText = await readBoundedResponseText(response, maxGitHubResponseBytes);
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        throw new Error("GitHub release response was not valid JSON.");
      }

      const parsed = channel === "beta"
        ? selectBestGitHubRelease(
          Array.isArray(parsedJson) ? (parsedJson as UpdateStatusFromReleaseInput[]) : [],
          this.#currentVersion,
          "beta",
          now,
          this.#repository,
          this.#releasesPageUrl,
        )
        : createParsedUpdateStatus(
          this.#currentVersion,
          (parsedJson && typeof parsedJson === "object" ? parsedJson : {}) as UpdateStatusFromReleaseInput,
          now,
          this.#repository,
          this.#releasesPageUrl,
        );

      const etag = response.headers.get("etag") ?? undefined;
      context.stateStore.update((current) => ({
        ...current,
        githubReleaseCache: {
          channel,
          ...(etag ? { etag } : {}),
          latestVersion: parsed.latestVersion,
          releaseUrl: parsed.releaseUrl,
          checkedAt: now,
        },
      }));

      return this.#commitSnapshot({
        state: parsed.state,
        capability,
        currentVersion: parsed.currentVersion,
        latestVersion: parsed.latestVersion,
        releaseUrl: parsed.releaseUrl,
        checkedAt: now,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Update check failed.";
      return this.#commitSnapshot({
        state: "error",
        capability,
        currentVersion: this.#currentVersion,
        checkedAt: now,
        error: reason,
      });
    }
  }

  #snapshotFromCachedRelease(
    latestVersion: string,
    releaseUrl: string | undefined,
    _channel: AppUpdateChannel,
    capability: AppUpdateCapabilityMode,
    checkedAt: number,
  ): AppUpdateLaneSnapshot {
    const newer = (compareSemver(latestVersion, this.#currentVersion) ?? 0) > 0;
    return this.#commitSnapshot({
      state: newer ? "available" : "current",
      capability,
      currentVersion: this.#currentVersion,
      latestVersion,
      releaseUrl: validateGitHubReleaseUrl(releaseUrl, this.#repository) || this.#releasesPageUrl,
      checkedAt,
    });
  }

  async #ensureElectronUpdater(): Promise<ElectronAutoUpdaterLike> {
    if (this.#updater) {
      return this.#updater;
    }
    if (this.#loadElectronUpdaterOverride) {
      this.#updater = await this.#loadElectronUpdaterOverride();
    } else {
      const mod = await import("electron-updater") as unknown as {
        readonly autoUpdater?: ElectronAutoUpdaterLike;
        readonly default?: { readonly autoUpdater?: ElectronAutoUpdaterLike };
      };
      const updater = mod.autoUpdater ?? mod.default?.autoUpdater;
      if (!updater) {
        throw new Error("electron-updater module did not expose autoUpdater.");
      }
      this.#updater = updater;
    }
    this.#bindUpdaterEvents(this.#updater);
    return this.#updater;
  }

  #bindUpdaterEvents(updater: ElectronAutoUpdaterLike): void {
    if (this.#updaterBound) {
      return;
    }
    this.#updaterBound = true;

    updater.on("update-available", (infoObj: unknown) => {
      const version = extractUpdaterVersion(infoObj);
      this.#log?.("info", "in-place app update available", { version });
      this.#commitSnapshot({
        ...this.#snapshot,
        state: "available",
        capability: "in-place",
        latestVersion: version,
        downloadPercent: undefined,
        releaseUrl: version ? `https://github.com/${this.#repository}/releases/tag/v${version}` : this.#releasesPageUrl,
        checkedAt: this.#now(),
        error: undefined,
      });
    });

    updater.on("update-not-available", (infoObj: unknown) => {
      const version = extractUpdaterVersion(infoObj);
      this.#commitSnapshot({
        ...this.#snapshot,
        state: "current",
        latestVersion: version ?? this.#currentVersion,
        downloadPercent: undefined,
        checkedAt: this.#now(),
        error: undefined,
      });
    });

    updater.on("download-progress", (progressObj: unknown) => {
      const percent = extractDownloadPercent(progressObj);
      if (!this.#download || percent === undefined) {
        return;
      }
      this.#commitSnapshot(
        {
          ...this.#snapshot,
          state: "downloading",
          downloadPercent: percent,
          error: undefined,
        },
        true,
      );
    });

    updater.on("update-downloaded", (infoObj: unknown) => {
      const download = this.#download;
      const version = extractUpdaterVersion(infoObj) ?? download?.version;
      if (!download || version !== download.version) {
        return;
      }
      this.#download = undefined;
      try {
        download.context.clearFailure(appDownloadItemId);
      } catch (error) {
        this.#log?.("warn", "could not clear app download retry state", { reason: String(error) });
      }
      this.#log?.("info", "in-place app update downloaded and ready for restart", { version });
      this.#onDownloadedStateChange?.(true);
      this.#commitSnapshot({
        ...this.#snapshot,
        state: "downloaded",
        latestVersion: version ?? this.#snapshot.latestVersion,
        downloadPercent: 100,
        releaseUrl: version ? `https://github.com/${this.#repository}/releases/tag/v${version}` : this.#releasesPageUrl,
        checkedAt: this.#now(),
        error: undefined,
      });
    });

    updater.on("error", (error: unknown) => {
      if (this.#download) {
        this.#failDownload(this.#download, error);
        return;
      }
      const reason = error instanceof Error ? error.message : String(error ?? "Update error.");
      this.#log?.("warn", "electron-updater emitted error", { reason });
      if (this.#snapshot.state !== "downloaded") {
        this.#commitSnapshot({
          ...this.#snapshot,
          state: "error",
          checkedAt: this.#now(),
          error: reason,
        });
      }
    });
  }

  #commitSnapshot(next: AppUpdateLaneSnapshot, throttle = false): AppUpdateLaneSnapshot {
    this.#snapshot = next;
    this.#onStatusChange?.(this.getSnapshot(), throttle);
    return this.getSnapshot();
  }
}

function extractUpdaterVersion(info: unknown): string | undefined {
  if (!info || typeof info !== "object" || !("version" in info)) {
    return undefined;
  }
  return normalizeSemver((info as { readonly version?: unknown }).version) ?? undefined;
}

function extractDownloadPercent(progress: unknown): number | undefined {
  if (!progress || typeof progress !== "object" || !("percent" in progress)) {
    return undefined;
  }
  const value = (progress as { readonly percent?: unknown }).percent;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return undefined;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}

function parseRateLimitResetMs(headers: Headers, now: number): number {
  const retryAfter = headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) {
      return now + Math.min(seconds, 3_600) * 1000;
    }
  }
  const resetEpoch = headers.get("x-ratelimit-reset");
  if (resetEpoch) {
    const epochSeconds = Number(resetEpoch);
    if (Number.isFinite(epochSeconds) && epochSeconds * 1000 > now) {
      return Math.min(epochSeconds * 1000, now + 3_600 * 1000);
    }
  }
  return now + 15 * 60 * 1000;
}

async function readBoundedResponseText(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new Error("GitHub release response is too large.");
    }
    return text;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error("GitHub release response is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

function isPathWritable(targetPath: string): boolean {
  try {
    accessSync(targetPath, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function resolveMacAppBundlePath(executablePath: string): string {
  // Typical path: /Applications/OpenPets.app/Contents/MacOS/OpenPets
  const match = executablePath.match(/^(.*?\.app)(?:\/|$)/);
  if (match) {
    return match[1];
  }
  return dirname(dirname(dirname(executablePath)));
}

async function probeMacSigningAuthority(executablePath: string): Promise<MacSigningAuthority> {
  const bundlePath = resolveMacAppBundlePath(executablePath);
  return new Promise((resolve) => {
    execFile(
      "/usr/bin/codesign",
      ["-dv", "--verbose=2", bundlePath],
      { timeout: macCodesignTimeoutMs, maxBuffer: 64 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          resolve("unknown");
          return;
        }
        resolve(parseMacCodesignAuthority(`${stdout}\n${stderr}`));
      },
    );
  });
}

let sharedAppUpdater: AppUpdaterService | null = null;

export function initializeAppUpdater(options: AppUpdaterOptions): AppUpdaterService {
  sharedAppUpdater = new AppUpdaterService(options);
  return sharedAppUpdater;
}

export function getAppUpdater(): AppUpdaterService | null {
  return sharedAppUpdater;
}
