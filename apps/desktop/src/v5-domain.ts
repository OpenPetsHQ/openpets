import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  openSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { PET_ASSISTANT_CONVERSATION_ID, LOCAL_CONVERSATION_ARCHIVE_MAX_MESSAGE_BYTES } from "./pet-assistant-archive.js";
import { companionConversationId, companionConversationPath } from "./v5-conversation-store.js";

export type V5DomainOrigin = "fresh" | "imported";

export interface PrepareV5DomainOptions {
  readonly userDataPath: string;
  readonly normalizeState: (source: unknown, origin: V5DomainOrigin) => unknown;
  /** Throw if the normalized or previously committed state is invalid. */
  readonly validateState: (state: unknown) => void;
  /** Test seam for a failed atomic promotion. */
  readonly renameStage?: typeof renameSync;
}

export interface V5Domain {
  readonly rootPath: string;
  readonly statePath: string;
  readonly origin: V5DomainOrigin;
  readonly created: boolean;
}

const stateName = "openpets-state.json";
const historyName = "openpets-conversation-history.json";
const manifestName = "manifest.json";
const maxStateBytes = 4 * 1024 * 1024;
const maxHistoryBytes = 512 * 1024;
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

function importConversation(history: Buffer, historyPath: string, state: Record<string, unknown>): {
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
  const archive = parseObject(history, historyPath);
  if (archive.version !== 1 || !Array.isArray(archive.messages)) {
    throw new Error(`Invalid conversation archive in ${historyPath}; restore it before starting OpenPets.`);
  }
  const ids = new Set<string>();
  const messages = archive.messages.map((value: unknown) => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error(`Invalid conversation message in ${historyPath}; restore it before starting OpenPets.`);
    }
    const message = value as Record<string, unknown>;
    if (typeof message.id !== "string" || !message.id.trim() || message.id.length > 256 || ids.has(message.id)
      || message.conversationId !== PET_ASSISTANT_CONVERSATION_ID
      || typeof message.turnId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(message.turnId)
      || (message.role !== "user" && message.role !== "assistant")
      || typeof message.text !== "string" || !message.text.trim()
      || Buffer.byteLength(message.text, "utf8") > LOCAL_CONVERSATION_ARCHIVE_MAX_MESSAGE_BYTES
      || typeof message.createdAt !== "number" || !Number.isSafeInteger(message.createdAt) || message.createdAt < 1) {
      throw new Error(`Invalid conversation message in ${historyPath}; restore it before starting OpenPets.`);
    }
    ids.add(message.id);
    return { ...message, conversationId };
  });
  return { companionId: primary, contents: `${JSON.stringify({ ...archive, messages })}\n` };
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

/**
 * Call while holding the existing .install-pet.lock through startup recovery.
 * This function never mutates the legacy profile or reimports a committed domain.
 */
export function prepareV5Domain(options: PrepareV5DomainOptions): V5Domain {
  const { userDataPath } = options;
  assertLockHeld(userDataPath);
  if (typeof options.validateState !== "function") throw new Error("A v5 state validator is required.");
  cleanupInterruptedStages(userDataPath);
  const rootPath = join(userDataPath, "domain-v5");
  const statePath = join(rootPath, stateName);

  if (pathExists(rootPath)) {
    const root = lstatSync(rootPath);
    if (!root.isDirectory() || root.isSymbolicLink()) throw new Error(`Invalid v5 domain directory: ${rootPath}`);
    const manifest = parseObject(readBoundedFile(join(rootPath, manifestName), 4096), manifestName);
    if (manifest.version !== 1 || (manifest.origin !== "fresh" && manifest.origin !== "imported")) {
      throw new Error(`Invalid v5 domain manifest: ${rootPath}`);
    }
    const state = parseObject(readBoundedFile(statePath, maxStateBytes), statePath);
    validateState(state, options.validateState);
    return { rootPath, statePath, origin: manifest.origin, created: false };
  }

  const sourcePath = join(userDataPath, stateName);
  const hasState = pathExists(sourcePath);
  if (!hasState && profileEvidence.some((name) => pathExists(join(userDataPath, name)))) {
    throw new Error(`Existing OpenPets profile data found without ${sourcePath}; restore the state file before starting.`);
  }
  const origin: V5DomainOrigin = hasState ? "imported" : "fresh";
  const source = hasState ? parseObject(readBoundedFile(sourcePath, maxStateBytes), sourcePath) : undefined;
  const normalized = options.normalizeState(source, origin);
  validateState(normalized, options.validateState);
  const serialized = JSON.stringify(normalized);
  if (serialized === undefined || Buffer.byteLength(serialized) > maxStateBytes) {
    throw new Error("Invalid or oversized normalized OpenPets v5 state.");
  }
  const serializedState = parseObject(Buffer.from(serialized), statePath);
  validateState(serializedState, options.validateState);
  const historyPath = join(userDataPath, historyName);
  const history = pathExists(historyPath) ? readBoundedFile(historyPath, maxHistoryBytes) : undefined;
  const importedConversation = history ? importConversation(history, historyPath, serializedState) : undefined;

  const stage = mkdtempSync(join(userDataPath, ".domain-v5-stage-"));
  try {
    writeFileSync(join(stage, stageMarker), stageMarkerContents, { mode: 0o600, flag: "wx" });
    writeFileSync(join(stage, stateName), `${serialized}\n`, { mode: 0o600, flag: "wx" });
    if (history && importedConversation) {
      writeFileSync(join(stage, historyName), history, { mode: 0o600, flag: "wx" });
      mkdirSync(join(stage, "conversations"), { mode: 0o700 });
      writeFileSync(companionConversationPath(stage, importedConversation.companionId), importedConversation.contents, { mode: 0o600, flag: "wx" });
    }
    writeFileSync(join(stage, manifestName), `${JSON.stringify({ version: 1, origin })}\n`, { mode: 0o600, flag: "wx" });
    (options.renameStage ?? renameSync)(stage, rootPath);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
  return { rootPath, statePath, origin, created: true };
}
