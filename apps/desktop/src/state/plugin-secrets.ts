import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { writeAtomicJson } from "../shared/atomic-json-store.js";

/**
 * Encrypted per-plugin credential store (§13.3): values are encrypted with
 * Electron `safeStorage` (OS keychain-backed where available) and persisted as
 * base64 ciphertext, scoped per plugin id. Values are returned only to the
 * owning plugin (the bridge passes the plugin id).
 */

type SecretsFile = Record<string, Record<string, string>>;

export interface PluginSecretsCrypto {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

export type PluginSecretsStoreOptions = {
  readonly crypto?: PluginSecretsCrypto;
  readonly onWarn?: (message: string, fields: Record<string, unknown>) => void;
};

export class PluginSecretsStore {
  readonly #path: string;
  readonly #crypto: PluginSecretsCrypto | null;
  readonly #onWarn: (message: string, fields: Record<string, unknown>) => void;
  #data: SecretsFile;

  constructor(userDataPath: string, options: PluginSecretsStoreOptions = {}) {
    this.#path = join(userDataPath, "plugin-secrets.json");
    this.#crypto = options.crypto ?? null;
    this.#onWarn = options.onWarn ?? logPluginSecretWarning;
    this.#data = this.#read();
  }

  async get(pluginId: string, key: string): Promise<string | undefined> {
    const encrypted = this.#data[pluginId]?.[key];
    if (encrypted === undefined) {
      return undefined;
    }
    try {
      const crypto = this.#getCrypto();
      if (!crypto.isEncryptionAvailable()) {
        this.#onWarn("plugin secret decryption unavailable", {
          pluginId,
          key,
          reason: "encryption_unavailable",
        });
        return undefined;
      }
      return crypto.decryptString(Buffer.from(encrypted, "base64"));
    } catch (error) {
      this.#onWarn("plugin secret decryption failed; treating secret as missing", {
        pluginId,
        key,
        reason: error instanceof Error ? error.message : String(error),
      });
      return undefined;
    }
  }

  async set(pluginId: string, key: string, value: string): Promise<void> {
    const crypto = this.#getCrypto();
    if (!crypto.isEncryptionAvailable()) {
      throw new Error("Secret storage encryption is unavailable on this system.");
    }
    const encrypted = crypto.encryptString(value).toString("base64");
    this.#data = { ...this.#data, [pluginId]: { ...(this.#data[pluginId] ?? {}), [key]: encrypted } };
    this.#write();
  }

  async delete(pluginId: string, key: string): Promise<void> {
    const plugin = { ...(this.#data[pluginId] ?? {}) };
    delete plugin[key];
    this.#data = { ...this.#data, [pluginId]: plugin };
    this.#write();
  }

  async has(pluginId: string, key: string): Promise<boolean> {
    return this.#data[pluginId]?.[key] !== undefined;
  }

  /** Remove every secret a plugin owns (uninstall). */
  async clearPlugin(pluginId: string): Promise<void> {
    const next = { ...this.#data };
    delete next[pluginId];
    this.#data = next;
    this.#write();
  }

  #getCrypto(): PluginSecretsCrypto {
    if (this.#crypto) {
      return this.#crypto;
    }
    const electron = createRequire(import.meta.url)("electron") as typeof import("electron");
    return electron.safeStorage;
  }

  #read(): SecretsFile {
    try {
      if (!existsSync(this.#path)) return {};
      const parsed = JSON.parse(readFileSync(this.#path, "utf8")) as unknown;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
      const out: SecretsFile = {};
      for (const [pluginId, secrets] of Object.entries(parsed)) {
        if (typeof secrets !== "object" || secrets === null) continue;
        out[pluginId] = {};
        for (const [key, value] of Object.entries(secrets)) if (typeof value === "string") out[pluginId][key] = value;
      }
      return out;
    } catch {
      return {};
    }
  }

  #write(): void {
    writeAtomicJson(this.#path, this.#data, { mode: 0o600 });
  }
}

function logPluginSecretWarning(message: string, fields: Record<string, unknown>): void {
  void import("../shared/logger.js")
    .then(({ warn }) => {
      warn("plugin", message, fields);
    })
    .catch(() => undefined);
}
