/**
 * Atomic, bounded persistence for transient update coordinator cache state
 * stored inside the v5 domain directory (`domain-v5/openpets-update-state.json`).
 */

import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import {
  createEmptyPersistedUpdateState,
  normalizePersistedUpdateState,
  type PersistedUpdateState,
} from "./update-coordinator-core.js";

export const updateStateFileName = "openpets-update-state.json";
const maxUpdateStateBytes = 256 * 1024;

export interface UpdateStateStoreOptions {
  readonly domainRootPath: string;
  readonly onWarn?: (message: string, fields?: Record<string, unknown>) => void;
}

export class UpdateStateStore {
  readonly statePath: string;
  readonly #onWarn?: (message: string, fields?: Record<string, unknown>) => void;
  #state: PersistedUpdateState | null = null;

  constructor(options: UpdateStateStoreOptions) {
    this.statePath = join(options.domainRootPath, updateStateFileName);
    this.#onWarn = options.onWarn;
  }

  read(): PersistedUpdateState {
    if (this.#state) {
      return structuredClone(this.#state);
    }
    const loaded = this.#readFromDisk();
    this.#state = loaded;
    return structuredClone(loaded);
  }

  write(nextState: PersistedUpdateState): PersistedUpdateState {
    const normalized = normalizePersistedUpdateState(nextState);
    this.#writeToDisk(normalized);
    this.#state = normalized;
    return structuredClone(normalized);
  }

  update(updater: (current: PersistedUpdateState) => PersistedUpdateState): PersistedUpdateState {
    const current = this.read();
    const next = updater(current);
    return this.write(next);
  }

  #readFromDisk(): PersistedUpdateState {
    try {
      const entry = lstatSync(this.statePath);
      if (!entry.isFile() || entry.isSymbolicLink()) {
        this.#onWarn?.("update state file is not a regular file; resetting cache", {
          path: this.statePath,
        });
        return createEmptyPersistedUpdateState();
      }
      const fd = openSync(this.statePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.size > maxUpdateStateBytes || stat.dev !== entry.dev || stat.ino !== entry.ino) {
          this.#onWarn?.("update state file failed bounded read checks; resetting cache", {
            path: this.statePath,
            size: stat.size,
          });
          return createEmptyPersistedUpdateState();
        }
        const buffer = Buffer.alloc(stat.size);
        let offset = 0;
        while (offset < stat.size) {
          const read = readSync(fd, buffer, offset, stat.size - offset, null);
          if (read === 0) break;
          offset += read;
        }
        const parsed = JSON.parse(buffer.subarray(0, offset).toString("utf8")) as unknown;
        return normalizePersistedUpdateState(parsed);
      } finally {
        closeSync(fd);
      }
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      if (code !== "ENOENT") {
        this.#onWarn?.("update state cache could not be read; resetting cache", {
          reason: error instanceof Error ? error.message : String(error),
        });
      }
      return createEmptyPersistedUpdateState();
    }
  }

  #writeToDisk(state: PersistedUpdateState): void {
    try {
      const contents = `${JSON.stringify(state, null, 2)}\n`;
      if (Buffer.byteLength(contents, "utf8") > maxUpdateStateBytes) {
        this.#onWarn?.("update state cache exceeded size limit; skipping write");
        return;
      }
      mkdirSync(dirname(this.statePath), { recursive: true });
      const tempPath = `${this.statePath}.${process.pid}.${Date.now()}.tmp`;
      writeFileSync(tempPath, contents, { encoding: "utf8", mode: 0o600 });
      renameSync(tempPath, this.statePath);
    } catch (error) {
      this.#onWarn?.("update state cache write failed", {
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
