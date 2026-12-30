import net from "node:net";
import { randomUUID } from "node:crypto";
import { posix, win32 } from "node:path";

import { parseIpcEndpoint, readDiscoveryFile, type OpenPetsDiscoveryFile } from "./discovery.js";
import { connectTimeoutMs, openPetsIpcVersion, parseClaudePermissionPromptResult, parseIpcResponse, responseTimeoutMs, validateClaudePermissionRequest, validateReaction, OpenPetsClientError, type ClaudePermissionPromptResult, type ClaudePermissionRequest, type OpenPetsIpcMethod, type OpenPetsIpcRequest, type OpenPetsReaction } from "./protocol.js";
import { maxRemoteMessageBytes, openPetsRemoteProtocol, openPetsRemoteVersion, parseRemoteEndpoint, parseRemoteResponse, remoteConnectTimeoutMs, remoteResponseTimeoutMs, validateRemoteClientId, validateRemoteMessage, validateRemoteReaction, validateRemoteToken, type OpenPetsRemoteEndpoint, type OpenPetsRemoteMethod, type OpenPetsRemoteRequest } from "./remote-protocol.js";

export { getDiscoveryFilePath, parseIpcEndpoint, readDiscoveryFile, validateDiscovery, validateEndpoint, type OpenPetsDiscoveryFile, type ParsedIpcEndpoint } from "./discovery.js";
export { allowedReactions, isClaudePermissionRequestAllowEligible, OpenPetsClientError, parseClaudePermissionPromptResult, summarizeSafeClaudePermissionBashCommand, validateClaudePermissionRequest, type OpenPetsReaction } from "./protocol.js";
export { type ClaudePermissionPromptResult, type ClaudePermissionQuestion, type ClaudePermissionRequest } from "./protocol.js";
export { maxRemoteMessageBytes, openPetsRemoteProtocol, openPetsRemoteVersion, parseRemoteEndpoint, validateRemoteClientId, validateRemoteMessage, validateRemoteReaction, validateRemoteToken, type OpenPetsRemoteEndpoint, type OpenPetsRemoteMethod, type OpenPetsRemoteRequest, type OpenPetsRemoteResponse } from "./remote-protocol.js";

/**
 * Stable per-process session nonce, generated once at module load.
 * Sent alongside clientPid in lease.acquire so the desktop can distinguish
 * a genuine re-acquire (same process, same nonce) from an OS PID-reuse
 * collision (same PID, different nonce → fresh acquire, no stale-lease reuse).
 */
const SESSION_NONCE = randomUUID();

export interface OpenPetsClientOptions {
  readonly discoveryPath?: string;
  /** Explicit remote mode. Remote mode never reads the local discovery file. */
  readonly remote?: OpenPetsRemoteOptions | false;
  readonly remoteEndpoint?: string;
  readonly remoteToken?: string;
  readonly remoteClientId?: string;
  readonly connectTimeoutMs?: number;
  readonly responseTimeoutMs?: number;
}

export interface OpenPetsRemoteOptions {
  readonly endpoint: string;
  readonly token: string;
  readonly clientId?: string;
}

export interface OpenPetsStatusResult {
  readonly ok: boolean;
  readonly appRunning: boolean;
  readonly unavailableReason?: string;
  readonly [key: string]: unknown;
}

export interface OpenPetsLeaseResult {
  readonly leaseId: string;
  readonly requestedPetId?: string;
  readonly targetKind: "default" | "explicit";
  readonly actualTargetPetId: string;
  readonly actualTargetPetName: string;
  readonly usingDefaultPet: boolean;
  readonly fallbackReason?: string;
  readonly expiresAt: number;
  readonly leaseActive: boolean;
}

export interface OpenPetsPetListResult {
  readonly ok: true;
  readonly pets: readonly OpenPetsPetListItem[];
  readonly defaultPetId: string;
}

export interface OpenPetsPetInstallResult {
  readonly ok: true;
  readonly petId: string;
  readonly displayName: string;
  readonly installed: true;
  readonly companionId?: string;
  readonly visible?: boolean;
  readonly primary?: boolean;
}

export interface OpenPetsPetListItem {
  readonly id: string;
  readonly displayName: string;
  readonly builtIn: boolean;
  readonly broken: boolean;
  readonly companionId?: string;
  readonly visible?: boolean;
  readonly roamingEnabled?: boolean;
  readonly primary?: boolean;
  readonly format?: "classic" | "motion";
}

export interface OpenPetsPluginSummary {
  readonly id: string;
  readonly name?: string;
  readonly version: string;
  readonly source: "catalog" | "local" | "team";
  readonly sourcePath?: string;
  readonly localOverride?: boolean;
  readonly enabled: boolean;
  readonly brokenReason?: string;
  readonly lastReloadError?: string;
}

export interface OpenPetsPluginListResult {
  readonly ok: true;
  readonly plugins: readonly OpenPetsPluginSummary[];
}

export interface OpenPetsPluginLoadResult {
  readonly ok: true;
  readonly pluginId: string;
  readonly version: string;
  readonly enabled: boolean;
  readonly brokenReason?: string;
  readonly lastReloadError?: string;
}

export interface OpenPetsPluginCopyResult {
  readonly ok: true;
  readonly pluginId: string;
  readonly version: string;
  readonly enabled: boolean;
  /** The new folder with the plugin's editable files. */
  readonly folder: string;
  readonly brokenReason?: string;
}

export interface OpenPetsPluginUnloadResult {
  readonly ok: true;
  readonly pluginId: string;
  readonly restored: boolean;
}

export interface OpenPetsPluginLogEntry {
  readonly seq: number;
  readonly timestamp: number;
  readonly level: "debug" | "info" | "warn" | "error";
  readonly source: "sdk" | "console" | "runtime";
  readonly message: string;
}

export interface OpenPetsPluginLogsResult {
  readonly ok: true;
  readonly pluginId: string;
  readonly logs: readonly OpenPetsPluginLogEntry[];
  readonly lastError?: string;
  readonly brokenReason?: string;
  readonly lastReloadError?: string;
}

export interface OpenPetsClient {
  readonly transport?: "local" | "remote";
  hello(): Promise<unknown>;
  status(options?: { readonly leaseId?: string }): Promise<OpenPetsStatusResult>;
  listPets(): Promise<OpenPetsPetListResult>;
  installPet(petId: string, options?: { readonly show?: boolean; readonly primary?: boolean }): Promise<OpenPetsPetInstallResult>;
  installLocalPet(path: string, options: { readonly kind: "zip" | "folder"; readonly show?: boolean; readonly primary?: boolean }): Promise<OpenPetsPetInstallResult>;
  listPlugins?(): Promise<OpenPetsPluginListResult>;
  loadLocalPlugin?(path: string): Promise<OpenPetsPluginLoadResult>;
  copyPlugin?(pluginId: string, options?: { readonly name?: string }): Promise<OpenPetsPluginCopyResult>;
  reloadPlugin?(pluginId: string): Promise<OpenPetsPluginLoadResult>;
  unloadLocalPlugin?(pluginId: string): Promise<OpenPetsPluginUnloadResult>;
  getPluginLogs?(pluginId: string, options?: { readonly sinceSeq?: number; readonly limit?: number }): Promise<OpenPetsPluginLogsResult>;
  acquireLease(options?: { readonly requestedPetId?: string }): Promise<OpenPetsLeaseResult>;
  heartbeatLease(leaseId: string): Promise<{ readonly leaseId: string; readonly expiresAt: number }>;
  releaseLease(leaseId: string): Promise<{ readonly released: boolean }>;
  react(reaction: OpenPetsReaction, options?: { readonly leaseId?: string }): Promise<unknown>;
  say(message: string, options?: { readonly reaction?: OpenPetsReaction; readonly leaseId?: string }): Promise<unknown>;
  showMedia(path: string, options?: { readonly message?: string; readonly reaction?: OpenPetsReaction; readonly durationMs?: number; readonly clickUrl?: string; readonly leaseId?: string }): Promise<unknown>;
  requestClaudePermission?(request: ClaudePermissionRequest): Promise<ClaudePermissionPromptResult>;
}

export interface OpenPetsPluginDevClient extends OpenPetsClient {
  listPlugins(): Promise<OpenPetsPluginListResult>;
  loadLocalPlugin(path: string): Promise<OpenPetsPluginLoadResult>;
  copyPlugin(pluginId: string, options?: { readonly name?: string }): Promise<OpenPetsPluginCopyResult>;
  reloadPlugin(pluginId: string): Promise<OpenPetsPluginLoadResult>;
  unloadLocalPlugin(pluginId: string): Promise<OpenPetsPluginUnloadResult>;
  getPluginLogs(pluginId: string, options?: { readonly sinceSeq?: number; readonly limit?: number }): Promise<OpenPetsPluginLogsResult>;
  guide(): Promise<Record<string, unknown>>;
  context(): Promise<Record<string, unknown>>;
  diagnostics(): Promise<Record<string, unknown>>;
  searchPetCatalog(query?: { readonly query?: string; readonly format?: "all" | "motion" | "classic"; readonly sort?: "recommended" | "downloads" | "hearts" | "newest"; readonly limit?: number }): Promise<Record<string, unknown>>;
  removePet(petId: string): Promise<Record<string, unknown>>;
  listCompanions(): Promise<Record<string, unknown>>;
  updateCompanion(target: string, patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  setPrimaryCompanion(target: string): Promise<Record<string, unknown>>;
  getPetWardrobe(target: string): Promise<Record<string, unknown>>;
  updatePetWardrobe(target: string, patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  getPetActivities(target: string): Promise<Record<string, unknown>>;
  setPetActivities(target: string, options: { readonly enabledIds?: readonly string[]; readonly activityId?: string; readonly enabled?: boolean }): Promise<Record<string, unknown>>;
  playPetActivity(target: string, activityId: string): Promise<Record<string, unknown>>;
  resetPetPosition(): Promise<Record<string, unknown>>;
  searchPlugins(query?: { readonly query?: string; readonly category?: string; readonly limit?: number }): Promise<Record<string, unknown>>;
  inspectPlugin(pluginId: string): Promise<Record<string, unknown>>;
  installPlugin(pluginId: string): Promise<Record<string, unknown>>;
  updatePlugin(pluginId: string): Promise<Record<string, unknown>>;
  uninstallPlugin(pluginId: string): Promise<Record<string, unknown>>;
  setPluginEnabled(pluginId: string, enabled: boolean): Promise<Record<string, unknown>>;
  setPluginConfig(pluginId: string, config: Record<string, unknown>, options?: { readonly mode?: "merge" | "replace" }): Promise<Record<string, unknown>>;
  setPluginPresenter(pluginId: string, target: string | null): Promise<Record<string, unknown>>;
  runPluginCommand(pluginId: string, commandId: string, args?: Record<string, unknown>): Promise<Record<string, unknown>>;
  resetPluginData(pluginId: string): Promise<Record<string, unknown>>;
  getSettings(): Promise<Record<string, unknown>>;
  setSettings(patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  listProviders(): Promise<Record<string, unknown>>;
  saveProvider(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  selectProvider(role: "text" | "stt" | "tts", profileId: string | null): Promise<Record<string, unknown>>;
  testProvider(profileId: string): Promise<Record<string, unknown>>;
  deleteProvider(profileId: string): Promise<Record<string, unknown>>;
}

export function createOpenPetsClient(options: OpenPetsClientOptions = {}): OpenPetsPluginDevClient {
  const remote = resolveRemoteOptions(options);
  const unsupportedRemote = <T>(): Promise<T> => Promise.reject(new OpenPetsClientError("remote_method_not_supported", "This operation is not available in remote mode."));

  return {
    transport: remote ? "remote" : "local",
    hello: () => remote ? sendRemoteRequest(remote.endpoint, remote.token, remote.clientId, "status", {}, options) : sendDiscoveredRequest("hello", {}, options),
    status: async (statusOptions) => {
      try {
        if (remote) return await sendRemoteRequest<OpenPetsStatusResult>(remote.endpoint, remote.token, remote.clientId, "status", {}, options);
        return await sendDiscoveredRequest<OpenPetsStatusResult>("status", { leaseId: statusOptions?.leaseId }, options);
      } catch (error) {
        return {
          ok: false,
          appRunning: false,
          unavailableReason: remote ? "Remote OpenPets is unavailable." : error instanceof Error ? error.message : "OpenPets is unavailable.",
        };
      }
    },
    listPets: async () => remote ? unsupportedRemote() : parsePetListResult(await sendDiscoveredRequest("pets.list", {}, options)),
    installPet: async (petId, installOptions) => remote
      ? unsupportedRemote()
      : parsePetInstallResult(await sendDiscoveredRequest(
        "pets.install",
        {
          petId: validatePetId(petId),
          ...(installOptions?.show === undefined ? {} : { show: installOptions.show }),
          ...(installOptions?.primary === undefined ? {} : { primary: installOptions.primary }),
        },
        { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 120_000 },
      )),
    installLocalPet: async (path, installOptions) => {
      if (remote) return unsupportedRemote();
      if (typeof path !== "string" || path.trim().length === 0) {
        throw new OpenPetsClientError("invalid_params", "Path must be a non-empty string.");
      }
      const trimmedPath = path.trim();
      if (!isLocalInstallAbsolutePath(trimmedPath)) {
        throw new OpenPetsClientError("invalid_params", "Path must be absolute.");
      }
      if (!installOptions || (installOptions.kind !== "zip" && installOptions.kind !== "folder")) {
        throw new OpenPetsClientError("invalid_params", "Local install kind must be zip or folder.");
      }
      return parsePetInstallResult(await sendDiscoveredRequest(
        "pets.install-local",
        {
          path: trimmedPath,
          kind: installOptions.kind,
          ...(installOptions.show === undefined ? {} : { show: installOptions.show }),
          ...(installOptions.primary === undefined ? {} : { primary: installOptions.primary }),
        },
        { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 120_000 },
      ));
    },
    listPlugins: async () => remote ? unsupportedRemote() : sendDiscoveredRequest<OpenPetsPluginListResult>("plugins.list", {}, options),
    loadLocalPlugin: async (path) => {
      if (remote) return unsupportedRemote();
      if (typeof path !== "string" || path.trim().length === 0) {
        throw new OpenPetsClientError("invalid_params", "Path must be a non-empty string.");
      }
      const trimmedPath = path.trim();
      if (!isLocalInstallAbsolutePath(trimmedPath)) {
        throw new OpenPetsClientError("invalid_params", "Path must be absolute.");
      }
      return sendDiscoveredRequest<OpenPetsPluginLoadResult>("plugins.load-local", { path: trimmedPath }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 30_000 });
    },
    copyPlugin: async (pluginId, copyOptions) => remote
      ? unsupportedRemote()
      : sendDiscoveredRequest<OpenPetsPluginCopyResult>("plugins.copy", { pluginId: validatePluginId(pluginId), name: copyOptions?.name }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 30_000 }),
    reloadPlugin: async (pluginId) => remote
      ? unsupportedRemote()
      : sendDiscoveredRequest<OpenPetsPluginLoadResult>("plugins.reload", { pluginId: validatePluginId(pluginId) }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 30_000 }),
    unloadLocalPlugin: async (pluginId) => remote
      ? unsupportedRemote()
      : sendDiscoveredRequest<OpenPetsPluginUnloadResult>("plugins.unload", { pluginId: validatePluginId(pluginId) }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    getPluginLogs: async (pluginId, logOptions) => remote
      ? unsupportedRemote()
      : sendDiscoveredRequest<OpenPetsPluginLogsResult>("plugins.logs", { pluginId: validatePluginId(pluginId), sinceSeq: logOptions?.sinceSeq, limit: logOptions?.limit }, options),
    acquireLease: (leaseOptions) => remote ? unsupportedRemote() : sendDiscoveredRequest("lease.acquire", { requestedPetId: leaseOptions?.requestedPetId, clientPid: process.pid, sessionNonce: SESSION_NONCE }, options),
    heartbeatLease: (leaseId) => remote ? unsupportedRemote() : sendDiscoveredRequest("lease.heartbeat", { leaseId }, options),
    releaseLease: (leaseId) => remote ? unsupportedRemote() : sendDiscoveredRequest("lease.release", { leaseId }, options),
    react: (reaction, reactOptions) => remote
      ? sendRemoteRequest(remote.endpoint, remote.token, remote.clientId, "pet.react", { reaction: validateRemoteReaction(reaction) }, options)
      : sendDiscoveredRequest("pet.react", { reaction: validateReaction(reaction), leaseId: reactOptions?.leaseId }, options),
    say: (message, sayOptions) => remote
      ? sendRemoteRequest(remote.endpoint, remote.token, remote.clientId, "pet.say", { message: validateRemoteMessage(message), ...(sayOptions?.reaction === undefined ? {} : { reaction: validateRemoteReaction(sayOptions.reaction) }) }, options)
      : sendDiscoveredRequest("pet.say", { message, reaction: sayOptions?.reaction, leaseId: sayOptions?.leaseId }, options),
    requestClaudePermission: async (request) => {
      if (remote) return null;
      const validated = validateClaudePermissionRequest(request);
      const result = await sendDiscoveredRequest<unknown>(
        "claude.permissionRequest",
        {
          toolName: validated.toolName,
          summary: validated.summary,
          allowAvailable: validated.allowAvailable,
          leaseId: validated.leaseId,
          questions: validated.questions,
        },
        { ...options, responseTimeoutMs: 55_000 },
      );
      return parseClaudePermissionPromptResult(result);
    },
    showMedia: (path, mediaOptions) => {
      if (remote) return unsupportedRemote();
      if (typeof path !== "string" || path.trim().length === 0) {
        throw new OpenPetsClientError("invalid_params", "Media path must be a non-empty string.");
      }
      const trimmedPath = path.trim();
      if (!isLocalInstallAbsolutePath(trimmedPath)) {
        throw new OpenPetsClientError("invalid_params", "Media path must be absolute.");
      }
      return sendDiscoveredRequest("pet.showMedia", { path: trimmedPath, message: mediaOptions?.message, reaction: mediaOptions?.reaction === undefined ? undefined : validateReaction(mediaOptions.reaction), durationMs: mediaOptions?.durationMs, clickUrl: mediaOptions?.clickUrl, leaseId: mediaOptions?.leaseId }, options);
    },
    guide: () => remote ? unsupportedRemote() : sendDiscoveredRequest("app.guide", {}, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    context: () => remote ? unsupportedRemote() : sendDiscoveredRequest("app.context", {}, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 30_000 }),
    diagnostics: () => remote ? unsupportedRemote() : sendDiscoveredRequest("app.diagnostics", {}, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 30_000 }),
    searchPetCatalog: (query) => remote ? unsupportedRemote() : sendDiscoveredRequest("pets.catalog", query ?? {}, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 60_000 }),
    removePet: (petId) => remote ? unsupportedRemote() : sendDiscoveredRequest("pets.remove", { petId: validatePetId(petId) }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 30_000 }),
    listCompanions: () => remote ? unsupportedRemote() : sendDiscoveredRequest("companions.list", {}, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    updateCompanion: (target, patch) => remote ? unsupportedRemote() : sendDiscoveredRequest("companions.update", { target, patch }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    setPrimaryCompanion: (target) => remote ? unsupportedRemote() : sendDiscoveredRequest("companions.set-primary", { target }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    getPetWardrobe: (target) => remote ? unsupportedRemote() : sendDiscoveredRequest("companions.wardrobe.get", { target }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    updatePetWardrobe: (target, patch) => remote ? unsupportedRemote() : sendDiscoveredRequest("companions.wardrobe.set", { target, patch }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    getPetActivities: (target) => remote ? unsupportedRemote() : sendDiscoveredRequest("companions.activities.get", { target }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    setPetActivities: (target, activityOptions) => remote ? unsupportedRemote() : sendDiscoveredRequest("companions.activities.set", { target, ...activityOptions }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    playPetActivity: (target, activityId) => remote ? unsupportedRemote() : sendDiscoveredRequest("companions.activities.play", { target, activityId }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    resetPetPosition: () => remote ? unsupportedRemote() : sendDiscoveredRequest("companions.reset-position", {}, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    searchPlugins: (query) => remote ? unsupportedRemote() : sendDiscoveredRequest("plugins.marketplace", query ?? {}, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 60_000 }),
    inspectPlugin: (pluginId) => remote ? unsupportedRemote() : sendDiscoveredRequest("plugins.inspect", { pluginId: validatePluginId(pluginId) }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 60_000 }),
    installPlugin: (pluginId) => remote ? unsupportedRemote() : sendDiscoveredRequest("plugins.install", { pluginId: validatePluginId(pluginId) }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 120_000 }),
    updatePlugin: (pluginId) => remote ? unsupportedRemote() : sendDiscoveredRequest("plugins.update", { pluginId: validatePluginId(pluginId) }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 120_000 }),
    uninstallPlugin: (pluginId) => remote ? unsupportedRemote() : sendDiscoveredRequest("plugins.uninstall", { pluginId: validatePluginId(pluginId) }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 30_000 }),
    setPluginEnabled: (pluginId, enabled) => remote ? unsupportedRemote() : sendDiscoveredRequest("plugins.set-enabled", { pluginId: validatePluginId(pluginId), enabled }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 30_000 }),
    setPluginConfig: (pluginId, config, configOptions) => remote ? unsupportedRemote() : sendDiscoveredRequest("plugins.config.set", { pluginId: validatePluginId(pluginId), config, mode: configOptions?.mode ?? "merge" }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 30_000 }),
    setPluginPresenter: (pluginId, target) => remote ? unsupportedRemote() : sendDiscoveredRequest("plugins.presenter.set", { pluginId: validatePluginId(pluginId), target }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    runPluginCommand: (pluginId, commandId, args) => remote ? unsupportedRemote() : sendDiscoveredRequest("plugins.command", { pluginId: validatePluginId(pluginId), commandId, ...(args === undefined ? {} : { args }) }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 30_000 }),
    resetPluginData: (pluginId) => remote ? unsupportedRemote() : sendDiscoveredRequest("plugins.reset-data", { pluginId: validatePluginId(pluginId) }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 30_000 }),
    getSettings: () => remote ? unsupportedRemote() : sendDiscoveredRequest("settings.get", {}, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    setSettings: (patch) => remote ? unsupportedRemote() : sendDiscoveredRequest("settings.set", { patch }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    listProviders: () => remote ? unsupportedRemote() : sendDiscoveredRequest("providers.list", {}, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    saveProvider: (input) => remote ? unsupportedRemote() : sendDiscoveredRequest("providers.save", input, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 30_000 }),
    selectProvider: (role, profileId) => remote ? unsupportedRemote() : sendDiscoveredRequest("providers.select", { role, profileId }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
    testProvider: (profileId) => remote ? unsupportedRemote() : sendDiscoveredRequest("providers.test", { profileId }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 60_000 }),
    deleteProvider: (profileId) => remote ? unsupportedRemote() : sendDiscoveredRequest("providers.delete", { profileId }, { ...options, responseTimeoutMs: options.responseTimeoutMs ?? 15_000 }),
  };
}

export function parsePetInstallResult(value: unknown): OpenPetsPetInstallResult {
  if (!isRecord(value) || value.ok !== true || typeof value.petId !== "string" || typeof value.displayName !== "string" || value.installed !== true) {
    throw new OpenPetsClientError("invalid_response", "OpenPets pet install response is invalid.");
  }
  return {
    ok: true,
    petId: value.petId,
    displayName: value.displayName,
    installed: true,
    ...(typeof value.companionId === "string" ? { companionId: value.companionId } : {}),
    ...(typeof value.visible === "boolean" ? { visible: value.visible } : {}),
    ...(typeof value.primary === "boolean" ? { primary: value.primary } : {}),
  };
}

function validatePetId(value: string): string {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(value) || value === "builtin") {
    throw new OpenPetsClientError("invalid_pet_id", "Invalid OpenPets pet id.");
  }
  return value;
}

function validatePluginId(value: string): string {
  if (typeof value !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(value)) {
    throw new OpenPetsClientError("invalid_plugin_id", "Invalid OpenPets plugin id.");
  }
  return value;
}

function isLocalInstallAbsolutePath(value: string): boolean {
  return posix.isAbsolute(value) || win32.isAbsolute(value);
}

export function parsePetListResult(value: unknown): OpenPetsPetListResult {
  if (!isRecord(value) || value.ok !== true || !Array.isArray(value.pets) || typeof value.defaultPetId !== "string") {
    throw new OpenPetsClientError("invalid_response", "OpenPets pet list response is invalid.");
  }
  return {
    ok: true,
    defaultPetId: value.defaultPetId,
    pets: value.pets.map(parsePetListItem),
  };
}

function parsePetListItem(value: unknown): OpenPetsPetListItem {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.displayName !== "string" || typeof value.builtIn !== "boolean" || typeof value.broken !== "boolean") {
    throw new OpenPetsClientError("invalid_response", "OpenPets pet list item is invalid.");
  }
  return {
    id: value.id,
    displayName: value.displayName,
    builtIn: value.builtIn,
    broken: value.broken,
    ...(typeof value.companionId === "string" ? { companionId: value.companionId } : {}),
    ...(typeof value.visible === "boolean" ? { visible: value.visible } : {}),
    ...(typeof value.roamingEnabled === "boolean" ? { roamingEnabled: value.roamingEnabled } : {}),
    ...(typeof value.primary === "boolean" ? { primary: value.primary } : {}),
    ...(value.format === "classic" || value.format === "motion" ? { format: value.format } : {}),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function sendDiscoveredRequest<T>(method: OpenPetsIpcMethod, params: unknown, options: OpenPetsClientOptions): Promise<T> {
  const discovery = readDiscoveryFile(options.discoveryPath);
  return sendRequest<T>(discovery, method, params, options);
}

interface ResolvedRemoteOptions {
  readonly endpoint: OpenPetsRemoteEndpoint;
  readonly token: string;
  readonly clientId?: string;
}

function resolveRemoteOptions(options: OpenPetsClientOptions): ResolvedRemoteOptions | null {
  if (options.remote === false) return null;
  const explicit = options.remote;
  const hasFlatRemote = options.remoteEndpoint !== undefined || options.remoteToken !== undefined || options.remoteClientId !== undefined;
  const hasEnvironmentRemote = process.env.OPENPETS_REMOTE_ENDPOINT !== undefined || process.env.OPENPETS_REMOTE_TOKEN !== undefined || process.env.OPENPETS_REMOTE_CLIENT_ID !== undefined;
  if (!explicit && !hasFlatRemote && !hasEnvironmentRemote) return null;

  const endpoint = explicit?.endpoint ?? options.remoteEndpoint ?? process.env.OPENPETS_REMOTE_ENDPOINT;
  const token = explicit?.token ?? options.remoteToken ?? process.env.OPENPETS_REMOTE_TOKEN;
  const clientId = explicit?.clientId ?? options.remoteClientId ?? process.env.OPENPETS_REMOTE_CLIENT_ID;
  if (endpoint === undefined || token === undefined) {
    throw new OpenPetsClientError("invalid_remote_configuration", "Remote configuration is incomplete.");
  }
  const validatedClientId = validateRemoteClientId(clientId);
  return {
    endpoint: parseRemoteEndpoint(endpoint),
    token: validateRemoteToken(token),
    ...(validatedClientId === undefined ? {} : { clientId: validatedClientId }),
  };
}

export function sendRemoteRequest<T>(endpoint: OpenPetsRemoteEndpoint | string, token: string, clientId: string | undefined, method: OpenPetsRemoteMethod, params: unknown, options: OpenPetsClientOptions = {}): Promise<T> {
  const parsedEndpoint = typeof endpoint === "string" ? parseRemoteEndpoint(endpoint) : parseRemoteEndpoint(`tcp://${endpoint.host}:${endpoint.port}`);
  const validToken = validateRemoteToken(token);
  const validClientId = validateRemoteClientId(clientId);
  const request: OpenPetsRemoteRequest = {
    id: randomUUID(),
    protocol: openPetsRemoteProtocol,
    version: openPetsRemoteVersion,
    ...(validClientId === undefined ? {} : { clientId: validClientId }),
    token: validToken,
    method,
    params,
  };
  const requestLine = `${JSON.stringify(request)}\n`;
  if (Buffer.byteLength(requestLine, "utf8") > maxRemoteMessageBytes) {
    return Promise.reject(new OpenPetsClientError("request_too_large", "Remote request is too large."));
  }

  return new Promise<T>((resolve, reject) => {
    const socket = net.createConnection({ host: parsedEndpoint.host, port: parsedEndpoint.port });
    let buffer = "";
    let settled = false;
    let connectTimer: NodeJS.Timeout | null = setTimeout(() => finish(new OpenPetsClientError("connect_timeout", "Timed out connecting to remote OpenPets.")), options.connectTimeoutMs ?? remoteConnectTimeoutMs);
    let responseTimer: NodeJS.Timeout | null = null;

    const finish = (error?: unknown, result?: T): void => {
      if (settled) return;
      settled = true;
      if (connectTimer) {
        clearTimeout(connectTimer);
        connectTimer = null;
      }
      if (responseTimer) {
        clearTimeout(responseTimer);
        responseTimer = null;
      }
      socket.destroy();
      if (error) reject(error);
      else resolve(result as T);
    };

    socket.setEncoding("utf8");
    socket.once("connect", () => {
      if (connectTimer) {
        clearTimeout(connectTimer);
        connectTimer = null;
      }
      responseTimer = setTimeout(() => finish(new OpenPetsClientError("response_timeout", "Timed out waiting for remote OpenPets response.")), options.responseTimeoutMs ?? remoteResponseTimeoutMs);
      socket.write(requestLine);
    });
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      if (Buffer.byteLength(buffer, "utf8") > maxRemoteMessageBytes) {
        finish(new OpenPetsClientError("response_too_large", "Remote response is too large."));
        return;
      }
      const newline = buffer.indexOf("\n");
      if (newline < 0) return;
      try {
        const parsed = parseRemoteResponse<T>(JSON.parse(buffer.slice(0, newline)) as unknown);
        if (parsed.id !== request.id) throw new OpenPetsClientError("invalid_remote_response", "Remote response is invalid.");
        if (parsed.ok) finish(undefined, parsed.result);
        else finish(new OpenPetsClientError(parsed.error?.code ?? "remote_request_failed", "Remote request failed."));
      } catch (error) {
        finish(error);
      }
    });
    socket.once("error", () => finish(new OpenPetsClientError("unavailable", "Remote OpenPets is unavailable.")));
    socket.once("end", () => {
      if (!settled) finish(new OpenPetsClientError("connection_closed", "Remote OpenPets closed the connection."));
    });
  });
}

export function sendRequest<T>(discovery: OpenPetsDiscoveryFile, method: OpenPetsIpcMethod, params: unknown, options: OpenPetsClientOptions = {}): Promise<T> {
  const request: OpenPetsIpcRequest = {
    id: randomUUID(),
    version: openPetsIpcVersion,
    token: discovery.token,
    method,
    params,
  };

  const requestLine = `${JSON.stringify(request)}\n`;

  return new Promise<T>((resolve, reject) => {
    const endpoint = parseIpcEndpoint(discovery.endpoint);
    const socket = endpoint.kind === "tcp" ? net.createConnection({ host: endpoint.host, port: endpoint.port }) : net.createConnection(endpoint.path);
    let buffer = "";
    let settled = false;

    const connectTimer = setTimeout(() => finish(new OpenPetsClientError("connect_timeout", "Timed out connecting to OpenPets.")), options.connectTimeoutMs ?? connectTimeoutMs);
    const responseTimer = setTimeout(() => finish(new OpenPetsClientError("response_timeout", "Timed out waiting for OpenPets response.")), options.responseTimeoutMs ?? responseTimeoutMs);

    const finish = (error?: unknown, result?: T): void => {
      if (settled) return;
      settled = true;
      clearTimeout(connectTimer);
      clearTimeout(responseTimer);
      socket.destroy();
      if (error) reject(error);
      else resolve(result as T);
    };

    socket.setEncoding("utf8");
    socket.once("connect", () => {
      clearTimeout(connectTimer);
      socket.write(requestLine);
    });
    socket.on("data", (chunk) => {
      buffer += chunk;

      const newline = buffer.indexOf("\n");
      if (newline === -1) return;

      try {
        const parsed = parseIpcResponse<T>(JSON.parse(buffer.slice(0, newline)) as unknown);
        if (parsed.ok) finish(undefined, parsed.result);
        else finish(new OpenPetsClientError(parsed.error.code, parsed.error.message));
      } catch (error) {
        finish(error);
      }
    });
    socket.once("error", (error) => finish(new OpenPetsClientError("unavailable", error.message)));
    socket.once("end", () => {
      if (!settled) finish(new OpenPetsClientError("connection_closed", "OpenPets closed the IPC connection before responding."));
    });
  });
}
