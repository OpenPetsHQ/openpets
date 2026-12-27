import { promises as fs } from "node:fs";
import { join, resolve } from "node:path";

import { migratePluginConfig } from "./plugin-config-migration.js";
import { loadPluginLocales, registerPluginLocales, unregisterPluginLocales } from "./plugin-i18n.js";
import { publishLocalPluginSnapshot, readLocalPluginSourceManifest } from "./plugin-local-loader.js";
import {
  effectiveApprovedAuthScopeEntries,
  effectivePluginAuthScopeEntries,
  OPENPETS_PLUGIN_MANIFEST_FILENAME,
  pluginCompatibilityReason,
} from "./plugin-manifest.js";
import { resolveSafePluginInstallDir } from "./plugin-package.js";
import {
  isPermissionSubset,
  isStringSubset,
  isUnderPath,
  safeError,
  type DevPluginLoadResult,
  type PluginLogFn,
  type PluginPermissionDialog,
  type PluginServiceResult,
  type PluginServiceSnapshot,
} from "./plugin-service-helpers.js";
import type { PluginStateRecord, PluginStateStore } from "./plugin-state.js";

export interface PluginLocalInstallerContext {
  readonly userDataPath?: string;
  readonly currentAppVersion: string;
  readonly maxManifestBytes?: number;
  readonly stateStore: PluginStateStore;
  readonly confirmPermissions?: PluginPermissionDialog;
  readonly settlePluginInstall: (id: string) => Promise<void>;
  readonly reloadPlugin: (id: string) => Promise<void>;
  readonly clearPluginLogs?: (id: string) => void;
  readonly clearPluginCapabilities?: (id: string) => void | Promise<void>;
  readonly recordPluginLog?: (id: string, level: "debug" | "info" | "warn" | "error", source: "console" | "runtime", message: string, isLocal?: boolean) => void;
  readonly onLocalPluginSourceLoaded?: (sourcePath: string) => void;
  readonly onLocalPluginSourceRemoved?: (sourcePath: string) => void;
  readonly onCatalogStateChanged?: (pluginId: string) => void;
  readonly queueCatalogMutation: <T>(id: string, action: () => Promise<T>) => Promise<T>;
  readonly getSnapshot: () => Promise<PluginServiceSnapshot>;
  readonly errorResult: (message: string) => Promise<PluginServiceResult>;
  readonly log: PluginLogFn;
}

export async function loadLocalPath(
  ctx: PluginLocalInstallerContext,
  sourceFolder: string,
  options: { readonly autoApprove?: boolean; readonly fromDevRoot?: boolean } = {},
): Promise<PluginServiceResult> {
  if (!ctx.userDataPath) return ctx.errorResult("Local plugin loading is unavailable.");
  let source: Awaited<ReturnType<typeof readLocalPluginSourceManifest>>;
  let realSourceFolder = sourceFolder;
  try {
    realSourceFolder = await fs.realpath(sourceFolder);
  } catch {
    realSourceFolder = resolve(sourceFolder);
  }
  try {
    source = await readLocalPluginSourceManifest({ sourceFolder: realSourceFolder, maxManifestBytes: ctx.maxManifestBytes });
  } catch (error) {
    const message = safeError(error);
    recordLocalReloadError(ctx, realSourceFolder, message);
    return ctx.errorResult(message);
  }
  return ctx.queueCatalogMutation(source.manifest.id, () => loadLocalSource(ctx, source, realSourceFolder, options));
}

function recordLocalReloadError(ctx: PluginLocalInstallerContext, sourceFolder: string, reason: string): void {
  const matching = ctx.stateStore.listRecords().find((record) => {
    if (record.source !== "local" || !record.sourcePath) return false;
    return resolve(record.sourcePath) === resolve(sourceFolder);
  });
  if (!matching) return;
  ctx.stateStore.upsertRecord({
    ...matching,
    lastReloadError: reason,
  });
  ctx.recordPluginLog?.(matching.id, "error", "runtime", `Reload failed: ${reason}`, true);
}

async function loadLocalSource(
  ctx: PluginLocalInstallerContext,
  source: Awaited<ReturnType<typeof readLocalPluginSourceManifest>>,
  realSourceFolder: string,
  options: { readonly autoApprove?: boolean; readonly fromDevRoot?: boolean },
): Promise<PluginServiceResult> {
  if (!ctx.userDataPath) return ctx.errorResult("Local plugin loading is unavailable.");
  const incompatible = pluginCompatibilityReason(source.manifest, ctx.currentAppVersion);
  if (incompatible) {
    recordLocalReloadError(ctx, realSourceFolder, incompatible);
    return ctx.errorResult(incompatible);
  }
  try {
    await ctx.settlePluginInstall(source.manifest.id);
  } catch (error) {
    const message = safeError(error);
    recordLocalReloadError(ctx, realSourceFolder, message);
    return ctx.errorResult(message);
  }
  const existing = ctx.stateStore.getRecord(source.manifest.id);
  if (existing?.source === "team") {
    return ctx.errorResult("A Team plugin with this id is managed by your organization.");
  }
  const localOverrideOf = existing?.source === "catalog"
    ? {
        source: "catalog" as const,
        version: existing.version,
        installPath: existing.installPath,
        manifestPath: existing.manifestPath,
        bundled: existing.bundled,
        manifestVersion: existing.manifestVersion,
        runtime: existing.runtime,
        sdkVersion: existing.sdkVersion,
        approvedPermissions: existing.approvedPermissions,
        approvedNetworkHosts: existing.approvedNetworkHosts,
        approvedAuthScopes: existing.approvedAuthScopes,
        catalogDisabled: existing.catalogDisabled,
        catalogDeprecated: existing.catalogDeprecated,
        catalogStatusReason: existing.catalogStatusReason,
      }
    : existing?.localOverrideOf;
  const networkHosts = "network" in source.manifest ? source.manifest.network?.hosts : undefined;
  const authScopes = effectivePluginAuthScopeEntries(source.manifest);
  const approvalsChanged = existing
    ? existing.source !== "local"
      || !isPermissionSubset(source.manifest.permissions, existing.approvedPermissions)
      || !isStringSubset(networkHosts ?? [], existing.approvedNetworkHosts ?? [])
      || !isStringSubset(authScopes ?? [], effectiveApprovedAuthScopeEntries(existing))
    : true;
  if (approvalsChanged && options.autoApprove !== true) {
    const confirm = ctx.confirmPermissions;
    if (!confirm) {
      return ctx.errorResult("Plugin permission confirmation dialog is unavailable.");
    }
    const previewLocales = await loadPluginLocales(realSourceFolder).catch(() => ({}));
    if (Object.keys(previewLocales).length > 0) {
      registerPluginLocales(source.manifest.id, previewLocales);
    }
    let approved = false;
    try {
      approved = await confirm(source.manifest);
    } finally {
      unregisterPluginLocales(source.manifest.id);
    }
    if (!approved) return { ok: true, cancelled: true, snapshot: await ctx.getSnapshot() };
  }
  let loaded: Awaited<ReturnType<typeof publishLocalPluginSnapshot>>;
  try {
    loaded = await publishLocalPluginSnapshot({
      manifest: source.manifest,
      manifestText: source.manifestText,
      entryText: source.entryText,
      declaredFiles: source.declaredFiles,
      userDataPath: ctx.userDataPath,
      maxManifestBytes: ctx.maxManifestBytes,
    });
  } catch (error) {
    const message = safeError(error);
    recordLocalReloadError(ctx, realSourceFolder, message);
    return ctx.errorResult(message);
  }
  const wasEnabled = existing?.enabled === true;
  const enabled = existing ? existing.enabled : true;
  const migration = migratePluginConfig(existing, loaded.manifest);
  if (migration.decision) ctx.log("info", "Plugin config migrated.", { pluginId: loaded.manifest.id, decision: migration.decision });
  ctx.stateStore.upsertRecord({
    id: loaded.manifest.id,
    version: loaded.manifest.version,
    source: "local",
    sourcePath: realSourceFolder,
    loadedFromDevRoot: options.fromDevRoot === true ? true : (existing?.source === "local" ? existing.loadedFromDevRoot : undefined),
    localOverrideOf,
    installPath: loaded.installPath,
    manifestPath: loaded.manifestPath,
    manifestVersion: loaded.manifest.manifestVersion,
    runtime: loaded.manifest.runtime,
    sdkVersion: "sdkVersion" in loaded.manifest ? loaded.manifest.sdkVersion : undefined,
    enabled,
    approvedPermissions: loaded.manifest.permissions,
    approvedNetworkHosts: networkHosts,
    approvedAuthScopes: authScopes,
    config: migration.config,
  });
  unregisterPluginLocales(loaded.manifest.id);
  ctx.onLocalPluginSourceLoaded?.(realSourceFolder);
  if (enabled || wasEnabled) await ctx.reloadPlugin(loaded.manifest.id);
  return { ok: true, pluginId: loaded.manifest.id, snapshot: await ctx.getSnapshot() };
}

export async function loadLocalRoots(
  ctx: PluginLocalInstallerContext,
  rootPaths: readonly string[],
  options: { readonly autoApprove?: boolean; readonly pruneStale?: boolean } = {},
): Promise<readonly DevPluginLoadResult[]> {
  const results: DevPluginLoadResult[] = [];
  const activeIds = new Set<string>();
  const realRoots: string[] = [];
  let scannedRoot = false;
  for (const rootPath of rootPaths) {
    let entries: string[] = [];
    try {
      const root = await fs.realpath(rootPath);
      const dirents = await fs.readdir(root, { withFileTypes: true });
      scannedRoot = true;
      const candidateEntries: string[] = [];
      for (const entry of dirents) {
        if (entry.name.startsWith(".")) continue;
        const fullPath = join(root, entry.name);
        if (entry.isDirectory()) {
          candidateEntries.push(fullPath);
        } else if (entry.isSymbolicLink()) {
          try {
            const targetStat = await fs.stat(fullPath);
            if (targetStat.isDirectory()) {
              candidateEntries.push(fullPath);
            }
          } catch {
            continue;
          }
        }
      }
      entries = candidateEntries.sort((a, b) => a.localeCompare(b));
    } catch (error) {
      results.push({ path: rootPath, ok: false, error: safeError(error) });
      continue;
    }
    for (const path of entries) {
      try { await fs.access(join(path, OPENPETS_PLUGIN_MANIFEST_FILENAME)); }
      catch { continue; }
      let id: string | undefined;
      try { id = (await readLocalPluginSourceManifest({ sourceFolder: path, maxManifestBytes: ctx.maxManifestBytes })).manifest.id; }
      catch { id = undefined; }
      const result = await loadLocalPath(ctx, path, { ...options, fromDevRoot: true });
      if (id) activeIds.add(id);
      if (result.ok) { results.push({ path, id, ok: true }); }
      else results.push({ path, ok: false, error: result.error });
    }
  }
  if (options.pruneStale === true && scannedRoot) await pruneStaleDevLocalPlugins(ctx, activeIds, realRoots);
  return results;
}

async function pruneStaleDevLocalPlugins(
  ctx: PluginLocalInstallerContext,
  activeIds: ReadonlySet<string>,
  watchedRoots: readonly string[],
): Promise<void> {
  if (!ctx.userDataPath) return;
  const devRoot = join(ctx.userDataPath, "plugins-dev");
  let realDevRoot: string;
  try { realDevRoot = await fs.realpath(devRoot); }
  catch { return; }
  for (const record of ctx.stateStore.listRecords()) {
    if (record.source !== "local" || activeIds.has(record.id)) continue;
    const fromRoot = record.loadedFromDevRoot === true
      || record.sourcePath === undefined
      || watchedRoots.some((root) => isUnderPath(resolve(record.sourcePath!), root));
    if (!fromRoot) continue;
    let isDevRecord = false;
    try { isDevRecord = isUnderPath(await fs.realpath(record.installPath), realDevRoot); }
    catch { isDevRecord = isUnderPath(resolve(record.installPath), resolve(devRoot)); }
    if (!isDevRecord) continue;
    if (record.localOverrideOf) {
      await stopLocalOverrideRecord(ctx, record);
      continue;
    }
    ctx.stateStore.removeRecord(record.id);
    ctx.clearPluginLogs?.(record.id);
    if (record.sourcePath) ctx.onLocalPluginSourceRemoved?.(record.sourcePath);
    await ctx.reloadPlugin(record.id);
    await ctx.clearPluginCapabilities?.(record.id);
    await fs.rm(join(ctx.userDataPath, "plugin-user-sounds", record.id), { recursive: true, force: true }).catch(() => undefined);
    await fs.rm(record.installPath, { recursive: true, force: true }).catch(() => undefined);
    await fs.rm(join(ctx.userDataPath, "plugin-storage", `${record.id}.json`), { force: true }).catch(() => undefined);
  }
}

export async function stopLocalOverrideRecord(ctx: PluginLocalInstallerContext, record: PluginStateRecord): Promise<PluginServiceResult> {
  if (!ctx.userDataPath || !record.localOverrideOf) {
    return ctx.errorResult("Plugin does not have an active local override.");
  }
  const target = record.localOverrideOf;
  let realLocalInstall: string | undefined;
  try {
    realLocalInstall = await resolveSafePluginInstallDir(ctx.userDataPath, record.id, record.installPath, "local");
  } catch {
    realLocalInstall = undefined;
  }
  if (record.sourcePath) ctx.onLocalPluginSourceRemoved?.(record.sourcePath);
  ctx.stateStore.upsertRecord({
    id: record.id,
    version: target.version,
    source: "catalog",
    installPath: target.installPath,
    manifestPath: target.manifestPath,
    bundled: target.bundled,
    manifestVersion: target.manifestVersion,
    runtime: target.runtime,
    sdkVersion: target.sdkVersion,
    enabled: target.catalogDisabled ? false : record.enabled,
    approvedPermissions: target.approvedPermissions,
    approvedNetworkHosts: target.approvedNetworkHosts,
    approvedAuthScopes: target.approvedAuthScopes,
    config: record.config,
    catalogDisabled: target.catalogDisabled,
    catalogDeprecated: target.catalogDeprecated,
    catalogStatusReason: target.catalogStatusReason,
  });
  unregisterPluginLocales(record.id);
  await ctx.reloadPlugin(record.id);
  if (realLocalInstall) {
    await fs.rm(realLocalInstall, { recursive: true, force: true }).catch(() => undefined);
  }
  ctx.onCatalogStateChanged?.(record.id);
  return { ok: true, pluginId: record.id, snapshot: await ctx.getSnapshot() };
}
