/**
 * Atomic, bounded persistence for transient update coordinator cache state
 * stored inside the v5 domain directory (`domain-v5/openpets-update-state.json`).
 */

import { join } from "node:path";

import { readBoundedJson, writeAtomicJson } from "../shared/atomic-json-store.js";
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
      const parsed = readBoundedJson<unknown>(this.statePath, { maxBytes: maxUpdateStateBytes });
      return normalizePersistedUpdateState(parsed);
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
      writeAtomicJson(this.statePath, state, { maxBytes: maxUpdateStateBytes, mode: 0o600 });
    } catch (error) {
      if (error instanceof RangeError) {
        this.#onWarn?.("update state cache exceeded size limit; skipping write");
        return;
      }
      this.#onWarn?.("update state cache write failed", {
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
