import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeAtomicJson } from "../shared/atomic-json-store.js";
import { pluginSdkQuotas } from "./plugin-sdk-quotas.js";
import { isRecord } from "./plugin-sdk-validators-core.js";

export interface PluginStorageStore {
  get(pluginId: string, key: string): unknown;
  set(pluginId: string, key: string, value: unknown): void;
  delete(pluginId: string, key: string): void;
  keys?(pluginId: string): string[];
}

export class JsonPluginStorageStore implements PluginStorageStore {
  readonly #root: string;
  constructor(root: string) {
    this.#root = root;
  }

  get(pluginId: string, key: string): unknown {
    return this.#read(pluginId)[key];
  }

  set(pluginId: string, key: string, value: unknown): void {
    const data = { ...this.#read(pluginId), [key]: value };
    const text = JSON.stringify(data);
    if (Buffer.byteLength(text) > pluginSdkQuotas.storageBytes) {
      throw new Error("Plugin storage quota exceeded.");
    }
    this.#write(pluginId, data);
  }

  delete(pluginId: string, key: string): void {
    const data = { ...this.#read(pluginId) };
    delete data[key];
    this.#write(pluginId, data);
  }

  keys(pluginId: string): string[] {
    return Object.keys(this.#read(pluginId));
  }

  #path(pluginId: string): string {
    return join(this.#root, `${pluginId}.json`);
  }

  #read(pluginId: string): Record<string, unknown> {
    try {
      const path = this.#path(pluginId);
      if (!existsSync(path)) {
        return {};
      }

      const value = JSON.parse(readFileSync(path, "utf8"));
      return isRecord(value) ? value : {};
    } catch {
      return {};
    }
  }

  #write(pluginId: string, data: Record<string, unknown>): void {
    writeAtomicJson(this.#path(pluginId), data, { mode: 0o600 });
  }
}

export class MemoryPluginStorageStore implements PluginStorageStore {
  readonly #data = new Map<string, Record<string, unknown>>();

  get(pluginId: string, key: string): unknown {
    return this.#data.get(pluginId)?.[key];
  }

  set(pluginId: string, key: string, value: unknown): void {
    const next = { ...(this.#data.get(pluginId) ?? {}), [key]: value };
    if (Buffer.byteLength(JSON.stringify(next)) > pluginSdkQuotas.storageBytes) {
      throw new Error("Plugin storage quota exceeded.");
    }
    this.#data.set(pluginId, next);
  }

  delete(pluginId: string, key: string): void {
    const next = { ...(this.#data.get(pluginId) ?? {}) };
    delete next[key];
    this.#data.set(pluginId, next);
  }

  keys(pluginId: string): string[] {
    return Object.keys(this.#data.get(pluginId) ?? {});
  }
}
