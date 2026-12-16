import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeAtomicJson } from "../shared/atomic-json-store.js";

import { normalizeLanHost, type LanState } from "./lan-contract.js";

const persistedLanStateVersion = 1;

export type PersistedLanState = {
  readonly version: 1;
  readonly currentHost: string | null;
  readonly updatedAt: number;
};

export function getPersistedLanStatePath(userDataPath: string): string {
  return join(userDataPath, "lan-state.json");
}

export function readPersistedLanState(userDataPath: string): PersistedLanState | null {
  const path = getPersistedLanStatePath(userDataPath);
  if (!existsSync(path)) return null;

  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    const currentHost = normalizeLanHost(parsed.currentHost);
    const updatedAt = Number(parsed.updatedAt);
    return {
      version: persistedLanStateVersion,
      currentHost,
      updatedAt: Number.isFinite(updatedAt) ? updatedAt : 0,
    };
  } catch {
    return null;
  }
}

export function writePersistedLanState(userDataPath: string, state: LanState): void {
  const path = getPersistedLanStatePath(userDataPath);
  const payload: PersistedLanState = {
    version: persistedLanStateVersion,
    currentHost: state.currentHost,
    updatedAt: state.updatedAt,
  };
  writeAtomicJson(path, payload, { mode: 0o600 });
}
