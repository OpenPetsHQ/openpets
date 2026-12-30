import { createStaleLeaseStatus, type LeaseSnapshot } from "./lease-manager.js";
import type { ClaudePermissionPromptResult, ClaudePermissionRequest } from "@open-pets/client";
import type { LocalIpcManagementHandlers } from "./local-ipc-management.js";
import { errorResponse, IpcProtocolError, isRecord, maxMediaFileBytes, okResponse, parseIpcRequest, validateClaudePermissionRequest, validateInstallLocalKind, validateInstallLocalPath, validateInstallPetId, validateMediaClickUrl, validateMediaDurationMs, validateMediaPath, validateOptionalLeaseId, validateOptionalNonNegativeInt, validateOptionalPluginName, validatePluginId, validateReaction, validateRequestedPetId, validateSayMessage, validateSessionNonce, type OpenPetsIpcRequest, type OpenPetsReaction, type OpenPetsIpcResponse } from "./local-ipc-protocol.js";

export interface LocalIpcPet {
  readonly id: string;
  readonly displayName: string;
  readonly builtIn: boolean;
  readonly broken?: boolean;
}

export interface LocalIpcStateSnapshot {
  readonly preferences: {
    readonly defaultPetId: string;
    readonly openDefaultPetOnLaunch: boolean;
    readonly speechBubblesEnabled: boolean;
  };
  readonly pets: {
    readonly installed: readonly LocalIpcPet[];
  };
}

export interface LocalIpcInstallResult {
  readonly state: LocalIpcStateSnapshot;
  readonly petId: string;
}

export interface LocalIpcMediaOptions {
  readonly mediaPath: string;
  readonly message?: string;
  readonly reaction?: OpenPetsReaction;
  readonly durationMs?: number;
  readonly clickUrl?: string;
}

export interface LocalIpcAppliedEffect {
  readonly shown: boolean;
  readonly reason?: string;
}

export type LocalIpcActivity =
  | { readonly kind: "say"; readonly reaction?: OpenPetsReaction; readonly petId?: string; readonly surface?: "default" | "agent" }
  | { readonly kind: "react"; readonly reaction: OpenPetsReaction; readonly petId?: string; readonly surface?: "default" | "agent" };

export interface LocalIpcPluginSummary {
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

export interface LocalIpcPluginLogEntry {
  readonly seq: number;
  readonly timestamp: number;
  readonly level: "debug" | "info" | "warn" | "error";
  readonly source: "sdk" | "console" | "runtime";
  readonly message: string;
}

export interface LocalIpcPluginDevHandlers {
  readonly listPlugins: () => Promise<readonly LocalIpcPluginSummary[]>;
  readonly loadLocalPlugin: (path: string) => Promise<{ readonly ok: true; readonly pluginId: string; readonly version: string; readonly enabled: boolean; readonly brokenReason?: string }>;
  readonly copyPlugin: (pluginId: string, options: { readonly name?: string }) => Promise<{ readonly ok: true; readonly pluginId: string; readonly version: string; readonly enabled: boolean; readonly folder: string; readonly brokenReason?: string }>;
  readonly reloadPlugin: (pluginId: string) => Promise<{ readonly ok: true; readonly pluginId: string; readonly version: string; readonly enabled: boolean; readonly brokenReason?: string; readonly lastReloadError?: string }>;
  readonly unloadLocalPlugin: (pluginId: string) => Promise<{ readonly ok: true; readonly pluginId: string; readonly restored: boolean }>;
  readonly getPluginLogs: (pluginId: string, options: { readonly sinceSeq?: number; readonly limit?: number }) => Promise<{ readonly ok: true; readonly pluginId: string; readonly logs: readonly LocalIpcPluginLogEntry[]; readonly lastError?: string; readonly brokenReason?: string; readonly lastReloadError?: string }>;
}

export interface LocalIpcRequestHandlerDeps {
  readonly getAppVersion: () => string;
  readonly getAppStateSnapshot: () => LocalIpcStateSnapshot;
  readonly builtInPet: LocalIpcPet;
  readonly getDefaultPetPaused: () => boolean;
  readonly isDefaultPetVisible: () => boolean;
  readonly installPet: (petId: string) => Promise<LocalIpcStateSnapshot>;
  readonly installPetFromFolderWithResult: (path: string) => Promise<LocalIpcInstallResult>;
  readonly installPetFromZipFileWithResult: (path: string) => Promise<LocalIpcInstallResult>;
  readonly stat: (path: string) => Promise<LocalIpcFileStat>;
  readonly acquireLease: (requestedPetId: string | undefined, clientPid: number | undefined, sessionNonce: string | undefined) => LeaseSnapshot;
  readonly getLease: (leaseId: string) => LeaseSnapshot | null;
  readonly heartbeatLease: (leaseId: string) => { readonly leaseId: string; readonly expiresAt: number };
  readonly releaseLease: (leaseId: string) => { readonly released: boolean };
  readonly onLeaseAcquired: (requestedPetId: string | undefined, lease: LeaseSnapshot, clientPid: number | undefined) => void;
  readonly applyAgentPetReaction: (petId: string, reaction: OpenPetsReaction) => LocalIpcAppliedEffect;
  readonly applyAgentPetSay: (petId: string, message: string, reaction?: OpenPetsReaction) => LocalIpcAppliedEffect;
  readonly applyAgentPetShowMedia: (petId: string, options: LocalIpcMediaOptions) => LocalIpcAppliedEffect;
  readonly applyExternalPetReaction: (reaction: OpenPetsReaction) => LocalIpcAppliedEffect;
  readonly applyExternalPetSay: (message: string, reaction?: OpenPetsReaction) => LocalIpcAppliedEffect;
  readonly applyExternalPetShowMedia: (options: LocalIpcMediaOptions) => LocalIpcAppliedEffect;
  readonly requestClaudePermission?: (
    request: ClaudePermissionRequest,
    target: { readonly petId: string; readonly kind: "default" | "explicit" },
  ) => Promise<ClaudePermissionPromptResult>;
  readonly broadcastLanPetActivity: (reaction: OpenPetsReaction) => void;
  readonly recordOpenPetsActivity: (activity: LocalIpcActivity) => void;
  readonly pluginDev?: LocalIpcPluginDevHandlers;
  readonly management?: LocalIpcManagementHandlers;
  readonly debug: (message: string, fields?: Record<string, unknown>) => void;
  readonly logError: (error: unknown, requestId: string | null) => void;
}

export interface LocalIpcFileStat {
  readonly size: number;
  readonly isDirectory: () => boolean;
  readonly isFile: () => boolean;
}

export type LocalIpcRequestHandler = (raw: string, token: string) => Promise<OpenPetsIpcResponse>;

export function createLocalIpcRequestHandler(deps: LocalIpcRequestHandlerDeps): LocalIpcRequestHandler {
  return async function handleRawRequest(raw: string, token: string): Promise<OpenPetsIpcResponse> {
    let requestId: string | null = null;
    try {
      const request = parseIpcRequest(raw, token);
      requestId = request.id;
      // Agents heartbeat every few seconds for as long as they run; only failures are logged.
      if (request.method !== "lease.heartbeat") {
        deps.debug("request received", { requestId, method: request.method });
      }
      return okResponse(request.id, await handleRequest(request, deps));
    } catch (error) {
      deps.logError(error, requestId);
      return errorResponse(requestId, error);
    }
  };
}

async function handleRequest(request: OpenPetsIpcRequest, deps: LocalIpcRequestHandlerDeps): Promise<unknown> {
  if (request.method === "hello") {
    return {
      ok: true,
      protocol: "openpets-ipc",
      protocolVersion: 1,
      appVersion: deps.getAppVersion(),
    };
  }

  if (request.method === "status") {
    const params = isRecord(request.params) ? request.params : {};
    const leaseId = validateOptionalLeaseId(params.leaseId);
    if (leaseId) {
      const lease = deps.getLease(leaseId);
      if (!lease) return createStaleLeaseStatus(leaseId);
      return { ok: true, appRunning: true, ...lease };
    }

    const state = deps.getAppStateSnapshot();
    const defaultPet = state.pets.installed.find((pet) => pet.id === state.preferences.defaultPetId) ?? deps.builtInPet;
    return {
      ok: true,
      appRunning: true,
      protocolVersion: 1,
      appVersion: deps.getAppVersion(),
      defaultPet: {
        id: defaultPet.id,
        displayName: defaultPet.displayName,
        builtIn: defaultPet.builtIn,
        broken: "broken" in defaultPet && defaultPet.broken === true,
      },
      paused: deps.getDefaultPetPaused(),
      defaultPetVisible: deps.isDefaultPetVisible(),
      openDefaultPetOnLaunch: state.preferences.openDefaultPetOnLaunch,
      speechBubblesEnabled: state.preferences.speechBubblesEnabled,
    };
  }

  if (request.method === "pets.list") {
    if (deps.management) {
      return deps.management.listPetsEnriched();
    }
    const state = deps.getAppStateSnapshot();
    return {
      ok: true,
      pets: state.pets.installed.map((pet) => ({
        id: pet.id,
        displayName: pet.displayName,
        builtIn: pet.builtIn,
        broken: pet.broken === true,
      })),
      defaultPetId: state.preferences.defaultPetId,
    };
  }

  if (request.method === "pets.install") {
    const params = isRecord(request.params) ? request.params : {};
    const petId = validateInstallPetId(params.petId);
    const show = typeof params.show === "boolean" ? params.show : undefined;
    const primary = typeof params.primary === "boolean" ? params.primary : undefined;
    const state = await deps.installPet(petId);
    const installed = state.pets.installed.find((pet) => pet.id === petId);
    if (!installed) throw new IpcProtocolError("install_failed", "Pet install did not complete.");
    const finalized = deps.management
      ? await deps.management.finalizePetInstall(installed.id, { show, primary })
      : {};
    return { ok: true, petId: installed.id, displayName: installed.displayName, installed: true, ...finalized };
  }

  if (request.method === "pets.install-local") {
    const params = isRecord(request.params) ? request.params : {};
    const localPath = validateInstallLocalPath(params.path);
    const kind = validateInstallLocalKind(params.kind);
    const show = typeof params.show === "boolean" ? params.show : undefined;
    const primary = typeof params.primary === "boolean" ? params.primary : undefined;
    const stats = await deps.stat(localPath);
    let installResult: LocalIpcInstallResult;
    if (kind === "folder") {
      if (!stats.isDirectory()) throw new IpcProtocolError("invalid_params", "Local pet path must be a folder.");
      installResult = await deps.installPetFromFolderWithResult(localPath);
    } else {
      if (!stats.isFile()) throw new IpcProtocolError("invalid_params", "Local pet path must be a zip file.");
      installResult = await deps.installPetFromZipFileWithResult(localPath);
    }
    const installedPet = installResult.state.pets.installed.find((pet) => pet.id === installResult.petId);
    if (!installedPet) throw new IpcProtocolError("install_failed", "Local pet install did not complete.");
    const finalized = deps.management
      ? await deps.management.finalizePetInstall(installedPet.id, { show, primary })
      : {};
    return { ok: true, petId: installedPet.id, displayName: installedPet.displayName, installed: true, ...finalized };
  }

  if (
    request.method === "app.guide"
    || request.method === "app.context"
    || request.method === "app.diagnostics"
    || request.method === "pets.catalog"
    || request.method === "pets.remove"
    || request.method.startsWith("companions.")
    || request.method === "plugins.marketplace"
    || request.method === "plugins.inspect"
    || request.method === "plugins.install"
    || request.method === "plugins.update"
    || request.method === "plugins.uninstall"
    || request.method === "plugins.set-enabled"
    || request.method === "plugins.config.set"
    || request.method === "plugins.presenter.set"
    || request.method === "plugins.command"
    || request.method === "plugins.reset-data"
    || request.method === "settings.get"
    || request.method === "settings.set"
    || request.method.startsWith("providers.")
  ) {
    if (!deps.management) {
      throw new IpcProtocolError("unavailable", "Management service is unavailable.");
    }
    return handleManagementRequest(request, deps.management);
  }

  if (request.method === "plugins.list") {
    if (!deps.pluginDev) throw new IpcProtocolError("unavailable", "Plugin service is unavailable.");
    const plugins = await deps.pluginDev.listPlugins();
    return { ok: true, plugins };
  }

  if (request.method === "plugins.load-local") {
    if (!deps.pluginDev) throw new IpcProtocolError("unavailable", "Plugin service is unavailable.");
    const params = isRecord(request.params) ? request.params : {};
    const localPath = validateInstallLocalPath(params.path);
    let stats: LocalIpcFileStat;
    try {
      stats = await deps.stat(localPath);
    } catch {
      throw new IpcProtocolError("invalid_params", "Local plugin path does not exist or is not readable.");
    }
    if (!stats.isDirectory()) throw new IpcProtocolError("invalid_params", "Local plugin path must be a folder.");
    return deps.pluginDev.loadLocalPlugin(localPath);
  }

  if (request.method === "plugins.copy") {
    if (!deps.pluginDev) throw new IpcProtocolError("unavailable", "Plugin service is unavailable.");
    const params = isRecord(request.params) ? request.params : {};
    const pluginId = validatePluginId(params.pluginId);
    const name = validateOptionalPluginName(params.name);
    return deps.pluginDev.copyPlugin(pluginId, { name });
  }

  if (request.method === "plugins.reload") {
    if (!deps.pluginDev) throw new IpcProtocolError("unavailable", "Plugin service is unavailable.");
    const params = isRecord(request.params) ? request.params : {};
    const pluginId = validatePluginId(params.pluginId);
    return deps.pluginDev.reloadPlugin(pluginId);
  }

  if (request.method === "plugins.unload") {
    if (!deps.pluginDev) throw new IpcProtocolError("unavailable", "Plugin service is unavailable.");
    const params = isRecord(request.params) ? request.params : {};
    const pluginId = validatePluginId(params.pluginId);
    return deps.pluginDev.unloadLocalPlugin(pluginId);
  }

  if (request.method === "plugins.logs") {
    if (!deps.pluginDev) throw new IpcProtocolError("unavailable", "Plugin service is unavailable.");
    const params = isRecord(request.params) ? request.params : {};
    const pluginId = validatePluginId(params.pluginId);
    const sinceSeq = validateOptionalNonNegativeInt(params.sinceSeq, Number.MAX_SAFE_INTEGER, "sinceSeq");
    const limit = validateOptionalNonNegativeInt(params.limit, Number.MAX_SAFE_INTEGER, "limit");
    return deps.pluginDev.getPluginLogs(pluginId, { sinceSeq, limit });
  }

  if (request.method === "lease.acquire") {
    const params = isRecord(request.params) ? request.params : {};
    const requestedPetId = validateRequestedPetId(params.requestedPetId);
    const clientPid = typeof params.clientPid === "number" && params.clientPid > 0 ? params.clientPid : undefined;
    const sessionNonce = validateSessionNonce(params.sessionNonce);
    deps.debug("lease acquire requested", { requestId: request.id, requestedPetId, clientPid, sessionNonce });
    const lease = deps.acquireLease(requestedPetId, clientPid, sessionNonce);
    deps.onLeaseAcquired(requestedPetId, lease, clientPid);
    return lease;
  }

  if (request.method === "lease.heartbeat") {
    const params = isRecord(request.params) ? request.params : {};
    const leaseId = validateRequiredLeaseId(params.leaseId);
    try {
      return deps.heartbeatLease(leaseId);
    } catch {
      deps.debug("lease heartbeat failed", { requestId: request.id, leaseId });
      throw new IpcProtocolError("unknown_lease", "Unknown or expired lease.");
    }
  }

  if (request.method === "lease.release") {
    const params = isRecord(request.params) ? request.params : {};
    const leaseId = validateRequiredLeaseId(params.leaseId);
    deps.debug("lease release requested", { requestId: request.id, leaseId });
    return deps.releaseLease(leaseId);
  }

  if (request.method === "pet.react") {
    const params = isRecord(request.params) ? request.params : {};
    const reaction = validateReaction(params.reaction);
    const lease = getLeaseTarget(params.leaseId, deps);
    const petId = lease?.actualTargetPetId ?? getCurrentDefaultPet(deps).id;
    deps.debug("pet react requested", { requestId: request.id, reaction, leaseId: lease?.leaseId, targetKind: lease?.targetKind, actualPetId: lease?.actualTargetPetId });
    if (lease?.targetKind === "explicit") {
      const applied = deps.applyAgentPetReaction(lease.actualTargetPetId, reaction);
      safeRecordOpenPetsActivity(deps, { kind: "react", reaction, petId, surface: "agent" });
      return { ok: true, reaction, shown: applied.shown, reason: applied.reason, leaseId: lease.leaseId };
    }
    const applied = deps.applyExternalPetReaction(reaction);
    deps.broadcastLanPetActivity(reaction);
    safeRecordOpenPetsActivity(deps, { kind: "react", reaction, petId, surface: "default" });
    return { ok: true, reaction, shown: applied.shown, reason: applied.reason };
  }

  if (request.method === "pet.showMedia") {
    const params = isRecord(request.params) ? request.params : {};
    const mediaPath = validateMediaPath(params.path);
    const message = params.message === undefined ? undefined : validateSayMessage(params.message);
    const reaction = params.reaction === undefined ? undefined : validateReaction(params.reaction);
    const durationMs = validateMediaDurationMs(params.durationMs);
    const clickUrl = validateMediaClickUrl(params.clickUrl);
    let mediaStat: LocalIpcFileStat;
    try {
      mediaStat = await deps.stat(mediaPath);
    } catch {
      throw new IpcProtocolError("invalid_params", "Media path does not exist or is not readable.");
    }
    if (!mediaStat.isFile()) throw new IpcProtocolError("invalid_params", "Media path is not a file.");
    if (mediaStat.size > maxMediaFileBytes) throw new IpcProtocolError("invalid_params", "Media file is too large.");
    const lease = getLeaseTarget(params.leaseId, deps);
    const petId = lease?.actualTargetPetId ?? getCurrentDefaultPet(deps).id;
    deps.debug("pet showMedia requested", { requestId: request.id, reaction, mediaBytes: mediaStat.size, durationMs, leaseId: lease?.leaseId, targetKind: lease?.targetKind, actualPetId: lease?.actualTargetPetId });
    const options = { mediaPath, message, reaction, durationMs, clickUrl };
    if (lease?.targetKind === "explicit") {
      const applied = deps.applyAgentPetShowMedia(lease.actualTargetPetId, options);
      safeRecordOpenPetsActivity(deps, { kind: "say", reaction, petId, surface: "agent" });
      return { ok: true, shown: applied.shown, reason: applied.reason, reaction, leaseId: lease.leaseId };
    }
    const applied = deps.applyExternalPetShowMedia(options);
    safeRecordOpenPetsActivity(deps, { kind: "say", reaction, petId, surface: "default" });
    return { ok: true, shown: applied.shown, reason: applied.reason, reaction };
  }

  if (request.method === "claude.permissionRequest") {
    const prompt = validateClaudePermissionRequest(request.params);
    if (!deps.requestClaudePermission) return null;
    const lease = getLeaseTarget(prompt.leaseId, deps);
    const petId = lease?.actualTargetPetId ?? getCurrentDefaultPet(deps).id;
    return deps.requestClaudePermission(prompt, {
      petId,
      kind: lease?.targetKind ?? "default",
    });
  }

  const params = isRecord(request.params) ? request.params : {};
  const message = validateSayMessage(params.message);
  const reaction = params.reaction === undefined ? undefined : validateReaction(params.reaction);
  const lease = getLeaseTarget(params.leaseId, deps);
  const petId = lease?.actualTargetPetId ?? getCurrentDefaultPet(deps).id;
  deps.debug("pet say requested", { requestId: request.id, reaction, messageLength: message.length, leaseId: lease?.leaseId, targetKind: lease?.targetKind, actualPetId: lease?.actualTargetPetId });
  if (lease?.targetKind === "explicit") {
    const applied = deps.applyAgentPetSay(lease.actualTargetPetId, message, reaction);
    safeRecordOpenPetsActivity(deps, { kind: "say", reaction, petId, surface: "agent" });
    return { ok: true, shown: applied.shown, reason: applied.reason, reaction, leaseId: lease.leaseId };
  }
  const applied = deps.applyExternalPetSay(message, reaction);
  safeRecordOpenPetsActivity(deps, { kind: "say", reaction, petId, surface: "default" });
  return { ok: true, shown: applied.shown, reason: applied.reason, reaction };
}

function safeRecordOpenPetsActivity(deps: LocalIpcRequestHandlerDeps, activity: LocalIpcActivity): void {
  try {
    deps.recordOpenPetsActivity(activity);
  } catch (error) {
    deps.debug("activity record failed", { error: error instanceof Error ? error.message : String(error), kind: activity.kind, reaction: activity.reaction, petId: activity.petId });
  }
}

function validateRequiredLeaseId(value: unknown): string {
  const leaseId = validateOptionalLeaseId(value);
  if (!leaseId) throw new IpcProtocolError("invalid_params", "Lease id is required.");
  return leaseId;
}

function getLeaseTarget(value: unknown, deps: LocalIpcRequestHandlerDeps): LeaseSnapshot | null {
  const leaseId = validateOptionalLeaseId(value);
  if (!leaseId) return null;
  const lease = deps.getLease(leaseId);
  if (!lease) throw new IpcProtocolError("unknown_lease", "Unknown or expired lease.");
  return lease;
}

function getCurrentDefaultPet(deps: LocalIpcRequestHandlerDeps): LocalIpcPet {
  const state = deps.getAppStateSnapshot();
  return state.pets.installed.find((pet) => pet.id === state.preferences.defaultPetId && !pet.broken) ?? deps.builtInPet;
}

function requireNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new IpcProtocolError("invalid_params", `${label} must be a non-empty string.`);
  }
  return value.trim();
}

async function handleManagementRequest(
  request: OpenPetsIpcRequest,
  management: LocalIpcManagementHandlers,
): Promise<Record<string, unknown>> {
  const params = isRecord(request.params) ? request.params : {};

  switch (request.method) {
    case "app.guide":
      return management.guide();
    case "app.context":
      return management.context();
    case "app.diagnostics":
      return management.diagnostics();
    case "pets.catalog": {
      const format = params.format === "motion" || params.format === "classic" || params.format === "all"
        ? params.format
        : undefined;
      const sort = params.sort === "recommended" || params.sort === "downloads" || params.sort === "hearts" || params.sort === "newest"
        ? params.sort
        : undefined;
      const limit = validateOptionalNonNegativeInt(params.limit, 10_000, "limit");
      return management.searchPetCatalog({
        query: typeof params.query === "string" ? params.query : undefined,
        format,
        sort,
        limit,
      });
    }
    case "pets.remove":
      return management.removePet(validateInstallPetId(params.petId));
    case "companions.list":
      return management.listCompanions();
    case "companions.update":
      return management.updateCompanion(requireNonEmptyString(params.target, "target"), params.patch);
    case "companions.set-primary":
      return management.setPrimaryCompanion(requireNonEmptyString(params.target, "target"));
    case "companions.wardrobe.get":
      return management.getPetWardrobe(requireNonEmptyString(params.target, "target"));
    case "companions.wardrobe.set":
      return management.updatePetWardrobe(requireNonEmptyString(params.target, "target"), params.patch);
    case "companions.activities.get":
      return management.getPetActivities(requireNonEmptyString(params.target, "target"));
    case "companions.activities.set": {
      const target = requireNonEmptyString(params.target, "target");
      const enabledIds = Array.isArray(params.enabledIds) && params.enabledIds.every((id) => typeof id === "string")
        ? params.enabledIds as readonly string[]
        : undefined;
      const activityId = typeof params.activityId === "string" ? params.activityId.trim() : undefined;
      const enabled = typeof params.enabled === "boolean" ? params.enabled : undefined;
      return management.setPetActivities(target, { enabledIds, activityId, enabled });
    }
    case "companions.activities.play":
      return management.playPetActivity(
        requireNonEmptyString(params.target, "target"),
        requireNonEmptyString(params.activityId, "activityId"),
      );
    case "companions.reset-position":
      return management.resetPetPosition();
    case "plugins.marketplace": {
      const limit = validateOptionalNonNegativeInt(params.limit, 1_000, "limit");
      return management.searchPluginMarketplace({
        query: typeof params.query === "string" ? params.query : undefined,
        category: typeof params.category === "string" ? params.category : undefined,
        limit,
      });
    }
    case "plugins.inspect":
      return management.inspectPlugin(validatePluginId(params.pluginId));
    case "plugins.install":
      return management.installPlugin(validatePluginId(params.pluginId));
    case "plugins.update":
      return management.updatePlugin(validatePluginId(params.pluginId));
    case "plugins.uninstall":
      return management.uninstallPlugin(validatePluginId(params.pluginId));
    case "plugins.set-enabled": {
      if (typeof params.enabled !== "boolean") {
        throw new IpcProtocolError("invalid_params", "enabled must be a boolean.");
      }
      return management.setPluginEnabled(validatePluginId(params.pluginId), params.enabled);
    }
    case "plugins.config.set": {
      if (!isRecord(params.config) || Array.isArray(params.config)) {
        throw new IpcProtocolError("invalid_params", "config must be an object.");
      }
      const mode = params.mode === "replace" ? "replace" : "merge";
      return management.setPluginConfig(validatePluginId(params.pluginId), params.config, mode);
    }
    case "plugins.presenter.set": {
      const target = params.target === null
        ? null
        : requireNonEmptyString(params.target, "target");
      return management.setPluginPresenter(validatePluginId(params.pluginId), target);
    }
    case "plugins.command": {
      const args = params.args === undefined
        ? undefined
        : isRecord(params.args) && !Array.isArray(params.args)
          ? params.args
          : (() => { throw new IpcProtocolError("invalid_params", "args must be an object."); })();
      return management.runPluginCommand(
        validatePluginId(params.pluginId),
        requireNonEmptyString(params.commandId, "commandId"),
        args,
      );
    }
    case "plugins.reset-data":
      return management.resetPluginData(validatePluginId(params.pluginId));
    case "settings.get":
      return management.getSettings();
    case "settings.set":
      return management.setSettings(params.patch);
    case "providers.list":
      return management.listProviders();
    case "providers.save":
      return management.saveProvider(params);
    case "providers.select": {
      const role = requireNonEmptyString(params.role, "role");
      const profileId = params.profileId === null
        ? null
        : requireNonEmptyString(params.profileId, "profileId");
      return management.selectProvider(role, profileId);
    }
    case "providers.test":
      return management.testProvider(requireNonEmptyString(params.profileId, "profileId"));
    case "providers.delete":
      return management.deleteProvider(requireNonEmptyString(params.profileId, "profileId"));
    default:
      throw new IpcProtocolError("unknown_method", "Unknown IPC method.");
  }
}
