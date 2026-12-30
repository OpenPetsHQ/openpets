import electron from "electron";
const { app, shell } = electron || {};
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { appendFile, rename, stat } from "node:fs/promises";
import { dirname, join } from "node:path";

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogScope =
  | "app"
  | "ipc"
  | "lease"
  | "pet.default"
  | "pet.agent"
  | "pet.window"
  | "pet.wayland"
  | "pet.chat"
  | "pet.session"
  | "pet.pinned"
  | "pet.install"
  | "pet.wardrobe"
  | "pet.activities"
  | "usage"
  | "plugin"
  | "state"
  | "tray"
  | "ui"
  | "remote"
  | "teams"
  | "terminal-focus"
  | "window-tracker"
  | "capabilities"
  | "capture"
  | "voice"
  | "provider"
  | "update";

type LogFields = Record<string, unknown>;

const levelPriority = { debug: 10, info: 20, warn: 30, error: 40 } as const satisfies Record<LogLevel, number>;
const maxLogBytes = 2 * 1024 * 1024;
const maxPendingLogBytes = maxLogBytes;
const rotationRetryDelayMs = 1_000;
/** Plugin log arguments have no size limit of their own. */
const maxLogLineChars = 16 * 1024;

type LoggerState = {
  configuredLevel: LogLevel;
  logFilePath: string | null;
  previousLogFilePath: string | null;
  currentLogBytes: number;
  pendingLines: Buffer[];
  pendingBytes: number;
  droppedPendingLines: number;
  nextRotationAttempt: number;
  flushing: boolean;
  currentFlush: Promise<void>;
  mirrorToConsole: boolean;
  registeredSecrets: Set<string>;
};

function createInitialLoggerState(): LoggerState {
  return {
    configuredLevel: normalizeLogLevel(process.env.OPENPETS_LOG_LEVEL) ?? "debug",
    logFilePath: null,
    previousLogFilePath: null,
    currentLogBytes: 0,
    pendingLines: [],
    pendingBytes: 0,
    droppedPendingLines: 0,
    nextRotationAttempt: 0,
    flushing: false,
    currentFlush: Promise.resolve(),
    mirrorToConsole: isDevRun() || process.env.OPENPETS_LOG_CONSOLE === "1",
    registeredSecrets: new Set<string>(),
  };
}

let state = createInitialLoggerState();

/** Reset logger module state between isolated test runs. */
export function resetLoggerForTesting(): void {
  state = createInitialLoggerState();
}

export function initializeLogger(): void {
  try {
    const logsDir = getLogsDir();
    mkdirSync(logsDir, { recursive: true });
    state.logFilePath = join(logsDir, "openpets.log");
    state.previousLogFilePath = join(logsDir, "openpets.previous.log");
    rotateCurrentLog(state.logFilePath, state.previousLogFilePath);
    writeFileSync(state.logFilePath, "", { flag: "a" });
    state.currentLogBytes = statSync(state.logFilePath).size;
    info("app", "logger initialized", { logFile: state.logFilePath, previousLogFile: state.previousLogFilePath, level: state.configuredLevel, console: state.mirrorToConsole });
  } catch (initError: unknown) {
    const message = initError instanceof Error ? initError.message : String(initError);
    state.logFilePath = null;
    state.previousLogFilePath = null;
    console.error("OpenPets file logger unavailable; continuing without log file.", redactLogText(message));
  }
}

export function getLogsDir(): string {
  return join(app.getPath("userData"), "logs");
}

export function getLogFilePath(): string | null {
  return state.logFilePath;
}

export async function openLogsFolder(): Promise<void> {
  try {
    mkdirSync(getLogsDir(), { recursive: true });
    await shell.openPath(getLogsDir());
  } catch (openError: unknown) {
    error("app", "open logs folder failed", openError);
  }
}

export function debug(scope: LogScope, message: string, fields?: LogFields): void {
  writeLog("debug", scope, message, fields);
}

export function info(scope: LogScope, message: string, fields?: LogFields): void {
  writeLog("info", scope, message, fields);
}

export function warn(scope: LogScope, message: string, fields?: LogFields): void {
  writeLog("warn", scope, message, fields);
}

export function error(scope: LogScope, message: string, errorOrFields?: unknown, fields?: LogFields): void {
  const normalized = errorOrFields instanceof Error ? { ...fields, error: formatError(errorOrFields) } : { ...(isRecord(errorOrFields) ? errorOrFields : { error: errorOrFields }), ...fields };
  writeLog("error", scope, message, normalized);
}

const minRegisteredSecretLength = 8;
const tcpEndpointPattern = /\btcp:\/\/(?:\[[^\]\s]+\]|[A-Za-z0-9._:-]+):\d{1,5}\b/gi;
const pemPrivateKeyPattern = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g;
const bearerTokenPattern = /\b(Bearer\s+)(?!\[redacted(?:-token)?\])\S+/gi;
const jwtTokenPattern = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const knownApiKeyPattern = /(?<![A-Za-z0-9_/-])(?:sk-[A-Za-z0-9_-]{16,}|gh[po]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})(?![A-Za-z0-9_-])/g;
const secretAssignmentPattern = /(?<![A-Za-z0-9_-])(["']?(?:api[_-]?key|x-api-key|xi-api-key|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|authorization|password|passwd|secret|token)["']?\s*[:=]\s*["']?)(?!\[redacted)(?!["'\s,}\])]|$)(?:(?:Bearer|Basic)\s+)?[^\s&"',}\])]+/gi;

/** Register an exact runtime secret token so it is scrubbed if it appears in log text. */
export function registerRedactedSecret(secret: string): void {
  if (typeof secret !== "string" || secret.length < minRegisteredSecretLength) {
    return;
  }
  state.registeredSecrets.add(secret);
}

/** Stop scrubbing a previously registered runtime secret token. */
export function unregisterRedactedSecret(secret: string): void {
  state.registeredSecrets.delete(secret);
}

/** Redact structured secrets, registered runtime tokens, and remote endpoints before they reach any log sink. */
export function redactLogText(value: string): string {
  let redacted = value
    .replace(tcpEndpointPattern, "[redacted-endpoint]")
    .replace(pemPrivateKeyPattern, "[redacted-private-key]")
    .replace(bearerTokenPattern, "$1[redacted-token]")
    .replace(jwtTokenPattern, "[redacted-token]")
    .replace(knownApiKeyPattern, "[redacted-token]")
    .replace(secretAssignmentPattern, "$1[redacted-token]");

  for (const secret of state.registeredSecrets) {
    if (redacted.includes(secret)) {
      redacted = redacted.replaceAll(secret, "[redacted-token]");
    }
  }
  return redacted;
}

function writeLog(level: LogLevel, scope: LogScope, message: string, fields: LogFields | undefined): void {
  if (levelPriority[level] < levelPriority[state.configuredLevel]) return;
  let line: string;
  try {
    line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${scope.padEnd(12)} ${redactLogText(message)}${formatFields(fields)}\n`;
  } catch (formatError) {
    line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${scope.padEnd(12)} ${redactLogText(message)} logFormatError=${JSON.stringify(redactLogText(formatError instanceof Error ? formatError.message : String(formatError)))}\n`;
  }

  line = truncateLogLine(line);

  if (state.mirrorToConsole) {
    try {
      const writer = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
      writer(line.trimEnd());
    } catch {
      // Disable console mirroring if the stdio pipe fails so logging never affects app behavior.
      state.mirrorToConsole = false;
    }
  }

  if (!state.logFilePath) return;
  if (performance.now() < state.nextRotationAttempt) {
    state.droppedPendingLines += 1;
    return;
  }
  const buffer = Buffer.from(line, "utf8");
  state.pendingLines.push(buffer);
  state.pendingBytes += buffer.length;
  // Keep the most recent diagnostics if producers outpace the disk.
  let dropped = 0;
  while (state.pendingBytes > maxPendingLogBytes) {
    state.pendingBytes -= state.pendingLines[dropped].length;
    dropped += 1;
  }
  if (dropped > 0) {
    state.pendingLines.splice(0, dropped);
    state.droppedPendingLines += dropped;
  }
  if (!state.flushing) state.currentFlush = flushPendingLines(state);
}

/** Resolves once every line logged so far is written. Wait for it, with a limit, before the process may end. */
export function drainLogs(): Promise<void> {
  return state.currentFlush;
}

/** Runs after redaction, so a cut can never expose part of a secret. */
function truncateLogLine(line: string): string {
  if (line.length <= maxLogLineChars) return line;
  return `${line.slice(0, maxLogLineChars)}... [truncated ${line.length - maxLogLineChars} characters]\n`;
}

/** Single writer: keeps lines ordered and never rotates under an in-flight append. */
async function flushPendingLines(target: LoggerState): Promise<void> {
  target.flushing = true;
  try {
    while (target.logFilePath && target.previousLogFilePath && target.pendingLines.length > 0 && state === target) {
      const previouslyDropped = target.droppedPendingLines;
      if (previouslyDropped > 0) {
        const notice = Buffer.from(`${new Date().toISOString()} WARN  app          Dropped ${previouslyDropped} queued log lines while log storage was full.\n`);
        target.pendingLines.unshift(notice);
        target.pendingBytes += notice.length;
        target.droppedPendingLines = 0;
      }

      if (target.currentLogBytes > 0 && target.currentLogBytes + target.pendingLines[0].length > maxLogBytes) {
        if (!(await rotateCurrentLogAsync(target.logFilePath, target.previousLogFilePath))) {
          // A locked log must stay bounded. Retry later without queuing a backlog.
          const noticeCount = previouslyDropped > 0 ? 1 : 0;
          target.droppedPendingLines = previouslyDropped + target.pendingLines.length - noticeCount;
          target.pendingLines = [];
          target.pendingBytes = 0;
          target.nextRotationAttempt = performance.now() + rotationRetryDelayMs;
          return;
        }
        target.currentLogBytes = 0;
      }

      const chunk = takePendingChunk(target, maxLogBytes - target.currentLogBytes);
      try {
        await appendFile(target.logFilePath, chunk);
        target.currentLogBytes += chunk.length;
      } catch (appendError: unknown) {
        reportLogFileFailure("Failed to write OpenPets log file.", appendError);
      }
    }
  } finally {
    target.flushing = false;
  }
}

function reportLogFileFailure(message: string, failure: unknown): void {
  if (!state.mirrorToConsole) return;
  try {
    console.error(message, failure instanceof Error ? formatError(failure) : redactLogText(String(failure)));
  } catch {
    state.mirrorToConsole = false;
  }
}

/** Takes as many whole lines as fit, and always at least one. */
function takePendingChunk(target: LoggerState, availableBytes: number): Buffer {
  let count = 1;
  let bytes = target.pendingLines[0].length;
  while (count < target.pendingLines.length && bytes + target.pendingLines[count].length <= availableBytes) {
    bytes += target.pendingLines[count].length;
    count += 1;
  }
  const chunk = Buffer.concat(target.pendingLines.slice(0, count), bytes);
  target.pendingLines = target.pendingLines.slice(count);
  target.pendingBytes -= bytes;
  return chunk;
}

/** Startup-only synchronous rotation before the initial open-and-append. */
function rotateCurrentLog(currentPath: string, previousPath: string): boolean {
  if (!existsSync(currentPath)) return true;
  try {
    const current = statSync(currentPath);
    if (current.size <= 0) return true;
    if (existsSync(previousPath)) renameSync(previousPath, join(dirname(previousPath), "openpets.previous.old.log"));
    renameSync(currentPath, previousPath);
    return true;
  } catch (rotationError: unknown) {
    reportLogFileFailure("Failed to rotate OpenPets log file.", rotationError);
    return false;
  }
}

/** Async log rotation inside `flushPendingLines()` so active flushing never blocks the main thread. */
async function rotateCurrentLogAsync(currentPath: string, previousPath: string): Promise<boolean> {
  try {
    const current = await stat(currentPath);
    if (current.size <= 0) return true;
    try {
      await stat(previousPath);
      await rename(previousPath, join(dirname(previousPath), "openpets.previous.old.log"));
    } catch (prevError: unknown) {
      const code = prevError && typeof prevError === "object" && "code" in prevError ? prevError.code : undefined;
      if (code !== "ENOENT") throw prevError;
    }
    await rename(currentPath, previousPath);
    return true;
  } catch (rotationError: unknown) {
    const code = rotationError && typeof rotationError === "object" && "code" in rotationError ? rotationError.code : undefined;
    if (code === "ENOENT") return true;
    reportLogFileFailure("Failed to rotate OpenPets log file.", rotationError);
    return false;
  }
}

function normalizeLogLevel(value: string | undefined): LogLevel | null {
  if (value === "debug" || value === "info" || value === "warn" || value === "error") return value;
  return null;
}

function isDevRun(): boolean {
  return process.env.OPENPETS_DEV === "1" || process.env.NODE_ENV === "development" || app?.isPackaged === false;
}

function formatFields(fields: LogFields | undefined): string {
  if (!fields || Object.keys(fields).length === 0) return "";
  const formatted = Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => {
      const renderedValue = isSensitiveKey(key)
        ? JSON.stringify("[redacted]")
        : formatValue(value);
      return `${key}=${renderedValue}`;
    });
  return formatted.length > 0 ? ` ${formatted.join(" ")}` : "";
}

function formatValue(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(redact(value));
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  if (value instanceof Error) return JSON.stringify(formatError(value));
  return JSON.stringify(sanitize(value));
}

function sanitize(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redact(value);
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  if (value instanceof Error) return formatError(value);
  if (Array.isArray(value)) return value.slice(0, 20).map(sanitize);
  if (isRecord(value)) {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value).slice(0, 30)) {
      output[key] = isSensitiveKey(key) ? "[redacted]" : sanitize(nested);
    }
    return output;
  }
  return String(value);
}

function formatError(error: Error): { readonly name: string; readonly message: string; readonly stack?: string } {
  return { name: error.name, message: redact(error.message), stack: error.stack ? redact(error.stack) : undefined };
}

function redact(value: string): string {
  return redactLogText(value);
}

const sensitiveKeyPattern = /token|secret|password|passwd|authorization|credential|api[_-]?key/i;
const benignSecretMetadataKeyPattern = /^(?:has|is|use|allow|require|needs?)(?:[A-Z_]|$)|(?:_?count|_?length|_?bytes|_?ms|_?age|_?policy|_?mode|_?state|_?status|_?configured|_?present|_?enabled|_?required|_?valid|_?missing|_?expired)$/i;

function isSensitiveKey(key: string): boolean {
  if (!sensitiveKeyPattern.test(key)) {
    return false;
  }
  return !benignSecretMetadataKeyPattern.test(key);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
