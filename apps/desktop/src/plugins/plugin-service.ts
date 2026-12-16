import { mkdirSync, promises as fs } from "node:fs";
import { basename, extname, join } from "node:path";

import type { PluginUpdateLaneSnapshot } from "../updates/update-coordinator-core.js";
import { throttleRepeatedPluginFailures } from "./plugin-failure-throttle-core.js";
import type { PluginAssistantCapability, PluginAssistantCapabilityExecutionOutcome, PluginAssistantCapabilityHandle } from "./plugin-sdk-assistant.js";
import type { PluginCommand, PluginHostCapabilities, PluginLogLevel } from "./plugin-sdk-bridge.js";
import type { PluginOverview } from "./plugin-sdk-overview.js";
import { JsonPluginStorageStore } from "./plugin-storage-store.js";
import {
  recoverFailedBundledOverlaysAfterStart,
  revertDisabledBundledOverlay,
  seedBundledPlugins,
  type PluginBundledSeederContext,
} from "./plugin-bundled-seeder.js";
import { getPluginCatalog, type PluginCatalogOptions } from "./plugin-catalog.js";
import {
  checkAndApplyPluginUpdates,
  installOrUpdateCatalog,
  updateCatalogMetadata,
  type PluginCatalogUpdaterContext,
} from "./plugin-catalog-updater.js";
import { validatePluginConfigReplacement } from "./plugin-config.js";
import { ensureLoaded as ensurePluginLocales, resolvePluginText } from "./plugin-i18n.js";
import { recoverPluginInstallTransactions, settlePluginInstallTransactionsForId } from "./plugin-install-transaction.js";
import type { PluginJsHost } from "./plugin-js-host.js";
import {
  loadLocalPath,
  loadLocalRoots,
  stopLocalOverrideRecord,
  type PluginLocalInstallerContext,
} from "./plugin-local-installer.js";
import {
  comparePluginVersions,
  pluginCompatibilityReason,
  type OpenPetsPluginManifest,
} from "./plugin-manifest.js";
import { getMarketplacePlugin, getMarketplacePlugins, type MarketplaceQuery } from "./plugin-marketplace.js";
import { resolveSafePluginInstallDir } from "./plugin-package.js";
import type { PluginPetApi } from "./plugin-pet-api.js";
import { PluginRuntime, type PluginRuntimeOptions, type PluginRuntimeScheduler } from "./plugin-runtime.js";
import {
  buildSafePluginRecord,
  getSdkVersion,
  getStatusReason,
  isEntryDeprecated,
  isEntryDisabled,
  isExpectedMissingPluginInstallPath,
  isMissingPluginInstall,
  readInstalledPluginManifest,
  safeDetailedError,
  safeError,
  safeSoundError,
  safeCommandError,
  type DevPluginLoadResult,
  type PluginBackgroundUpdateOptions,
  type PluginCatalogSnapshot,
  type PluginConfigSoundPickResult,
  type PluginFolderDialog,
  type PluginLogFn,
  type PluginOverviewActionResult,
  type PluginPermissionDialog,
  type PluginServiceResult,
  type PluginServiceSnapshot,
  type SafeCatalogPluginRecord,
  type SafePluginRecord,
} from "./plugin-service-helpers.js";
import { PluginStateStore, type PluginStateRecord } from "./plugin-state.js";

export { bundledOfficialPluginIds } from "./bundled-plugins.js";
export { formatPermissionDialogDetail, getSafeSpritePreviews } from "./plugin-service-helpers.js";
export type {
  DevPluginLoadResult,
  PluginBackgroundUpdateOptions,
  PluginCatalogSnapshot,
  PluginConfigSoundPickResult,
  PluginFolderDialog,
  PluginOverviewActionResult,
  PluginPermissionDialog,
  PluginServiceResult,
  PluginServiceSnapshot,
  SafeCatalogPluginRecord,
  SafePluginRecord,
};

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
  readonly #runtimeLogger?: PluginLogFn;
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
    this.#runtimeLogger = options.runtimeLogger;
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
      await recoverFailedBundledOverlaysAfterStart(this.#bundledSeederContext());
    }
  }

  async seedBundledPlugins(): Promise<void> {
    await seedBundledPlugins(this.#bundledSeederContext());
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
    if (!record) {
      this.#log("warn", "Plugin config sound pick unavailable.", { pluginId: id, reason: "not-installed" });
      return this.#soundError("Plugin is not installed.");
    }
    let manifest: OpenPetsPluginManifest;
    try {
      manifest = await this.#readManifest(record);
    } catch {
      this.#log("warn", "Plugin config sound pick unavailable.", { pluginId: id, reason: "manifest-unavailable" });
      return this.#soundError("Plugin manifest is unavailable.");
    }
    if (!Object.values(manifest.configSchema ?? {}).some((field) => field.type === "sound")) {
      this.#log("warn", "Plugin config sound pick unavailable.", { pluginId: id, reason: "no-sound-field" });
      return this.#soundError("Plugin does not declare a sound config field.");
    }
    const importer = this.#capabilities?.audio.importUserSoundFromPath;
    if (!importer) {
      this.#log("warn", "Plugin config sound pick unavailable.", { pluginId: id, reason: "importer-unavailable" });
      return this.#soundError("Plugin sound import is unavailable.");
    }
    const picker = this.#showSoundOpenDialog ?? this.#showOpenDialog;
    if (!picker) {
      this.#log("warn", "Plugin config sound pick unavailable.", { pluginId: id, reason: "picker-unavailable" });
      return this.#soundError("Plugin sound picker is unavailable.");
    }
    this.#log("debug", "Plugin config sound picker opened.", { pluginId: id });
    const selection = await picker({ properties: ["openFile"], filters: [{ name: "Audio", extensions: ["ogg", "mp3", "wav"] }] });
    if (selection.canceled || selection.filePaths.length === 0) {
      this.#log("debug", "Plugin config sound pick canceled.", { pluginId: id, canceled: true });
      return { ok: true, canceled: true, snapshot: await this.getSnapshot() };
    }
    const selectedPath = selection.filePaths[0] ?? "";
    const selectedFields: Record<string, unknown> = { pluginId: id, basename: basename(selectedPath), ext: extname(selectedPath).toLowerCase() };
    try { selectedFields.sizeBytes = (await fs.stat(selectedPath)).size; } catch { selectedFields.reason = "stat-unavailable"; }
    this.#log("debug", "Plugin config sound file selected.", selectedFields);
    try {
      const sound = await importer(record.id, selectedPath);
      this.#log("info", "Plugin config sound import succeeded.", { pluginId: id, soundId: sound.id, name: sound.name });
      return { ok: true, sound, snapshot: await this.getSnapshot() };
    } catch (error) {
      const reason = safeSoundError(error);
      this.#log("warn", "Plugin config sound import failed.", { pluginId: id, reason });
      return this.#soundError(reason);
    }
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
      const updaterCtx = this.#catalogUpdaterContext();
      for (const entry of catalog.plugins) await updateCatalogMetadata(updaterCtx, entry);
      return {
        plugins: catalog.plugins
          .filter((entry) => !isEntryDisabled(entry) && !pluginCompatibilityReason(entry, this.currentAppVersion))
          .map((entry) => {
            const installed = this.stateStore.getRecord(entry.id);
            return {
              id: entry.id,
              name: entry.name,
              version: entry.version,
              description: entry.description,
              runtime: entry.runtime,
              icon: entry.icon,
              iconDataUrl: "iconDataUrl" in entry ? entry.iconDataUrl : undefined,
              sdkVersion: getSdkVersion(entry),
              permissions: entry.permissions,
              installed: installed?.source === "catalog",
              bundled: installed?.bundled || undefined,
              deprecated: isEntryDeprecated(entry) || undefined,
              statusReason: getStatusReason(entry),
              publisherType: "publisherType" in entry ? entry.publisherType : undefined,
            };
          }),
      };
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
    void operation.then(
      () => { if (this.#catalogMutations.get(id) === operation) this.#catalogMutations.delete(id); },
      () => { if (this.#catalogMutations.get(id) === operation) this.#catalogMutations.delete(id); },
    );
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
    return this.#queueCatalogMutation(id, () => installOrUpdateCatalog(this.#catalogUpdaterContext(), id, false, options));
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
    return this.#queueCatalogMutation(id, () => installOrUpdateCatalog(this.#catalogUpdaterContext(), id, true, options));
  }

  async checkAndApplyPluginUpdates(options: PluginBackgroundUpdateOptions): Promise<PluginUpdateLaneSnapshot> {
    return checkAndApplyPluginUpdates(this.#catalogUpdaterContext(), options);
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
      return stopLocalOverrideRecord(this.#localInstallerContext(), record);
    }
    if (record.bundled) return this.#error("Bundled plugins cannot be uninstalled. Disable the plugin instead.");
    let realInstall: string | undefined;
    try {
      realInstall = await resolveSafePluginInstallDir(this.#userDataPath, id, record.installPath, record.source);
    } catch (error) {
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
    try {
      await this.#capabilities?.clearPlugin?.(id);
      await fs.rm(join(this.#userDataPath, "plugin-user-sounds", id), { recursive: true, force: true });
      if (realInstall) await fs.rm(realInstall, { recursive: true, force: true });
      await fs.rm(join(this.#userDataPath, "plugin-storage", `${id}.json`), { force: true });
    } catch (error) {
      return this.#error(safeError(error));
    }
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
      return stopLocalOverrideRecord(this.#localInstallerContext(), record);
    });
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
    const picker = this.#showOpenDialog;
    if (!picker) return this.#error("Local plugin folder picker is unavailable.");
    const selection = await picker();
    if (selection.canceled || selection.filePaths.length === 0) return { ok: true, cancelled: true, snapshot: await this.getSnapshot() };
    return this.loadLocalPath(selection.filePaths[0] ?? "", { autoApprove: false });
  }

  async loadLocalPath(sourceFolder: string, options: { readonly autoApprove?: boolean; readonly fromDevRoot?: boolean } = {}): Promise<PluginServiceResult> {
    return loadLocalPath(this.#localInstallerContext(), sourceFolder, options);
  }

  async loadLocalRoots(rootPaths: readonly string[], options: { readonly autoApprove?: boolean; readonly pruneStale?: boolean } = {}): Promise<readonly DevPluginLoadResult[]> {
    return loadLocalRoots(this.#localInstallerContext(), rootPaths, options);
  }

  #bundledSeederContext(): PluginBundledSeederContext {
    return {
      userDataPath: this.#userDataPath,
      currentAppVersion: this.currentAppVersion,
      maxManifestBytes: this.#maxManifestBytes,
      applyFreshInstallDefaults: this.#applyFreshInstallDefaults,
      bundledPluginSourceDirs: this.#bundledPluginSourceDirs,
      stateStore: this.stateStore,
      isPluginActive: (id, version) => this.runtime.isPluginActive(id, version),
      reloadPlugin: (id) => this.runtime.reloadPlugin(id),
      readManifest: (record) => this.#readManifest(record),
      settlePluginInstall: (id) => this.#settlePluginInstall(id),
      log: (level, message, fields) => this.#log(level, message, fields),
      onOverlayReverted: this.#onOverlayReverted,
    };
  }

  #catalogUpdaterContext(): PluginCatalogUpdaterContext {
    const seederCtx = this.#bundledSeederContext();
    return {
      userDataPath: this.#userDataPath,
      disableCatalog: this.#disableCatalog,
      currentAppVersion: this.currentAppVersion,
      maxManifestBytes: this.#maxManifestBytes,
      catalogOptions: this.#catalogOptions,
      fetchImpl: this.#fetchImpl,
      stateStore: this.stateStore,
      pendingCatalogDisables: this.#pendingCatalogDisables,
      confirmPermissions: this.#confirmPermissions,
      onCatalogStateChanged: this.#onCatalogStateChanged,
      isPluginBusy: this.#isPluginBusy,
      queueCatalogMutation: (id, action) => this.#queueCatalogMutation(id, action),
      settlePluginInstall: (id) => this.#settlePluginInstall(id),
      getMarketplacePlugin: (id) => this.getMarketplacePlugin(id),
      reloadPlugin: (id) => this.runtime.reloadPlugin(id),
      suspendPlugin: (id) => this.runtime.suspendPlugin(id),
      isPluginActive: (id, version) => this.runtime.isPluginActive(id, version),
      revertDisabledBundledOverlay: (existing) => revertDisabledBundledOverlay(seederCtx, existing),
      getSnapshot: () => this.getSnapshot(),
      errorResult: (message) => this.#error(message),
      log: (level, message, fields) => this.#log(level, message, fields),
    };
  }

  #localInstallerContext(): PluginLocalInstallerContext {
    return {
      userDataPath: this.#userDataPath,
      currentAppVersion: this.currentAppVersion,
      maxManifestBytes: this.#maxManifestBytes,
      stateStore: this.stateStore,
      confirmPermissions: this.#confirmPermissions,
      settlePluginInstall: (id) => this.#settlePluginInstall(id),
      reloadPlugin: (id) => this.runtime.reloadPlugin(id),
      clearPluginLogs: (id) => this.runtime.clearPluginLogs?.(id),
      clearPluginCapabilities: (id) => this.#capabilities?.clearPlugin?.(id),
      recordPluginLog: (id, level, source, message, isLocal) => this.runtime.recordPluginLog?.(id, level, source, message, isLocal),
      onLocalPluginSourceLoaded: this.#onLocalPluginSourceLoaded,
      onLocalPluginSourceRemoved: this.#onLocalPluginSourceRemoved,
      onCatalogStateChanged: this.#onCatalogStateChanged,
      queueCatalogMutation: (id, action) => this.#queueCatalogMutation(id, action),
      getSnapshot: () => this.getSnapshot(),
      errorResult: (message) => this.#error(message),
      log: (level, message, fields) => this.#log(level, message, fields),
    };
  }

  #safeRecord(record: PluginStateRecord): Promise<SafePluginRecord> {
    return buildSafePluginRecord({
      record,
      allowedPluginRoots: this.allowedPluginRoots,
      maxManifestBytes: this.#maxManifestBytes,
      currentAppVersion: this.currentAppVersion,
      getRuntimeState: (id) => (
        typeof (this.runtime as unknown as { getPluginState?: unknown }).getPluginState === "function"
          ? this.runtime.getPluginState(id)
          : { commands: [] }
      ),
    });
  }

  #readManifest(record: PluginStateRecord): Promise<OpenPetsPluginManifest> {
    return readInstalledPluginManifest({
      record,
      allowedPluginRoots: this.allowedPluginRoots,
      maxManifestBytes: this.#maxManifestBytes,
    });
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

  #log(level: PluginLogLevel, message: string, fields?: Record<string, unknown>): void {
    if (this.#runtimeLogger) {
      this.#runtimeLogger(level, message, fields);
      return;
    }
    const runtime = this.runtime as unknown as { log?: PluginLogFn };
    runtime.log?.(level, message, fields);
  }
}

let appPluginService: PluginService | null = null;

export function initializePluginService(options: PluginServiceOptions): PluginService {
  appPluginService = new PluginService(options);
  return appPluginService;
}

export type PluginCommandMenuItem = {
  readonly pluginId: string;
  readonly pluginName: string;
  readonly pluginIconDataUrl?: string;
  readonly commandId: string;
  readonly commandTitle: string;
  readonly form?: PluginCommand["form"];
  readonly placement?: "top" | "submenu";
  readonly priority?: number;
  readonly featured?: boolean;
};

export type PluginDynamicMenuItem = {
  readonly pluginId: string;
  readonly pluginName: string;
  readonly pluginIconDataUrl?: string;
  readonly itemId: string;
  readonly title: string;
  readonly enabled?: boolean;
  readonly checked?: boolean;
};

/** The pet menu must expose every installed plugin; callers can still pass a cap for constrained surfaces. */
export async function getDefaultPetPluginCommands(maxPlugins = Number.POSITIVE_INFINITY, maxCommandsPerPlugin = 8): Promise<PluginCommandMenuItem[]> {
  if (!appPluginService) return [];
  const snapshot = await appPluginService.getSnapshot();
  return snapshot.plugins
    .filter((plugin) => plugin.enabled && !plugin.brokenReason && plugin.commands && plugin.commands.length > 0)
    .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id) || a.id.localeCompare(b.id))
    .slice(0, maxPlugins)
    .flatMap((plugin) => [...(plugin.commands ?? [])].slice(0, maxCommandsPerPlugin).map((command) => ({
      pluginId: plugin.id,
      pluginName: resolvePluginText(plugin.id, plugin.name) ?? plugin.id,
      pluginIconDataUrl: plugin.iconDataUrl,
      commandId: command.id,
      commandTitle: command.title,
      form: command.form,
      placement: command.placement,
      priority: command.priority,
      featured: command.featured,
    })));
}

export async function getDefaultPetPluginMenuItems(maxPlugins = Number.POSITIVE_INFINITY, maxItemsPerPlugin = 8): Promise<PluginDynamicMenuItem[]> {
  if (!appPluginService) return [];
  const snapshot = await appPluginService.getSnapshot();
  return snapshot.plugins
    .filter((plugin) => plugin.enabled && !plugin.brokenReason)
    .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id) || a.id.localeCompare(b.id))
    .slice(0, maxPlugins)
    .flatMap((plugin) => {
      const items = appPluginService!.runtime.getPluginState(plugin.id).menuItems ?? [];
      return [...items].slice(0, maxItemsPerPlugin).map((item) => ({
        pluginId: plugin.id,
        pluginName: resolvePluginText(plugin.id, plugin.name) ?? plugin.id,
        pluginIconDataUrl: plugin.iconDataUrl,
        itemId: item.id,
        title: resolvePluginText(plugin.id, item.title) ?? item.title,
        enabled: item.enabled,
        checked: item.checked,
      }));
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
