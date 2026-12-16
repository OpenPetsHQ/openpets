import type { AppUpdateChannel } from "../state/app-state-core.js";

export interface UpdateStatusFromReleaseInput {
  readonly tag_name?: unknown;
  readonly name?: unknown;
  readonly html_url?: unknown;
  readonly draft?: unknown;
  readonly prerelease?: unknown;
}

export interface ParsedUpdateStatus {
  readonly state: "available" | "current";
  readonly currentVersion: string;
  readonly latestVersion: string;
  readonly releaseUrl: string;
  readonly checkedAt: number;
}

export interface ParsedSemver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly prerelease: readonly (number | string)[];
  readonly normalized: string;
}

const semverPattern = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseSemver(value: unknown): ParsedSemver | null {
  if (typeof value !== "string") {
    return null;
  }
  const match = value.trim().match(semverPattern);
  if (!match) {
    return null;
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (!Number.isInteger(major) || !Number.isInteger(minor) || !Number.isInteger(patch)) {
    return null;
  }
  const rawPrerelease = match[4];
  const prerelease: (number | string)[] = [];
  if (rawPrerelease !== undefined) {
    const parts = rawPrerelease.split(".");
    if (parts.some((part) => part === "")) {
      return null;
    }
    for (const part of parts) {
      if (/^\d+$/.test(part)) {
        prerelease.push(Number(part));
      } else {
        prerelease.push(part);
      }
    }
  }
  const core = `${major}.${minor}.${patch}`;
  const normalized = prerelease.length > 0 ? `${core}-${prerelease.join(".")}` : core;
  return { major, minor, patch, prerelease, normalized };
}

/**
 * Returns `MAJOR.MINOR.PATCH` (preserving legacy callers that expect a plain
 * 3-part version string without prerelease metadata).
 */
export function normalizeVersion(value: unknown): string | null {
  const parsed = parseSemver(value);
  return parsed ? `${parsed.major}.${parsed.minor}.${parsed.patch}` : null;
}

/** Returns full normalized SemVer including prerelease identifiers when present. */
export function normalizeSemver(value: unknown): string | null {
  return parseSemver(value)?.normalized ?? null;
}

export function isPrereleaseVersion(value: unknown): boolean {
  const parsed = parseSemver(value);
  return parsed !== null && parsed.prerelease.length > 0;
}

/**
 * SemVer 2.0.0 comparison returning >0 if `a > b`, <0 if `a < b`, 0 if equal.
 * Returns null if either version is invalid.
 */
export function compareSemver(a: string, b: string): number | null {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (!left || !right) {
    return null;
  }
  if (left.major !== right.major) return left.major - right.major;
  if (left.minor !== right.minor) return left.minor - right.minor;
  if (left.patch !== right.patch) return left.patch - right.patch;

  if (left.prerelease.length === 0 && right.prerelease.length === 0) return 0;
  if (left.prerelease.length === 0) return 1;
  if (right.prerelease.length === 0) return -1;

  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const leftPart = left.prerelease[index];
    const rightPart = right.prerelease[index];
    if (leftPart === undefined) return -1;
    if (rightPart === undefined) return 1;
    if (leftPart === rightPart) continue;
    const leftIsNum = typeof leftPart === "number";
    const rightIsNum = typeof rightPart === "number";
    if (leftIsNum && rightIsNum) return leftPart - rightPart;
    if (leftIsNum && !rightIsNum) return -1;
    if (!leftIsNum && rightIsNum) return 1;
    return String(leftPart) < String(rightPart) ? -1 : 1;
  }
  return 0;
}

export function createParsedUpdateStatus(
  currentVersion: string,
  release: UpdateStatusFromReleaseInput,
  checkedAt: number,
  repository: string,
  releasesPageUrl: string,
): ParsedUpdateStatus {
  const latestVersion = normalizeVersion(release.tag_name) || normalizeVersion(release.name);
  if (!latestVersion) {
    throw new Error("Latest GitHub release did not include a valid version tag.");
  }
  const releaseUrl = validateGitHubReleaseUrl(release.html_url, repository) || releasesPageUrl;
  const newer = (compareSemver(latestVersion, currentVersion) ?? 0) > 0;
  return {
    state: newer ? "available" : "current",
    currentVersion,
    latestVersion,
    releaseUrl,
    checkedAt,
  };
}

export function selectBestGitHubRelease(
  releases: readonly UpdateStatusFromReleaseInput[],
  currentVersion: string,
  channel: AppUpdateChannel,
  checkedAt: number,
  repository: string,
  releasesPageUrl: string,
): ParsedUpdateStatus {
  let best: { readonly version: string; readonly releaseUrl: string } | null = null;
  for (const candidate of releases) {
    if (candidate.draft === true) {
      continue;
    }
    const rawVersion = normalizeSemver(candidate.tag_name) || normalizeSemver(candidate.name);
    if (!rawVersion) {
      continue;
    }
    const isPre = candidate.prerelease === true || isPrereleaseVersion(rawVersion);
    if (channel === "stable" && isPre) {
      continue;
    }
    const version = channel === "stable" ? (normalizeVersion(rawVersion) ?? rawVersion) : rawVersion;
    if (!best) {
      best = {
        version,
        releaseUrl: validateGitHubReleaseUrl(candidate.html_url, repository) || releasesPageUrl,
      };
      continue;
    }
    const comparison = compareSemver(version, best.version);
    if (comparison !== null && comparison > 0) {
      best = {
        version,
        releaseUrl: validateGitHubReleaseUrl(candidate.html_url, repository) || releasesPageUrl,
      };
    }
  }

  if (!best) {
    throw new Error("No matching GitHub release found for the selected update channel.");
  }

  const newer = (compareSemver(best.version, currentVersion) ?? 0) > 0;

  return {
    state: newer ? "available" : "current",
    currentVersion,
    latestVersion: best.version,
    releaseUrl: best.releaseUrl,
    checkedAt,
  };
}

export function validateGitHubReleaseUrl(value: unknown, repository: string): string | null {
  if (typeof value !== "string") {
    return null;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "github.com") {
      return null;
    }
    if (!url.pathname.startsWith(`/${repository}/releases/`)) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

/** Update feeds promote stable releases, including the final release of the running beta. */
export function isStableReleaseNewer(candidate: string, current: string): boolean {
  return (compareSemver(candidate, current) ?? 0) > 0;
}

export function isVersionNewer(candidate: string, current: string): boolean {
  const nextParts = parseVersionParts(candidate);
  const currentParts = parseVersionParts(current);
  if (!nextParts || !currentParts) {
    return false;
  }
  for (let index = 0; index < nextParts.length; index += 1) {
    if (nextParts[index] > currentParts[index]) return true;
    if (nextParts[index] < currentParts[index]) return false;
  }
  return false;
}

function parseVersionParts(value: string): readonly [number, number, number] | null {
  const version = normalizeVersion(value);
  if (!version) {
    return null;
  }
  const [major, minor, patch] = version.split(".").map(Number);
  return Number.isInteger(major) && Number.isInteger(minor) && Number.isInteger(patch)
    ? [major, minor, patch]
    : null;
}
