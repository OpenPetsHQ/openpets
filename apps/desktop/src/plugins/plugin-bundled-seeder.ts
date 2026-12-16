import { existsSync, promises as fs } from "node:fs";
import { dirname, join } from "node:path";

import { bundledOfficialPluginIds } from "./bundled-plugins.js";
import { migratePluginConfig } from "./plugin-config-migration.js";
import { readLocalPluginSourceManifest } from "./plugin-local-loader.js";
import {
  comparePluginVersions,
  effectivePluginAuthScopeEntries,
  OPENPETS_PLUGIN_MANIFEST_FILENAME,
  pluginCompatibilityReason,
  type OpenPetsPluginManifest,
} from "./plugin-manifest.js";
import { readSafePluginManifest } from "./plugin-manifest-reader.js";
import {
  ensureRealDirectory,
  replaceInstallDirectory,
  safeError,
  type PluginLogFn,
} from "./plugin-service-helpers.js";
import type { PluginStateRecord, PluginStateStore } from "./plugin-state.js";
import { resolveBundledSeedAction } from "./plugin-update-policy.js";

const bundledEnabledByDefault = new Set<string>([
  "openpets.reminders",
  "openpets.simple-timer",
  "openpets.anxiety-aid-tools",
]);

export interface PluginBundledSeederContext {
  readonly userDataPath?: string;
  readonly currentAppVersion: string;
  readonly maxManifestBytes?: number;
  readonly applyFreshInstallDefaults: boolean;
  readonly bundledPluginSourceDirs: readonly string[];
  readonly stateStore: PluginStateStore;
  readonly isPluginActive: (id: string, version: string) => boolean;
  readonly reloadPlugin: (id: string) => Promise<void>;
  readonly readManifest: (record: PluginStateRecord) => Promise<OpenPetsPluginManifest>;
  readonly settlePluginInstall: (id: string) => Promise<void>;
  readonly log: PluginLogFn;
  readonly onOverlayReverted?: (pluginId: string, failedVersion: string, reason: string) => void;
}

export function findBundledSourceFolder(bundledPluginSourceDirs: readonly string[], id: string): string | null {
  for (const root of bundledPluginSourceDirs) {
    const candidate = join(root, id);
    if (existsSync(join(candidate, OPENPETS_PLUGIN_MANIFEST_FILENAME))) return candidate;
  }
  return null;
}

export async function seedBundledPlugins(ctx: PluginBundledSeederContext): Promise<void> {
  if (!ctx.userDataPath) return;
  const bundledIdSet = new Set<string>(bundledOfficialPluginIds);
  for (const record of ctx.stateStore.listRecords()) {
    if (record.source === "catalog" && record.bundled === true && !bundledIdSet.has(record.id)) {
      const { bundled: _removed, ...rest } = record;
      ctx.stateStore.upsertRecord(rest);
    }
  }
  const initialSeeding = ctx.applyFreshInstallDefaults && !ctx.stateStore.snapshot().initialStarterSeedingComplete;
  let startersComplete = true;
  for (const id of bundledOfficialPluginIds) {
    const sourceFolder = findBundledSourceFolder(ctx.bundledPluginSourceDirs, id);
    if (!sourceFolder) {
      if (initialSeeding && bundledEnabledByDefault.has(id)) {
        startersComplete = false;
        ctx.log("warn", "Bundled starter source missing.", { pluginId: id });
      }
      continue;
    }
    try {
      await seedBundledPluginFromSource(ctx, sourceFolder, id, initialSeeding);
    } catch (error) {
      if (bundledEnabledByDefault.has(id)) startersComplete = false;
      ctx.log("warn", "Bundled plugin seed failed.", { pluginId: id, reason: safeError(error) });
    }
  }
  if (initialSeeding && startersComplete) {
    try {
      ctx.stateStore.markInitialStarterSeedingComplete();
    } catch (error) {
      ctx.log("warn", "Bundled starter completion could not be saved.", { reason: safeError(error) });
    }
  }
}

export async function seedBundledPluginFromSource(
  ctx: PluginBundledSeederContext,
  sourceFolder: string,
  expectedId: string,
  initialSeeding: boolean,
  forceRestoreBundled = false,
): Promise<void> {
  if (!ctx.userDataPath) return;
  const source = await readLocalPluginSourceManifest({ sourceFolder, maxManifestBytes: ctx.maxManifestBytes });
  if (source.manifest.id !== expectedId) throw new Error("Bundled plugin id mismatch.");
  const incompatible = pluginCompatibilityReason(source.manifest, ctx.currentAppVersion);
  if (incompatible) throw new Error(incompatible);

  const existingBeforeSeed = ctx.stateStore.getRecord(source.manifest.id);
  let overlayValidOnDisk = false;
  let existingValidOnDisk = false;
  if (
    !forceRestoreBundled
    && existingBeforeSeed?.source === "catalog"
    && !existingBeforeSeed.brokenReason
  ) {
    const versionDelta = comparePluginVersions(existingBeforeSeed.version, source.manifest.version);
    if (versionDelta > 0) {
      try {
        await ctx.readManifest(existingBeforeSeed);
        const overlayPackage = await readLocalPluginSourceManifest({
          sourceFolder: existingBeforeSeed.installPath,
          maxManifestBytes: ctx.maxManifestBytes,
        });
        if (
          overlayPackage.manifest.id !== expectedId
          || overlayPackage.manifest.version !== existingBeforeSeed.version
          || pluginCompatibilityReason(overlayPackage.manifest, ctx.currentAppVersion)
        ) {
          throw new Error("Overlay package metadata mismatch or incompatible.");
        }
        overlayValidOnDisk = true;
      } catch (error) {
        ctx.log("warn", "Bundled plugin overlay failed validation; restoring immutable bundled copy.", {
          pluginId: source.manifest.id,
          overlayVersion: existingBeforeSeed.version,
          bundledVersion: source.manifest.version,
          reason: safeError(error),
        });
      }
    } else if (versionDelta === 0 && existingBeforeSeed.bundled === true) {
      try {
        const existingManifest = await ctx.readManifest(existingBeforeSeed);
        if (!pluginCompatibilityReason(existingManifest, ctx.currentAppVersion)) {
          const installedManifestBytes = await fs.readFile(existingBeforeSeed.manifestPath);
          let filesMatch = installedManifestBytes.equals(Buffer.from(source.manifestText, "utf8"));
          if (filesMatch && (source.manifest.manifestVersion === 2 || source.manifest.manifestVersion === 3)) {
            if (source.entryText === undefined) {
              filesMatch = false;
            } else {
              const installedEntryBytes = await fs.readFile(join(existingBeforeSeed.installPath, source.manifest.entry));
              filesMatch = installedEntryBytes.equals(Buffer.from(source.entryText, "utf8"));
            }
            if (filesMatch) {
              for (const [relPath, expectedBytes] of source.declaredFiles ?? new Map<string, Buffer>()) {
                const installedBytes = await fs.readFile(join(existingBeforeSeed.installPath, relPath));
                if (!installedBytes.equals(expectedBytes)) {
                  filesMatch = false;
                  break;
                }
              }
            }
          }
          existingValidOnDisk = filesMatch;
        }
      } catch {
        existingValidOnDisk = false;
      }
    }
  }

  const seedAction = resolveBundledSeedAction({
    bundledVersion: source.manifest.version,
    existingVersion: existingBeforeSeed?.version,
    existingIsBundled: existingBeforeSeed?.bundled,
    existingSource: existingBeforeSeed?.source,
    overlayValidOnDisk,
    existingValidOnDisk,
  });
  if (seedAction === "keep-overlay") {
    if (existingBeforeSeed && existingBeforeSeed.bundled !== true) {
      ctx.stateStore.upsertRecord({ ...existingBeforeSeed, bundled: true });
    }
    ctx.log("info", "Keeping newer marketplace overlay for bundled official plugin.", {
      pluginId: source.manifest.id,
      overlayVersion: existingBeforeSeed?.version,
      bundledVersion: source.manifest.version,
    });
    return;
  }
  if (seedAction === "keep-bundled") {
    return;
  }
  if (seedAction === "skip-local" || seedAction === "skip-team") {
    ctx.log("debug", "Skipping bundled seed because another lane owns this plugin.", {
      pluginId: source.manifest.id,
      source: existingBeforeSeed?.source,
    });
    return;
  }

  await ctx.settlePluginInstall(expectedId);
  const root = join(ctx.userDataPath, "plugins");
  await ensureRealDirectory(root);
  const installPath = join(root, source.manifest.id);
  const manifestPath = join(installPath, OPENPETS_PLUGIN_MANIFEST_FILENAME);
  const tempPath = join(root, `.tmp-bundled-${source.manifest.id}-${process.pid}-${Date.now()}`);
  await fs.rm(tempPath, { recursive: true, force: true });
  await fs.mkdir(tempPath, { recursive: true });
  try {
    await fs.writeFile(join(tempPath, OPENPETS_PLUGIN_MANIFEST_FILENAME), source.manifestText, { mode: 0o600 });
    if (source.manifest.manifestVersion === 2 || source.manifest.manifestVersion === 3) {
      if (source.entryText === undefined) throw new Error("Bundled plugin entry is missing.");
      const entryPath = join(tempPath, source.manifest.entry);
      await fs.mkdir(dirname(entryPath), { recursive: true });
      await fs.writeFile(entryPath, source.entryText, { mode: 0o600 });
      for (const [relPath, bytes] of source.declaredFiles ?? new Map<string, Buffer>()) {
        const filePath = join(tempPath, relPath);
        await fs.mkdir(dirname(filePath), { recursive: true });
        await fs.writeFile(filePath, bytes, { mode: 0o600 });
      }
    }
    await readSafePluginManifest({
      installPath: tempPath,
      manifestPath: join(tempPath, OPENPETS_PLUGIN_MANIFEST_FILENAME),
      allowedPluginRoots: [root],
      maxManifestBytes: ctx.maxManifestBytes,
      expectedId: source.manifest.id,
      expectedVersion: source.manifest.version,
    });
    await replaceInstallDirectory(root, installPath, tempPath);
  } finally {
    await fs.rm(tempPath, { recursive: true, force: true }).catch(() => undefined);
  }
  await readSafePluginManifest({
    installPath,
    manifestPath,
    allowedPluginRoots: [root],
    maxManifestBytes: ctx.maxManifestBytes,
    expectedId: source.manifest.id,
    expectedVersion: source.manifest.version,
  });
  const networkHosts = "network" in source.manifest ? source.manifest.network?.hosts : undefined;
  const authScopes = effectivePluginAuthScopeEntries(source.manifest);
  const existing = ctx.stateStore.getRecord(source.manifest.id);
  const migration = migratePluginConfig(existing, source.manifest);
  ctx.stateStore.upsertRecord({
    id: source.manifest.id,
    version: source.manifest.version,
    source: "catalog",
    bundled: true,
    installPath,
    manifestPath,
    manifestVersion: source.manifest.manifestVersion,
    runtime: source.manifest.runtime,
    sdkVersion: "sdkVersion" in source.manifest ? source.manifest.sdkVersion : undefined,
    enabled: existing?.enabled ?? (initialSeeding && bundledEnabledByDefault.has(source.manifest.id)),
    approvedPermissions: source.manifest.permissions,
    approvedNetworkHosts: networkHosts,
    approvedAuthScopes: authScopes,
    config: migration.config,
    update: forceRestoreBundled ? undefined : existing?.update,
  });
  if (migration.decision) {
    ctx.log("info", "Plugin config migrated.", { pluginId: source.manifest.id, decision: migration.decision });
  }
}

export async function recoverFailedBundledOverlaysAfterStart(ctx: PluginBundledSeederContext): Promise<void> {
  if (!ctx.userDataPath) return;
  for (const id of bundledOfficialPluginIds) {
    const record = ctx.stateStore.getRecord(id);
    if (!record || record.source !== "catalog" || !record.bundled || !record.enabled) {
      continue;
    }
    if (ctx.isPluginActive(id, record.version) && !record.brokenReason) {
      continue;
    }
    const sourceFolder = findBundledSourceFolder(ctx.bundledPluginSourceDirs, id);
    if (!sourceFolder) {
      continue;
    }
    try {
      const bundledSource = await readLocalPluginSourceManifest({
        sourceFolder,
        maxManifestBytes: ctx.maxManifestBytes,
      });
      const isOverlay = comparePluginVersions(record.version, bundledSource.manifest.version) > 0;
      if (!isOverlay && comparePluginVersions(record.version, bundledSource.manifest.version) !== 0) {
        continue;
      }
      ctx.log("warn", "Bundled plugin failed to start; restoring and starting immutable bundled copy.", {
        pluginId: id,
        installedVersion: record.version,
        bundledVersion: bundledSource.manifest.version,
        brokenReason: record.brokenReason,
      });
      await seedBundledPluginFromSource(ctx, sourceFolder, id, false, true);
      await ctx.reloadPlugin(id);
      if (isOverlay) {
        ctx.onOverlayReverted?.(id, record.version, record.brokenReason ?? "Bundled plugin overlay failed to start.");
      }
    } catch (error) {
      ctx.log("warn", "Failed to recover broken bundled plugin overlay after startup.", {
        pluginId: id,
        reason: safeError(error),
      });
    }
  }
}

export async function revertDisabledBundledOverlay(ctx: PluginBundledSeederContext, existing: PluginStateRecord): Promise<void> {
  const sourceFolder = findBundledSourceFolder(ctx.bundledPluginSourceDirs, existing.id);
  if (!sourceFolder) {
    return;
  }
  try {
    const bundledSource = await readLocalPluginSourceManifest({
      sourceFolder,
      maxManifestBytes: ctx.maxManifestBytes,
    });
    if (comparePluginVersions(existing.version, bundledSource.manifest.version) <= 0) {
      return;
    }
    ctx.log("warn", "Marketplace disabled bundled plugin overlay; restoring immutable bundled copy.", {
      pluginId: existing.id,
      overlayVersion: existing.version,
      bundledVersion: bundledSource.manifest.version,
    });
    await seedBundledPluginFromSource(ctx, sourceFolder, existing.id, false, true);
    if (existing.enabled) {
      await ctx.reloadPlugin(existing.id);
    }
  } catch (error) {
    ctx.log("warn", "Failed to restore bundled copy after marketplace disable; disabling overlay.", {
      pluginId: existing.id,
      reason: safeError(error),
    });
    ctx.stateStore.upsertRecord({ ...existing, enabled: false, catalogDisabled: true });
    if (existing.enabled) {
      await ctx.reloadPlugin(existing.id);
    }
  }
}
