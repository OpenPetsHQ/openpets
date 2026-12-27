import assert from "node:assert/strict";
import { validatePluginCatalog } from "../../src/plugins/plugin-catalog-validation.js";

const entry = { id: "hello-plugin", name: "Hello", version: "1.0.0", description: "desc", runtime: "declarative", permissions: ["timer", "pet:speak"], downloadUrl: "https://zip.openpets.dev/plugins/hello.zip", sha256: "a".repeat(64) };

const catalog = validatePluginCatalog({ version: 1, generatedAt: new Date().toISOString(), plugins: [entry] });
assert.equal(catalog.plugins[0].id, "hello-plugin");
assert.deepEqual(catalog.plugins[0].permissions, ["pet:speak", "timer"]);

const withExtras = validatePluginCatalog({
  version: 1,
  generatedAt: "now",
  futureCatalogField: true,
  plugins: [{ ...entry, extra: true }],
});
assert.equal(withExtras.plugins.length, 1);
assert.equal("extra" in withExtras.plugins[0], false);
assert.equal("futureCatalogField" in withExtras, false);
assert.throws(() => validatePluginCatalog({ version: 1, generatedAt: "now", plugins: [entry, entry] }), /Duplicate plugin id/);
assert.throws(() => validatePluginCatalog({ version: 1, generatedAt: "now", plugins: [{ ...entry, sha256: "A".repeat(64) }] }), /sha256/);

const catalogV2 = validatePluginCatalog({ version: 2, generatedAt: "now", plugins: [{ ...entry, id: "js-plugin", runtime: "javascript", icon: "github", sdkVersion: "1.0.0", permissions: ["pet:speak", "network"], minOpenPetsVersion: "2.0.0", maxOpenPetsVersion: "3.0.0", deprecated: true, statusReason: "Use another plugin", network: { hosts: ["api.example.com"], futureField: 1 } }] });
assert.equal(catalogV2.version, 2);
assert.equal(catalogV2.plugins[0].runtime, "javascript");
assert.equal(catalogV2.plugins[0].icon, "github");
assert.throws(() => validatePluginCatalog({ version: 2, generatedAt: "now", plugins: [{ ...entry, runtime: "python" }] }), /runtime/);

const unknownIconCatalog = validatePluginCatalog({ version: 2, generatedAt: "now", plugins: [{ ...entry, icon: "future-rocket-icon" }] });
assert.equal(unknownIconCatalog.plugins[0].icon, undefined);
assert.throws(() => validatePluginCatalog({ version: 2, generatedAt: "now", plugins: [{ ...entry, icon: 123 }] }), /icon/);
assert.throws(() => validatePluginCatalog({ version: 2, generatedAt: "now", plugins: [{ ...entry, runtime: "javascript", sdkVersion: "1.0.0", permissions: ["pet:speak", "network"], network: { hosts: ["*.example.com"] } }] }), /network/);

const networkWriteCatalog = validatePluginCatalog({ version: 2, generatedAt: "now", plugins: [{ ...entry, id: "net-write", runtime: "javascript", sdkVersion: "4.0.0", permissions: ["network:write"], network: { hosts: ["api.example.com"] } }] });
assert.deepEqual(networkWriteCatalog.plugins[0].permissions, ["network:write"]);
const networkLocalCatalog = validatePluginCatalog({ version: 2, generatedAt: "now", plugins: [{ ...entry, id: "net-local", runtime: "javascript", sdkVersion: "4.0.0", permissions: ["network:local"], network: { hosts: ["127.0.0.1:8080"] } }] });
assert.deepEqual(networkLocalCatalog.plugins[0].permissions, ["network:local"]);

const authCatalog = validatePluginCatalog({
  version: 2,
  generatedAt: "now",
  plugins: [
    {
      ...entry,
      id: "gmail-reader",
      runtime: "javascript",
      sdkVersion: "4.0.0",
      permissions: ["auth", "network"],
      network: { hosts: ["gmail.googleapis.com"] },
      auth: { google: { scopes: ["https://www.googleapis.com/auth/gmail.readonly"], extraAuthProp: true } },
    },
    {
      ...entry,
      id: "future-oauth-plugin",
      runtime: "javascript",
      sdkVersion: "4.0.0",
      permissions: ["auth", "network"],
      network: { hosts: ["api.linear.app"] },
      auth: { linear: { scopes: ["read"] } },
    },
  ],
});
assert.equal(authCatalog.version, 2);
assert.equal(authCatalog.plugins.length, 1);
assert.equal(authCatalog.plugins[0].id, "gmail-reader");
assert.deepEqual(authCatalog.plugins[0].auth, { google: { scopes: ["https://www.googleapis.com/auth/gmail.readonly"] } });
assert.throws(
  () => validatePluginCatalog({
    version: 2,
    generatedAt: "now",
    plugins: [{
      ...entry,
      id: "auth-missing-perm",
      runtime: "javascript",
      sdkVersion: "4.0.0",
      permissions: ["pet:speak"],
      auth: { google: { scopes: ["https://www.googleapis.com/auth/gmail.readonly"] } },
    }],
  }),
  /auth/,
);
assert.throws(
  () => validatePluginCatalog({
    version: 2,
    generatedAt: "now",
    plugins: [{
      ...entry,
      id: "auth-bad-scope",
      runtime: "javascript",
      sdkVersion: "4.0.0",
      permissions: ["auth"],
      auth: { google: { scopes: ["https://evil.example/auth/gmail.readonly"] } },
    }],
  }),
  /auth\.google\.scopes/,
);

console.error("Plugin catalog validation passed.");
