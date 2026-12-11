import { isStableReleaseNewer, isVersionNewer, normalizeSemver, normalizeVersion } from "./update-version.js";

export type UpdateStatusState =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "downloaded"
  | "installing"
  | "current"
  | "error";

export type AppUpdateCapabilityMode = "in-place" | "manual-fallback" | "store-managed" | "dev-disabled";

export type UpdateUrgency = "quiet" | "banner" | "prompt";

export type UpdatePlatform = "darwin" | "win32" | "linux";

export type UpdateImageFit = "cover" | "contain";

export interface UpdateImage {
  readonly url: string;
  readonly alt: string;
  readonly fit?: UpdateImageFit;
}

export interface UpdateDownloads {
  readonly darwin?: string;
  readonly win32?: string;
  readonly linux?: string;
  readonly default: string;
}

export interface ReleaseManifest {
  readonly version: string;
  readonly publishedAt: string;
  readonly urgency: UpdateUrgency;
  readonly minPromptVersion?: string;
  readonly maxPromptVersion?: string;
  readonly eyebrow?: string;
  readonly title: string;
  readonly summary: string;
  readonly highlights?: readonly string[];
  readonly image?: UpdateImage;
  readonly releaseNotesUrl: string;
  readonly downloads?: UpdateDownloads;
}

export interface UpdatePreferencesState {
  readonly skippedVersion?: string;
  readonly snoozedVersion?: string;
  readonly snoozedUntil?: number;
}

export interface UpdateStatus {
  readonly state: UpdateStatusState;
  readonly capability?: AppUpdateCapabilityMode;
  readonly downloadPercent?: number;
  readonly currentVersion: string;
  readonly latestVersion?: string;
  readonly releaseUrl?: string;
  readonly downloadUrl?: string;
  readonly checkedAt?: number;
  readonly refreshing?: boolean;
  readonly error?: string;
  readonly source?: "manifest" | "github" | "preview";
  readonly publishedAt?: string;
  readonly urgency?: UpdateUrgency;
  readonly effectiveUrgency?: UpdateUrgency;
  readonly eyebrow?: string;
  readonly title?: string;
  readonly summary?: string;
  readonly highlights?: readonly string[];
  readonly image?: UpdateImage;
  readonly skipped?: boolean;
  readonly snoozedUntil?: number;
  readonly shouldAutoPrompt?: boolean;
  readonly shouldShowBanner?: boolean;
}

const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const defaultRepository = "OpenPetsHQ/openpets";

export const defaultUpdateSnoozeMs = 3 * 24 * 60 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !timestampPattern.test(value) || !Number.isFinite(Date.parse(value))) {
    return false;
  }
  if (Number(value.slice(11, 13)) > 23) {
    return false;
  }
  const date = value.slice(0, 10);
  const [year, month, day] = date.split("-").map(Number);
  const calendar = new Date(Date.UTC(year, month - 1, day));
  return (
    calendar.getUTCFullYear() === year &&
    calendar.getUTCMonth() === month - 1 &&
    calendar.getUTCDate() === day
  );
}

export function isUpdateVersion(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64 && normalizeSemver(value) === value;
}

function isStableReleaseVersion(value: unknown): value is string {
  return isUpdateVersion(value) && normalizeVersion(value) === value;
}

function isOpenPetsAssetUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) {
    return false;
  }
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      (url.hostname === "openpets.dev" || url.hostname.endsWith(".openpets.dev"))
    );
  } catch {
    return false;
  }
}

export function isAllowedUpdateUrl(value: unknown, repository = defaultRepository): value is string {
  if (isOpenPetsAssetUrl(value)) {
    return true;
  }
  if (typeof value !== "string" || value.length > 2048) {
    return false;
  }
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      url.hostname === "github.com" &&
      (url.pathname === `/${repository}/releases` || url.pathname.startsWith(`/${repository}/releases/`))
    );
  } catch {
    return false;
  }
}

function parseHighlights(value: unknown): readonly string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 5) {
    return null;
  }
  const items: string[] = [];
  for (const entry of value) {
    if (!isText(entry, 140)) {
      return null;
    }
    items.push(entry);
  }
  return items;
}

function parseImage(value: unknown): UpdateImage | null {
  if (!isRecord(value) || !isOpenPetsAssetUrl(value.url) || !isText(value.alt, 240)) {
    return null;
  }
  if (value.fit !== undefined && value.fit !== "cover" && value.fit !== "contain") {
    return null;
  }
  return {
    url: value.url,
    alt: value.alt,
    ...(value.fit ? { fit: value.fit } : {}),
  };
}

function parseDownloads(value: unknown, repository: string): UpdateDownloads | null {
  if (!isRecord(value) || !isAllowedUpdateUrl(value.default, repository)) {
    return null;
  }
  if (value.darwin !== undefined && !isAllowedUpdateUrl(value.darwin, repository)) {
    return null;
  }
  if (value.win32 !== undefined && !isAllowedUpdateUrl(value.win32, repository)) {
    return null;
  }
  if (value.linux !== undefined && !isAllowedUpdateUrl(value.linux, repository)) {
    return null;
  }
  return {
    default: value.default,
    ...(typeof value.darwin === "string" ? { darwin: value.darwin } : {}),
    ...(typeof value.win32 === "string" ? { win32: value.win32 } : {}),
    ...(typeof value.linux === "string" ? { linux: value.linux } : {}),
  };
}

export function parseUpdatesFeed(value: unknown, repository = defaultRepository): ReleaseManifest {
  if (!isRecord(value) || value.schemaVersion !== 1 || !isRecord(value.latest)) {
    throw new Error("Invalid updates feed.");
  }
  const latest = value.latest;
  if (!isStableReleaseVersion(latest.version) || !isTimestamp(latest.publishedAt)) {
    throw new Error("Invalid release version or timestamp.");
  }
  if (latest.urgency !== "quiet" && latest.urgency !== "banner" && latest.urgency !== "prompt") {
    throw new Error("Invalid release urgency.");
  }
  if (
    (latest.minPromptVersion !== undefined && !isStableReleaseVersion(latest.minPromptVersion)) ||
    (latest.maxPromptVersion !== undefined && !isStableReleaseVersion(latest.maxPromptVersion))
  ) {
    throw new Error("Invalid prompt version bounds.");
  }
  if (
    typeof latest.minPromptVersion === "string" &&
    typeof latest.maxPromptVersion === "string" &&
    isVersionNewer(latest.minPromptVersion, latest.maxPromptVersion)
  ) {
    throw new Error("Prompt version bounds are inverted.");
  }
  if (latest.eyebrow !== undefined && !isText(latest.eyebrow, 80)) {
    throw new Error("Invalid release eyebrow.");
  }
  if (!isText(latest.title, 160) || !isText(latest.summary, 1000)) {
    throw new Error("Invalid release title or summary.");
  }
  if (!isAllowedUpdateUrl(latest.releaseNotesUrl, repository)) {
    throw new Error("Invalid release notes URL.");
  }

  let highlights: readonly string[] | undefined;
  if (latest.highlights !== undefined) {
    const parsed = parseHighlights(latest.highlights);
    if (!parsed) throw new Error("Invalid release highlights.");
    highlights = parsed;
  }

  let image: UpdateImage | undefined;
  if (latest.image !== undefined) {
    const parsed = parseImage(latest.image);
    if (!parsed) throw new Error("Invalid release image.");
    image = parsed;
  }

  let downloads: UpdateDownloads | undefined;
  if (latest.downloads !== undefined) {
    const parsed = parseDownloads(latest.downloads, repository);
    if (!parsed) throw new Error("Invalid release downloads.");
    downloads = parsed;
  }

  return {
    version: latest.version,
    publishedAt: latest.publishedAt,
    urgency: latest.urgency,
    title: latest.title,
    summary: latest.summary,
    releaseNotesUrl: latest.releaseNotesUrl,
    ...(typeof latest.minPromptVersion === "string" ? { minPromptVersion: latest.minPromptVersion } : {}),
    ...(typeof latest.maxPromptVersion === "string" ? { maxPromptVersion: latest.maxPromptVersion } : {}),
    ...(typeof latest.eyebrow === "string" ? { eyebrow: latest.eyebrow } : {}),
    ...(highlights ? { highlights } : {}),
    ...(image ? { image } : {}),
    ...(downloads ? { downloads } : {}),
  };
}

export function resolvePlatformDownloadUrl(
  manifest: ReleaseManifest,
  platform: string,
): string {
  if (!manifest.downloads) {
    return manifest.releaseNotesUrl;
  }
  if (platform === "darwin" && manifest.downloads.darwin) {
    return manifest.downloads.darwin;
  }
  if (platform === "win32" && manifest.downloads.win32) {
    return manifest.downloads.win32;
  }
  if (platform === "linux" && manifest.downloads.linux) {
    return manifest.downloads.linux;
  }
  return manifest.downloads.default;
}

export function computeEffectiveUrgency(
  manifest: ReleaseManifest,
  currentVersion: string,
): UpdateUrgency {
  if (manifest.urgency !== "prompt") {
    return manifest.urgency;
  }
  const withinMin = !manifest.minPromptVersion || !isVersionNewer(manifest.minPromptVersion, currentVersion);
  const withinMax = !manifest.maxPromptVersion || !isVersionNewer(currentVersion, manifest.maxPromptVersion);
  return withinMin && withinMax ? "prompt" : "banner";
}

export function createUpdateStatusFromManifest(options: {
  readonly currentVersion: string;
  readonly manifest: ReleaseManifest;
  readonly checkedAt: number;
  readonly platform: string;
  readonly source: "manifest" | "preview";
}): UpdateStatus {
  const available = isStableReleaseNewer(options.manifest.version, options.currentVersion);
  const downloadUrl = resolvePlatformDownloadUrl(options.manifest, options.platform);
  const effectiveUrgency = computeEffectiveUrgency(options.manifest, options.currentVersion);

  return {
    state: available ? "available" : "current",
    currentVersion: options.currentVersion,
    latestVersion: options.manifest.version,
    releaseUrl: options.manifest.releaseNotesUrl,
    downloadUrl,
    checkedAt: options.checkedAt,
    source: options.source,
    publishedAt: options.manifest.publishedAt,
    urgency: options.manifest.urgency,
    effectiveUrgency,
    ...(options.manifest.eyebrow ? { eyebrow: options.manifest.eyebrow } : {}),
    title: options.manifest.title,
    summary: options.manifest.summary,
    ...(options.manifest.highlights ? { highlights: options.manifest.highlights } : {}),
    ...(options.manifest.image ? { image: options.manifest.image } : {}),
  };
}

export function applyUpdatePreferences(
  status: UpdateStatus,
  preferences: UpdatePreferencesState,
  now: number,
): UpdateStatus {
  if (status.state !== "available" || !status.latestVersion) {
    return {
      ...status,
      skipped: false,
      snoozedUntil: undefined,
      shouldAutoPrompt: false,
      shouldShowBanner: false,
    };
  }

  const skipped = preferences.skippedVersion === status.latestVersion;
  const snoozedUntil =
    preferences.snoozedVersion === status.latestVersion &&
    typeof preferences.snoozedUntil === "number" &&
    preferences.snoozedUntil > now
      ? preferences.snoozedUntil
      : undefined;
  const effectiveUrgency = status.effectiveUrgency ?? status.urgency ?? "quiet";
  const suppressed = skipped || snoozedUntil !== undefined;

  return {
    ...status,
    effectiveUrgency,
    skipped,
    ...(snoozedUntil !== undefined ? { snoozedUntil } : { snoozedUntil: undefined }),
    shouldAutoPrompt: !suppressed && effectiveUrgency === "prompt",
    shouldShowBanner: !suppressed && (effectiveUrgency === "banner" || effectiveUrgency === "prompt"),
  };
}

export function parseUpdatePreferencesState(value: unknown): UpdatePreferencesState {
  if (!isRecord(value)) {
    return {};
  }
  const skippedVersion = isUpdateVersion(value.skippedVersion) ? value.skippedVersion : undefined;
  const snoozedVersion = isUpdateVersion(value.snoozedVersion) ? value.snoozedVersion : undefined;
  const snoozedUntil =
    typeof value.snoozedUntil === "number" && Number.isFinite(value.snoozedUntil) && value.snoozedUntil > 0
      ? value.snoozedUntil
      : undefined;

  return {
    ...(skippedVersion ? { skippedVersion } : {}),
    ...(snoozedVersion && snoozedUntil !== undefined ? { snoozedVersion, snoozedUntil } : {}),
  };
}
