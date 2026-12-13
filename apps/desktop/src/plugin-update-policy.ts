/**
 * Pure policy for v5 plugin auto-updates and bundled official plugin overlays.
 * Contains no Electron, filesystem, or network dependencies.
 */

import {
  canonicalizePluginPermissions,
  comparePluginVersions,
  type PluginPermission,
} from "./plugin-manifest.js";
import type { PluginSource } from "./plugin-state.js";

export interface PluginApprovalDiffInput {
  readonly approvedPermissions: readonly PluginPermission[];
  readonly approvedNetworkHosts?: readonly string[];
  readonly approvedAuthScopes?: readonly string[];
  readonly candidatePermissions: readonly PluginPermission[];
  readonly candidateNetworkHosts?: readonly string[];
  readonly candidateAuthScopes?: readonly string[];
}

export interface PluginApprovalDiff {
  readonly expanded: boolean;
  readonly addedPermissions: readonly PluginPermission[];
  readonly addedNetworkHosts: readonly string[];
  readonly addedAuthScopes: readonly string[];
}

export interface BundledSeedDecisionInput {
  readonly bundledVersion: string;
  readonly existingVersion?: string;
  readonly existingIsBundled?: boolean;
  readonly existingSource?: PluginSource;
  readonly overlayValidOnDisk: boolean;
  readonly existingValidOnDisk?: boolean;
}

export type BundledSeedAction = "seed-bundled" | "keep-overlay" | "keep-bundled" | "skip-local" | "skip-team";

/**
 * Compare candidate permissions and exact `host` / `host:port` allowlists
 * against currently approved ones. Any new permission or new network host
 * (including a newly added explicit port on an already-approved hostname)
 * counts as an expansion and must block silent background auto-updates.
 */
export function diffPluginApprovals(input: PluginApprovalDiffInput): PluginApprovalDiff {
  const approvedSet = new Set(canonicalizePluginPermissions(input.approvedPermissions));
  const candidatePermissions = canonicalizePluginPermissions(input.candidatePermissions);
  const addedPermissions = candidatePermissions.filter((permission) => !approvedSet.has(permission));

  const approvedHosts = new Set((input.approvedNetworkHosts ?? []).map(normalizeHostEntry));
  const candidateHosts = Array.from(new Set((input.candidateNetworkHosts ?? []).map(normalizeHostEntry)));
  const addedNetworkHosts = candidateHosts.filter((host) => host !== "" && !approvedHosts.has(host));

  const approvedScopes = new Set((input.approvedAuthScopes ?? []).map((scope) => scope.trim()));
  const candidateScopes = Array.from(new Set((input.candidateAuthScopes ?? []).map((scope) => scope.trim())));
  const addedAuthScopes = candidateScopes.filter((scope) => scope !== "" && !approvedScopes.has(scope));

  return {
    expanded: addedPermissions.length > 0 || addedNetworkHosts.length > 0 || addedAuthScopes.length > 0,
    addedPermissions,
    addedNetworkHosts,
    addedAuthScopes,
  };
}

/**
 * Decide whether startup seeding should copy the bundled official plugin into
 * `userData/plugins/{id}`, keep an identical valid bundled install without
 * rewriting disk state, preserve a newer valid marketplace overlay, or skip
 * local/team-managed copies.
 */
export function resolveBundledSeedAction(input: BundledSeedDecisionInput): BundledSeedAction {
  if (input.existingSource === "local") {
    return "skip-local";
  }
  if (input.existingSource === "team") {
    return "skip-team";
  }
  if (input.existingSource === "catalog" && typeof input.existingVersion === "string") {
    const versionDelta = comparePluginVersions(input.existingVersion, input.bundledVersion);
    if (versionDelta > 0 && input.overlayValidOnDisk) {
      return "keep-overlay";
    }
    const existingValid = input.existingValidOnDisk ?? false;
    if (versionDelta === 0 && input.existingIsBundled === true && existingValid) {
      return "keep-bundled";
    }
  }
  return "seed-bundled";
}

function normalizeHostEntry(value: string): string {
  return value.trim().toLowerCase();
}
