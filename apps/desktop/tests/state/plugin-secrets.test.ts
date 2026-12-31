import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PluginSecretsStore } from "../../src/state/plugin-secrets.js";

const userDataDir = mkdtempSync(join(tmpdir(), "openpets-plugin-secrets-"));

try {
  const store = new PluginSecretsStore(userDataDir, {
    crypto: {
      isEncryptionAvailable: () => true,
      encryptString: (value) => Buffer.from(`enc:${value}`, "utf8"),
      decryptString: (buffer) => buffer.toString("utf8").replace(/^enc:/, ""),
    },
  });
  await store.set("local.demo", "apiKey", "super-secret-value");
  assert.equal(await store.get("local.demo", "apiKey"), "super-secret-value");

  const warnings: Array<{ readonly message: string; readonly fields: Record<string, unknown> }> = [];
  const migratedStore = new PluginSecretsStore(userDataDir, {
    crypto: {
      isEncryptionAvailable: () => true,
      encryptString: (value) => Buffer.from(value, "utf8"),
      decryptString: () => {
        throw new Error("OS keychain mismatch");
      },
    },
    onWarn: (message, fields) => warnings.push({ message, fields }),
  });
  assert.equal(
    await migratedStore.get("local.demo", "apiKey"),
    undefined,
    "undecryptable plugin secret must degrade to undefined instead of crashing",
  );
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0]?.fields.pluginId, "local.demo");
  assert.equal(warnings[0]?.fields.key, "apiKey");
  assert.equal(warnings[0]?.fields.reason, "OS keychain mismatch");
  assert.equal(JSON.stringify(warnings).includes("super-secret-value"), false);

  const unavailableWarnings: Array<{ readonly message: string; readonly fields: Record<string, unknown> }> = [];
  const unavailableStore = new PluginSecretsStore(userDataDir, {
    crypto: {
      isEncryptionAvailable: () => false,
      encryptString: (value) => Buffer.from(value, "utf8"),
      decryptString: () => "unused",
    },
    onWarn: (message, fields) => unavailableWarnings.push({ message, fields }),
  });
  assert.equal(await unavailableStore.get("local.demo", "apiKey"), undefined);
  assert.equal(unavailableWarnings.length, 1);
  assert.equal(unavailableWarnings[0]?.fields.reason, "encryption_unavailable");
} finally {
  rmSync(userDataDir, { recursive: true, force: true });
}

console.log("PluginSecretsStore fallback tests passed.");
