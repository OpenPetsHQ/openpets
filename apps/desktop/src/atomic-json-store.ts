import { randomBytes } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";

let tempCounter = 0;

export interface WriteAtomicBytesOptions {
  readonly mode?: number;
  readonly dirMode?: number;
  readonly maxBytes?: number;
  readonly encoding?: BufferEncoding;
}

export interface WriteAtomicJsonOptions extends WriteAtomicBytesOptions {
  readonly pretty?: boolean;
  readonly trailingNewline?: boolean;
}

export interface ReadBoundedFileOptions {
  readonly maxBytes: number;
  readonly rejectSymlink?: boolean;
}

export interface AtomicJsonStoreOptions<T> {
  readonly path: string;
  readonly defaultValue: () => T;
  readonly normalize: (raw: unknown) => T;
  readonly validate?: (value: T) => void;
  readonly maxBytes: number;
  readonly mode?: number;
  readonly rejectSymlink?: boolean;
  readonly onWarn?: (message: string, fields?: Record<string, unknown>) => void;
}

export interface AtomicJsonStore<T> {
  read(): T;
  write(next: T): T;
  update(updater: (current: T) => T): T;
  flushSync(): void;
  reset(): void;
}

function renameWithWindowsRetry(tempPath: string, targetPath: string): void {
  const maxAttempts = process.platform === "win32" ? 3 : 1;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      renameSync(tempPath, targetPath);
      return;
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      if (attempt + 1 < maxAttempts && (code === "EPERM" || code === "EBUSY")) {
        continue;
      }
      throw error;
    }
  }
}

/**
 * Atomically write bytes via a unique temp file (`O_EXCL`) + rename, enforcing
 * `0o600` default permissions, optional size bounds, and orphan cleanup on error.
 */
export function writeAtomicBytes(
  filePath: string,
  data: Uint8Array | string,
  options: WriteAtomicBytesOptions = {},
): void {
  const mode = options.mode ?? 0o600;
  const encoding = options.encoding ?? "utf8";
  const byteLength = typeof data === "string" ? Buffer.byteLength(data, encoding) : data.byteLength;
  if (options.maxBytes !== undefined && byteLength > options.maxBytes) {
    throw new RangeError(`Atomic write exceeds maximum size (${byteLength} > ${options.maxBytes}).`);
  }

  mkdirSync(
    dirname(filePath),
    options.dirMode !== undefined ? { recursive: true, mode: options.dirMode } : { recursive: true },
  );
  tempCounter += 1;
  const tempPath = `${filePath}.${process.pid}.${tempCounter}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    writeFileSync(tempPath, data, { encoding, mode, flag: "wx" });
    renameWithWindowsRetry(tempPath, filePath);
  } catch (error) {
    try {
      rmSync(tempPath, { force: true });
    } catch (cleanupError) {
      // Best-effort orphan temp cleanup must not mask the primary failure.
      void cleanupError;
    }
    throw error;
  }
}

/** Atomically serialize and persist JSON with bounded bytes and `0o600` mode. */
export function writeAtomicJson(
  filePath: string,
  value: unknown,
  options: WriteAtomicJsonOptions = {},
): void {
  const serialized = options.pretty === false
    ? JSON.stringify(value)
    : JSON.stringify(value, null, 2);
  if (serialized === undefined) {
    throw new TypeError("Cannot serialize undefined value as JSON.");
  }
  const contents = options.trailingNewline === false ? serialized : `${serialized}\n`;
  writeAtomicBytes(filePath, contents, options);
}

/**
 * Read a regular file with symlink rejection and an explicit byte cap verified
 * against both `lstatSync` and `fstatSync` on the opened file descriptor.
 */
export function readBoundedFile(filePath: string, options: ReadBoundedFileOptions): Buffer {
  const rejectSymlink = options.rejectSymlink ?? true;
  const entry = lstatSync(filePath);
  if (rejectSymlink && entry.isSymbolicLink()) {
    throw new Error(`Refusing symlink read: ${filePath}`);
  }
  if (!entry.isFile()) {
    throw new Error(`Expected regular file: ${filePath}`);
  }
  if (entry.size > options.maxBytes) {
    throw new RangeError(`File exceeds maximum allowed size (${entry.size} > ${options.maxBytes}).`);
  }

  const noFollowFlag = rejectSymlink ? (constants.O_NOFOLLOW ?? 0) : 0;
  const fd = openSync(filePath, constants.O_RDONLY | noFollowFlag);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > options.maxBytes || stat.dev !== entry.dev || stat.ino !== entry.ino) {
      throw new Error(`File failed bounded regular-file checks: ${filePath}`);
    }
    const buffer = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < stat.size) {
      const read = readSync(fd, buffer, offset, stat.size - offset, null);
      if (read === 0) break;
      offset += read;
    }
    return buffer.subarray(0, offset);
  } finally {
    closeSync(fd);
  }
}

/** Read and parse a bounded JSON file with symlink and size protections. */
export function readBoundedJson<T = unknown>(filePath: string, options: ReadBoundedFileOptions): T {
  const raw = readBoundedFile(filePath, options).toString("utf8");
  return JSON.parse(raw) as T;
}

/** Create an atomic, size-bounded JSON state store returning isolated clones. */
export function createAtomicJsonStore<T>(options: AtomicJsonStoreOptions<T>): AtomicJsonStore<T> {
  const mode = options.mode ?? 0o600;
  const rejectSymlink = options.rejectSymlink ?? true;
  let cached: T | null = null;
  let dirty = false;

  const readFromDisk = (): T => {
    try {
      const parsed = readBoundedJson<unknown>(options.path, {
        maxBytes: options.maxBytes,
        rejectSymlink,
      });
      const normalized = options.normalize(parsed);
      options.validate?.(normalized);
      return normalized;
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      if (code !== "ENOENT") {
        options.onWarn?.("atomic JSON store read failed; using default state", {
          path: options.path,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
      return options.defaultValue();
    }
  };

  const writeToDisk = (state: T): void => {
    const contents = `${JSON.stringify(state, null, 2)}\n`;
    if (Buffer.byteLength(contents, "utf8") > options.maxBytes) {
      options.onWarn?.("atomic JSON store exceeded size limit; skipping write", {
        path: options.path,
        maxBytes: options.maxBytes,
      });
      return;
    }
    writeAtomicBytes(options.path, contents, { mode, maxBytes: options.maxBytes });
  };

  return {
    read(): T {
      if (cached === null) {
        cached = readFromDisk();
      }
      return structuredClone(cached);
    },
    write(next: T): T {
      const normalized = options.normalize(next);
      options.validate?.(normalized);
      writeToDisk(normalized);
      cached = normalized;
      dirty = false;
      return structuredClone(normalized);
    },
    update(updater: (current: T) => T): T {
      const current = this.read();
      const next = updater(current);
      return this.write(next);
    },
    flushSync(): void {
      if (!dirty || cached === null) return;
      writeToDisk(cached);
      dirty = false;
    },
    reset(): void {
      cached = null;
      dirty = false;
    },
  };
}
