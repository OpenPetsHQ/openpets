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

let configuredLevel: LogLevel = normalizeLogLevel(process.env.OPENPETS_LOG_LEVEL) ?? "debug";
let logFilePath: string | null = null;
let previousLogFilePath: string | null = null;
let currentLogBytes = 0;
let pendingLines: Buffer[] = [];
let pendingBytes = 0;
let droppedPendingLines = 0;
let nextRotationAttempt = 0;
let flushing = false;
let currentFlush: Promise<void> = Promise.resolve();
let mirrorToConsole = isDevRun() || process.env.OPENPETS_LOG_CONSOLE === "1";

export function initializeLogger(): void {
  try {
    const logsDir = getLogsDir();
    mkdirSync(logsDir, { recursive: true });
    logFilePath = join(logsDir, "openpets.log");
    previousLogFilePath = join(logsDir, "openpets.previous.log");
    rotateCurrentLog(logFilePath, previousLogFilePath);
    writeFileSync(logFilePath, "", { flag: "a" });
    currentLogBytes = statSync(logFilePath).size;
    info("app", "logger initialized", { logFile: logFilePath, previousLogFile: previousLogFilePath, level: configuredLevel, console: mirrorToConsole });
  } catch (initError: unknown) {
    const message = initError instanceof Error ? initError.message : String(initError);
    logFilePath = null;
    previousLogFilePath = null;
    console.error("OpenPets file logger unavailable; continuing without log file.", redactLogText(message));
  }
}

export function getLogsDir(): string {
  return join(app.getPath("userData"), "logs");
}

export function getLogFilePath(): string | null {
  return logFilePath;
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

/** Redact bearer tokens and remote endpoints before they reach any log sink. */
export function redactLogText(value: string): string {
  return value
    .replace(/\btcp:\/\/(?:\[[^\]\s]+\]|[A-Za-z0-9._:-]+):\d{1,5}\b/gi, "[redacted-endpoint]")
    .replace(/[A-Za-z0-9_-]{24,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}/g, "[redacted-token]")
    .replace(/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{43,}(?![A-Za-z0-9_-])/g, "[redacted-token]")
    .replace(/[A-Za-z0-9+/=]{40,}/g, "[redacted-token]");
}

function writeLog(level: LogLevel, scope: LogScope, message: string, fields: LogFields | undefined): void {
  if (levelPriority[level] < levelPriority[configuredLevel]) return;
  let line: string;
  try {
    line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${scope.padEnd(12)} ${redactLogText(message)}${formatFields(fields)}\n`;
  } catch (formatError) {
    line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${scope.padEnd(12)} ${redactLogText(message)} logFormatError=${JSON.stringify(redactLogText(formatError instanceof Error ? formatError.message : String(formatError)))}\n`;
  }

  line = truncateLogLine(line);

  if (mirrorToConsole) {
    try {
      const writer = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
      writer(line.trimEnd());
    } catch {
      // Disable console mirroring if the stdio pipe fails so logging never affects app behavior.
      mirrorToConsole = false;
    }
  }

  if (!logFilePath) return;
  if (performance.now() < nextRotationAttempt) {
    droppedPendingLines += 1;
    return;
  }
  const buffer = Buffer.from(line, "utf8");
  pendingLines.push(buffer);
  pendingBytes += buffer.length;
  // Keep the most recent diagnostics if producers outpace the disk.
  let dropped = 0;
  while (pendingBytes > maxPendingLogBytes) {
    pendingBytes -= pendingLines[dropped].length;
    dropped += 1;
  }
  if (dropped > 0) {
    pendingLines.splice(0, dropped);
    droppedPendingLines += dropped;
  }
  if (!flushing) currentFlush = flushPendingLines();
}

/** Resolves once every line logged so far is written. Wait for it, with a limit, before the process may end. */
export function drainLogs(): Promise<void> {
  return currentFlush;
}

/** Runs after redaction, so a cut can never expose part of a secret. */
function truncateLogLine(line: string): string {
  if (line.length <= maxLogLineChars) return line;
  return `${line.slice(0, maxLogLineChars)}... [truncated ${line.length - maxLogLineChars} characters]\n`;
}

/** Single writer: keeps lines ordered and never rotates under an in-flight append. */
async function flushPendingLines(): Promise<void> {
  flushing = true;
  try {
    while (logFilePath && previousLogFilePath && pendingLines.length > 0) {
      const previouslyDropped = droppedPendingLines;
      if (previouslyDropped > 0) {
        const notice = Buffer.from(`${new Date().toISOString()} WARN  app          Dropped ${previouslyDropped} queued log lines while log storage was full.\n`);
        pendingLines.unshift(notice);
        pendingBytes += notice.length;
        droppedPendingLines = 0;
      }

      if (currentLogBytes > 0 && currentLogBytes + pendingLines[0].length > maxLogBytes) {
        if (!(await rotateCurrentLogAsync(logFilePath, previousLogFilePath))) {
          // A locked log must stay bounded. Retry later without queuing a backlog.
          const noticeCount = previouslyDropped > 0 ? 1 : 0;
          droppedPendingLines = previouslyDropped + pendingLines.length - noticeCount;
          pendingLines = [];
          pendingBytes = 0;
          nextRotationAttempt = performance.now() + rotationRetryDelayMs;
          return;
        }
        currentLogBytes = 0;
      }

      const chunk = takePendingChunk(maxLogBytes - currentLogBytes);
      try {
        await appendFile(logFilePath, chunk);
        currentLogBytes += chunk.length;
      } catch (appendError: unknown) {
        reportLogFileFailure("Failed to write OpenPets log file.", appendError);
      }
    }
  } finally {
    flushing = false;
  }
}

function reportLogFileFailure(message: string, failure: unknown): void {
  if (!mirrorToConsole) return;
  try {
    console.error(message, failure instanceof Error ? formatError(failure) : redactLogText(String(failure)));
  } catch {
    mirrorToConsole = false;
  }
}

/** Takes as many whole lines as fit, and always at least one. */
function takePendingChunk(availableBytes: number): Buffer {
  let count = 1;
  let bytes = pendingLines[0].length;
  while (count < pendingLines.length && bytes + pendingLines[count].length <= availableBytes) {
    bytes += pendingLines[count].length;
    count += 1;
  }
  const chunk = Buffer.concat(pendingLines.slice(0, count), bytes);
  pendingLines = pendingLines.slice(count);
  pendingBytes -= bytes;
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
  return ` ${Object.entries(fields).filter(([, value]) => value !== undefined).map(([key, value]) => `${key}=${formatValue(value)}`).join(" ")}`;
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

function isSensitiveKey(key: string): boolean {
  return /token|secret|password|authorization|credential/i.test(key);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
