import { existsSync, mkdirSync, promises as fs } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";

import { getPluginCatalog, type PluginCatalogOptions } from "./plugin-catalog.js";
import { getMarketplacePlugin, getMarketplacePlugins, type MarketplaceQuery } from "./plugin-marketplace.js";
import type { PluginCatalogEntryV2 } from "./plugin-catalog-validation.js";
import { getEffectivePluginConfig, validatePluginConfigReplacement, type PluginConfigValidationError, type PluginConfig } from "./plugin-config.js";
import { migratePluginConfig } from "./plugin-config-migration.js";
import { publishLocalPluginSnapshot, readLocalPluginSourceManifest } from "./plugin-local-loader.js";
import { readSafePluginManifest } from "./plugin-manifest-reader.js";
import type { OpenDialogOptions } from "electron";
import type { PluginJsHost } from "./plugin-js-host.js";
import { resolveDeclaredAssetPath } from "./plugin-assets.js";
import {
  comparePluginVersions,
  effectiveApprovedAuthScopeEntries,
  effectiveCatalogAuthScopeEntries,
  effectivePluginAuthScopeEntries,
  OPENPETS_PLUGIN_MANIFEST_FILENAME,
  pluginCompatibilityReason,
  type OpenPetsPluginManifest,
  type PluginConfigField,
  type PluginIcon,
  type PluginPermission,
} from "./plugin-manifest.js";
import { ensureLoaded as ensurePluginLocales, loadPluginLocales, registerPluginLocales, resolvePluginText, unregisterPluginLocales } from "./plugin-i18n.js";
import { downloadCatalogPluginZip, stageCatalogPluginPackage, readCatalogPluginManifestFromZip, resolveSafePluginInstallDir } from "./plugin-package.js";
import { commitPluginInstall, recoverPluginInstallTransactions, settlePluginInstallTransactionsForId } from "./plugin-install-transaction.js";
import type { PluginPetApi } from "./plugin-pet-api.js";
import { throttleRepeatedPluginFailures } from "./plugin-failure-throttle-core.js";
import { JsonPluginStorageStore, type PluginCommand, type PluginHostCapabilities, type PluginLogLevel, type PluginStatus } from "./plugin-sdk-bridge.js";
import type { PluginOverview } from "./plugin-sdk-overview.js";
import type { PluginAssistantCapability, PluginAssistantCapabilityExecutionOutcome, PluginAssistantCapabilityHandle } from "./plugin-sdk-assistant.js";
import { PluginRuntime, type PluginRuntimeOptions, type PluginRuntimeScheduler } from "./plugin-runtime.js";
import { PluginStateStore, type PluginSource, type PluginStateRecord, type PluginUpdateMetadata } from "./plugin-state.js";
import { diffPluginApprovals, resolveBundledSeedAction } from "./plugin-update-policy.js";
import type { PluginUpdateLaneSnapshot } from "./update-coordinator-core.js";
import { bundledOfficialPluginIds } from "./bundled-plugins.js";

export { bundledOfficialPluginIds } from "./bundled-plugins.js";

export type SafePluginRecord = {
  readonly id: string;
  readonly name?: string;
  readonly description?: string;
  readonly version: string;
  readonly icon?: PluginIcon;
  readonly iconDataUrl?: string;
  readonly source: PluginSource;
  readonly teamOwnership?: import("./plugin-state.js").TeamPluginOwnership;
  readonly teamPolicy?: "required" | "optional";
  readonly sourcePath?: string;
  readonly localOverride?: true;
  readonly lastReloadError?: string;
  readonly bundled?: boolean;
  readonly enabled: boolean;
  readonly brokenReason?: string;
  readonly approvedPermissions: readonly PluginPermission[];
  readonly approvedAuthScopes?: readonly string[];
  readonly runtime?: "declarative" | "javascript";
  readonly sdkVersion?: string;
  readonly catalogDisabled?: boolean;
  readonly catalogDeprecated?: boolean;
  readonly catalogStatusReason?: string;
  readonly update?: PluginUpdateMetadata;
  readonly configSchema?: OpenPetsPluginManifest["configSchema"];
  readonly effectiveConfig?: PluginConfig;
  readonly configErrors?: readonly PluginConfigValidationError[];
  /** Host-resolved plugin sprite URLs and animation metadata; never filesystem paths. */
  readonly spritePreviews?: Readonly<Record<string, { readonly url: string; readonly frameWidth: number; readonly frameHeight: number; readonly frames: number; readonly durationMs: number }>>;
  readonly commands?: readonly PluginCommand[];
  readonly status?: PluginStatus;
  readonly readme?: string;
};

export type PluginServiceSnapshot = { readonly plugins: readonly SafePluginRecord[] };
export type SafeCatalogPluginRecord = { readonly id: string; readonly name: string; readonly version: string; readonly description: string; readonly runtime: "declarative" | "javascript"; readonly icon?: PluginIcon; readonly iconDataUrl?: string; readonly sdkVersion?: string; readonly permissions: readonly PluginPermission[]; readonly installed: boolean; readonly bundled?: boolean; readonly deprecated?: boolean; readonly statusReason?: string; readonly publisherType?: "official" | "community" };
export type PluginCatalogSnapshot = { readonly plugins: readonly SafeCatalogPluginRecord[]; readonly error?: string };
export type PluginServiceResult =
  | { readonly ok: true; readonly cancelled?: true; readonly pluginId?: string; readonly snapshot: PluginServiceSnapshot }
  | { readonly ok: false; readonly error: string; readonly snapshot: PluginServiceSnapshot };
export type PluginOverviewActionResult =
  | { readonly ok: true; readonly overview: PluginOverview | null; readonly snapshot: PluginServiceSnapshot }
  | { readonly ok: false; readonly error: string; readonly overview: PluginOverview | null; readonly snapshot: PluginServiceSnapshot };
export type PluginConfigSoundPickResult = { readonly ok: true; readonly sound: { readonly kind: "user-sound"; readonly id: string; readonly name?: string }; readonly snapshot: PluginServiceSnapshot } | { readonly ok: true; readonly canceled: true; readonly snapshot: PluginServiceSnapshot } | { readonly ok: false; readonly error: string; readonly snapshot: PluginServiceSnapshot };
export type DevPluginLoadResult = { readonly path: string; readonly id?: string; readonly ok: true } | { readonly path: string; readonly ok: false; readonly error: string };
export type PluginFolderDialog = (options?: unknown) => Promise<{ readonly canceled: boolean; readonly filePaths: readonly string[] }>;
export type PluginPermissionDialog = (manifest: OpenPetsPluginManifest) => Promise<boolean>;

export type PluginServiceOptions = {
  readonly userDataPath?: string;
  readonly stateStore?: PluginStateStore;
  readonly runtime?: PluginRuntime;
  readonly petApi?: PluginPetApi;
  readonly scheduler?: PluginRuntimeScheduler;
  readonly jsHost?: PluginJsHost;
  readonly allowedPluginRoots?: readonly string[];
  readonly maxManifestBytes?: number;
  readonly showOpenDialog?: PluginFolderDialog;
  readonly showSoundOpenDialog?: PluginFolderDialog;
  readonly confirmPermissions?: PluginPermissionDialog;
  readonly catalogOptions?: PluginCatalogOptions;
  readonly fetchImpl?: typeof fetch;
  readonly currentAppVersion?: string;
  readonly runtimeLogger?: (level: PluginLogLevel, message: string, fields?: Record<string, unknown>) => void;
  readonly onPluginRuntimeError?: PluginRuntimeOptions["onPluginRuntimeError"];
  readonly onPluginStateChanged?: (pluginId: string) => void;
  readonly onPluginOverviewChanged?: (pluginId: string) => void;
  readonly disableCatalog?: boolean;
  readonly seedBundledPlugins?: boolean;
  /** Fresh-origin profiles receive starter defaults until initial seeding completes. */
  readonly applyFreshInstallDefaults?: boolean;
  readonly bundledPluginSourceDirs?: readonly string[];
  readonly capabilities?: PluginHostCapabilities;
  readonly onLocalPluginSourceLoaded?: (sourcePath: string) => void;
  readonly onLocalPluginSourceRemoved?: (sourcePath: string) => void;
  /** Test seam for persistent recovery cleanup failures. */
  readonly pluginInstallRecoveryCleanup?: () => Promise<void>;
  /** Returns true when a plugin owns an active user session and must not be swapped in the background. */
  readonly isPluginBusy?: (pluginId: string) => boolean;
};

export interface PluginBackgroundUpdateOptions {
  readonly manual: boolean;
  readonly autoUpdatePlugins: boolean;
  readonly shouldSkipBackoff: (pluginId: string, version: string) => boolean;
  readonly recordFailure: (pluginId: string, version: string, error: string) => void;
  readonly clearFailure: (pluginId: string) => void;
  readonly now: () => number;
}

const bundledEnabledByDefault = new Set<string>([
  "openpets.reminders",
  "openpets.simple-timer",
  "openpets.anxiety-aid-tools",
]);

class PluginCatalogDisabledDuringUpdateError extends Error {}

class PluginDeferredBusyError extends Error {
  constructor() {
    super("Plugin became busy before activation.");
  }
}

export class PluginService {
  readonly stateStore: PluginStateStore;
  readonly runtime: PluginRuntime;
  readonly allowedPluginRoots: readonly string[];
  readonly currentAppVersion: string;
  readonly #maxManifestBytes?: number;
  readonly #userDataPath?: string;
  readonly #applyFreshInstallDefaults: boolean;
  readonly #showOpenDialog?: PluginFolderDialog;
  readonly #showSoundOpenDialog?: PluginFolderDialog;
  readonly #confirmPermissions?: PluginPermissionDialog;
  readonly #catalogOptions?: PluginCatalogOptions;
  readonly #fetchImpl?: typeof fetch;
  readonly #disableCatalog: boolean;
  readonly #seedBundledPlugins: boolean;
  readonly #bundledPluginSourceDirs: readonly string[];
  readonly #capabilities?: PluginHostCapabilities;
  readonly #onLocalPluginSourceLoaded?: (sourcePath: string) => void;
  readonly #onLocalPluginSourceRemoved?: (sourcePath: string) => void;
  readonly #pluginInstallRecoveryCleanup?: () => Promise<void>;
  #isPluginBusy?: (pluginId: string) => boolean;
  #onOverlayReverted?: (pluginId: string, failedVersion: string, reason: string) => void;
  #onCatalogStateChanged?: (pluginId: string) => void;
  readonly #catalogMutations = new Map<string, Promise<unknown>>();
  readonly #pendingCatalogDisables = new Map<string, object>();

  constructor(options: PluginServiceOptions) {
    if (!options.stateStore && !options.userDataPath) throw new Error("Plugin service requires userDataPath or stateStore.");
    if (!options.allowedPluginRoots && !options.userDataPath) throw new Error("Plugin service requires allowedPluginRoots when userDataPath is not provided.");
    this.allowedPluginRoots = options.allowedPluginRoots ?? [
      join(options.userDataPath ?? "", "plugins"),
      join(options.userDataPath ?? "", "plugins-dev"),
      join(options.userDataPath ?? "", "team-plugins"),
    ];
    this.#userDataPath = options.userDataPath;
    this.#applyFreshInstallDefaults = options.applyFreshInstallDefaults !== false;
    this.#showOpenDialog = options.showOpenDialog;
    this.#showSoundOpenDialog = options.showSoundOpenDialog;
    this.#confirmPermissions = options.confirmPermissions;
    this.#catalogOptions = options.catalogOptions;
    this.#fetchImpl = options.fetchImpl;
    this.#disableCatalog = options.disableCatalog === true;
    this.currentAppVersion = options.currentAppVersion ?? "0.0.0";
    this.#seedBundledPlugins = options.seedBundledPlugins !== false;
    this.#bundledPluginSourceDirs = options.bundledPluginSourceDirs ?? [];
    this.#capabilities = options.capabilities;
    this.#onLocalPluginSourceLoaded = options.onLocalPluginSourceLoaded;
    this.#onLocalPluginSourceRemoved = options.onLocalPluginSourceRemoved;
    this.#pluginInstallRecoveryCleanup = options.pluginInstallRecoveryCleanup;
    this.#isPluginBusy = options.isPluginBusy;
    this.stateStore = options.stateStore ?? new PluginStateStore({ userDataPath: options.userDataPath ?? "" });
    if (options.runtime) {
      this.runtime = options.runtime;
    } else {
      if (!options.petApi) throw new Error("Plugin service requires petApi when runtime is not provided.");
      this.runtime = new PluginRuntime({
        stateStore: this.stateStore,
        petApi: options.petApi,
        scheduler: options.scheduler,
        allowedPluginRoots: this.allowedPluginRoots,
        maxManifestBytes: options.maxManifestBytes,
        currentAppVersion: this.currentAppVersion,
        jsHost: options.jsHost,
        storageStore: options.userDataPath ? new JsonPluginStorageStore(join(options.userDataPath, "plugin-storage")) : undefined,
        logger: options.runtimeLogger && throttleRepeatedPluginFailures(options.runtimeLogger),
        capabilities: options.capabilities,
        onPluginRuntimeError: options.onPluginRuntimeError,
        onPluginStateChanged: options.onPluginStateChanged,
        onPluginOverviewChanged: options.onPluginOverviewChanged,
      });
    }
    this.#maxManifestBytes = options.maxManifestBytes;
  }

  async start(): Promise<void> {
    this.#ensureRoots();
    this.stateStore.initialize();
    if (this.#userDataPath) {
      await recoverPluginInstallTransactions(this.#userDataPath, this.stateStore, (pluginId, error) => {
        if (error) {
          this.#log("warn", "Plugin recovery cleanup deferred.", { pluginId, reason: safeDetailedError(error) });
        } else {
          this.#log("warn", "Recovering interrupted plugin installation.", { pluginId });
        }
      }, this.#pluginInstallRecoveryCleanup);
    }
    if (this.#seedBundledPlugins) await this.seedBundledPlugins();
    await this.runtime.start();
    if (this.#seedBundledPlugins) {
      await this.#recoverFailedBundledOverlaysAfterStart();
    }
  }

  async seedBundledPlugins(): Promise<void> {
    if (!this.#userDataPath) return;
    const bundledIdSet = new Set<string>(bundledOfficialPluginIds);
    for (const record of this.stateStore.listRecords()) {
      if (record.source === "catalog" && record.bundled === true && !bundledIdSet.has(record.id)) {
        const { bundled: _removed, ...rest } = record;
        this.stateStore.upsertRecord(rest);
      }
    }
    const initialSeeding = this.#applyFreshInstallDefaults
      && !this.stateStore.snapshot().initialStarterSeedingComplete;
    let startersComplete = true;
    for (const id of bundledOfficialPluginIds) {
      const sourceFolder = this.#findBundledSourceFolder(id);
      if (!sourceFolder) {
        if (initialSeeding && bundledEnabledByDefault.has(id)) {
          startersComplete = false;
          this.#log("warn", "Bundled starter source missing.", { pluginId: id });
        }
        continue;
      }
      try {
        await this.#seedBundledPluginFromSource(sourceFolder, id, initialSeeding);
      } catch (error) {
        if (bundledEnabledByDefault.has(id)) startersComplete = false;
        this.#log("warn", "Bundled plugin seed failed.", { pluginId: id, reason: safeError(error) });
      }
    }
    if (initialSeeding && startersComplete) {
      try {
        this.stateStore.markInitialStarterSeedingComplete();
      } catch (error) {
        this.#log("warn", "Bundled starter completion could not be saved.", { reason: safeError(error) });
      }
    }
  }

  async stop(): Promise<void> {
    await this.runtime.stop();
  }

  getLocalSourcePaths(): string[] {
    return this.stateStore.listRecords()
      .filter((record) => record.source === "local" && typeof record.sourcePath === "string" && record.sourcePath.trim() !== "")
      .map((record) => record.sourcePath as string)
      .sort((a, b) => a.localeCompare(b));
  }

  async getSnapshot(): Promise<PluginServiceSnapshot> {
    const plugins = [] as SafePluginRecord[];
    for (const record of this.stateStore.listRecords()) plugins.push(await this.#safeRecord(record));
    return { plugins };
  }

  async setEnabled(id: string, enabled: boolean): Promise<PluginServiceResult> {
    return this.#queueCatalogMutation(id, () => this.#setEnabled(id, enabled));
  }

  async #setEnabled(id: string, enabled: boolean): Promise<PluginServiceResult> {
    const record = this.stateStore.getRecord(id);
    if (!record) return this.#error("Plugin is not installed.");
    if (record.source === "team") {
      return this.#error("Team plugin settings are managed by your organization.");
    }
    if (enabled && record.catalogDisabled) return this.#error("Plugin is disabled in the catalog.");
    if (enabled && record.brokenReason) return this.#error(record.brokenReason);
    this.stateStore.setEnabled(id, enabled);
    await this.runtime.reloadPlugin(id);
    return { ok: true, snapshot: await this.getSnapshot() };
  }

  async saveConfig(id: string, config: unknown): Promise<PluginServiceResult> {
    return this.#queueCatalogMutation(id, () => this.#saveConfig(id, config, "replace"));
  }

  async mergeConfig(id: string, patch: unknown): Promise<PluginServiceResult> {
    return this.#queueCatalogMutation(id, () => this.#saveConfig(id, patch, "merge"));
  }

  async #saveConfig(id: string, config: unknown, mode: "merge" | "replace"): Promise<PluginServiceResult> {
    const record = this.stateStore.getRecord(id);
    if (!record) return this.#error("Plugin is not installed.");
    if (record.source === "team") {
      return this.#error("Team plugin configuration is managed by your organization.");
    }
    if (typeof config !== "object" || config === null || Array.isArray(config)) {
      return this.#error("Plugin config is invalid.");
    }
    let manifest: OpenPetsPluginManifest;
    try {
      manifest = await this.#readManifest(record);
    } catch {
      return this.#error("Plugin manifest is unavailable.");
    }
    // Merge onto the raw persisted overrides inside the per-plugin queue so
    // concurrent patches never clobber each other and untouched `$t:` defaults
    // remain dynamically translated rather than freezing display text.
    // Drop stale keys removed from newer manifests so upgrades cannot brick merges,
    // while keeping all incoming patch keys so unknown patch keys are still rejected.
    let candidate: unknown = config;
    if (mode === "merge") {
      const schema = manifest.configSchema ?? {};
      const existing: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(record.config ?? {})) {
        if (Object.prototype.hasOwnProperty.call(schema, key)) {
          existing[key] = value;
        }
      }
      candidate = { ...existing, ...(config as Record<string, unknown>) };
    }
    const result = validatePluginConfigReplacement(manifest, candidate);
    if (!result.ok) return this.#error("Plugin config is invalid.");
    this.stateStore.replaceConfig(id, result.config);
    await this.runtime.reloadPlugin(id);
    return { ok: true, snapshot: await this.getSnapshot() };
  }

  async reload(id: string): Promise<PluginServiceResult> {
    return this.#queueCatalogMutation(id, () => this.#reload(id));
  }

  async #reload(id: string): Promise<PluginServiceResult> {
    const record = this.stateStore.getRecord(id);
    if (!record) return this.#error("Plugin is not installed.");
    if (record.catalogDisabled) return this.#error("Plugin is disabled in the catalog.");
    await this.runtime.reloadPlugin(id);
    return { ok: true, snapshot: await this.getSnapshot() };
  }

  async refreshLocal(id: string): Promise<PluginServiceResult> {
    const record = this.stateStore.getRecord(id);
    if (!record) return this.#error("Plugin is not installed.");
    if (record.source !== "local" || !record.sourcePath) return this.#error("Plugin does not have a local source folder.");
    return this.loadLocalPath(record.sourcePath, { autoApprove: false });
  }

  async pickConfigSound(id: string): Promise<PluginConfigSoundPickResult> {
    this.#log("debug", "Plugin config sound pick requested.", { pluginId: id });
    const record = this.stateStore.getRecord(id);
    if (!record) { this.#log("warn", "Plugin config sound pick unavailable.", { pluginId: id, reason: "not-installed" }); return this.#soundError("Plugin is not installed."); }
    let manifest: OpenPetsPluginManifest;
    try { manifest = await this.#readManifest(record); }
    catch { this.#log("warn", "Plugin config sound pick unavailable.", { pluginId: id, reason: "manifest-unavailable" }); return this.#soundError("Plugin manifest is unavailable."); }
    if (!Object.values(manifest.configSchema ?? {}).some((field) => field.type === "sound")) { this.#log("warn", "Plugin config sound pick unavailable.", { pluginId: id, reason: "no-sound-field" }); return this.#soundError("Plugin does not declare a sound config field."); }
    const importer = this.#capabilities?.audio.importUserSoundFromPath;
    if (!importer) { this.#log("warn", "Plugin config sound pick unavailable.", { pluginId: id, reason: "importer-unavailable" }); return this.#soundError("Plugin sound import is unavailable."); }
    const picker = this.#showSoundOpenDialog ?? this.#showOpenDialog ?? defaultSoundOpenDialog;
    this.#log("debug", "Plugin config sound picker opened.", { pluginId: id });
    const selection = await picker({ properties: ["openFile"], filters: [{ name: "Audio", extensions: ["ogg", "mp3", "wav"] }] });
    if (selection.canceled || selection.filePaths.length === 0) { this.#log("debug", "Plugin config sound pick canceled.", { pluginId: id, canceled: true }); return { ok: true, canceled: true, snapshot: await this.getSnapshot() }; }
    const selectedPath = selection.filePaths[0] ?? "";
    const selectedFields: Record<string, unknown> = { pluginId: id, basename: basename(selectedPath), ext: extname(selectedPath).toLowerCase() };
    try { selectedFields.sizeBytes = (await fs.stat(selectedPath)).size; } catch { selectedFields.reason = "stat-unavailable"; }
    this.#log("debug", "Plugin config sound file selected.", selectedFields);
    try {
      const sound = await importer(record.id, selectedPath);
      this.#log("info", "Plugin config sound import succeeded.", { pluginId: id, soundId: sound.id, name: sound.name });
      return { ok: true, sound, snapshot: await this.getSnapshot() };
    } catch (error) { const reason = safeSoundError(error); this.#log("warn", "Plugin config sound import failed.", { pluginId: id, reason }); return this.#soundError(reason); }
  }

  async executeCommand(id: string, commandId: string, args?: Record<string, unknown>): Promise<PluginServiceResult> {
    const record = this.stateStore.getRecord(id);
    if (!record) return this.#error("Plugin is not installed.");
    await ensurePluginLocales(id, record.installPath).catch(() => undefined);
    try { await this.runtime.executeCommand(id, commandId, args); }
    catch (error) { return this.#error(safeCommandError(error, id)); }
    return { ok: true, snapshot: await this.getSnapshot() };
  }

  getPluginOverview(id: string): PluginOverview | null {
    const record = this.stateStore.getRecord(id);
    if (!record || !record.enabled || record.catalogDisabled || record.brokenReason) {
      return null;
    }
    return this.runtime.getPluginOverview(id);
  }

  async executeOverviewAction(id: string, actionId: string): Promise<PluginOverviewActionResult> {
    const record = this.stateStore.getRecord(id);
    if (!record) {
      return { ok: false, error: "Plugin is not installed.", overview: null, snapshot: await this.getSnapshot() };
    }
    if (!record.enabled || record.catalogDisabled || record.brokenReason) {
      return { ok: false, error: "Plugin is not active.", overview: null, snapshot: await this.getSnapshot() };
    }
    await ensurePluginLocales(id, record.installPath).catch(() => undefined);
    try {
      await this.runtime.executeOverviewAction(id, actionId);
    } catch (error) {
      return {
        ok: false,
        error: safeCommandError(error, id),
        overview: this.getPluginOverview(id),
        snapshot: await this.getSnapshot(),
      };
    }
    return {
      ok: true,
      overview: this.getPluginOverview(id),
      snapshot: await this.getSnapshot(),
    };
  }

  /** Host-internal assistant discovery; not exposed through plugin SDK routes. */
  getAssistantCapabilities(): readonly PluginAssistantCapability[] {
    return this.runtime.getAssistantCapabilities();
  }

  /** Host-internal assistant execution; not exposed through plugin SDK routes. */
  executeAssistantCapability(handle: PluginAssistantCapabilityHandle, input: unknown): Promise<PluginAssistantCapabilityExecutionOutcome> {
    return this.runtime.executeAssistantCapability(handle, input);
  }

  async getCatalogSnapshot(refresh = false): Promise<PluginCatalogSnapshot> {
    if (this.#disableCatalog) return { plugins: [] };
    try {
      const catalog = await getPluginCatalog({
        ...this.#catalogOptions,
        sdkMajor: 4,
        appVersion: this.currentAppVersion,
        fetchImpl: this.#fetchImpl ?? this.#catalogOptions?.fetchImpl,
        refresh,
      });
      for (const entry of catalog.plugins) await this.#updateCatalogMetadata(entry);
      return { plugins: catalog.plugins.filter((entry) => !isEntryDisabled(entry) && !pluginCompatibilityReason(entry, this.currentAppVersion)).map((entry) => { const installed = this.stateStore.getRecord(entry.id); return { id: entry.id, name: entry.name, version: entry.version, description: entry.description, runtime: entry.runtime, icon: entry.icon, iconDataUrl: "iconDataUrl" in entry ? entry.iconDataUrl : undefined, sdkVersion: getSdkVersion(entry), permissions: entry.permissions, installed: installed?.source === "catalog", bundled: installed?.bundled || undefined, deprecated: isEntryDeprecated(entry) || undefined, statusReason: getStatusReason(entry), publisherType: "publisherType" in entry ? entry.publisherType : undefined }; }) };
    } catch (error) {
      this.#log("warn", "Plugin catalog snapshot failed.", { reason: safeDetailedError(error) });
      return { plugins: [], error: safeError(error) };
    }
  }

  async getMarketplacePlugins(query: MarketplaceQuery = {}) {
    if (this.#disableCatalog) {
      return { plugins: [], total: 0, offset: query.offset ?? 0, limit: query.limit ?? 24 };
    }
    try {
      const page = await getMarketplacePlugins(
        {
          ...query,
          sdkMajor: query.sdkMajor ?? 4,
          appVersion: query.appVersion ?? this.currentAppVersion,
        },
        this.#fetchImpl ?? this.#catalogOptions?.fetchImpl ?? fetch,
      );
      const candidates = await Promise.all(page.plugins.map(async (plugin) => {
        if (!pluginCompatibilityReason(plugin, this.currentAppVersion)) return plugin;
        try {
          const detail = await this.getMarketplacePlugin(plugin.id);
          const selected = detail.releases.find((release) => release.releaseId === detail.releaseId);
          return selected ? { ...plugin, ...selected } : undefined;
        } catch {
          return undefined;
        }
      }));
      const plugins = candidates.filter((plugin) => plugin !== undefined);
      const filteredOut = page.plugins.length - plugins.length;
      const adjustedTotal = filteredOut > 0 && page.offset === 0 && page.plugins.length >= page.total
        ? plugins.length
        : Math.max(plugins.length, page.total - filteredOut);
      this.#log("debug", "Plugin marketplace page loaded.", {
        count: plugins.length,
        incompatibleCount: filteredOut,
        offset: page.offset,
        total: adjustedTotal,
      });
      return { ...page, plugins, total: adjustedTotal };
    } catch (error) {
      this.#log("warn", "Plugin marketplace page failed.", { reason: safeDetailedError(error) });
      throw error;
    }
  }

  async getMarketplacePlugin(id: string) {
    if (this.#disableCatalog) {
      throw new Error("Plugin marketplace is disabled.");
    }
    try {
      const detail = await getMarketplacePlugin(
        id,
        this.#fetchImpl ?? this.#catalogOptions?.fetchImpl ?? fetch,
        { sdkMajor: 4, appVersion: this.currentAppVersion },
      );
      const selected = [...detail.releases]
        .filter((release) => !pluginCompatibilityReason(release, this.currentAppVersion))
        .sort((a, b) => comparePluginVersions(b.version, a.version))[0];
      if (!selected) throw new Error("No compatible approved plugin release is available.");
      this.#log("debug", "Plugin marketplace detail loaded.", { pluginId: id, releaseCount: detail.releases.length });
      return { ...detail, ...selected, releases: detail.releases };
    } catch (error) {
      this.#log("warn", "Plugin marketplace detail failed.", { pluginId: id, reason: safeDetailedError(error) });
      throw error;
    }
  }

  #queueCatalogMutation<T>(id: string, action: () => Promise<T>): Promise<T> {
    const previous = this.#catalogMutations.get(id);
    const operation = (previous ? previous.catch(() => undefined) : Promise.resolve()).then(action);
    this.#catalogMutations.set(id, operation);
    void operation.then(() => { if (this.#catalogMutations.get(id) === operation) this.#catalogMutations.delete(id); }, () => { if (this.#catalogMutations.get(id) === operation) this.#catalogMutations.delete(id); });
    return operation;
  }

  async #settlePluginInstall(id: string): Promise<void> {
    if (!this.#userDataPath) return;
    await settlePluginInstallTransactionsForId({
      userDataPath: this.#userDataPath,
      id,
      store: this.stateStore,
      cleanupAttempt: this.#pluginInstallRecoveryCleanup,
      onCleanupWarning: (error) => {
        this.#log("warn", "Plugin recovery cleanup deferred.", { pluginId: id, reason: safeDetailedError(error) });
      },
    });
  }

  async installCatalog(id: string, options: { readonly autoApprove?: boolean } = {}): Promise<PluginServiceResult> {
    return this.#queueCatalogMutation(id, () => this.#installOrUpdateCatalog(id, false, options));
  }

  setPluginBusyPredicate(predicate: ((pluginId: string) => boolean) | undefined): void {
    this.#isPluginBusy = predicate;
  }

  setOnOverlayReverted(callback: ((pluginId: string, failedVersion: string, reason: string) => void) | undefined): void {
    this.#onOverlayReverted = callback;
  }

  setOnCatalogStateChanged(callback: ((pluginId: string) => void) | undefined): void {
    this.#onCatalogStateChanged = callback;
  }

  getPluginUpdateLaneSummary(checkedAt = Date.now()): Partial<PluginUpdateLaneSnapshot> {
    const records = this.stateStore.listRecords().filter((record) => record.source === "catalog");
    const pendingApprovalIds: string[] = [];
    const availableIds: string[] = [];
    for (const record of records) {
      if (record.update?.pendingApproval) {
        pendingApprovalIds.push(record.id);
      } else if (record.update?.availableVersion) {
        availableIds.push(record.id);
      }
    }
    return {
      state: pendingApprovalIds.length > 0 ? "pending-approval" : "current",
      pendingApprovalIds,
      availableIds,
      checkedAt,
    };
  }

  async updateCatalog(id: string, options: { readonly autoApprove?: boolean } = {}): Promise<PluginServiceResult> {
    return this.#queueCatalogMutation(id, () => this.#installOrUpdateCatalog(id, true, options));
  }

  async checkAndApplyPluginUpdates(options: PluginBackgroundUpdateOptions): Promise<PluginUpdateLaneSnapshot> {
    const checkedAt = options.now();
    if (this.#disableCatalog || !this.#userDataPath) {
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
      ...this.#catalogOptions,
      sdkMajor: 4,
      appVersion: this.currentAppVersion,
      fetchImpl: this.#fetchImpl ?? this.#catalogOptions?.fetchImpl,
      refresh: true,
    });
    const catalogById = new Map<string, PluginCatalogEntryV2>();
    for (const entry of catalog.plugins) {
      await this.#updateCatalogMetadata(entry);
      if ("sdkVersion" in entry || "network" in entry || catalog.version === 2) {
        catalogById.set(entry.id, entry as PluginCatalogEntryV2);
      }
    }

    const updatedIds: string[] = [];
    const pendingApprovalIds: string[] = [];
    const availableIds: string[] = [];
    const deferredIds: string[] = [];

    const installedCatalogRecords = this.stateStore.listRecords()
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

      const resolution = await this.#resolveCompatibleUpdateCandidate(record, catalogById);
      if (resolution.kind === "transient-error") {
        const latest = this.stateStore.getRecord(record.id);
        if (latest?.update?.pendingApproval) {
          pendingApprovalIds.push(record.id);
        } else if (latest?.update?.availableVersion) {
          availableIds.push(record.id);
        }
        continue;
      }
      if (resolution.kind === "none") {
        await this.#queueCatalogMutation(record.id, async () => {
          const latest = this.stateStore.getRecord(record.id);
          if (latest && latest.source === "catalog") {
            this.#clearStaleUpdateMetadata(latest);
          }
        });
        continue;
      }
      const candidate = resolution.entry;

      const outcomeState: {
        status: "updated" | "pending-approval" | "available" | "deferred" | "skipped" | "failed";
        failureMessage: string;
      } = { status: "skipped", failureMessage: "Plugin update failed." };
      await this.#queueCatalogMutation(record.id, async () => {
        const current = this.stateStore.getRecord(record.id);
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
          this.#clearStaleUpdateMetadata(current);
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
          this.#recordPendingApproval(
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
          this.#recordAvailableVersion(current.id, candidate.version, checkedAt);
          outcomeState.status = "available";
          return;
        }
        if (this.#isPluginBusy?.(current.id)) {
          this.#recordAvailableVersion(current.id, candidate.version, checkedAt);
          this.#log("info", "Deferred background plugin update while plugin session is active.", {
            pluginId: current.id,
            version: candidate.version,
          });
          outcomeState.status = "deferred";
          return;
        }

        try {
          outcomeState.status = await this.#applyBackgroundPluginUpdate(current.id, candidate, checkedAt, allowWithdrawnReplacement);
          return { ok: true, snapshot: await this.getSnapshot() };
        } catch (error) {
          outcomeState.status = "failed";
          outcomeState.failureMessage = safeDetailedError(error);
          this.#log("warn", "Background plugin auto-update failed.", {
            pluginId: current.id,
            version: candidate.version,
            reason: outcomeState.failureMessage,
          });
          return this.#error(safeError(error));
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
        await this.#queueCatalogMutation(record.id, async () => {
          const current = this.stateStore.getRecord(record.id);
          if (current && current.source === "catalog" && comparePluginVersions(candidate.version, current.version) > 0) {
            this.#recordAvailableVersion(current.id, candidate.version, checkedAt);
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

  async uninstall(id: string): Promise<PluginServiceResult> {
    return this.#queueCatalogMutation(id, () => this.#uninstall(id));
  }

  async #uninstall(id: string): Promise<PluginServiceResult> {
    if (!this.#userDataPath) return this.#error("Plugin uninstall is unavailable.");
    try {
      await this.#settlePluginInstall(id);
    } catch (error) {
      return this.#error(safeError(error));
    }
    const record = this.stateStore.getRecord(id);
    if (!record) return this.#error("Plugin is not installed.");
    if (record.source === "team") {
      return this.#error("Team plugins can only be removed by leaving the organization or by organization policy.");
    }
    if (record.source === "local" && record.localOverrideOf) {
      return this.#stopLocalOverrideRecord(record);
    }
    if (record.bundled) return this.#error("Bundled plugins cannot be uninstalled. Disable the plugin instead.");
    let realInstall: string | undefined;
    try { realInstall = await resolveSafePluginInstallDir(this.#userDataPath, id, record.installPath, record.source); }
    catch (error) {
      if (isMissingPluginInstall(error) && isExpectedMissingPluginInstallPath(this.#userDataPath, id, record.installPath, record.source)) {
        this.#log("warn", "Removing stale plugin state with missing install directory.", { pluginId: id, source: record.source });
      } else {
        return this.#error(safeError(error));
      }
    }
    this.stateStore.removeRecord(id);
    this.runtime.clearPluginLogs?.(id);
    if (record.source === "local" && record.sourcePath) this.#onLocalPluginSourceRemoved?.(record.sourcePath);
    await this.runtime.reloadPlugin(id);
    try { await this.#capabilities?.clearPlugin?.(id); await fs.rm(join(this.#userDataPath, "plugin-user-sounds", id), { recursive: true, force: true }); if (realInstall) await fs.rm(realInstall, { recursive: true, force: true }); await fs.rm(join(this.#userDataPath, "plugin-storage", `${id}.json`), { force: true }); }
    catch (error) { return this.#error(safeError(error)); }
    this.#onCatalogStateChanged?.(id);
    return { ok: true, snapshot: await this.getSnapshot() };
  }

  async stopLocalOverride(id: string): Promise<PluginServiceResult> {
    return this.#queueCatalogMutation(id, async () => {
      if (!this.#userDataPath) return this.#error("Local plugin override is unavailable.");
      const record = this.stateStore.getRecord(id);
      if (!record || record.source !== "local" || !record.localOverrideOf) {
        return this.#error("Plugin does not have an active local override.");
      }
      return this.#stopLocalOverrideRecord(record);
    });
  }

  async #stopLocalOverrideRecord(record: PluginStateRecord): Promise<PluginServiceResult> {
    if (!this.#userDataPath || !record.localOverrideOf) {
      return this.#error("Plugin does not have an active local override.");
    }
    const target = record.localOverrideOf;
    let realLocalInstall: string | undefined;
    try {
      realLocalInstall = await resolveSafePluginInstallDir(this.#userDataPath, record.id, record.installPath, "local");
    } catch {
      realLocalInstall = undefined;
    }
    if (record.sourcePath) this.#onLocalPluginSourceRemoved?.(record.sourcePath);
    this.stateStore.upsertRecord({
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
    await this.runtime.reloadPlugin(record.id);
    if (realLocalInstall) {
      await fs.rm(realLocalInstall, { recursive: true, force: true }).catch(() => undefined);
    }
    this.#onCatalogStateChanged?.(record.id);
    return { ok: true, pluginId: record.id, snapshot: await this.getSnapshot() };
  }

  async resetPluginData(id: string): Promise<PluginServiceResult> {
    return this.#queueCatalogMutation(id, async () => {
      if (!this.#userDataPath) return this.#error("Plugin reset is unavailable.");
      const record = this.stateStore.getRecord(id);
      if (!record) return this.#error("Plugin is not installed.");
      if (record.source === "team") {
        return this.#error("Team plugin data is managed by your organization.");
      }
      await this.runtime.suspendPlugin?.(id);
      this.stateStore.replaceConfig(id, {});
      this.runtime.clearPluginLogs?.(id);
      await fs.rm(join(this.#userDataPath, "plugin-storage", `${id}.json`), { force: true }).catch(() => undefined);
      await fs.rm(join(this.#userDataPath, "plugin-user-sounds", id), { recursive: true, force: true }).catch(() => undefined);
      await this.runtime.reloadPlugin(id);
      return { ok: true, pluginId: id, snapshot: await this.getSnapshot() };
    });
  }

  async loadLocal(): Promise<PluginServiceResult> {
    if (!this.#userDataPath) return this.#error("Local plugin loading is unavailable.");
    const picker = this.#showOpenDialog ?? defaultOpenDialog;
    const selection = await picker();
    if (selection.canceled || selection.filePaths.length === 0) return { ok: true, cancelled: true, snapshot: await this.getSnapshot() };
    return this.loadLocalPath(selection.filePaths[0] ?? "", { autoApprove: false });
  }

  async loadLocalPath(sourceFolder: string, options: { readonly autoApprove?: boolean; readonly fromDevRoot?: boolean } = {}): Promise<PluginServiceResult> {
    if (!this.#userDataPath) return this.#error("Local plugin loading is unavailable.");
    let source: Awaited<ReturnType<typeof readLocalPluginSourceManifest>>;
    let realSourceFolder = sourceFolder;
    try {
      realSourceFolder = await fs.realpath(sourceFolder);
    } catch {
      realSourceFolder = resolve(sourceFolder);
    }
    try {
      source = await readLocalPluginSourceManifest({ sourceFolder, maxManifestBytes: this.#maxManifestBytes });
      realSourceFolder = await fs.realpath(sourceFolder);
    } catch (error) {
      const message = safeError(error);
      this.#recordLocalReloadError(realSourceFolder, message);
      return this.#error(message);
    }
    return this.#queueCatalogMutation(source.manifest.id, () => this.#loadLocalSource(source, realSourceFolder, options));
  }

  #recordLocalReloadError(sourceFolder: string, reason: string): void {
    const matching = this.stateStore.listRecords().find((record) => {
      if (record.source !== "local" || !record.sourcePath) return false;
      return resolve(record.sourcePath) === resolve(sourceFolder);
    });
    if (!matching) return;
    this.stateStore.upsertRecord({
      ...matching,
      lastReloadError: reason,
    });
    this.runtime.recordPluginLog?.(matching.id, "error", "runtime", `Reload failed: ${reason}`, true);
  }

  async #loadLocalSource(source: Awaited<ReturnType<typeof readLocalPluginSourceManifest>>, realSourceFolder: string, options: { readonly autoApprove?: boolean; readonly fromDevRoot?: boolean }): Promise<PluginServiceResult> {
    if (!this.#userDataPath) return this.#error("Local plugin loading is unavailable.");
    const incompatible = pluginCompatibilityReason(source.manifest, this.currentAppVersion);
    if (incompatible) {
      this.#recordLocalReloadError(realSourceFolder, incompatible);
      return this.#error(incompatible);
    }
    try {
      await this.#settlePluginInstall(source.manifest.id);
    } catch (error) {
      const message = safeError(error);
      this.#recordLocalReloadError(realSourceFolder, message);
      return this.#error(message);
    }
    const confirm = this.#confirmPermissions ?? defaultConfirmPermissions;
    const existing = this.stateStore.getRecord(source.manifest.id);
    if (existing?.source === "team") {
      return this.#error("A Team plugin with this id is managed by your organization.");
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
      if (!approved) return { ok: true, cancelled: true, snapshot: await this.getSnapshot() };
    }
    let loaded: Awaited<ReturnType<typeof publishLocalPluginSnapshot>>;
    try {
      loaded = await publishLocalPluginSnapshot({ manifest: source.manifest, manifestText: source.manifestText, entryText: source.entryText, declaredFiles: source.declaredFiles, userDataPath: this.#userDataPath, maxManifestBytes: this.#maxManifestBytes });
    } catch (error) {
      const message = safeError(error);
      this.#recordLocalReloadError(realSourceFolder, message);
      return this.#error(message);
    }
    const wasEnabled = existing?.enabled === true;
    const enabled = existing ? existing.enabled : true;
    const migration = migratePluginConfig(existing, loaded.manifest);
    if (migration.decision) this.#log("info", "Plugin config migrated.", { pluginId: loaded.manifest.id, decision: migration.decision });
    this.stateStore.upsertRecord({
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
    this.#onLocalPluginSourceLoaded?.(realSourceFolder);
    if (enabled || wasEnabled) await this.runtime.reloadPlugin(loaded.manifest.id);
    return { ok: true, pluginId: loaded.manifest.id, snapshot: await this.getSnapshot() };
  }

  async loadLocalRoots(rootPaths: readonly string[], options: { readonly autoApprove?: boolean; readonly pruneStale?: boolean } = {}): Promise<readonly DevPluginLoadResult[]> {
    const results: DevPluginLoadResult[] = [];
    const activeIds = new Set<string>();
    const realRoots: string[] = [];
    let scannedRoot = false;
    for (const rootPath of rootPaths) {
      let entries: string[] = [];
      try {
        const root = await fs.realpath(rootPath);
        realRoots.push(root);
        const dirents = await fs.readdir(root, { withFileTypes: true });
        scannedRoot = true;
        entries = dirents.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".")).map((entry) => join(root, entry.name)).sort((a, b) => a.localeCompare(b));
      } catch (error) {
        results.push({ path: rootPath, ok: false, error: safeError(error) });
        continue;
      }
      for (const path of entries) {
        try { await fs.access(join(path, OPENPETS_PLUGIN_MANIFEST_FILENAME)); }
        catch { continue; }
        let id: string | undefined;
        try { id = (await readLocalPluginSourceManifest({ sourceFolder: path, maxManifestBytes: this.#maxManifestBytes })).manifest.id; }
        catch { /* loadLocalPath will report the validation error below. */ }
        const result = await this.loadLocalPath(path, { ...options, fromDevRoot: true });
        if (id) activeIds.add(id);
        if (result.ok) { results.push({ path, id, ok: true }); }
        else results.push({ path, ok: false, error: result.error });
      }
    }
    if (options.pruneStale === true && scannedRoot) await this.#pruneStaleDevLocalPlugins(activeIds, realRoots);
    return results;
  }

  async #pruneStaleDevLocalPlugins(activeIds: ReadonlySet<string>, watchedRoots: readonly string[]): Promise<void> {
    if (!this.#userDataPath) return;
    const devRoot = join(this.#userDataPath, "plugins-dev");
    let realDevRoot: string;
    try { realDevRoot = await fs.realpath(devRoot); }
    catch { return; }
    for (const record of this.stateStore.listRecords()) {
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
        await this.#stopLocalOverrideRecord(record);
        continue;
      }
      this.stateStore.removeRecord(record.id);
      this.runtime.clearPluginLogs?.(record.id);
      if (record.sourcePath) this.#onLocalPluginSourceRemoved?.(record.sourcePath);
      await this.runtime.reloadPlugin(record.id);
      await this.#capabilities?.clearPlugin?.(record.id);
      await fs.rm(join(this.#userDataPath, "plugin-user-sounds", record.id), { recursive: true, force: true }).catch(() => undefined);
      await fs.rm(record.installPath, { recursive: true, force: true }).catch(() => undefined);
      await fs.rm(join(this.#userDataPath, "plugin-storage", `${record.id}.json`), { force: true }).catch(() => undefined);
    }
  }

  async #installOrUpdateCatalog(id: string, update: boolean, options: { readonly autoApprove?: boolean } = {}): Promise<PluginServiceResult> {
    const started = Date.now();
    this.#log("info", update ? "Plugin catalog update requested." : "Plugin catalog install requested.", { pluginId: id });
    if (!this.#userDataPath) return this.#error("Catalog plugin installation is unavailable.");
    if (this.#disableCatalog) return this.#error("Plugin marketplace is disabled.");
    try {
      await this.#settlePluginInstall(id);
    } catch (error) {
      return this.#error(safeError(error));
    }
    const existing = this.stateStore.getRecord(id);
    if (!update && existing?.bundled) return this.#error("Plugin is already installed as a bundled plugin.");
    if (!update && existing) return this.#error("Plugin is already installed.");
    if (update && (!existing || existing.source !== "catalog")) return this.#error("Catalog plugin is not installed.");
    if (existing?.source === "local") return this.#error("A local plugin with this id is already loaded.");
    const confirm = this.#confirmPermissions ?? defaultConfirmPermissions;
    try {
      const detail = await this.getMarketplacePlugin(id);
      const entry = [...detail.releases]
        .filter((release) => {
          return !pluginCompatibilityReason(release, this.currentAppVersion);
        })
        .sort((a, b) => comparePluginVersions(b.version, a.version))[0];
      if (!entry) throw new Error("No compatible approved plugin release is available.");
      if (existing && comparePluginVersions(entry.version, existing.version) <= 0) throw new Error("Installed plugin is already up to date or newer.");
      this.#log("debug", "Plugin catalog entry selected.", { pluginId: id, version: entry.version, runtime: entry.runtime, sdkVersion: getSdkVersion(entry), currentAppVersion: this.currentAppVersion });
      if (isEntryDisabled(entry)) throw new Error("Plugin is disabled in the catalog.");
      if (isEntryDeprecated(entry)) throw new Error("Plugin is deprecated in the catalog.");
      const zip = await downloadCatalogPluginZip(entry, this.#fetchImpl ?? this.#catalogOptions?.fetchImpl ?? fetch);
      this.#log("debug", "Plugin catalog ZIP downloaded.", { pluginId: id, sizeBytes: zip.byteLength, downloadHost: safeUrlHost(entry.downloadUrl) });
      const preview = await readCatalogPluginManifestFromZip({ catalogEntry: entry, zip, maxManifestBytes: this.#maxManifestBytes });
      if (preview.manifest.runtime !== entry.runtime || ("sdkVersion" in preview.manifest && preview.manifest.sdkVersion !== entry.sdkVersion)) throw new Error("Plugin manifest runtime or SDK version mismatch.");
      const incompatible = pluginCompatibilityReason(preview.manifest, this.currentAppVersion);
      if (incompatible) throw new Error(incompatible);
      this.#log("debug", "Plugin catalog manifest previewed.", { pluginId: id, manifestVersion: preview.manifest.manifestVersion, runtime: preview.manifest.runtime, sdkVersion: "sdkVersion" in preview.manifest ? preview.manifest.sdkVersion : undefined });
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
      if (approvalsChanged && !options.autoApprove && !(await confirm(resolvePermissionDialogManifest(preview.manifest, preview.declaredFiles, detail.name, detail.description)))) return { ok: true, snapshot: await this.getSnapshot() };
      const approvedPermissions = [...preview.manifest.permissions];
      const approvedNetworkHosts = networkHosts && networkHosts.length > 0 ? [...networkHosts] : undefined;
      const approvedAuthScopes = authScopes && authScopes.length > 0 ? [...authScopes] : undefined;
      const loaded = await stageCatalogPluginPackage({
        userDataPath: this.#userDataPath,
        catalogEntry: entry,
        zip,
        maxManifestBytes: this.#maxManifestBytes,
      });
      const wasEnabled = existing?.enabled === true;
      const enabled = existing ? existing.enabled : true;
      const migration = migratePluginConfig(existing, loaded.manifest);
      try {
        await commitPluginInstall({
          userDataPath: this.#userDataPath,
          id,
          stagePath: loaded.stagePath,
          previous: existing,
          store: this.stateStore,
          onCleanupWarning: (error) => {
            this.#log("warn", "Committed plugin cleanup deferred.", { pluginId: id, reason: safeDetailedError(error) });
          },
          activate: async () => {
            this.stateStore.upsertRecord({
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
              await this.runtime.reloadPlugin(id);
              if (enabled && !this.runtime.isPluginActive(id, loaded.manifest.version)) {
                throw new Error("Plugin activation failed.");
              }
            }
          },
        });
        if (migration.decision) this.#log("info", "Plugin config migrated.", { pluginId: id, decision: migration.decision });
      } catch (error) {
        await this.runtime.suspendPlugin(id);
        if (existing?.enabled && this.stateStore.getRecord(id)?.version === existing.version) {
          await this.runtime.reloadPlugin(id);
        }
        throw error;
      }
      this.#log("info", update ? "Plugin catalog update succeeded." : "Plugin catalog install succeeded.", { pluginId: id, version: loaded.manifest.version, durationMs: Date.now() - started });
      this.#onCatalogStateChanged?.(id);
      return { ok: true, snapshot: await this.getSnapshot() };
    } catch (error) { this.#log("warn", update ? "Plugin catalog update failed." : "Plugin catalog install failed.", { pluginId: id, reason: safeDetailedError(error), uiReason: safeError(error), durationMs: Date.now() - started }); return this.#error(safeError(error)); }
  }

  async #safeRecord(record: PluginStateRecord): Promise<SafePluginRecord> {
    const base = {
      id: record.id,
      version: record.version,
      source: record.source,
      sourcePath: record.sourcePath,
      localOverride: record.localOverrideOf ? true as const : undefined,
      lastReloadError: record.lastReloadError,
      teamOwnership: record.teamOwnership,
      teamPolicy: record.teamPolicy,
      bundled: record.bundled,
      enabled: record.enabled,
      brokenReason: record.brokenReason,
      approvedPermissions: record.approvedPermissions,
      approvedAuthScopes: record.approvedAuthScopes,
      runtime: record.runtime,
      sdkVersion: record.sdkVersion,
      catalogDisabled: record.catalogDisabled,
      catalogDeprecated: record.catalogDeprecated,
      catalogStatusReason: record.catalogStatusReason,
      update: record.update,
    };
    try {
      const manifest = await this.#readManifest(record);
      const incompatible = pluginCompatibilityReason(manifest, this.currentAppVersion);
      const config = getEffectivePluginConfig(manifest, record.config);
      const runtimeState = typeof (this.runtime as unknown as { getPluginState?: unknown }).getPluginState === "function" ? this.runtime.getPluginState(record.id) : { commands: [] };
      await ensurePluginLocales(record.id, record.installPath).catch(() => undefined);
      const localRev = record.source === "local" ? await readManifestMtimeRev(record.manifestPath) : undefined;
      const readme = await readPluginReadme(record.installPath);
      return { ...base, brokenReason: incompatible ?? sanitizePluginUiMessage(record.brokenReason), name: resolvePluginText(record.id, manifest.name) ?? manifest.name, description: resolvePluginText(record.id, manifest.description), icon: manifest.icon, iconDataUrl: await readPluginIconDataUrl(manifest, record.installPath), configSchema: resolveConfigSchemaText(record.id, manifest.configSchema), effectiveConfig: config.ok ? resolveConfigValueText(record.id, config.config) : undefined, configErrors: config.ok ? undefined : config.errors, spritePreviews: getSafeSpritePreviews(manifest, localRev), commands: runtimeState.commands.map((command) => resolveCommandText(record.id, command)), status: runtimeState.status, ...(readme ? { readme } : {}) };
    } catch (error) {
      return { ...base, brokenReason: sanitizePluginUiMessage(record.brokenReason) ?? safeError(error) };
    }
  }

  async #updateCatalogMetadata(entry: PluginCatalogEntryV2 | { readonly id: string }): Promise<void> {
    const current = this.stateStore.getRecord(entry.id);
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
    if (!effectiveDisabled && !this.#pendingCatalogDisables.has(entry.id) && (
      (current.bundled && !current.catalogDisabled) ||
      (!current.bundled && !current.catalogDisabled && current.catalogDeprecated === deprecated && current.catalogStatusReason === reason)
    )) {
      return;
    }

    // Register the disable before waiting on a package download holding the mutation queue.
    const disable = effectiveDisabled ? {} : undefined;
    if (disable) {
      this.#pendingCatalogDisables.set(entry.id, disable);
    }
    try {
      await this.#queueCatalogMutation(entry.id, async () => {
        const existing = this.stateStore.getRecord(entry.id);
        if (!existing || existing.source !== "catalog") {
          return;
        }
        const stillWithdrawn = "withdrawnVersions" in entry
          && Array.isArray(entry.withdrawnVersions)
          && entry.withdrawnVersions.includes(existing.version);
        const stillDisabled = disabled || stillWithdrawn;
        if (existing.bundled) {
          if (stillDisabled) {
            await this.#revertDisabledBundledOverlay(existing);
          } else if (existing.catalogDisabled) {
            this.stateStore.upsertRecord({
              ...existing,
              catalogDisabled: undefined,
              catalogStatusReason: undefined,
            });
          }
          return;
        }

        this.stateStore.upsertRecord({
          ...existing,
          enabled: stillDisabled ? false : existing.enabled,
          catalogDisabled: stillDisabled || undefined,
          catalogDeprecated: deprecated,
          catalogStatusReason: reason,
        });
        if (stillDisabled && existing.enabled) {
          await this.runtime.reloadPlugin(entry.id);
        }
      });
    } finally {
      if (disable && this.#pendingCatalogDisables.get(entry.id) === disable) {
        this.#pendingCatalogDisables.delete(entry.id);
      }
    }
  }

  #backgroundPluginUpdateDisabled(id: string, allowReplacementForWithdrawn = false): boolean {
    if (this.#pendingCatalogDisables.has(id)) {
      return true;
    }
    return !allowReplacementForWithdrawn && this.stateStore.getRecord(id)?.catalogDisabled === true;
  }

  async #revertDisabledBundledOverlay(existing: PluginStateRecord): Promise<void> {
    const sourceFolder = this.#findBundledSourceFolder(existing.id);
    if (!sourceFolder) {
      return;
    }
    try {
      const bundledSource = await readLocalPluginSourceManifest({
        sourceFolder,
        maxManifestBytes: this.#maxManifestBytes,
      });
      if (comparePluginVersions(existing.version, bundledSource.manifest.version) <= 0) {
        return;
      }
      this.#log("warn", "Marketplace disabled bundled plugin overlay; restoring immutable bundled copy.", {
        pluginId: existing.id,
        overlayVersion: existing.version,
        bundledVersion: bundledSource.manifest.version,
      });
      await this.#seedBundledPluginFromSource(sourceFolder, existing.id, false, true);
      if (existing.enabled) {
        await this.runtime.reloadPlugin(existing.id);
      }
    } catch (error) {
      this.#log("warn", "Failed to restore bundled copy after marketplace disable; disabling overlay.", {
        pluginId: existing.id,
        reason: safeError(error),
      });
      this.stateStore.upsertRecord({ ...existing, enabled: false, catalogDisabled: true });
      if (existing.enabled) {
        await this.runtime.reloadPlugin(existing.id);
      }
    }
  }

  #readManifest(record: PluginStateRecord): Promise<OpenPetsPluginManifest> {
    return readSafePluginManifest({ installPath: record.installPath, manifestPath: record.manifestPath, allowedPluginRoots: this.allowedPluginRoots.filter((root) => existsSync(root)), maxManifestBytes: this.#maxManifestBytes, expectedId: record.id, expectedVersion: record.version });
  }

  async #error(error: string): Promise<PluginServiceResult> {
    return { ok: false, error, snapshot: await this.getSnapshot() };
  }

  async #soundError(error: string): Promise<PluginConfigSoundPickResult> {
    return { ok: false, error, snapshot: await this.getSnapshot() };
  }

  #ensureRoots(): void {
    for (const root of this.allowedPluginRoots) mkdirSync(root, { recursive: true });
  }

  #findBundledSourceFolder(id: string): string | null {
    for (const root of this.#bundledPluginSourceDirs) {
      const candidate = join(root, id);
      if (existsSync(join(candidate, OPENPETS_PLUGIN_MANIFEST_FILENAME))) return candidate;
    }
    return null;
  }

  async #resolveCompatibleUpdateCandidate(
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
    if (!pluginCompatibilityReason(entry, this.currentAppVersion)) {
      return { kind: "candidate", entry };
    }

    // Latest catalog entry requires a newer OpenPets version; check release history for an intermediate compatible release.
    try {
      const detail = await this.getMarketplacePlugin(record.id);
      const compatible = [...detail.releases]
        .filter((release) => {
          return !isEntryDisabled(release)
            && !isEntryDeprecated(release)
            && !pluginCompatibilityReason(release, this.currentAppVersion)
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

  async #applyBackgroundPluginUpdate(
    id: string,
    entry: PluginCatalogEntryV2,
    checkedAt: number,
    allowReplacementForWithdrawn = false,
  ): Promise<"updated" | "pending-approval" | "deferred" | "skipped"> {
    if (!this.#userDataPath) {
      return "skipped";
    }
    await this.#settlePluginInstall(id);
    const existing = this.stateStore.getRecord(id);
    if (!existing || existing.source !== "catalog" || this.#backgroundPluginUpdateDisabled(id, allowReplacementForWithdrawn)) {
      return "skipped";
    }
    if (comparePluginVersions(entry.version, existing.version) <= 0) {
      return "skipped";
    }
    if (this.#isPluginBusy?.(id)) {
      this.#recordAvailableVersion(id, entry.version, checkedAt);
      return "deferred";
    }

    const zip = await downloadCatalogPluginZip(entry, this.#fetchImpl ?? this.#catalogOptions?.fetchImpl ?? fetch);
    const preview = await readCatalogPluginManifestFromZip({
      catalogEntry: entry,
      zip,
      maxManifestBytes: this.#maxManifestBytes,
    });
    if (preview.manifest.runtime !== entry.runtime || ("sdkVersion" in preview.manifest && preview.manifest.sdkVersion !== entry.sdkVersion)) {
      throw new Error("Plugin manifest runtime or SDK version mismatch.");
    }
    const incompatible = pluginCompatibilityReason(preview.manifest, this.currentAppVersion);
    if (incompatible) {
      throw new Error(incompatible);
    }

    if (this.#backgroundPluginUpdateDisabled(id, allowReplacementForWithdrawn)) {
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
      this.#recordPendingApproval(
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
      userDataPath: this.#userDataPath,
      catalogEntry: entry,
      zip,
      maxManifestBytes: this.#maxManifestBytes,
    });
    if (this.#backgroundPluginUpdateDisabled(id, allowReplacementForWithdrawn)) {
      await fs.rm(loaded.stagePath, { recursive: true, force: true });
      return "skipped";
    }
    if (this.#isPluginBusy?.(id)) {
      await fs.rm(loaded.stagePath, { recursive: true, force: true }).catch(() => undefined);
      this.#recordAvailableVersion(id, entry.version, checkedAt);
      this.#log("info", "Deferred staged background plugin swap because plugin became busy during download.", {
        pluginId: id,
        version: entry.version,
      });
      return "deferred";
    }
    const enabled = existing.enabled;
    const migration = migratePluginConfig(existing, loaded.manifest);
    try {
      await commitPluginInstall({
        userDataPath: this.#userDataPath,
        id,
        stagePath: loaded.stagePath,
        previous: existing,
        store: this.stateStore,
        onCleanupWarning: (error) => {
          this.#log("warn", "Committed plugin cleanup deferred.", { pluginId: id, reason: safeDetailedError(error) });
        },
        activate: async () => {
          if (this.#backgroundPluginUpdateDisabled(id, allowReplacementForWithdrawn)) {
            throw new PluginCatalogDisabledDuringUpdateError();
          }
          if (enabled && this.#isPluginBusy?.(id)) {
            throw new PluginDeferredBusyError();
          }
          this.stateStore.upsertRecord({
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
            await this.runtime.reloadPlugin(id);
            if (this.#backgroundPluginUpdateDisabled(id, allowReplacementForWithdrawn)) {
              await this.runtime.suspendPlugin(id);
              throw new PluginCatalogDisabledDuringUpdateError();
            }
            if (!this.runtime.isPluginActive(id, loaded.manifest.version)) {
              throw new Error("Plugin activation failed.");
            }
          }
        },
      });
      if (migration.decision) {
        this.#log("info", "Plugin config migrated.", { pluginId: id, decision: migration.decision });
      }
      this.#log("info", "Background plugin auto-update succeeded.", {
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
        this.#recordAvailableVersion(id, entry.version, checkedAt);
        this.#log("info", "Deferred background plugin commit because plugin became busy before reload.", {
          pluginId: id,
          version: entry.version,
        });
        return "deferred";
      }
      await this.runtime.suspendPlugin(id);
      if (existing.enabled && !this.#backgroundPluginUpdateDisabled(id) &&
          this.stateStore.getRecord(id)?.version === existing.version) {
        await this.runtime.reloadPlugin(id);
      }
      throw error;
    }
  }

  #recordPendingApproval(
    id: string,
    version: string,
    addedPermissions: readonly PluginPermission[],
    addedNetworkHosts: readonly string[],
    addedAuthScopes: readonly string[],
    checkedAt: number,
  ): void {
    const existing = this.stateStore.getRecord(id);
    if (!existing) return;
    const iso = new Date(checkedAt).toISOString();
    this.stateStore.upsertRecord({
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

  #recordAvailableVersion(id: string, version: string, checkedAt: number): void {
    const existing = this.stateStore.getRecord(id);
    if (!existing) return;
    const iso = new Date(checkedAt).toISOString();
    this.stateStore.upsertRecord({
      ...existing,
      update: {
        availableVersion: version,
        checkedAt: iso,
        ...(existing.update?.catalogUrl ? { catalogUrl: existing.update.catalogUrl } : {}),
      },
    });
  }

  #clearStaleUpdateMetadata(record: PluginStateRecord): void {
    if (!record.update?.pendingApproval && !record.update?.availableVersion) {
      return;
    }
    const existing = this.stateStore.getRecord(record.id);
    if (!existing) return;
    this.stateStore.upsertRecord({
      ...existing,
      update: existing.update?.checkedAt ? { checkedAt: existing.update.checkedAt } : undefined,
    });
  }

  async #recoverFailedBundledOverlaysAfterStart(): Promise<void> {
    if (!this.#userDataPath) return;
    for (const id of bundledOfficialPluginIds) {
      const record = this.stateStore.getRecord(id);
      if (!record || record.source !== "catalog" || !record.bundled || !record.enabled) {
        continue;
      }
      if (this.runtime.isPluginActive(id, record.version) && !record.brokenReason) {
        continue;
      }
      const sourceFolder = this.#findBundledSourceFolder(id);
      if (!sourceFolder) {
        continue;
      }
      try {
        const bundledSource = await readLocalPluginSourceManifest({
          sourceFolder,
          maxManifestBytes: this.#maxManifestBytes,
        });
        const isOverlay = comparePluginVersions(record.version, bundledSource.manifest.version) > 0;
        if (!isOverlay && comparePluginVersions(record.version, bundledSource.manifest.version) !== 0) {
          continue;
        }
        this.#log("warn", "Bundled plugin failed to start; restoring and starting immutable bundled copy.", {
          pluginId: id,
          installedVersion: record.version,
          bundledVersion: bundledSource.manifest.version,
          brokenReason: record.brokenReason,
        });
        await this.#seedBundledPluginFromSource(sourceFolder, id, false, true);
        await this.runtime.reloadPlugin(id);
        if (isOverlay) {
          this.#onOverlayReverted?.(id, record.version, record.brokenReason ?? "Bundled plugin overlay failed to start.");
        }
      } catch (error) {
        this.#log("warn", "Failed to recover broken bundled plugin overlay after startup.", {
          pluginId: id,
          reason: safeError(error),
        });
      }
    }
  }

  async #seedBundledPluginFromSource(
    sourceFolder: string,
    expectedId: string,
    initialSeeding: boolean,
    forceRestoreBundled = false,
  ): Promise<void> {
    if (!this.#userDataPath) return;
    const source = await readLocalPluginSourceManifest({ sourceFolder, maxManifestBytes: this.#maxManifestBytes });
    if (source.manifest.id !== expectedId) throw new Error("Bundled plugin id mismatch.");
    const incompatible = pluginCompatibilityReason(source.manifest, this.currentAppVersion);
    if (incompatible) throw new Error(incompatible);

    const existingBeforeSeed = this.stateStore.getRecord(source.manifest.id);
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
          await this.#readManifest(existingBeforeSeed);
          const overlayPackage = await readLocalPluginSourceManifest({
            sourceFolder: existingBeforeSeed.installPath,
            maxManifestBytes: this.#maxManifestBytes,
          });
          if (
            overlayPackage.manifest.id !== expectedId
            || overlayPackage.manifest.version !== existingBeforeSeed.version
            || pluginCompatibilityReason(overlayPackage.manifest, this.currentAppVersion)
          ) {
            throw new Error("Overlay package metadata mismatch or incompatible.");
          }
          overlayValidOnDisk = true;
        } catch (error) {
          this.#log("warn", "Bundled plugin overlay failed validation; restoring immutable bundled copy.", {
            pluginId: source.manifest.id,
            overlayVersion: existingBeforeSeed.version,
            bundledVersion: source.manifest.version,
            reason: safeError(error),
          });
        }
      } else if (versionDelta === 0 && existingBeforeSeed.bundled === true) {
        try {
          const existingManifest = await this.#readManifest(existingBeforeSeed);
          if (!pluginCompatibilityReason(existingManifest, this.currentAppVersion)) {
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
        this.stateStore.upsertRecord({ ...existingBeforeSeed, bundled: true });
      }
      this.#log("info", "Keeping newer marketplace overlay for bundled official plugin.", {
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
      this.#log("debug", "Skipping bundled seed because another lane owns this plugin.", {
        pluginId: source.manifest.id,
        source: existingBeforeSeed?.source,
      });
      return;
    }
    await this.#settlePluginInstall(expectedId);
    const root = join(this.#userDataPath, "plugins");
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
      await readSafePluginManifest({ installPath: tempPath, manifestPath: join(tempPath, OPENPETS_PLUGIN_MANIFEST_FILENAME), allowedPluginRoots: [root], maxManifestBytes: this.#maxManifestBytes, expectedId: source.manifest.id, expectedVersion: source.manifest.version });
      await replaceInstallDirectory(root, installPath, tempPath);
    } finally { await fs.rm(tempPath, { recursive: true, force: true }).catch(() => undefined); }
    await readSafePluginManifest({ installPath, manifestPath, allowedPluginRoots: [root], maxManifestBytes: this.#maxManifestBytes, expectedId: source.manifest.id, expectedVersion: source.manifest.version });
    const networkHosts = "network" in source.manifest ? source.manifest.network?.hosts : undefined;
    const authScopes = effectivePluginAuthScopeEntries(source.manifest);
    const existing = this.stateStore.getRecord(source.manifest.id);
    const migration = migratePluginConfig(existing, source.manifest);
    this.stateStore.upsertRecord({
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
    if (migration.decision) this.#log("info", "Plugin config migrated.", { pluginId: source.manifest.id, decision: migration.decision });
  }

  #log(level: PluginLogLevel, message: string, fields?: Record<string, unknown>): void {
    const runtime = this.runtime as unknown as { log?: (level: PluginLogLevel, message: string, fields?: Record<string, unknown>) => void };
    runtime.log?.(level, message, fields);
  }
}

let appPluginService: PluginService | null = null;

export function initializePluginService(userDataPath: string, petApi: PluginPetApi, currentAppVersion = "0.0.0", jsHost?: PluginJsHost, runtimeLogger?: (level: PluginLogLevel, message: string, fields?: Record<string, unknown>) => void, disableCatalog?: boolean, bundledPluginSourceDirs: readonly string[] = [], seedBundledPlugins = true, capabilities?: PluginHostCapabilities, onPluginRuntimeError?: PluginRuntimeOptions["onPluginRuntimeError"], onLocalPluginSourceLoaded?: (sourcePath: string) => void, onLocalPluginSourceRemoved?: (sourcePath: string) => void, applyFreshInstallDefaults = true, onPluginStateChanged?: (pluginId: string) => void, onPluginOverviewChanged?: (pluginId: string) => void): PluginService {
  appPluginService = new PluginService({ userDataPath, petApi, currentAppVersion, jsHost, runtimeLogger, disableCatalog, bundledPluginSourceDirs, seedBundledPlugins, capabilities, onPluginRuntimeError, onLocalPluginSourceLoaded, onLocalPluginSourceRemoved, applyFreshInstallDefaults, onPluginStateChanged, onPluginOverviewChanged });
  return appPluginService;
}

export type PluginCommandMenuItem = { readonly pluginId: string; readonly pluginName: string; readonly pluginIconDataUrl?: string; readonly commandId: string; readonly commandTitle: string; readonly form?: PluginCommand["form"]; readonly placement?: "top" | "submenu"; readonly priority?: number; readonly featured?: boolean };
export type PluginDynamicMenuItem = { readonly pluginId: string; readonly pluginName: string; readonly pluginIconDataUrl?: string; readonly itemId: string; readonly title: string; readonly enabled?: boolean; readonly checked?: boolean };

/** Resolve `$t:` references in a command form's field labels and submit label against the owning plugin's catalogs. */
function resolveCommandFormText(pluginId: string, form: PluginCommand["form"]): PluginCommand["form"] {
  if (!form) return form;
  return {
    ...form,
    submitLabel: resolvePluginText(pluginId, form.submitLabel),
    fields: form.fields.map((field) => ({
      ...field,
      label: resolvePluginText(pluginId, field.label) ?? field.label,
      options: field.options?.map((option) => ({ ...option, label: resolvePluginText(pluginId, option.label) ?? option.label })),
    })),
  };
}

/** Resolve `$t:` references in command titles/descriptions/forms for Control Center snapshots and pet menus. */
function resolveCommandText(pluginId: string, command: PluginCommand): PluginCommand {
  return {
    ...command,
    title: resolvePluginText(pluginId, command.title) ?? command.title,
    description: resolvePluginText(pluginId, command.description),
    form: resolveCommandFormText(pluginId, command.form),
  };
}

/** The pet menu must expose every installed plugin; callers can still pass a cap for constrained surfaces. */
export async function getDefaultPetPluginCommands(maxPlugins = Number.POSITIVE_INFINITY, maxCommandsPerPlugin = 8): Promise<PluginCommandMenuItem[]> {
  if (!appPluginService) return [];
  const snapshot = await appPluginService.getSnapshot();
  return snapshot.plugins.filter((plugin) => plugin.enabled && !plugin.brokenReason && plugin.commands && plugin.commands.length > 0)
    .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id) || a.id.localeCompare(b.id)).slice(0, maxPlugins)
    .flatMap((plugin) => [...(plugin.commands ?? [])].slice(0, maxCommandsPerPlugin).map((command) => ({ pluginId: plugin.id, pluginName: resolvePluginText(plugin.id, plugin.name) ?? plugin.id, pluginIconDataUrl: plugin.iconDataUrl, commandId: command.id, commandTitle: command.title, form: command.form, placement: command.placement, priority: command.priority, featured: command.featured })));
}

export async function getDefaultPetPluginMenuItems(maxPlugins = Number.POSITIVE_INFINITY, maxItemsPerPlugin = 8): Promise<PluginDynamicMenuItem[]> {
  if (!appPluginService) return [];
  const snapshot = await appPluginService.getSnapshot();
  return snapshot.plugins.filter((plugin) => plugin.enabled && !plugin.brokenReason)
    .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id) || a.id.localeCompare(b.id)).slice(0, maxPlugins)
    .flatMap((plugin) => {
      const items = appPluginService!.runtime.getPluginState(plugin.id).menuItems ?? [];
      return [...items].slice(0, maxItemsPerPlugin).map((item) => ({ pluginId: plugin.id, pluginName: resolvePluginText(plugin.id, plugin.name) ?? plugin.id, pluginIconDataUrl: plugin.iconDataUrl, itemId: item.id, title: resolvePluginText(plugin.id, item.title) ?? item.title, enabled: item.enabled, checked: item.checked }));
    });
}

export async function executeDefaultPetPluginCommand(pluginId: string, commandId: string, args?: Record<string, unknown>): Promise<void> {
  if (!appPluginService) return;
  await appPluginService.executeCommand(pluginId, commandId, args);
}

export async function executeDefaultPetPluginMenuSelect(pluginId: string, itemId: string): Promise<void> {
  if (!appPluginService) return;
  await appPluginService.runtime.executeMenuSelect(pluginId, itemId);
}

export async function stopPluginService(): Promise<void> {
  await appPluginService?.stop();
}

export function getPluginService(): PluginService {
  if (!appPluginService) throw new Error("Plugin service is not initialized.");
  return appPluginService;
}

export function setPluginServiceForTests(service: PluginService | null): void {
  appPluginService = service;
}

function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Plugin manifest is unavailable.";
  return redactErrorPaths(message).slice(0, 240) || "Plugin install failed.";
}

function redactErrorPaths(message: string): string {
  return message
    .replace(/'\/[^"]*?'/g, "[path]")
    .replace(/"\/[^"]*?"/g, "[path]")
    .replace(/(?:[A-Za-z]:\\|\/)[^\s,)]+/g, "[path]");
}

function resolvePermissionDialogManifest(manifest: OpenPetsPluginManifest, files?: ReadonlyMap<string, Buffer>, catalogName?: string, catalogDescription?: string): OpenPetsPluginManifest {
  const locales = readEnglishLocaleCatalog(files);
  return {
    ...manifest,
    name: catalogName ?? resolveManifestText(manifest.name, locales) ?? manifest.id,
    description: catalogDescription ?? resolveManifestText(manifest.description, locales) ?? manifest.description,
  };
}

function resolveManifestText(value: string | undefined, locales: Record<string, string>): string | undefined {
  if (!value) return undefined;
  if (!value.startsWith("$t:")) return value;
  return locales[value.slice(3)];
}

function readEnglishLocaleCatalog(files?: ReadonlyMap<string, Buffer>): Record<string, string> {
  const bytes = files?.get("locales/en.json");
  if (!bytes) return {};
  try { return flattenLocaleCatalog(JSON.parse(bytes.toString("utf8")) as unknown); }
  catch { return {}; }
}

function flattenLocaleCatalog(value: unknown, prefix = ""): Record<string, string> {
  if (!isRecord(value)) return {};
  const output: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (isRecord(entry)) Object.assign(output, flattenLocaleCatalog(entry, nextKey));
    else if (typeof entry === "string") output[nextKey] = entry;
  }
  return output;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeDetailedError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (!message || looksPathLike(message)) return safeError(error);
  return message.slice(0, 220);
}

function safeUrlHost(value: string): string | undefined {
  try { return new URL(value).hostname; }
  catch { return undefined; }
}

const pluginSvgIconDataUrlMaxBytes = 64 * 1024;
const pluginRasterIconDataUrlMaxBytes = 256 * 1024;
const pluginIconDataUrlCache = new Map<string, string>();
const maxPluginIconDataUrlCacheEntries = 128;

function iconMimeForRelPath(relPath: string): { readonly mime: string; readonly maxBytes: number } | undefined {
  const lower = relPath.toLowerCase();
  if (lower.endsWith(".svg")) return { mime: "image/svg+xml", maxBytes: pluginSvgIconDataUrlMaxBytes };
  if (lower.endsWith(".png")) return { mime: "image/png", maxBytes: pluginRasterIconDataUrlMaxBytes };
  if (lower.endsWith(".webp")) return { mime: "image/webp", maxBytes: pluginRasterIconDataUrlMaxBytes };
  return undefined;
}

async function readManifestMtimeRev(manifestPath: string): Promise<string | undefined> {
  try {
    const stat = await fs.stat(manifestPath);
    return String(Math.trunc(stat.mtimeMs));
  } catch {
    return undefined;
  }
}

async function readPluginIconDataUrl(manifest: OpenPetsPluginManifest, installPath: string): Promise<string | undefined> {
  if (manifest.manifestVersion !== 3 || manifest.runtime !== "javascript") return undefined;
  const icons = manifest.assets?.icons ?? {};
  const iconName = choosePluginIconAssetName(manifest.id, manifest.icon, icons, manifest.cardIcon);
  if (!iconName) return undefined;
  const relPath = icons[iconName];
  if (!relPath) return undefined;
  const format = iconMimeForRelPath(relPath);
  if (!format) return undefined;
  try {
    const iconPath = resolveDeclaredAssetPath(manifest, installPath, "icons", iconName);
    const stat = await fs.stat(iconPath);
    if (!stat.isFile() || stat.size <= 0 || stat.size > format.maxBytes) return undefined;
    const cacheKey = `${iconPath}:${stat.size}:${Math.trunc(stat.mtimeMs)}`;
    const cached = pluginIconDataUrlCache.get(cacheKey);
    if (cached) {
      pluginIconDataUrlCache.delete(cacheKey);
      pluginIconDataUrlCache.set(cacheKey, cached);
      return cached;
    }
    const bytes = await fs.readFile(iconPath);
    if (bytes.byteLength <= 0 || bytes.byteLength > format.maxBytes) return undefined;
    const dataUrl = `data:${format.mime};base64,${bytes.toString("base64")}`;
    if (pluginIconDataUrlCache.size >= maxPluginIconDataUrlCacheEntries) {
      const oldest = pluginIconDataUrlCache.keys().next().value;
      if (oldest) pluginIconDataUrlCache.delete(oldest);
    }
    pluginIconDataUrlCache.set(cacheKey, dataUrl);
    return dataUrl;
  } catch {
    return undefined;
  }
}

function choosePluginIconAssetName(
  pluginId: string,
  manifestIcon: PluginIcon | undefined,
  icons: Record<string, string>,
  cardIcon?: string,
): string | undefined {
  if (cardIcon && typeof icons[cardIcon] === "string" && iconMimeForRelPath(icons[cardIcon])) {
    return cardIcon;
  }
  const names = Object.keys(icons)
    .filter((name) => typeof icons[name] === "string" && iconMimeForRelPath(icons[name]) !== undefined)
    .sort((a, b) => a.localeCompare(b));
  if (names.length === 0) return undefined;
  if (names.length === 1) return names[0];
  const tail = pluginId.split(".").at(-1)?.toLowerCase();
  const manifestIconName = manifestIcon?.toLowerCase();
  return names.find((name) => name.toLowerCase() === tail)
    ?? names.find((name) => name.toLowerCase() === manifestIconName)
    ?? names.find((name) => tail && name.toLowerCase().includes(tail))
    ?? names.find((name) => manifestIconName && name.toLowerCase().includes(manifestIconName))
    ?? names[0];
}

function safeSoundError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Plugin sound import failed.";
  if (/format is not supported|unsupported format|unsupported audio/i.test(message)) return "Plugin sound format is not supported.";
  if (/too large|size/i.test(message)) return "Plugin sound file is too large.";
  if (/missing|not found|ENOENT/i.test(message)) return "Plugin sound file is missing.";
  if (/permission|EACCES|EPERM/i.test(message)) return "Plugin sound file cannot be read.";
  if (looksPathLike(message)) return "Plugin sound import failed.";
  return message.slice(0, 160) || "Plugin sound import failed.";
}

function safeCommandError(error: unknown, pluginId: string): string {
  const message = error instanceof Error ? error.message : "Plugin command failed.";
  if (looksPathLike(message)) return "Plugin command failed. Check logs for details.";
  return message.replace(/\$t:([A-Za-z0-9._:-]+)/g, (_match, key: string) => resolvePluginText(pluginId, `$t:${key}`) ?? key).slice(0, 180) || "Plugin command failed.";
}

function sanitizePluginUiMessage(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (looksPathLike(value)) return "Plugin needs attention. Check logs for details.";
  return value;
}

function looksPathLike(value: string): boolean {
  return /(?:[A-Za-z]:\\|\/[^\s]+|\\[^\s]+|file:\/\/|ENOENT|EACCES|EPERM)/.test(value);
}

/** Resolve `$t:` references in a config field's display strings (label/description/options/nested itemSchema). */
function resolveConfigFieldText(pluginId: string, field: PluginConfigField): PluginConfigField {
  return {
    ...field,
    label: resolvePluginText(pluginId, field.label),
    description: resolvePluginText(pluginId, field.description),
    options: field.options?.map((option) => ({ ...option, label: resolvePluginText(pluginId, option.label) ?? option.label })),
    itemSchema: field.itemSchema ? Object.fromEntries(Object.entries(field.itemSchema).map(([key, sub]) => [key, resolveConfigFieldText(pluginId, sub)])) : field.itemSchema,
  };
}

function resolveConfigValueText(pluginId: string, config: PluginConfig): PluginConfig {
  return Object.fromEntries(Object.entries(config).map(([key, value]) => [key, typeof value === "string" ? resolvePluginText(pluginId, value) ?? value : value]));
}

/** Walk a manifest's `configSchema`, resolving every `$t:` display string against the plugin's catalogs. */
function resolveConfigSchemaText(pluginId: string, schema: OpenPetsPluginManifest["configSchema"]): OpenPetsPluginManifest["configSchema"] {
  if (!schema) return schema;
  return Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, resolveConfigFieldText(pluginId, field)]));
}

export function getSafeSpritePreviews(manifest: OpenPetsPluginManifest, cacheBustRev?: string): SafePluginRecord["spritePreviews"] {
  if (manifest.runtime !== "javascript" || manifest.manifestVersion !== 3) return undefined;
  const revQuery = cacheBustRev ? `&rev=${encodeURIComponent(cacheBustRev)}` : "";
  return Object.fromEntries(Object.entries(manifest.assets?.sprites ?? {}).map(([name, sprite]) => [name, {
    url: `openpets-plugin-asset://${encodeURIComponent(manifest.id)}/sprites/${encodeURIComponent(name)}?v=${encodeURIComponent(manifest.version)}${revQuery}`,
    frameWidth: sprite.frameWidth,
    frameHeight: sprite.frameHeight,
    frames: sprite.frames,
    durationMs: sprite.durationMs,
  }]));
}

function isPermissionSubset(next: readonly PluginPermission[], approved: readonly PluginPermission[]): boolean {
  const approvedSet = new Set(approved);
  return next.every((permission) => approvedSet.has(permission));
}

function isStringSubset(next: readonly string[], approved: readonly string[]): boolean {
  const approvedSet = new Set(approved);
  return next.every((value) => approvedSet.has(value));
}

function isUnderPath(child: string, parent: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function isMissingPluginInstall(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "ENOENT";
}

function isExpectedMissingPluginInstallPath(userDataPath: string, id: string, installPath: string, source: PluginSource): boolean {
  const root = resolve(userDataPath, source === "catalog" ? "plugins" : "plugins-dev");
  return resolve(installPath) === resolve(root, id);
}

async function ensureRealDirectory(path: string): Promise<void> {
  await fs.mkdir(path, { recursive: true });
  const stat = await fs.lstat(path);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Plugin directory is invalid.");
}

async function replaceInstallDirectory(root: string, installPath: string, tempPath: string): Promise<void> {
  const backupPath = join(root, `.bak-bundled-${process.pid}-${Date.now()}`);
  let hadExisting = false;
  try {
    await ensureRealDirectory(tempPath);
    try { await ensureRealDirectory(installPath); hadExisting = true; }
    catch (error) { if (getErrorCode(error) !== "ENOENT") throw error; }
    if (hadExisting) await fs.rename(installPath, backupPath);
    await fs.rename(tempPath, installPath);
    await fs.rm(backupPath, { recursive: true, force: true });
  } catch (error) {
    await fs.rm(installPath, { recursive: true, force: true }).catch(() => undefined);
    if (hadExisting) await fs.rename(backupPath, installPath).catch(() => undefined);
    throw error;
  }
}

function getErrorCode(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error ? (error as { code?: unknown }).code : undefined;
}

function isEntryDisabled(entry: object): boolean { return "disabled" in entry && entry.disabled === true; }
function isEntryDeprecated(entry: object): boolean { return "deprecated" in entry && entry.deprecated === true; }
function getStatusReason(entry: object): string | undefined { return "statusReason" in entry && typeof entry.statusReason === "string" ? entry.statusReason : undefined; }
function getSdkVersion(entry: object): string | undefined { return "sdkVersion" in entry && typeof entry.sdkVersion === "string" ? entry.sdkVersion : undefined; }

async function defaultOpenDialog(): Promise<{ canceled: boolean; filePaths: string[] }> {
  const { dialog } = await import("electron");
  return dialog.showOpenDialog({ properties: ["openDirectory"] });
}

async function defaultSoundOpenDialog(options?: unknown): Promise<{ canceled: boolean; filePaths: string[] }> {
  const { dialog } = await import("electron");
  return dialog.showOpenDialog(isDialogOptions(options) ? options : { properties: ["openFile"], filters: [{ name: "Audio", extensions: ["ogg", "mp3", "wav"] }] });
}

function isDialogOptions(value: unknown): value is OpenDialogOptions {
  return typeof value === "object" && value !== null;
}

function isLocalNetworkHost(host: string): boolean {
  if (typeof host !== "string") return false;
  const hostname = host.split(":")[0]?.toLowerCase() ?? "";
  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "::1") return true;
  const parts = hostname.split(".");
  if (parts.length !== 4) return false;
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : NaN));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = octets;
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

export function formatPermissionDialogDetail(manifest: OpenPetsPluginManifest): string {
  const permissions = manifest.permissions.length === 0 ? "No permissions" : manifest.permissions.join(", ");
  const detailLines = [`Permissions: ${permissions}`];

  const hasNetworkPermission = manifest.permissions.some((permission) => permission === "network" || permission === "network:write" || permission === "network:local");
  const declaredHosts = "network" in manifest && Array.isArray(manifest.network?.hosts) ? manifest.network.hosts : undefined;
  const hasNetworkAccess = hasNetworkPermission || (declaredHosts !== undefined && declaredHosts.length > 0);

  if (hasNetworkAccess) {
    const endpointsText = declaredHosts && declaredHosts.length > 0 ? declaredHosts.join(", ") : "None declared";
    detailLines.push(`Network endpoints: ${endpointsText}`);
  }

  const hasLocalNetwork = manifest.permissions.includes("network:local") || (declaredHosts?.some((host) => isLocalNetworkHost(host)) ?? false);
  if (hasLocalNetwork) {
    detailLines.push("Local network access: Allows connections to local or loopback services.");
  }

  const effectiveAuthScopes = effectivePluginAuthScopeEntries(manifest);
  if (effectiveAuthScopes && effectiveAuthScopes.length > 0) {
    detailLines.push(`OAuth scopes: ${effectiveAuthScopes.join(", ")}`);
  }

  return detailLines.join("\n");
}

const maxPluginReadmeBytes = 32 * 1024;

async function readPluginReadme(installPath: string): Promise<string | undefined> {
  const readmePath = join(installPath, "README.md");
  try {
    const stat = await fs.lstat(readmePath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size === 0 || stat.size > maxPluginReadmeBytes) {
      return undefined;
    }
    const content = (await fs.readFile(readmePath, "utf8")).trim();
    return content || undefined;
  } catch {
    return undefined;
  }
}

export async function defaultConfirmPermissions(manifest: OpenPetsPluginManifest): Promise<boolean> {
  const { dialog } = await import("electron");
  const name = resolvePluginText(manifest.id, manifest.name) ?? (manifest.name.startsWith("$t:") ? manifest.id : manifest.name);
  const detail = formatPermissionDialogDetail(manifest);
  const result = await dialog.showMessageBox({ type: "question", buttons: ["Load plugin", "Cancel"], defaultId: 0, cancelId: 1, title: "Load OpenPets plugin?", message: `Load ${name}?`, detail });
  return result.response === 0;
}
