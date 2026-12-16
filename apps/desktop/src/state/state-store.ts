import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { app } from "electron";

import { writeAtomicBytes } from "../shared/atomic-json-store.js";
import { warn } from "../shared/logger.js";
import type { OpenPetsStateV1 } from "./app-state-types.js";
import type { CompanionSnapshot } from "./companion-state.js";
import { cloneState } from "./state-normalization.js";
import {
  normalizeStateWithMeta,
  serializeState,
  validatePersistedState,
  withStartupWhatsNewSeenVersion,
} from "./state-persistence.js";
import {
  encodeV5State,
  pendingPetRediscoveryMarkerName,
  prepareV5Domain,
  type V5DomainOrigin,
} from "./v5-domain.js";

const directInstallLockName = ".install-pet.lock";
const directInstallLockStaleMs = 10 * 60 * 1000;
const activityFlushDelayMs = 500;

let statePath: string | null = null;
let currentState: OpenPetsStateV1 | null = null;
let startupInstallLockPath: string | null = null;
let domainRootPath: string | null = null;
let domainOrigin: V5DomainOrigin | null = null;
let installedAvailabilityChecked = false;
let needsDiskPetRediscovery = false;
let activityFlushTimer: NodeJS.Timeout | null = null;
let activityDirty = false;
const companionListeners = new Set<(snapshot: CompanionSnapshot) => void>();

export function addCompanionListener(listener: (snapshot: CompanionSnapshot) => void): () => void {
  companionListeners.add(listener);
  return () => companionListeners.delete(listener);
}

export function getInstalledAvailabilityChecked(): boolean {
  return installedAvailabilityChecked;
}

export function setInstalledAvailabilityChecked(checked: boolean): void {
  installedAvailabilityChecked = checked;
}

export function getNeedsDiskPetRediscovery(): boolean {
  return needsDiskPetRediscovery;
}

export function setNeedsDiskPetRediscovery(needed: boolean): void {
  needsDiskPetRediscovery = needed;
}

function clearActivityFlushTimer(): void {
  if (!activityFlushTimer) return;
  clearTimeout(activityFlushTimer);
  activityFlushTimer = null;
}

/** Flush any coalesced `recordOpenPetsActivity()` writes synchronously before shutdown. */
export function flushPendingAppStateSync(): void {
  clearActivityFlushTimer();
  if (!activityDirty || !currentState || !statePath) {
    activityDirty = false;
    return;
  }
  activityDirty = false;
  writeStateToDisk(currentState);
}

export function initializeAppState(): void {
  clearActivityFlushTimer();
  activityDirty = false;
  const userDataPath = app.getPath("userData");
  installedAvailabilityChecked = false;
  needsDiskPetRediscovery = false;
  let droppedInvalidPetsDuringStartup = false;
  startupInstallLockPath = acquireStartupInstallLock(userDataPath);
  try {
    const domain = prepareV5Domain({
      userDataPath,
      normalizeState: (source, origin) => {
        const result = normalizeStateWithMeta(source, false, userDataPath);
        if (result.droppedInvalidPets) {
          droppedInvalidPetsDuringStartup = true;
        }
        return serializeState(withStartupWhatsNewSeenVersion(result.state, origin === "fresh"));
      },
      validateState: validatePersistedState,
      onLegacyArchiveUnavailable: () => {
        warn("state", "v4 conversation history could not be imported; the original archive was left in place");
      },
      onRecovery: (event) => {
        warn("state", "recovered OpenPets state during startup", {
          kind: event.kind,
          reason: event.reason,
          ...("backupPath" in event && event.backupPath ? { backupPath: event.backupPath } : {}),
          ...("quarantinePath" in event ? { quarantinePath: event.quarantinePath } : {}),
        });
      },
      shouldMarkPendingRediscovery: () => droppedInvalidPetsDuringStartup,
    });
    const persisted = readStateFile(domain.statePath);
    validatePersistedState(persisted);
    statePath = domain.statePath;
    domainRootPath = domain.rootPath;
    domainOrigin = domain.origin;
    needsDiskPetRediscovery = domain.recovered
      || droppedInvalidPetsDuringStartup
      || existsSync(join(domain.rootPath, pendingPetRediscoveryMarkerName));
    currentState = normalizeStateWithMeta(persisted, false).state;
    console.log(`OpenPets state initialized at ${statePath}.`);
  } catch (error) {
    statePath = null;
    domainRootPath = null;
    domainOrigin = null;
    needsDiskPetRediscovery = false;
    currentState = null;
    releaseStartupInstallLock();
    throw error;
  }
}

export function getV5DomainRootPath(): string {
  if (!domainRootPath) throw new Error("OpenPets v5 domain has not been initialized.");
  return domainRootPath;
}

export function getV5DomainOrigin(): V5DomainOrigin {
  if (!domainOrigin) throw new Error("OpenPets v5 domain has not been initialized.");
  return domainOrigin;
}

export function releaseStartupInstallLock(): void {
  const lockPath = startupInstallLockPath;
  startupInstallLockPath = null;
  if (lockPath) rmSync(lockPath, { recursive: true, force: true });
}

export function getAppStateSnapshot(): OpenPetsStateV1 {
  return cloneState(getInitializedState());
}

export function getStateFilePath(): string {
  if (!statePath) {
    throw new Error("OpenPets app state has not been initialized.");
  }
  return statePath;
}

export function getInitializedState(): OpenPetsStateV1 {
  if (!currentState) {
    throw new Error("OpenPets app state has not been initialized.");
  }
  return currentState;
}

export function commitState(nextState: OpenPetsStateV1, options: { readonly deferWrite?: boolean } = {}): void {
  const previous = currentState?.companions;
  if (options.deferWrite) {
    currentState = nextState;
    activityDirty = true;
    if (!activityFlushTimer) {
      activityFlushTimer = setTimeout(() => {
        flushPendingAppStateSync();
      }, activityFlushDelayMs);
      activityFlushTimer.unref?.();
    }
  } else {
    clearActivityFlushTimer();
    activityDirty = false;
    writeStateToDisk(nextState);
    currentState = nextState;
  }
  if (JSON.stringify(previous) !== JSON.stringify(nextState.companions)) {
    for (const listener of companionListeners) {
      try {
        listener(structuredClone(nextState.companions));
      } catch (error) {
        console.error("Companion state listener failed.", error);
      }
    }
  }
}

function writeStateToDisk(state: OpenPetsStateV1): void {
  const path = getStateFilePath();
  const serialized = serializeState(state);
  validatePersistedState(serialized);
  writeAtomicBytes(path, encodeV5State(serialized), { mode: 0o600 });
}

function readStateFile(path: string): unknown {
  if (!existsSync(path)) {
    return undefined;
  }

  try {
    return JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch (error) {
    throw new Error(`Failed to read OpenPets state from ${path}.`, { cause: error });
  }
}

function acquireStartupInstallLock(userDataPath: string): string {
  mkdirSync(userDataPath, { recursive: true, mode: 0o700 });
  const lockPath = join(userDataPath, directInstallLockName);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      mkdirSync(lockPath, { mode: 0o700 });
      writeFileSync(join(lockPath, "owner.json"), `${JSON.stringify({ pid: process.pid, createdAt: Date.now(), command: "openpets-startup" })}\n`, "utf8");
      return lockPath;
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      if (code !== "EEXIST") throw error;
      if (isStaleInstallLock(lockPath)) {
        rmSync(lockPath, { recursive: true, force: true });
        continue;
      }
      throw new Error("OpenPets cannot start while a direct pet install is in progress. Wait for install-pet to finish, then reopen OpenPets.");
    }
  }
  throw new Error("Could not acquire OpenPets startup lock.");
}

function isStaleInstallLock(lockPath: string): boolean {
  try {
    const owner = JSON.parse(readFileSync(join(lockPath, "owner.json"), "utf8")) as { readonly pid?: unknown; readonly createdAt?: unknown };
    if (typeof owner.createdAt === "number" && Date.now() - owner.createdAt > directInstallLockStaleMs) return true;
    if (typeof owner.pid === "number" && owner.pid > 0) return !isProcessAlive(owner.pid);
  } catch (error) {
    // Fall back to mtime for old/partial locks.
    warn("state", "failed to inspect install lock owner metadata", { lockPath, error: String(error) });
  }
  try {
    return Date.now() - statSync(lockPath).mtimeMs > directInstallLockStaleMs;
  } catch {
    return true;
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
    return code === "EPERM";
  }
}
