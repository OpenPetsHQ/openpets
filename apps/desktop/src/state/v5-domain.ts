import {
  closeSync,
  constants,
  copyFileSync,
  fstatSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  openSync,
  readSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { writeAtomicBytes } from "../shared/atomic-json-store.js";
import {
  LOCAL_CONVERSATION_ARCHIVE_MAX_BYTES,
  PET_ASSISTANT_ARCHIVE_FILE_NAME,
  PET_ASSISTANT_CONVERSATION_ID,
  parsePetAssistantArchive,
  type PetAssistantArchivedMessage,
} from "../assistant/pet-assistant-archive.js";
import { companionConversationId, companionConversationPath } from "../assistant/v5-conversation-store.js";

export type V5DomainOrigin = "fresh" | "imported";

export type V5DomainRecoveryEvent =
  | { readonly kind: "legacy-missing-state"; readonly reason: string }
  | { readonly kind: "legacy-corrupt-state"; readonly reason: string }
  | { readonly kind: "v5-salvaged"; readonly reason: string; readonly backupPath?: string }
  | { readonly kind: "v5-quarantined"; readonly reason: string; readonly quarantinePath: string };

export interface PrepareV5DomainOptions {
  readonly userDataPath: string;
  readonly normalizeState: (source: unknown, origin: V5DomainOrigin, recovered?: boolean) => unknown;
  /** Throw if the normalized or previously committed state is invalid. */
  readonly validateState: (state: unknown) => void;
  readonly onLegacyArchiveUnavailable?: (error: unknown) => void;
  readonly onRecovery?: (event: V5DomainRecoveryEvent) => void;
  /** Returns true when disk pet rediscovery should be marked pending atomically with domain creation/salvage. */
  readonly shouldMarkPendingRediscovery?: () => boolean;
  /** Test seam for a failed atomic promotion. */
  readonly renameStage?: typeof renameSync;
}

export const pendingPetRediscoveryMarkerName = ".pending-pet-rediscovery";

export interface V5Domain {
  readonly rootPath: string;
  readonly statePath: string;
  readonly origin: V5DomainOrigin;
  readonly created: boolean;
  readonly recovered: boolean;
}

const stateName = "openpets-state.json";
const historyName = PET_ASSISTANT_ARCHIVE_FILE_NAME;
const manifestName = "manifest.json";
const maxStateBytes = 4 * 1024 * 1024;
const stageMarker = ".openpets-v5-import";
const stageMarkerContents = "openpets-v5-import-stage-1\n";
const profileEvidence = [
  historyName,
  "pets",
  "team-pets",
  "plugins",
  "plugins-dev",
  "team-plugins",
  "plugin-storage",
  "plugin-user-sounds",
  "openpets-plugin-state.json",
  "openpets-plugin-platform.json",
  "plugin-secrets.json",
  "openpets-team-state.json",
  "openpets-team-credential.bin",
  "openpets-manager-check-in-state.json",
  "openpets-remote-control.json",
  "agent-setup-actions.json",
];

/** Every v5 state writer uses the same byte ceiling as startup. */
export function encodeV5State(state: unknown): string {
  const json = JSON.stringify(state);
  if (json === undefined) throw new Error("Invalid OpenPets v5 state.");
  const contents = `${json}\n`;
  if (Buffer.byteLength(contents, "utf8") > maxStateBytes) {
    throw new Error("OpenPets v5 state exceeds the supported size.");
  }
  return contents;
}

function pathExists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

const fileAccessErrorCodes = new Set([
  "EACCES", "EPERM", "EIO", "EBUSY", "EMFILE", "ENFILE", "ENOMEM", "EROFS", "ENOSPC", "EAGAIN", "ETIMEDOUT",
]);

/** OS/permission/IO errors indicate an unreadable environment, not corrupt content. */
export function isFileAccessError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  const code = (error as { readonly code?: unknown }).code;
  return typeof code === "string" && fileAccessErrorCodes.has(code);
}

function readBoundedFile(path: string, maxBytes: number): Buffer {
  const entry = lstatSync(path);
  if (!entry.isFile() || entry.isSymbolicLink()) {
    throw new Error(`Expected a regular, non-symlink file: ${path}`);
  }
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const file = fstatSync(fd);
    if (!file.isFile() || file.size > maxBytes || file.dev !== entry.dev || file.ino !== entry.ino) {
      throw new Error(`Invalid or oversized file: ${path}`);
    }
    const bytes = Buffer.alloc(maxBytes + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(fd, bytes, length, bytes.length - length, null);
      if (count === 0) break;
      length += count;
    }
    if (length > maxBytes) throw new Error(`Oversized file: ${path}`);
    return bytes.subarray(0, length);
  } finally {
    closeSync(fd);
  }
}

function parseObject(bytes: Buffer, path: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error(`Invalid JSON in ${path}; restore the file before starting OpenPets.`);
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Invalid data in ${path}; restore the file before starting OpenPets.`);
  }
  return value as Record<string, unknown>;
}

function assertLockHeld(userDataPath: string): void {
  const lockPath = join(userDataPath, ".install-pet.lock");
  try {
    const lock = lstatSync(lockPath);
    if (!lock.isDirectory() || lock.isSymbolicLink()) throw new Error("Invalid lock directory");
    const owner = parseObject(readBoundedFile(join(lockPath, "owner.json"), 4096), lockPath);
    if (owner.pid !== process.pid) throw new Error("Lock belongs to another process");
  } catch {
    throw new Error("OpenPets v5 import requires the startup install lock held by this process.");
  }
}

function validateState(state: unknown, validate: (state: unknown) => void): void {
  if (typeof state !== "object" || state === null || Array.isArray(state)) {
    throw new Error("Invalid OpenPets v5 state.");
  }
  validate(state);
}

function readLegacyArchive(path: string, onUnavailable: PrepareV5DomainOptions["onLegacyArchiveUnavailable"]): readonly PetAssistantArchivedMessage[] | undefined {
  try {
    // Archive writes include a trailing newline outside the retained message budget.
    const bytes = readBoundedFile(path, LOCAL_CONVERSATION_ARCHIVE_MAX_BYTES + 1);
    return parsePetAssistantArchive(bytes.toString("utf8"), PET_ASSISTANT_CONVERSATION_ID);
  } catch (error) {
    if (!isMissing(error)) onUnavailable?.(error);
    return undefined;
  }
}

function importConversation(history: readonly PetAssistantArchivedMessage[], state: Record<string, unknown>): {
  readonly companionId: string;
  readonly contents: string;
} {
  const companions = state.companions;
  if (state.version !== 5 || typeof companions !== "object" || companions === null || Array.isArray(companions)) {
    throw new Error("Cannot import conversation: normalized v5 companion state is invalid.");
  }
  const companionState = companions as Record<string, unknown>;
  const primary = companionState.primaryCompanionId;
  if (typeof primary !== "string") throw new Error("Cannot import conversation: primary companion identity is missing.");
  if (!Array.isArray(companionState.companions) || !companionState.companions.some((item: unknown) =>
    typeof item === "object" && item !== null && !Array.isArray(item) && (item as Record<string, unknown>).id === primary)) {
    throw new Error("Cannot import conversation: primary companion is not present in v5 state.");
  }
  const conversationId = companionConversationId(primary);
  const messages = history.map((message) => ({ ...message, conversationId }));
  return { companionId: primary, contents: `${JSON.stringify({ version: 1, messages })}\n` };
}

function cleanupInterruptedStages(userDataPath: string): void {
  for (const name of readdirSync(userDataPath)) {
    if (!/^\.domain-v5-stage-[a-zA-Z0-9]{6}$/.test(name)) continue;
    const stage = join(userDataPath, name);
    const entry = lstatSync(stage);
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const marker = join(stage, stageMarker);
    if (!pathExists(marker)) continue;
    const markerEntry = lstatSync(marker);
    if (!markerEntry.isFile() || markerEntry.isSymbolicLink()) continue;
    if (readBoundedFile(marker, 128).toString("utf8") !== stageMarkerContents) continue;
    rmSync(stage, { recursive: true });
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function writeAtomicFile(path: string, contents: string): void {
  writeAtomicBytes(path, contents, { mode: 0o600 });
}

function backupFileBestEffort(path: string): string | undefined {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const suffix = attempt === 0 ? "" : `-${attempt}`;
    const backupPath = `${path}.backup-${Date.now()}-${process.pid}${suffix}`;
    try {
      copyFileSync(path, backupPath, constants.COPYFILE_EXCL);
      return backupPath;
    } catch {
      continue;
    }
  }
  return undefined;
}

function quarantineDomainDir(rootPath: string): string {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const suffix = attempt === 0 ? "" : `-${attempt}`;
    const target = `${rootPath}.corrupt-${Date.now()}-${process.pid}${suffix}`;
    if (pathExists(target)) continue;
    renameSync(rootPath, target);
    return target;
  }
  const fallback = `${rootPath}.corrupt-${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  renameSync(rootPath, fallback);
  return fallback;
}

function readDomainOriginBestEffort(rootPath: string): { readonly origin: V5DomainOrigin; readonly validManifest: boolean } {
  try {
    const manifest = parseObject(readBoundedFile(join(rootPath, manifestName), 4096), manifestName);
    if (manifest.version === 1 && (manifest.origin === "fresh" || manifest.origin === "imported")) {
      return { origin: manifest.origin, validManifest: true };
    }
  } catch {
    return { origin: "imported", validManifest: false };
  }
  return { origin: "imported", validManifest: false };
}

function resolveDomainRootDirectory(rootPath: string): string {
  const root = statSync(rootPath);
  if (!root.isDirectory()) {
    throw new Error(`Invalid v5 domain directory: ${rootPath}`);
  }
  return realpathSync(rootPath);
}

function tryOpenOrSalvageExistingDomain(
  rootPath: string,
  statePath: string,
  options: PrepareV5DomainOptions,
): V5Domain | null {
  let fastPathError: unknown;
  try {
    const resolvedRoot = resolveDomainRootDirectory(rootPath);
    const resolvedStatePath = join(resolvedRoot, stateName);
    const manifest = parseObject(readBoundedFile(join(resolvedRoot, manifestName), 4096), manifestName);
    if (manifest.version !== 1 || (manifest.origin !== "fresh" && manifest.origin !== "imported")) {
      throw new Error(`Invalid v5 domain manifest: ${rootPath}`);
    }
    const state = parseObject(readBoundedFile(resolvedStatePath, maxStateBytes), statePath);
    validateState(state, options.validateState);
    return { rootPath, statePath, origin: manifest.origin, created: false, recovered: false };
  } catch (error) {
    if (isFileAccessError(error)) throw error;
    fastPathError = error;
  }

  // Attempt in-place salvage when domain-v5 resolves to a real directory with a parseable JSON state object.
  let salvagedResult: {
    readonly resolvedRoot: string;
    readonly resolvedStatePath: string;
    readonly origin: V5DomainOrigin;
    readonly validManifest: boolean;
    readonly serialized: string;
  } | null = null;
  try {
    const resolvedRoot = resolveDomainRootDirectory(rootPath);
    const resolvedStatePath = join(resolvedRoot, stateName);
    const { origin, validManifest } = readDomainOriginBestEffort(resolvedRoot);
    const rawState = parseObject(readBoundedFile(resolvedStatePath, maxStateBytes), statePath);
    const salvaged = options.normalizeState(rawState, origin, true);
    validateState(salvaged, options.validateState);
    const serialized = encodeV5State(salvaged);
    const verified = parseObject(Buffer.from(serialized), statePath);
    validateState(verified, options.validateState);
    salvagedResult = { resolvedRoot, resolvedStatePath, origin, validManifest, serialized };
  } catch (salvageError) {
    if (isFileAccessError(salvageError)) throw salvageError;
    // Content could not be salvaged; quarantine the corrupt domain-v5 directory so we can rebuild cleanly.
    const quarantinePath = quarantineDomainDir(rootPath);
    options.onRecovery?.({
      kind: "v5-quarantined",
      reason: errorMessage(fastPathError),
      quarantinePath,
    });
    return null;
  }

  // Persist the pending-rediscovery marker BEFORE rewriting state so an interrupted
  // startup cannot leave a repaired profile without its follow-up disk scan.
  const backupPath = backupFileBestEffort(salvagedResult.resolvedStatePath);
  writeAtomicFile(join(salvagedResult.resolvedRoot, pendingPetRediscoveryMarkerName), "1\n");
  writeAtomicFile(salvagedResult.resolvedStatePath, salvagedResult.serialized);
  if (!salvagedResult.validManifest) {
    writeAtomicFile(join(salvagedResult.resolvedRoot, manifestName), `${JSON.stringify({ version: 1, origin: salvagedResult.origin })}\n`);
  }
  options.onRecovery?.({
    kind: "v5-salvaged",
    reason: errorMessage(fastPathError),
    ...(backupPath ? { backupPath } : {}),
  });
  return { rootPath, statePath, origin: salvagedResult.origin, created: false, recovered: true };
}

function hasQuarantinedV5Domain(userDataPath: string): boolean {
  return readdirSync(userDataPath).some((name) => name.startsWith("domain-v5.corrupt-"));
}

/**
 * Call while holding the existing .install-pet.lock through startup recovery.
 * This function never mutates the legacy profile or reimports a committed domain.
 * On corrupt/incompatible state, it salvages or quarantines and rebuilds so startup never locks out the user.
 */
export function prepareV5Domain(options: PrepareV5DomainOptions): V5Domain {
  const { userDataPath } = options;
  assertLockHeld(userDataPath);
  if (typeof options.validateState !== "function") throw new Error("A v5 state validator is required.");
  cleanupInterruptedStages(userDataPath);
  const rootPath = join(userDataPath, "domain-v5");
  const statePath = join(rootPath, stateName);

  let recoveredFromQuarantine = false;
  if (pathExists(rootPath)) {
    const opened = tryOpenOrSalvageExistingDomain(rootPath, statePath, options);
    if (opened) return opened;
    recoveredFromQuarantine = true;
  }

  const priorV5Quarantined = recoveredFromQuarantine || hasQuarantinedV5Domain(userDataPath);
  const sourcePath = join(userDataPath, stateName);
  const hasState = !priorV5Quarantined && pathExists(sourcePath);
  const hasProfileEvidence = !priorV5Quarantined && profileEvidence.some((name) => pathExists(join(userDataPath, name)));

  const origin: V5DomainOrigin = hasState || hasProfileEvidence || priorV5Quarantined ? "imported" : "fresh";
  let recovered = priorV5Quarantined;
  let source: Record<string, unknown> | undefined;

  if (hasState) {
    try {
      source = parseObject(readBoundedFile(sourcePath, maxStateBytes), sourcePath);
    } catch (error) {
      if (isFileAccessError(error)) throw error;
      // Leave the legacy state file untouched on disk and rebuild cleanly.
      source = undefined;
      recovered = true;
      options.onRecovery?.({
        kind: "legacy-corrupt-state",
        reason: errorMessage(error),
      });
    }
  } else if (hasProfileEvidence) {
    recovered = true;
    options.onRecovery?.({
      kind: "legacy-missing-state",
      reason: `Existing OpenPets profile data found without ${sourcePath}; rebuilding state.`,
    });
  }

  let normalized: unknown;
  try {
    normalized = options.normalizeState(source, origin, recovered);
    validateState(normalized, options.validateState);
  } catch (error) {
    if (source === undefined) throw error;
    // Legacy source failed normalization; keep the original file untouched and fall back to a clean rebuilt state.
    recovered = true;
    options.onRecovery?.({
      kind: "legacy-corrupt-state",
      reason: errorMessage(error),
    });
    normalized = options.normalizeState(undefined, origin, true);
    validateState(normalized, options.validateState);
  }

  const serialized = encodeV5State(normalized);
  const serializedState = parseObject(Buffer.from(serialized), statePath);
  validateState(serializedState, options.validateState);
  // Never re-import legacy conversation history when recovering an already-upgraded v5 domain,
  // including across an interrupted quarantine recovery, so deleted messages cannot resurrect.
  const history = priorV5Quarantined
    ? undefined
    : readLegacyArchive(join(userDataPath, historyName), options.onLegacyArchiveUnavailable);
  const importedConversation = history ? importConversation(history, serializedState) : undefined;

  const stage = mkdtempSync(join(userDataPath, ".domain-v5-stage-"));
  try {
    writeFileSync(join(stage, stageMarker), stageMarkerContents, { mode: 0o600, flag: "wx" });
    writeFileSync(join(stage, stateName), serialized, { mode: 0o600, flag: "wx" });
    if (recovered || options.shouldMarkPendingRediscovery?.()) {
      writeFileSync(join(stage, pendingPetRediscoveryMarkerName), "1\n", { mode: 0o600, flag: "wx" });
    }
    if (importedConversation) {
      mkdirSync(join(stage, "conversations"), { mode: 0o700 });
      writeFileSync(companionConversationPath(stage, importedConversation.companionId), importedConversation.contents, { mode: 0o600, flag: "wx" });
    }
    writeFileSync(join(stage, manifestName), `${JSON.stringify({ version: 1, origin })}\n`, { mode: 0o600, flag: "wx" });
    (options.renameStage ?? renameSync)(stage, rootPath);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
  return { rootPath, statePath, origin, created: true, recovered };
}
