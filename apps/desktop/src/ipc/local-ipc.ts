import { presentClaudePermissionPrompt } from "./claude-permission-prompt.js";
import { randomBytes } from "node:crypto";
import net from "node:net";

import { Notification, shell, systemPreferences } from "electron";

import { applyAgentPetReaction, applyAgentPetSay, applyAgentPetShowMedia, clearAgentPetLeaseState, repositionConfinedPet, showAgentPet } from "../pets/agent-pet-controller.js";
import { getAppStateSnapshot } from "../state/state-store.js";
import { recordOpenPetsActivity } from "../state/activity-counters-state.js";
import { builtInPet, legacyBuiltInPetId } from "../pets/built-in-pet.js";
import { applyExternalPetReaction, applyExternalPetSay, applyExternalPetShowMedia, getDefaultPetPaused, isDefaultPetVisible } from "../pets/companion-carriers.js";
import { LeaseManager } from "./lease-manager.js";
import { debug, error as logError, info } from "../shared/logger.js";
import { cleanupUnixSocket, getDiscoveryFilePath, getIpcEndpointConfig, parseIpcEndpoint, protectUnixSocket, removeDiscoveryFile, writeDiscoveryFile, type IpcEndpoint, type IpcEndpointConfig, type OpenPetsDiscoveryFile } from "./local-ipc-paths.js";
import { stat } from "node:fs/promises";
import { installPet, installPetFromFolderWithResult, installPetFromZipFileWithResult } from "../pets/pet-installation.js";
import { clearConfinementState, setConfinementState } from "../platform/confinement-manager.js";
import { isConfinementSupported } from "../platform/capabilities.js";
import { findTerminalWindowForPid, subscribeWindowTracking } from "../platform/window-tracker.js";
import { warnPetFallback } from "../pets/pet-fallback-notify.js";
import { getEligiblePoolPetIds, resolvePoolAssignment } from "../pets/pet-pool.js";
import { t } from "../i18n/index.js";
import { broadcastLanPetActivity } from "../lan/lan-controller.js";
import { createLocalIpcRequestHandler } from "./local-ipc-request-handler.js";
import { createLocalIpcManagementHandlers } from "./local-ipc-management.js";
import { IpcProtocolError } from "./local-ipc-protocol.js";
import { handleLocalIpcSocket } from "./local-ipc-transport.js";
import { createLocalIpcConfinementCoordinator, type LocalIpcConfinementCoordinator } from "./local-ipc-confinement.js";
import { getPluginService } from "../plugins/plugin-service.js";
import { notifyPluginRecordsRefresh } from "../shared/shell-ui-port.js";

let ipcServer: net.Server | null = null;
let ipcDiscovery: OpenPetsDiscoveryFile | null = null;
let leaseCleanupTimer: NodeJS.Timeout | null = null;
/** leaseId → window-tracking unsubscribe function (for confined agent pets). */
let confinementCoordinator: LocalIpcConfinementCoordinator;
const leaseManager = new LeaseManager({
  resolveTarget: resolveLeaseTarget,
  getDefaultPetId: () => getCurrentDefaultPet().id,
  getPetDisplayName: (petId, targetKind) => targetKind === "default" ? getCurrentDefaultPet().displayName : getPetDisplayName(petId),
  onFirstExplicitLease: showAgentPet,
  onLastExplicitLease: handleLastExplicitLease,
  onLeaseReleased: (lease) => confinementCoordinator.stopLease(lease.leaseId),
  onLog: (level, message, fields) => level === "debug" ? debug("lease", message, fields) : info("lease", message, fields),
  isPetEligible,
});

/** Tracks requestedPetIds for which we have already shown a fallback warning notification. */
const warnedFallbackPets = new Set<string>();

/** PIDs of sessions that had pool pets when pool was disabled. Used to respawn on re-enable. */
const suspendedPoolSessions = new Map<number, string | undefined>();

const safePetIdPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;

confinementCoordinator = createLocalIpcConfinementCoordinator({
  getRawLease: (leaseId) => leaseManager.getRawLease(leaseId),
  findTerminalWindow: findTerminalWindowForPid,
  subscribeWindowTracking,
  setTerminalIdentity: (leaseId, terminalInfo) => leaseManager.setTerminalIdentity(leaseId, {
    terminalOwnerPid: terminalInfo.terminalPid,
    terminalAppName: terminalInfo.appName,
    terminalWindowId: terminalInfo.window?.id,
  }),
  setConfinementState,
  repositionConfinedPet,
  clearConfinementState,
  getScreenPermissionStatus: () =>
    process.platform === "darwin"
      ? systemPreferences.getMediaAccessStatus("screen")
      : "granted",
  promptScreenPermission: () => {
    if (process.platform === "darwin") {
      void shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture");
    }
  },
  notifyScreenPermission: (leaseId, onAction) => {
    if (process.platform !== "darwin") return;
    info("ipc", "Screen Recording permission not granted — showing notification", {
      leaseId,
      status: systemPreferences.getMediaAccessStatus("screen"),
    });
    if (!Notification.isSupported()) return;
    const title = t("confinement.screenPermission.title");
    const body = t("confinement.screenPermission.body");
    const notification = new Notification({ title, body, silent: true });
    notification.on("click", onAction);
    notification.show();
  },
  log: (message, fields) => info("ipc", message, fields),
});

const handleRawRequest = createLocalIpcRequestHandler({
  getAppVersion: () => ipcDiscovery?.appVersion ?? "0.0.0",
  getAppStateSnapshot,
  builtInPet,
  getDefaultPetPaused,
  isDefaultPetVisible,
  installPet,
  installPetFromFolderWithResult,
  installPetFromZipFileWithResult,
  stat,
  acquireLease: (requestedPetId, clientPid, sessionNonce) => leaseManager.acquire(requestedPetId, clientPid, sessionNonce),
  getLease: (leaseId) => leaseManager.get(leaseId),
  heartbeatLease: (leaseId) => leaseManager.heartbeat(leaseId),
  releaseLease: (leaseId) => leaseManager.release(leaseId),
  onLeaseAcquired: (requestedPetId, lease, clientPid) => {
    warnPetFallback(requestedPetId, lease.fallbackReason, warnedFallbackPets);
    // Resolve terminal window identity asynchronously (non-blocking).
    // Only attempt on macOS where window-bounds polling is supported.
    if (clientPid !== undefined && isConfinementSupported()) {
      void confinementCoordinator.trackLease(lease.leaseId, clientPid);
    }
  },
  applyAgentPetReaction,
  applyAgentPetSay,
  applyAgentPetShowMedia,
  applyExternalPetReaction,
  applyExternalPetSay,
  applyExternalPetShowMedia,
  requestClaudePermission: presentClaudePermissionPrompt,
  broadcastLanPetActivity,
  recordOpenPetsActivity,
  management: createLocalIpcManagementHandlers(),
  pluginDev: {
    listPlugins: async () => {
      const snapshot = await getPluginService().getSnapshot();
      return snapshot.plugins.map((plugin) => ({
        id: plugin.id,
        name: plugin.name,
        version: plugin.version,
        source: plugin.source,
        sourcePath: plugin.sourcePath,
        localOverride: plugin.localOverride,
        enabled: plugin.enabled,
        brokenReason: plugin.brokenReason,
        lastReloadError: plugin.lastReloadError,
      }));
    },
    loadLocalPlugin: async (localPath) => {
      const service = getPluginService();
      const result = await service.loadLocalPath(localPath, { autoApprove: true });
      notifyPluginRecordsRefresh();
      if (!result.ok) throw new IpcProtocolError("plugin_load_failed", result.error);
      const pluginId = result.pluginId;
      const loaded = pluginId ? result.snapshot.plugins.find((plugin) => plugin.id === pluginId) : undefined;
      if (!loaded) throw new IpcProtocolError("plugin_load_failed", "Local plugin did not appear after load.");
      return {
        ok: true,
        pluginId: loaded.id,
        version: loaded.version,
        enabled: loaded.enabled,
        brokenReason: loaded.brokenReason,
      };
    },
    reloadPlugin: async (pluginId) => {
      const service = getPluginService();
      const record = service.stateStore.getRecord(pluginId);
      if (!record) throw new IpcProtocolError("not_found", `Plugin is not installed: ${pluginId}`);
      const result = record.source === "local" && record.sourcePath
        ? await service.loadLocalPath(record.sourcePath, { autoApprove: true })
        : await service.reload(pluginId);
      notifyPluginRecordsRefresh();
      if (!result.ok) throw new IpcProtocolError("plugin_reload_failed", result.error);
      const updated = result.snapshot.plugins.find((plugin) => plugin.id === pluginId);
      return {
        ok: true,
        pluginId,
        version: updated?.version ?? record.version,
        enabled: updated?.enabled ?? record.enabled,
        brokenReason: updated?.brokenReason,
        lastReloadError: updated?.lastReloadError,
      };
    },
    unloadLocalPlugin: async (pluginId) => {
      const service = getPluginService();
      const record = service.stateStore.getRecord(pluginId);
      if (!record || record.source !== "local") {
        throw new IpcProtocolError("invalid_params", `No local dev plugin loaded with id: ${pluginId}`);
      }
      const restored = Boolean(record.localOverrideOf);
      const result = restored ? await service.stopLocalOverride(pluginId) : await service.uninstall(pluginId);
      notifyPluginRecordsRefresh();
      if (!result.ok) throw new IpcProtocolError("plugin_unload_failed", result.error);
      return { ok: true, pluginId, restored };
    },
    getPluginLogs: async (pluginId, options) => {
      const service = getPluginService();
      const record = service.stateStore.getRecord(pluginId);
      if (!record) throw new IpcProtocolError("not_found", `Plugin is not installed: ${pluginId}`);
      const logs = service.runtime.getPluginLogs(pluginId, { sinceSeq: options.sinceSeq, limit: options.limit ?? 50 });
      const inspector = service.runtime.getInspectorState(pluginId);
      return {
        ok: true,
        pluginId,
        logs,
        lastError: inspector.lastError,
        brokenReason: record.brokenReason,
        lastReloadError: record.lastReloadError,
      };
    },
  },
  debug: (message, fields) => debug("ipc", message, fields),
  logError: (error, requestId) => logError("ipc", "request failed", error instanceof Error ? error : { error }, { requestId }),
});

export async function startLocalIpcServer(): Promise<void> {
  if (ipcServer) {
    debug("ipc", "start skipped", { reason: "already-started" });
    return;
  }

  const endpointConfig = getIpcEndpointConfig();
  const token = randomBytes(32).toString("base64url");
  cleanupUnixSocket(endpointConfig.advertisedEndpoint);

  const server = net.createServer((socket) => handleSocket(socket, token, endpointConfig));

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    listenOnEndpoint(server, endpointConfig.bindEndpoint, () => {
      server.off("error", reject);
      protectUnixSocket(endpointConfig.advertisedEndpoint);
      resolve();
    });
  });
  server.on("error", (error) => {
    logError("ipc", "server error", error);
    console.error("OpenPets local IPC server error.", error);
  });

  ipcServer = server;
  const listeningEndpoint = getListeningEndpoint(server, endpointConfig);
  ipcDiscovery = writeDiscoveryFile(listeningEndpoint, token);
  leaseCleanupTimer = setInterval(() => {
    leaseManager.cleanupExpired();
    leaseManager.checkPidLiveness();
  }, 5_000);
  leaseCleanupTimer.unref?.();
  info("ipc", "server started", { endpointKind: endpointConfig.bindEndpoint.kind, bindEndpoint: formatEndpoint(endpointConfig.bindEndpoint), advertisedEndpoint: listeningEndpoint, discoveryPath: getDiscoveryFilePath() });
  console.log(`OpenPets local IPC listening at ${listeningEndpoint}.`);
}

export function stopLocalIpcServer(): void {
  const server = ipcServer;
  const discovery = ipcDiscovery;
  ipcServer = null;
  ipcDiscovery = null;
  info("ipc", "server stopping", { hadServer: Boolean(server), discoveryPath: discovery ? getDiscoveryFilePath() : undefined, endpoint: discovery?.endpoint });
  if (leaseCleanupTimer) clearInterval(leaseCleanupTimer);
  leaseCleanupTimer = null;
  removeDiscoveryFile(discovery);

  if (server) {
    server.close();
  }

  if (discovery) {
    cleanupUnixSocket(discovery.endpoint);
  }
}

/**
 * Handle petPoolEnabled toggle: despawn all active pool pets on disable,
 * respawn pets for still-alive sessions on re-enable.
 * Must be called AFTER the preference has been updated in app state.
 */
export function dispatchPoolToggle(enabled: boolean): void {
  if (!enabled) {
    // Despawn all active pool pets and remember their PIDs for respawn.
    const explicitLeases = leaseManager.getExplicitLeaseSnapshots();
    for (const lease of explicitLeases) {
      const rawLease = leaseManager.getRawLease(lease.leaseId);
      if (!rawLease || rawLease.requestedPetId !== undefined) continue;
      if (lease.clientPid && lease.clientPid > 0) {
        suspendedPoolSessions.set(lease.clientPid, rawLease.sessionNonce);
      }
      leaseManager.release(lease.leaseId);
    }
  } else {
    // Re-enable: spawn pets for suspended sessions whose PIDs are still alive.
    const sessionsToRespawn = [...suspendedPoolSessions];
    suspendedPoolSessions.clear();
    for (const [pid, sessionNonce] of sessionsToRespawn) {
      try {
        process.kill(pid, 0);
      } catch {
        continue; // Dead process — skip.
      }
      try {
        leaseManager.acquire(undefined, pid, sessionNonce);
        info("ipc", "respawned pool pet for suspended session", { pid });
      } catch (err) {
        debug("ipc", "pool respawn acquire failed", { pid, error: err instanceof Error ? err.message : String(err) });
      }
    }
  }
}

function handleSocket(socket: net.Socket, token: string, endpointConfig: IpcEndpointConfig): void {
  const bindEndpoint = endpointConfig.bindEndpoint;
  if (bindEndpoint.kind === "tcp" && !isAllowedRemoteAddress(socket.remoteAddress, bindEndpoint.host)) {
    info("ipc", "socket rejected", { reason: "unauthorized-remote", remoteAddress: socket.remoteAddress, bindHost: bindEndpoint.host });
    socket.destroy();
    return;
  }

  handleLocalIpcSocket(socket, token, handleRawRequest);

  socket.on("error", (error) => {
    if (isBenignSocketCloseError(error)) return;
    logError("ipc", "client socket error", error);
    console.error("OpenPets local IPC client socket error.", error);
  });
}

function listenOnEndpoint(server: net.Server, endpoint: IpcEndpoint, callback: () => void): void {
  if (endpoint.kind === "tcp") {
    server.listen({ host: endpoint.host, port: endpoint.port }, callback);
    return;
  }

  server.listen(endpoint.path, callback);
}

function getListeningEndpoint(server: net.Server, endpointConfig: IpcEndpointConfig): string {
  const bindEndpoint = endpointConfig.bindEndpoint;
  if (bindEndpoint.kind !== "tcp") return bindEndpoint.path;

  const address = server.address();
  const actualPort = (!address || typeof address === "string") ? bindEndpoint.port : address.port;

  // Use the advertised endpoint if it's different from bind endpoint
  const advertisedParsed = parseIpcEndpoint(endpointConfig.advertisedEndpoint, { allowPortZero: true, allowNonLoopback: true });
  if (advertisedParsed.kind === "tcp" && advertisedParsed.host !== bindEndpoint.host) {
    // Use advertised host with actual port (in case bind used port 0)
    return `tcp://${advertisedParsed.host}:${actualPort}`;
  }

  return `tcp://${bindEndpoint.host}:${actualPort}`;
}

function formatEndpoint(endpoint: IpcEndpoint): string {
  if (endpoint.kind === "tcp") return `tcp://${endpoint.host}:${endpoint.port}`;
  return endpoint.path;
}

function isAllowedRemoteAddress(address: string | undefined, bindHost: string): boolean {
  if (!address) return false;

  // Always allow loopback
  if (address === "::1" || isLoopbackAddress(address)) {
    return true;
  }

  // If binding to 0.0.0.0 or non-loopback, allow private/local addresses
  if (bindHost === "0.0.0.0" || bindHost !== "127.0.0.1") {
    return isPrivateOrLocalAddress(address);
  }

  return false;
}

function isLoopbackAddress(address: string): boolean {
  if (address.startsWith("::ffff:")) {
    address = address.slice(7);
  }

  const parts = address.split(".").map(Number);
  return parts.length === 4 && parts[0] === 127 && parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255);
}

function isPrivateOrLocalAddress(address: string): boolean {
  // Handle IPv4-mapped IPv6 addresses
  if (address.startsWith("::ffff:")) {
    address = address.slice(7);
  }

  const parts = address.split(".").map(Number);
  if (parts.length !== 4) return false;

  // Loopback: 127.0.0.0/8
  if (parts[0] === 127) return true;

  // Private: 10.0.0.0/8
  if (parts[0] === 10) return true;

  // Private: 172.16.0.0/12
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;

  // Private: 192.168.0.0/16
  if (parts[0] === 192 && parts[1] === 168) return true;

  // Link-local: 169.254.0.0/16
  if (parts[0] === 169 && parts[1] === 254) return true;

  return false;
}

function handleLastExplicitLease(petId: string): void {
  info("ipc", "last explicit lease ended", { petId });
  try {
    clearAgentPetLeaseState(petId);
  } finally {
    confinementCoordinator.clearPetConfinement(petId);
  }
}

function isBenignSocketCloseError(error: NodeJS.ErrnoException): boolean {
  return error.code === "EPIPE" || error.code === "ECONNRESET" || error.code === "ERR_STREAM_DESTROYED";
}

function resolveLeaseTarget(requestedPetId: string | undefined): { readonly targetKind: "default" | "explicit"; readonly actualPetId: string; readonly fallbackReason?: "invalid_pet_id" | "pet_not_installed" | "pet_broken" | "default_broken_fallback_builtin" } {
  const defaultPet = getCurrentDefaultPetWithFallback();

  if (!requestedPetId) {
    // No explicit pet requested — check pool before falling back to default.
    // INVARIANT: tryResolveFromPool() and the subsequent lease registration in
    // LeaseManager.acquire() MUST remain synchronous (no await between them);
    // otherwise two concurrent acquire(undefined) calls could claim the same slot.
    const poolResult = tryResolveFromPool();
    if (poolResult) return { targetKind: "explicit", actualPetId: poolResult.petId };
    return { targetKind: "default", actualPetId: defaultPet.id, fallbackReason: defaultPet.fallbackReason };
  }

  // Explicit request for the built-in or the current default: honour it directly
  // without consulting the pool (pre-pool semantics, "explicit always wins").
  if (requestedPetId === builtInPet.id || requestedPetId === legacyBuiltInPetId || requestedPetId === defaultPet.id) {
    return { targetKind: "default", actualPetId: defaultPet.id };
  }

  if (!safePetIdPattern.test(requestedPetId)) {
    return { targetKind: "default", actualPetId: defaultPet.id, fallbackReason: "invalid_pet_id" };
  }
  const pet = getAppStateSnapshot().pets.installed.find((candidate) => candidate.id === requestedPetId);
  if (!pet) return { targetKind: "default", actualPetId: defaultPet.id, fallbackReason: "pet_not_installed" };
  if (pet.broken) return { targetKind: "default", actualPetId: defaultPet.id, fallbackReason: "pet_broken" };
  return { targetKind: "explicit", actualPetId: pet.id };
}

function tryResolveFromPool(): { readonly petId: string } | null {
  const state = getAppStateSnapshot();
  // Master toggle: when disabled, ignore the pool entirely (legacy shared-default behaviour).
  // Platform-independent — this resolution path runs identically on macOS, Windows and Linux,
  // and for any MCP client (Claude Code CLI, opencode, Cursor, …) that acquires a no-pet lease.
  if (!state.preferences.petPoolEnabled) return null;
  const pool = state.preferences.petPoolOrder;
  if (!pool || pool.length === 0) return null;

  const defaultPet = getCurrentDefaultPet();
  // A pinned pet already owns a persistent window, so the pool must not assign it to a
  // session as well — that would draw the same pet in two windows. When every eligible
  // pet is pinned the pool resolves to null and the session falls back to the default pet.
  const pinnedPets = new Set(state.preferences.pinnedPets ?? []);
  const eligiblePetIds = getEligiblePoolPetIds(state.pets.installed, builtInPet.id, defaultPet.id).filter((petId) => !pinnedPets.has(petId));
  return resolvePoolAssignment({
    orderedPool: pool,
    eligiblePetIds,
    countActiveExplicit: (petId) => leaseManager.countExplicitLeases(petId),
  });
}

function getCurrentDefaultPet(): { readonly id: string; readonly displayName: string } {
  const pet = getCurrentDefaultPetWithFallback();
  return { id: pet.id, displayName: pet.displayName };
}

function getCurrentDefaultPetWithFallback(): { readonly id: string; readonly displayName: string; readonly fallbackReason?: "default_broken_fallback_builtin" } {
  const state = getAppStateSnapshot();
  const configuredDefault = state.pets.installed.find((pet) => pet.id === state.preferences.defaultPetId);
  if (configuredDefault && !configuredDefault.broken) return configuredDefault;
  return { ...builtInPet, fallbackReason: "default_broken_fallback_builtin" };
}

function getPetDisplayName(petId: string): string {
  return getAppStateSnapshot().pets.installed.find((pet) => pet.id === petId)?.displayName ?? petId;
}

function isPetEligible(petId: string): boolean {
  return getAppStateSnapshot().pets.installed.some((pet) => pet.id === petId && !pet.broken);
}
