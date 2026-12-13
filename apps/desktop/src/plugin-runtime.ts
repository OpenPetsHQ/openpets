import { promises as fs } from "node:fs";
import { relative, resolve, sep } from "node:path";

import type { PluginJsHost, PluginJsHostInstance } from "./plugin-js-host.js";
import { loadPluginLocales, registerPluginLocales, unregisterPluginLocales } from "./plugin-i18n.js";
import { defaultMaxPluginManifestBytes, readSafePluginManifest } from "./plugin-manifest-reader.js";
import { pluginCompatibilityReason, type OpenPetsJavascriptPluginManifest } from "./plugin-manifest.js";
import type { PluginPetApi } from "./plugin-pet-api.js";
import { PluginSdkBridge, type PluginHostCapabilities, type PluginLogLevel, type PluginRuntimePublicState, type PluginStorageStore } from "./plugin-sdk-bridge.js";
import type { PluginOverview } from "./plugin-sdk-overview.js";
import { assistantCapabilityFailure, PluginAssistantCapabilityError, type PluginAssistantCapability, type PluginAssistantCapabilityExecutionOutcome, type PluginAssistantCapabilityHandle } from "./plugin-sdk-assistant.js";
import type { PluginInspectorState, PluginLogEntry } from "./plugin-sdk-state.js";
import type { PluginStateRecord, PluginStateStore } from "./plugin-state.js";
import { classifyPluginError, logPluginDiagnostic } from "./plugin-diagnostics.js";

export interface PluginTimerHandle { cancel(): void }
export interface PluginRuntimeScheduler { setTimeout(callback: () => void, delayMs: number): PluginTimerHandle }

export const realPluginRuntimeScheduler: PluginRuntimeScheduler = {
  setTimeout(callback, delayMs) {
    const timeout = setTimeout(callback, delayMs);
    timeout.unref?.();
    return { cancel: () => clearTimeout(timeout) };
  },
};

export type PluginRuntimeOptions = {
  readonly stateStore: PluginStateStore;
  readonly petApi: PluginPetApi;
  readonly scheduler?: PluginRuntimeScheduler;
  readonly allowedPluginRoots: readonly string[];
  readonly maxManifestBytes?: number;
  readonly currentAppVersion?: string;
  readonly jsHost?: PluginJsHost;
  readonly storageStore?: PluginStorageStore;
  readonly logger?: (level: PluginLogLevel, message: string, fields?: Record<string, unknown>) => void;
  readonly capabilities?: PluginHostCapabilities;
  readonly onPluginRuntimeError?: (properties: { readonly plugin_source?: string; readonly plugin_runtime?: string; readonly permission_count?: number; readonly error_code: string }) => void;
  readonly onPluginStateChanged?: (pluginId: string) => void;
  readonly onPluginOverviewChanged?: (pluginId: string) => void;
};

type PluginRuntimeSlot = { generation: number; active: boolean; jsHost?: PluginJsHostInstance };

export class PluginRuntime {
  readonly #stateStore: PluginStateStore;
  readonly #petApi: PluginPetApi;
  readonly #scheduler: PluginRuntimeScheduler;
  readonly #allowedPluginRoots: readonly string[];
  readonly #maxManifestBytes: number;
  readonly #currentAppVersion: string;
  readonly #jsHost?: PluginJsHost;
  readonly #capabilities?: PluginHostCapabilities;
  readonly #sdkBridge: PluginSdkBridge;
  readonly #logger: (level: PluginLogLevel, message: string, fields?: Record<string, unknown>) => void;
  readonly #onPluginRuntimeError?: PluginRuntimeOptions["onPluginRuntimeError"];
  readonly #onPluginStateChanged?: (pluginId: string) => void;
  readonly #slots = new Map<string, PluginRuntimeSlot>();
  readonly #reloads = new Map<string, Promise<void>>();
  #active = false;

  constructor(options: PluginRuntimeOptions) {
    this.#stateStore = options.stateStore;
    this.#petApi = options.petApi;
    this.#scheduler = options.scheduler ?? realPluginRuntimeScheduler;
    this.#allowedPluginRoots = options.allowedPluginRoots;
    this.#maxManifestBytes = options.maxManifestBytes ?? defaultMaxPluginManifestBytes;
    this.#currentAppVersion = options.currentAppVersion ?? "0.0.0";
    this.#jsHost = options.jsHost;
    this.#capabilities = options.capabilities;
    this.#logger = options.logger ?? (() => undefined);
    this.#onPluginRuntimeError = options.onPluginRuntimeError;
    this.#onPluginStateChanged = options.onPluginStateChanged;
    this.#sdkBridge = new PluginSdkBridge({
      stateStore: this.#stateStore,
      petApi: this.#petApi,
      scheduler: this.#scheduler,
      storage: options.storageStore,
      onError: (id, reason) => this.#markBroken(id, reason),
      onOverviewChanged: options.onPluginOverviewChanged,
      logger: this.#logger,
      capabilities: options.capabilities,
    });
  }

  async start(): Promise<void> {
    logPluginDiagnostic(this.#logger, "debug", "plugin runtime start", { phase: "begin" });
    this.#active = true;
    await this.reloadAll();
    logPluginDiagnostic(this.#logger, "debug", "plugin runtime start", { phase: "success" });
  }

  async stop(): Promise<void> {
    logPluginDiagnostic(this.#logger, "debug", "plugin runtime stop", { phase: "begin" });
    this.#active = false;
    const pendingReloads = [...this.#reloads.values()];
    await Promise.all([...this.#slots.keys()].map((id) => this.#cancelPlugin(id)));
    await Promise.all(pendingReloads);
    logPluginDiagnostic(this.#logger, "debug", "plugin runtime stop", { phase: "end" });
  }

  getPluginState(id: string): PluginRuntimePublicState { return this.#sdkBridge.getPublicState(id); }
  getPluginOverview(id: string): PluginOverview | null { return this.#sdkBridge.getOverview(id); }
  getInspectorState(id: string): PluginInspectorState { return this.#sdkBridge.getInspectorState(id); }
  getPluginLogs(id: string, options?: { readonly sinceSeq?: number; readonly limit?: number }): readonly PluginLogEntry[] { return this.#sdkBridge.getLogs(id, options); }
  clearPluginLogs(id: string): void { this.#sdkBridge.clearLogs(id); }
  recordPluginLog(id: string, level: PluginLogLevel, source: "sdk" | "console" | "runtime", message: string, isLocal = false): void {
    this.#sdkBridge.recordLog(id, level, source, message, isLocal);
  }
  executeCommand(id: string, commandId: string, args?: Record<string, unknown>): Promise<void> { return this.#sdkBridge.executeCommand(id, commandId, args); }
  executeOverviewAction(id: string, actionId: string): Promise<void> { return this.#sdkBridge.executeOverviewAction(id, actionId); }
  getAssistantCapabilities(): readonly PluginAssistantCapability[] {
    if (!this.#active) return [];
    const capabilities: PluginAssistantCapability[] = [];
    for (const record of this.#stateStore.listRecords()) {
      const slot = this.#slots.get(record.id);
      if (!slot?.active || !record.enabled || record.catalogDisabled || record.brokenReason) continue;
      capabilities.push(...this.#sdkBridge.getAssistantCapabilities(record.id, slot.generation));
    }
    return capabilities;
  }
  async executeAssistantCapability(handle: PluginAssistantCapabilityHandle, input: unknown): Promise<PluginAssistantCapabilityExecutionOutcome> {
    if (!this.#active) return assistantCapabilityFailure(new PluginAssistantCapabilityError("lifecycle", "inactive_plugin", "Plugin runtime is not active."));
    try {
      return { ok: true, result: await this.#sdkBridge.executeAssistantCapability(handle, input) };
    } catch (error) {
      return assistantCapabilityFailure(error, "handler");
    }
  }
  executeMenuSelect(id: string, itemId: string): Promise<void> { return this.#sdkBridge.executeMenuSelect(id, itemId); }
  notifyConfigChanged(id: string): void { this.#sdkBridge.notifyConfigChanged(id); }
  resyncSchedules(): void { this.#sdkBridge.resyncSchedules(); }

  async reloadAll(): Promise<void> {
    await Promise.all([...this.#slots.keys()].map((id) => this.#cancelPlugin(id)));
    await Promise.all(this.#stateStore.listRecords().map((record) => this.reloadPlugin(record.id)));
  }

  async reloadPlugin(id: string): Promise<void> {
    const previous = this.#reloads.get(id) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(() => this.#reloadPlugin(id));
    this.#reloads.set(id, current);
    try {
      await current;
    } finally {
      if (this.#reloads.get(id) === current) this.#reloads.delete(id);
    }
  }

  isPluginActive(id: string, version: string): boolean {
    const record = this.#stateStore.getRecord(id);
    return this.#active && record?.version === version && record.enabled && !record.brokenReason && this.#slots.get(id)?.active === true;
  }

  async suspendPlugin(id: string): Promise<void> {
    await this.#cancelPlugin(id);
  }

  async #reloadPlugin(id: string): Promise<void> {
    const started = Date.now();
    logPluginDiagnostic(this.#logger, "debug", "plugin reload", { pluginId: id, phase: "begin" });
    await this.#cancelPlugin(id);
    if (!this.#active) { logPluginDiagnostic(this.#logger, "debug", "plugin reload", { pluginId: id, phase: "skip", reason: "runtime-inactive" }); return; }
    const record = this.#stateStore.getRecord(id);
    if (!record || !record.enabled || record.catalogDisabled) { logPluginDiagnostic(this.#logger, "debug", "plugin reload", { pluginId: id, phase: "skip", reason: !record ? "not-installed" : !record.enabled ? "disabled" : "catalog-disabled" }); return; }
    const slot = this.#slotFor(id);
    const generation = slot.generation;

    try {
      const manifest = await readSafePluginManifest({ installPath: record.installPath, manifestPath: record.manifestPath, allowedPluginRoots: this.#allowedPluginRoots, maxManifestBytes: this.#maxManifestBytes, expectedId: record.id, expectedVersion: record.version });
      if (!this.#canCommitReload(record, generation)) return;
      const incompatible = pluginCompatibilityReason(manifest, this.#currentAppVersion);
      if (incompatible) throw new Error(incompatible);
      this.#stateStore.clearBrokenReason(id);
      if (manifest.runtime !== "javascript") throw new Error("Plugin requires the JavaScript runtime.");
      logPluginDiagnostic(this.#logger, "debug", "plugin start", { pluginId: id, runtime: "javascript", phase: "begin" });
      await this.#startJavascriptPlugin(record, manifest, slot, generation);
    } catch (error) {
      logPluginDiagnostic(this.#logger, "warn", "plugin reload", { pluginId: id, phase: "fail", reason: error instanceof Error ? error.message : String(error), errorCode: classifyPluginError(error), durationMs: Date.now() - started });
      if (this.#canCommitReload(record, generation)) this.#markBroken(id, error instanceof Error ? error.message : "Plugin runtime validation failed.");
    }
  }

  #canCommitReload(record: PluginStateRecord, generation: number): boolean {
    if (!this.#active) return false;
    const slot = this.#slots.get(record.id);
    if (!slot || slot.generation !== generation) return false;
    const current = this.#stateStore.getRecord(record.id);
    return current?.enabled === true && current.catalogDisabled !== true && current.version === record.version && current.manifestPath === record.manifestPath && current.installPath === record.installPath;
  }

  async #startJavascriptPlugin(record: PluginStateRecord, manifest: OpenPetsJavascriptPluginManifest, slot: PluginRuntimeSlot, generation: number): Promise<void> {
    if (!this.#jsHost) throw new Error("JavaScript plugin host is unavailable.");
    const approved = new Set(record.approvedPermissions);
    for (const permission of manifest.permissions) if (!approved.has(permission)) throw new Error(`Plugin permission is not approved: ${permission}`);
    const entryPath = await resolveJavascriptEntry(record.installPath, manifest.entry);
    const catalogs = await loadPluginLocales(record.installPath);
    registerPluginLocales(record.id, catalogs);
    const sdk = this.#sdkBridge.createApi(record, manifest);
    const host = await this.#jsHost.startPlugin({ record, manifest, entryPath, sdk, onBroken: (reason) => {
      if (this.#canCommitReload(record, generation)) this.#markBroken(record.id, reason);
    } });
    if (!this.#canCommitReload(record, generation)) {
      host.stop();
      await this.#cancelPlugin(record.id);
      return;
    }
    slot.jsHost = host;
    slot.active = true;
    this.#sdkBridge.recordLog(record.id, "info", "runtime", `Started v${manifest.version}`, record.source === "local");
    logPluginDiagnostic(this.#logger, "info", "plugin started", { pluginId: record.id, runtime: manifest.runtime, source: record.source, phase: "success" });
  }

  #markBroken(id: string, reason: string): void {
    logPluginDiagnostic(this.#logger, "error", "plugin marked broken", { pluginId: id, reason });
    const record = this.#stateStore.getRecord(id);
    this.#sdkBridge.recordLog(id, "error", "runtime", reason, record?.source === "local");
    this.#onPluginRuntimeError?.({ plugin_source: record?.bundled ? "bundled" : record?.source, plugin_runtime: record?.runtime, permission_count: record?.approvedPermissions.length, error_code: classifyPluginError(reason) });
    void this.#cancelPlugin(id);
    this.#stateStore.setBrokenReason(id, reason);
    this.#onPluginStateChanged?.(id);
  }

  async #cancelPlugin(id: string): Promise<void> {
    const slot = this.#slotFor(id);
    if (slot.active || slot.jsHost) logPluginDiagnostic(this.#logger, "debug", "plugin cancel", { pluginId: id, phase: "begin" });
    slot.active = false;
    const capturedGeneration = ++slot.generation;
    slot.jsHost?.stop();
    slot.jsHost = undefined;
    unregisterPluginLocales(id);
    await this.#clearPlugin(id, () => this.#slotFor(id).generation === capturedGeneration);
    logPluginDiagnostic(this.#logger, "debug", "plugin cancel", { pluginId: id, phase: "end" });
  }

  async #clearPlugin(id: string, isCurrentGeneration: () => boolean): Promise<void> {
    await this.#sdkBridge.clearPlugin(id);
    const teardown = this.#capabilities?.clearPlugin;
    if (teardown) {
      try { await teardown(id, isCurrentGeneration); } catch { /* host teardown is best effort */ }
    }
  }

  #slotFor(id: string): PluginRuntimeSlot {
    let slot = this.#slots.get(id);
    if (!slot) {
      slot = { generation: 0, active: false };
      this.#slots.set(id, slot);
    }
    return slot;
  }
}

async function resolveJavascriptEntry(installPath: string, entry: string): Promise<string> {
  const installRoot = resolve(installPath);
  const entryPath = resolve(installRoot, entry);
  const rel = relative(installRoot, entryPath);
  if (rel === "" || rel.startsWith("..") || rel.includes(`..${sep}`)) throw new Error("JavaScript plugin entry is outside install path.");
  const stat = await fs.lstat(entryPath);
  if (stat.isSymbolicLink()) throw new Error("JavaScript plugin entry must not be a symlink.");
  if (!stat.isFile()) throw new Error("JavaScript plugin entry must be a file.");
  const [realInstallRoot, realEntryPath] = await Promise.all([fs.realpath(installRoot), fs.realpath(entryPath)]);
  const realRel = relative(realInstallRoot, realEntryPath);
  if (realRel === "" || realRel.startsWith("..") || realRel.includes(`..${sep}`)) throw new Error("JavaScript plugin entry is outside install path.");
  return realEntryPath;
}
