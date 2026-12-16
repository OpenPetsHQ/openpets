import { promises as fs } from "node:fs";

import type { PluginUpdateLaneSnapshot } from "../updates/update-coordinator-core.js";
import { getPluginCatalog, type PluginCatalogOptions } from "./plugin-catalog.js";
import type { PluginCatalogEntryV2 } from "./plugin-catalog-validation.js";
import { migratePluginConfig } from "./plugin-config-migration.js";
import { commitPluginInstall } from "./plugin-install-transaction.js";
import {
  comparePluginVersions,
  effectiveApprovedAuthScopeEntries,
  effectiveCatalogAuthScopeEntries,
  effectivePluginAuthScopeEntries,
  pluginCompatibilityReason,
  type PluginPermission,
} from "./plugin-manifest.js";
import type { getMarketplacePlugin } from "./plugin-marketplace.js";
import { downloadCatalogPluginZip, readCatalogPluginManifestFromZip, stageCatalogPluginPackage } from "./plugin-package.js";
import {
  getSdkVersion,
  getStatusReason,
  isEntryDeprecated,
  isEntryDisabled,
  resolvePermissionDialogManifest,
  safeDetailedError,
  safeError,
  safeUrlHost,
  type PluginBackgroundUpdateOptions,
  type PluginLogFn,
  type PluginPermissionDialog,
  type PluginServiceResult,
  type PluginServiceSnapshot,
} from "./plugin-service-helpers.js";
import type { PluginStateRecord, PluginStateStore } from "./plugin-state.js";
import { diffPluginApprovals } from "./plugin-update-policy.js";

class PluginCatalogDisabledDuringUpdateError extends Error {}

class PluginDeferredBusyError extends Error {
  constructor() {
    super("Plugin became busy before activation.");
  }
}

export interface PluginCatalogUpdaterContext {
  readonly userDataPath?: string;
  readonly disableCatalog: boolean;
  readonly currentAppVersion: string;
  readonly maxManifestBytes?: number;
  readonly catalogOptions?: PluginCatalogOptions;
  readonly fetchImpl?: typeof fetch;
  readonly stateStore: PluginStateStore;
  readonly pendingCatalogDisables: Map<string, object>;
  readonly confirmPermissions?: PluginPermissionDialog;
  readonly onCatalogStateChanged?: (pluginId: string) => void;
  readonly isPluginBusy?: (pluginId: string) => boolean;
  readonly queueCatalogMutation: <T>(id: string, action: () => Promise<T>) => Promise<T>;
  readonly settlePluginInstall: (id: string) => Promise<void>;
  readonly getMarketplacePlugin: (id: string) => Promise<Awaited<ReturnType<typeof getMarketplacePlugin>>>;
  readonly reloadPlugin: (id: string) => Promise<void>;
  readonly suspendPlugin: (id: string) => Promise<void>;
  readonly isPluginActive: (id: string, version: string) => boolean;
  readonly revertDisabledBundledOverlay: (existing: PluginStateRecord) => Promise<void>;
  readonly getSnapshot: () => Promise<PluginServiceSnapshot>;
  readonly errorResult: (message: string) => Promise<PluginServiceResult>;
  readonly log: PluginLogFn;
}

export async function updateCatalogMetadata(
  ctx: PluginCatalogUpdaterContext,
  entry: PluginCatalogEntryV2 | { readonly id: string },
): Promise<void> {
  const current = ctx.stateStore.getRecord(entry.id);
  if (!current || current.source !== "catalog") {
    return;
  }
  const disabled = isEntryDisabled(entry);
  const withdrawn = "withdrawnVersions" in entry
    && Array.isArray(entry.withdrawnVersions)
    && entry.withdrawnVersions.includes(current.version);
  const effectiveDisabled = disabled || withdrawn;
  const deprecated = isEntryDeprecated(entry) || undefined;
  const reason = getStatusReason(entry) ?? (withdrawn ? "Installed plugin version was withdrawn from the marketplace." : undefined);
  if (!effectiveDisabled && !ctx.pendingCatalogDisables.has(entry.id) && (
    (current.bundled && !current.catalogDisabled) ||
    (!current.bundled && !current.catalogDisabled && current.catalogDeprecated === deprecated && current.catalogStatusReason === reason)
  )) {
    return;
  }

  // Register the disable before waiting on a package download holding the mutation queue.
  const disable = effectiveDisabled ? {} : undefined;
  if (disable) {
    ctx.pendingCatalogDisables.set(entry.id, disable);
  }
  try {
    await ctx.queueCatalogMutation(entry.id, async () => {
      const existing = ctx.stateStore.getRecord(entry.id);
      if (!existing || existing.source !== "catalog") {
        return;
      }
      const stillWithdrawn = "withdrawnVersions" in entry
        && Array.isArray(entry.withdrawnVersions)
        && entry.withdrawnVersions.includes(existing.version);
      const stillDisabled = disabled || stillWithdrawn;
      if (existing.bundled) {
        if (stillDisabled) {
          await ctx.revertDisabledBundledOverlay(existing);
        } else if (existing.catalogDisabled) {
          ctx.stateStore.upsertRecord({
            ...existing,
            catalogDisabled: undefined,
            catalogStatusReason: undefined,
          });
        }
        return;
      }

      ctx.stateStore.upsertRecord({
        ...existing,
        enabled: stillDisabled ? false : existing.enabled,
        catalogDisabled: stillDisabled || undefined,
        catalogDeprecated: deprecated,
        catalogStatusReason: reason,
      });
      if (stillDisabled && existing.enabled) {
        await ctx.reloadPlugin(entry.id);
      }
    });
  } finally {
    if (disable && ctx.pendingCatalogDisables.get(entry.id) === disable) {
      ctx.pendingCatalogDisables.delete(entry.id);
    }
  }
}

export async function checkAndApplyPluginUpdates(
  ctx: PluginCatalogUpdaterContext,
  options: PluginBackgroundUpdateOptions,
): Promise<PluginUpdateLaneSnapshot> {
  const checkedAt = options.now();
  if (ctx.disableCatalog || !ctx.userDataPath) {
    return {
      state: "current",
      updatedCount: 0,
      updatedIds: [],
      pendingApprovalIds: [],
      availableIds: [],
      deferredIds: [],
      checkedAt,
    };
  }

  const catalog = await getPluginCatalog({
    ...ctx.catalogOptions,
    sdkMajor: 4,
    appVersion: ctx.currentAppVersion,
    fetchImpl: ctx.fetchImpl ?? ctx.catalogOptions?.fetchImpl,
    refresh: true,
  });
  const catalogById = new Map<string, PluginCatalogEntryV2>();
  for (const entry of catalog.plugins) {
    await updateCatalogMetadata(ctx, entry);
    if ("sdkVersion" in entry || "network" in entry || catalog.version === 2) {
      catalogById.set(entry.id, entry as PluginCatalogEntryV2);
    }
  }

  const updatedIds: string[] = [];
  const pendingApprovalIds: string[] = [];
  const availableIds: string[] = [];
  const deferredIds: string[] = [];

  const installedCatalogRecords = ctx.stateStore.listRecords()
    .filter((record) => record.source === "catalog");

  for (const record of installedCatalogRecords) {
    const catalogEntry = catalogById.get(record.id);
    const replacingWithdrawnVersion = Boolean(
      catalogEntry
      && !isEntryDisabled(catalogEntry)
      && Array.isArray(catalogEntry.withdrawnVersions)
      && catalogEntry.withdrawnVersions.includes(record.version),
    );
    if (record.catalogDisabled && !record.bundled && !replacingWithdrawnVersion) {
      continue;
    }

    const resolution = await resolveCompatibleUpdateCandidate(ctx, record, catalogById);
    if (resolution.kind === "transient-error") {
      const latest = ctx.stateStore.getRecord(record.id);
      if (latest?.update?.pendingApproval) {
        pendingApprovalIds.push(record.id);
      } else if (latest?.update?.availableVersion) {
        availableIds.push(record.id);
      }
      continue;
    }
    if (resolution.kind === "none") {
      await ctx.queueCatalogMutation(record.id, async () => {
        const latest = ctx.stateStore.getRecord(record.id);
        if (latest && latest.source === "catalog") {
          clearStaleUpdateMetadata(ctx, latest);
        }
      });
      continue;
    }
    const candidate = resolution.entry;

    const outcomeState: {
      status: "updated" | "pending-approval" | "available" | "deferred" | "skipped" | "failed";
      failureMessage: string;
    } = { status: "skipped", failureMessage: "Plugin update failed." };
    await ctx.queueCatalogMutation(record.id, async () => {
      const current = ctx.stateStore.getRecord(record.id);
      const allowWithdrawnReplacement = Boolean(
        current
        && catalogEntry
        && !isEntryDisabled(catalogEntry)
        && Array.isArray(catalogEntry.withdrawnVersions)
        && catalogEntry.withdrawnVersions.includes(current.version),
      );
      if (!current || current.source !== "catalog" || (current.catalogDisabled && !current.bundled && !allowWithdrawnReplacement)) {
        outcomeState.status = "skipped";
        return;
      }
      if (comparePluginVersions(candidate.version, current.version) <= 0) {
        clearStaleUpdateMetadata(ctx, current);
        outcomeState.status = "skipped";
        return;
      }

      const candidateHosts = candidate.network?.hosts ?? [];
      const candidateAuthScopes = effectiveCatalogAuthScopeEntries(candidate.permissions, candidate.auth);
      const precheckDiff = diffPluginApprovals({
        approvedPermissions: current.approvedPermissions,
        approvedNetworkHosts: current.approvedNetworkHosts,
        approvedAuthScopes: effectiveApprovedAuthScopeEntries(current),
        candidatePermissions: candidate.permissions,
        candidateNetworkHosts: candidateHosts,
        candidateAuthScopes,
      });
      if (precheckDiff.expanded) {
        recordPendingApproval(
          ctx,
          current.id,
          candidate.version,
          precheckDiff.addedPermissions,
          precheckDiff.addedNetworkHosts,
          precheckDiff.addedAuthScopes,
          checkedAt,
        );
        outcomeState.status = "pending-approval";
        return;
      }
      if (!options.autoUpdatePlugins || options.shouldSkipBackoff(current.id, candidate.version)) {
        recordAvailableVersion(ctx, current.id, candidate.version, checkedAt);
        outcomeState.status = "available";
        return;
      }
      if (ctx.isPluginBusy?.(current.id)) {
        recordAvailableVersion(ctx, current.id, candidate.version, checkedAt);
        ctx.log("info", "Deferred background plugin update while plugin session is active.", {
          pluginId: current.id,
          version: candidate.version,
        });
        outcomeState.status = "deferred";
        return;
      }

      try {
        outcomeState.status = await applyBackgroundPluginUpdate(ctx, current.id, candidate, checkedAt, allowWithdrawnReplacement);
        return { ok: true, snapshot: await ctx.getSnapshot() };
      } catch (error) {
        outcomeState.status = "failed";
        outcomeState.failureMessage = safeDetailedError(error);
        ctx.log("warn", "Background plugin auto-update failed.", {
          pluginId: current.id,
          version: candidate.version,
          reason: outcomeState.failureMessage,
        });
        return ctx.errorResult(safeError(error));
      }
    });

    if (outcomeState.status === "updated") {
      options.clearFailure(record.id);
      updatedIds.push(record.id);
    } else if (outcomeState.status === "pending-approval") {
      pendingApprovalIds.push(record.id);
    } else if (outcomeState.status === "available") {
      availableIds.push(record.id);
    } else if (outcomeState.status === "deferred") {
      deferredIds.push(record.id);
    } else if (outcomeState.status === "failed") {
      options.recordFailure(record.id, candidate.version, outcomeState.failureMessage);
      await ctx.queueCatalogMutation(record.id, async () => {
        const current = ctx.stateStore.getRecord(record.id);
        if (current && current.source === "catalog" && comparePluginVersions(candidate.version, current.version) > 0) {
          recordAvailableVersion(ctx, current.id, candidate.version, checkedAt);
        }
      });
      availableIds.push(record.id);
    }
  }

  const state = pendingApprovalIds.length > 0
    ? "pending-approval"
    : updatedIds.length > 0
      ? "updated"
      : "current";

  return {
    state,
    updatedCount: updatedIds.length,
    updatedIds,
    pendingApprovalIds,
    availableIds,
    deferredIds,
    checkedAt,
  };
}

function backgroundPluginUpdateDisabled(ctx: PluginCatalogUpdaterContext, id: string, allowReplacementForWithdrawn = false): boolean {
  if (ctx.pendingCatalogDisables.has(id)) {
    return true;
  }
  return !allowReplacementForWithdrawn && ctx.stateStore.getRecord(id)?.catalogDisabled === true;
}

async function resolveCompatibleUpdateCandidate(
  ctx: PluginCatalogUpdaterContext,
  record: PluginStateRecord,
  catalogById: ReadonlyMap<string, PluginCatalogEntryV2>,
): Promise<{ readonly kind: "candidate"; readonly entry: PluginCatalogEntryV2 } | { readonly kind: "none" } | { readonly kind: "transient-error" }> {
  const entry = catalogById.get(record.id);
  if (!entry) {
    return { kind: "none" };
  }
  if (comparePluginVersions(entry.version, record.version) <= 0) {
    return { kind: "none" };
  }
  if (isEntryDisabled(entry) || isEntryDeprecated(entry)) {
    return { kind: "none" };
  }
  if (!pluginCompatibilityReason(entry, ctx.currentAppVersion)) {
    return { kind: "candidate", entry };
  }

  // Latest catalog entry requires a newer OpenPets version; check release history for an intermediate compatible release.
  try {
    const detail = await ctx.getMarketplacePlugin(record.id);
    const compatible = [...detail.releases]
      .filter((release) => {
        return !isEntryDisabled(release)
          && !isEntryDeprecated(release)
          && !pluginCompatibilityReason(release, ctx.currentAppVersion)
          && comparePluginVersions(release.version, record.version) > 0;
      })
      .sort((a, b) => comparePluginVersions(b.version, a.version))[0];
    return compatible ? { kind: "candidate", entry: compatible } : { kind: "none" };
  } catch (error) {
    if (error instanceof Error && error.message === "No compatible approved plugin release is available.") {
      return { kind: "none" };
    }
    return { kind: "transient-error" };
  }
}

async function applyBackgroundPluginUpdate(
  ctx: PluginCatalogUpdaterContext,
  id: string,
  entry: PluginCatalogEntryV2,
  checkedAt: number,
  allowReplacementForWithdrawn = false,
): Promise<"updated" | "pending-approval" | "deferred" | "skipped"> {
  if (!ctx.userDataPath) {
    return "skipped";
  }
  await ctx.settlePluginInstall(id);
  const existing = ctx.stateStore.getRecord(id);
  if (!existing || existing.source !== "catalog" || backgroundPluginUpdateDisabled(ctx, id, allowReplacementForWithdrawn)) {
    return "skipped";
  }
  if (comparePluginVersions(entry.version, existing.version) <= 0) {
    return "skipped";
  }
  if (ctx.isPluginBusy?.(id)) {
    recordAvailableVersion(ctx, id, entry.version, checkedAt);
    return "deferred";
  }

  const zip = await downloadCatalogPluginZip(entry, ctx.fetchImpl ?? ctx.catalogOptions?.fetchImpl ?? fetch);
  const preview = await readCatalogPluginManifestFromZip({
    catalogEntry: entry,
    zip,
    maxManifestBytes: ctx.maxManifestBytes,
  });
  if (preview.manifest.runtime !== entry.runtime || ("sdkVersion" in preview.manifest && preview.manifest.sdkVersion !== entry.sdkVersion)) {
    throw new Error("Plugin manifest runtime or SDK version mismatch.");
  }
  const incompatible = pluginCompatibilityReason(preview.manifest, ctx.currentAppVersion);
  if (incompatible) {
    throw new Error(incompatible);
  }

  if (backgroundPluginUpdateDisabled(ctx, id, allowReplacementForWithdrawn)) {
    return "skipped";
  }

  const networkHosts = "network" in preview.manifest ? preview.manifest.network?.hosts : undefined;
  const authScopes = effectivePluginAuthScopeEntries(preview.manifest);
  const realDiff = diffPluginApprovals({
    approvedPermissions: existing.approvedPermissions,
    approvedNetworkHosts: existing.approvedNetworkHosts,
    approvedAuthScopes: effectiveApprovedAuthScopeEntries(existing),
    candidatePermissions: preview.manifest.permissions,
    candidateNetworkHosts: networkHosts,
    candidateAuthScopes: authScopes,
  });
  if (realDiff.expanded) {
    recordPendingApproval(
      ctx,
      id,
      entry.version,
      realDiff.addedPermissions,
      realDiff.addedNetworkHosts,
      realDiff.addedAuthScopes,
      checkedAt,
    );
    return "pending-approval";
  }

  const approvedPermissions = [...preview.manifest.permissions];
  const approvedNetworkHosts = networkHosts && networkHosts.length > 0 ? [...networkHosts] : undefined;
  const approvedAuthScopes = authScopes && authScopes.length > 0 ? [...authScopes] : undefined;
  const loaded = await stageCatalogPluginPackage({
    userDataPath: ctx.userDataPath,
    catalogEntry: entry,
    zip,
    maxManifestBytes: ctx.maxManifestBytes,
  });
  if (backgroundPluginUpdateDisabled(ctx, id, allowReplacementForWithdrawn)) {
    await fs.rm(loaded.stagePath, { recursive: true, force: true });
    return "skipped";
  }
  if (ctx.isPluginBusy?.(id)) {
    await fs.rm(loaded.stagePath, { recursive: true, force: true }).catch(() => undefined);
    recordAvailableVersion(ctx, id, entry.version, checkedAt);
    ctx.log("info", "Deferred staged background plugin swap because plugin became busy during download.", {
      pluginId: id,
      version: entry.version,
    });
    return "deferred";
  }
  const enabled = existing.enabled;
  const migration = migratePluginConfig(existing, loaded.manifest);
  try {
    await commitPluginInstall({
      userDataPath: ctx.userDataPath,
      id,
      stagePath: loaded.stagePath,
      previous: existing,
      store: ctx.stateStore,
      onCleanupWarning: (error) => {
        ctx.log("warn", "Committed plugin cleanup deferred.", { pluginId: id, reason: safeDetailedError(error) });
      },
      activate: async () => {
        if (backgroundPluginUpdateDisabled(ctx, id, allowReplacementForWithdrawn)) {
          throw new PluginCatalogDisabledDuringUpdateError();
        }
        if (enabled && ctx.isPluginBusy?.(id)) {
          throw new PluginDeferredBusyError();
        }
        ctx.stateStore.upsertRecord({
          id: loaded.manifest.id,
          version: loaded.manifest.version,
          source: "catalog",
          bundled: existing.bundled,
          installPath: loaded.installPath,
          manifestPath: loaded.manifestPath,
          manifestVersion: loaded.manifest.manifestVersion,
          runtime: loaded.manifest.runtime,
          sdkVersion: "sdkVersion" in loaded.manifest ? loaded.manifest.sdkVersion : getSdkVersion(entry),
          enabled,
          approvedPermissions,
          approvedNetworkHosts,
          approvedAuthScopes,
          config: migration.config,
          catalogDeprecated: isEntryDeprecated(entry) || undefined,
          catalogStatusReason: getStatusReason(entry),
        });
        if (enabled) {
          await ctx.reloadPlugin(id);
          if (backgroundPluginUpdateDisabled(ctx, id, allowReplacementForWithdrawn)) {
            await ctx.suspendPlugin(id);
            throw new PluginCatalogDisabledDuringUpdateError();
          }
          if (!ctx.isPluginActive(id, loaded.manifest.version)) {
            throw new Error("Plugin activation failed.");
          }
        }
      },
    });
    if (migration.decision) {
      ctx.log("info", "Plugin config migrated.", { pluginId: id, decision: migration.decision });
    }
    ctx.log("info", "Background plugin auto-update succeeded.", {
      pluginId: id,
      fromVersion: existing.version,
      toVersion: loaded.manifest.version,
      bundled: existing.bundled === true,
    });
    return "updated";
  } catch (error) {
    if (error instanceof PluginCatalogDisabledDuringUpdateError) {
      return "skipped";
    }
    if (error instanceof PluginDeferredBusyError) {
      recordAvailableVersion(ctx, id, entry.version, checkedAt);
      ctx.log("info", "Deferred background plugin commit because plugin became busy before reload.", {
        pluginId: id,
        version: entry.version,
      });
      return "deferred";
    }
    await ctx.suspendPlugin(id);
    if (
      existing.enabled
      && !backgroundPluginUpdateDisabled(ctx, id)
      && ctx.stateStore.getRecord(id)?.version === existing.version
    ) {
      await ctx.reloadPlugin(id);
    }
    throw error;
  }
}

function recordPendingApproval(
  ctx: PluginCatalogUpdaterContext,
  id: string,
  version: string,
  addedPermissions: readonly PluginPermission[],
  addedNetworkHosts: readonly string[],
  addedAuthScopes: readonly string[],
  checkedAt: number,
): void {
  const existing = ctx.stateStore.getRecord(id);
  if (!existing) return;
  const iso = new Date(checkedAt).toISOString();
  ctx.stateStore.upsertRecord({
    ...existing,
    update: {
      ...existing.update,
      availableVersion: version,
      checkedAt: iso,
      pendingApproval: {
        version,
        addedPermissions,
        addedNetworkHosts,
        ...(addedAuthScopes.length > 0 ? { addedAuthScopes } : {}),
        detectedAt: iso,
      },
    },
  });
}

function recordAvailableVersion(ctx: PluginCatalogUpdaterContext, id: string, version: string, checkedAt: number): void {
  const existing = ctx.stateStore.getRecord(id);
  if (!existing) return;
  const iso = new Date(checkedAt).toISOString();
  ctx.stateStore.upsertRecord({
    ...existing,
    update: {
      availableVersion: version,
      checkedAt: iso,
      ...(existing.update?.catalogUrl ? { catalogUrl: existing.update.catalogUrl } : {}),
    },
  });
}

function clearStaleUpdateMetadata(ctx: PluginCatalogUpdaterContext, record: PluginStateRecord): void {
  if (!record.update?.pendingApproval && !record.update?.availableVersion) {
    return;
  }
  const existing = ctx.stateStore.getRecord(record.id);
  if (!existing) return;
  ctx.stateStore.upsertRecord({
    ...existing,
    update: existing.update?.checkedAt ? { checkedAt: existing.update.checkedAt } : undefined,
  });
}

export async function installOrUpdateCatalog(
  ctx: PluginCatalogUpdaterContext,
  id: string,
  update: boolean,
  options: { readonly autoApprove?: boolean } = {},
): Promise<PluginServiceResult> {
  const started = Date.now();
  ctx.log("info", update ? "Plugin catalog update requested." : "Plugin catalog install requested.", { pluginId: id });
  if (!ctx.userDataPath) return ctx.errorResult("Catalog plugin installation is unavailable.");
  if (ctx.disableCatalog) return ctx.errorResult("Plugin marketplace is disabled.");
  try {
    await ctx.settlePluginInstall(id);
  } catch (error) {
    return ctx.errorResult(safeError(error));
  }
  const existing = ctx.stateStore.getRecord(id);
  if (!update && existing?.bundled) return ctx.errorResult("Plugin is already installed as a bundled plugin.");
  if (!update && existing) return ctx.errorResult("Plugin is already installed.");
  if (update && (!existing || existing.source !== "catalog")) return ctx.errorResult("Catalog plugin is not installed.");
  if (existing?.source === "local") return ctx.errorResult("A local plugin with this id is already loaded.");
  try {
    const detail = await ctx.getMarketplacePlugin(id);
    const entry = [...detail.releases]
      .filter((release) => !pluginCompatibilityReason(release, ctx.currentAppVersion))
      .sort((a, b) => comparePluginVersions(b.version, a.version))[0];
    if (!entry) throw new Error("No compatible approved plugin release is available.");
    if (existing && comparePluginVersions(entry.version, existing.version) <= 0) throw new Error("Installed plugin is already up to date or newer.");
    ctx.log("debug", "Plugin catalog entry selected.", { pluginId: id, version: entry.version, runtime: entry.runtime, sdkVersion: getSdkVersion(entry), currentAppVersion: ctx.currentAppVersion });
    if (isEntryDisabled(entry)) throw new Error("Plugin is disabled in the catalog.");
    if (isEntryDeprecated(entry)) throw new Error("Plugin is deprecated in the catalog.");
    const zip = await downloadCatalogPluginZip(entry, ctx.fetchImpl ?? ctx.catalogOptions?.fetchImpl ?? fetch);
    ctx.log("debug", "Plugin catalog ZIP downloaded.", { pluginId: id, sizeBytes: zip.byteLength, downloadHost: safeUrlHost(entry.downloadUrl) });
    const preview = await readCatalogPluginManifestFromZip({ catalogEntry: entry, zip, maxManifestBytes: ctx.maxManifestBytes });
    if (preview.manifest.runtime !== entry.runtime || ("sdkVersion" in preview.manifest && preview.manifest.sdkVersion !== entry.sdkVersion)) throw new Error("Plugin manifest runtime or SDK version mismatch.");
    const incompatible = pluginCompatibilityReason(preview.manifest, ctx.currentAppVersion);
    if (incompatible) throw new Error(incompatible);
    ctx.log("debug", "Plugin catalog manifest previewed.", { pluginId: id, manifestVersion: preview.manifest.manifestVersion, runtime: preview.manifest.runtime, sdkVersion: "sdkVersion" in preview.manifest ? preview.manifest.sdkVersion : undefined });
    const networkHosts = "network" in preview.manifest ? preview.manifest.network?.hosts : undefined;
    const authScopes = effectivePluginAuthScopeEntries(preview.manifest);
    const approvalDiff = existing
      ? diffPluginApprovals({
          approvedPermissions: existing.approvedPermissions,
          approvedNetworkHosts: existing.approvedNetworkHosts,
          approvedAuthScopes: effectiveApprovedAuthScopeEntries(existing),
          candidatePermissions: preview.manifest.permissions,
          candidateNetworkHosts: networkHosts,
          candidateAuthScopes: authScopes,
        })
      : { expanded: true, addedPermissions: preview.manifest.permissions, addedNetworkHosts: networkHosts ?? [], addedAuthScopes: authScopes ?? [] };
    const approvalsChanged = approvalDiff.expanded;
    if (approvalsChanged && !options.autoApprove) {
      const confirm = ctx.confirmPermissions;
      if (!confirm) return ctx.errorResult("Plugin permission confirmation dialog is unavailable.");
      if (!(await confirm(resolvePermissionDialogManifest(preview.manifest, preview.declaredFiles, detail.name, detail.description)))) {
        return { ok: true, snapshot: await ctx.getSnapshot() };
      }
    }
    const approvedPermissions = [...preview.manifest.permissions];
    const approvedNetworkHosts = networkHosts && networkHosts.length > 0 ? [...networkHosts] : undefined;
    const approvedAuthScopes = authScopes && authScopes.length > 0 ? [...authScopes] : undefined;
    const loaded = await stageCatalogPluginPackage({
      userDataPath: ctx.userDataPath,
      catalogEntry: entry,
      zip,
      maxManifestBytes: ctx.maxManifestBytes,
    });
    const wasEnabled = existing?.enabled === true;
    const enabled = existing ? existing.enabled : true;
    const migration = migratePluginConfig(existing, loaded.manifest);
    try {
      await commitPluginInstall({
        userDataPath: ctx.userDataPath,
        id,
        stagePath: loaded.stagePath,
        previous: existing,
        store: ctx.stateStore,
        onCleanupWarning: (error) => {
          ctx.log("warn", "Committed plugin cleanup deferred.", { pluginId: id, reason: safeDetailedError(error) });
        },
        activate: async () => {
          ctx.stateStore.upsertRecord({
            id: loaded.manifest.id,
            version: loaded.manifest.version,
            source: "catalog",
            bundled: existing?.bundled,
            installPath: loaded.installPath,
            manifestPath: loaded.manifestPath,
            manifestVersion: loaded.manifest.manifestVersion,
            runtime: loaded.manifest.runtime,
            sdkVersion: "sdkVersion" in loaded.manifest ? loaded.manifest.sdkVersion : getSdkVersion(entry),
            enabled,
            approvedPermissions,
            approvedNetworkHosts,
            approvedAuthScopes,
            config: migration.config,
            catalogDeprecated: isEntryDeprecated(entry) || undefined,
            catalogStatusReason: getStatusReason(entry),
          });
          if (enabled || wasEnabled) {
            await ctx.reloadPlugin(id);
            if (enabled && !ctx.isPluginActive(id, loaded.manifest.version)) {
              throw new Error("Plugin activation failed.");
            }
          }
        },
      });
      if (migration.decision) ctx.log("info", "Plugin config migrated.", { pluginId: id, decision: migration.decision });
    } catch (error) {
      await ctx.suspendPlugin(id);
      if (existing?.enabled && ctx.stateStore.getRecord(id)?.version === existing.version) {
        await ctx.reloadPlugin(id);
      }
      throw error;
    }
    ctx.log("info", update ? "Plugin catalog update succeeded." : "Plugin catalog install succeeded.", { pluginId: id, version: loaded.manifest.version, durationMs: Date.now() - started });
    ctx.onCatalogStateChanged?.(id);
    return { ok: true, snapshot: await ctx.getSnapshot() };
  } catch (error) {
    ctx.log("warn", update ? "Plugin catalog update failed." : "Plugin catalog install failed.", { pluginId: id, reason: safeDetailedError(error), uiReason: safeError(error), durationMs: Date.now() - started });
    return ctx.errorResult(safeError(error));
  }
}
