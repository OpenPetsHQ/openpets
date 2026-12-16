/**
 * Pure platform/install capability classifier and feed URL validator for
 * in-place Electron app updates. Contains no Electron or filesystem imports.
 */

import type { AppUpdateCapabilityMode } from "./update-coordinator-core.js";

export type MacSigningAuthority = "developer-id" | "adhoc" | "unknown";

export interface AppUpdateCapabilityInput {
  readonly platform: NodeJS.Platform;
  readonly isPackaged: boolean;
  readonly hasAppUpdateYml: boolean;
  readonly isWindowsStore: boolean;
  readonly macSigningAuthority?: MacSigningAuthority;
  readonly appImagePath?: string;
  readonly appImageWritable?: boolean;
}

export function classifyAppUpdateCapability(input: AppUpdateCapabilityInput): AppUpdateCapabilityMode {
  if (!input.isPackaged) {
    return "dev-disabled";
  }

  if (input.platform === "win32" && input.isWindowsStore) {
    return "store-managed";
  }

  if (!input.hasAppUpdateYml) {
    return "manual-fallback";
  }

  if (input.platform === "darwin") {
    return input.macSigningAuthority === "developer-id" ? "in-place" : "manual-fallback";
  }

  if (input.platform === "win32") {
    return "in-place";
  }

  if (input.platform === "linux") {
    const hasAppImage = typeof input.appImagePath === "string" && input.appImagePath.trim() !== "";
    return hasAppImage && input.appImageWritable === true ? "in-place" : "manual-fallback";
  }

  return "manual-fallback";
}

/**
 * Parse stderr output from `/usr/bin/codesign -dv --verbose=2 <appBundle>`.
 * Squirrel.Mac requires a Developer ID Application signature; ad-hoc signed
 * bundles (`Signature=adhoc`) must use the manual-fallback lane.
 */
export function parseMacCodesignAuthority(output: string): MacSigningAuthority {
  if (/^\s*Signature=adhoc\s*$/m.test(output)) {
    return "adhoc";
  }
  if (/^\s*Authority=Developer ID Application:/m.test(output)) {
    return "developer-id";
  }
  return "unknown";
}

/**
 * Validate an optional generic update feed override (`OPENPETS_APP_UPDATE_URL`).
 * Enforces HTTPS-only (allowing loopback HTTP only when explicitly permitted
 * for unpackaged dev/test harnesses) and rejects credentials or URL fragments.
 */
export function validateAppUpdateFeedUrl(raw: unknown, allowLoopbackHttp = false): string | null {
  if (typeof raw !== "string" || raw.trim() === "") {
    return null;
  }
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.username || url.password || url.hash) {
    return null;
  }
  if (url.protocol === "https:") {
    return url.toString();
  }
  if (allowLoopbackHttp && url.protocol === "http:" && isLoopbackHost(url.hostname)) {
    return url.toString();
  }
  return null;
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "::1";
}
