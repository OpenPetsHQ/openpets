import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  canonicalizeAuthScopeEntries,
  declaredPluginAuthScopeEntries,
  effectiveApprovedAuthScopeEntries,
  effectivePluginAuthScopeEntries,
  isValidOauthScope,
  parseAuthScopeEntry,
  validatePluginManifest,
} from "../../src/plugins/plugin-manifest.js";
import { PluginOauthBroker, PluginOauthError } from "../../src/plugins/plugin-oauth.js";
import type { PluginSecretsStore } from "../../src/state/plugin-secrets.js";
import { PluginStateStore } from "../../src/plugins/plugin-state.js";
import { resolveTeamPluginPolicy } from "../../src/teams/team-reconciler.js";

function baseManifest(patch: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    manifestVersion: 3,
    id: "community.gmail-reader",
    name: "Gmail Reader",
    description: "Reads unread Gmail messages.",
    version: "1.0.0",
    runtime: "javascript",
    sdkVersion: "4.0.0",
    minOpenPetsVersion: "5.0.0",
    entry: "index.js",
    permissions: ["auth", "network"],
    network: { hosts: ["gmail.googleapis.com"] },
    ...patch,
  };
}

// 1. Valid manifest-declared Google and Spotify OAuth scopes pass validation.
{
  const result = validatePluginManifest(baseManifest({
    auth: {
      google: {
        scopes: [
          "https://www.googleapis.com/auth/gmail.readonly",
          "https://mail.google.com/",
          "openid",
          "email",
          "profile",
        ],
      },
      spotify: {
        scopes: ["user-read-playback-state", "playlist-read-private"],
      },
    },
  }));
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(
    canonicalizeAuthScopeEntries(result.ok && "auth" in result.manifest ? result.manifest.auth : undefined),
    [
      "google:https://www.googleapis.com/auth/gmail.readonly",
      "google:https://mail.google.com/",
      "google:openid",
      "google:email",
      "google:profile",
      "spotify:user-read-playback-state",
      "spotify:playlist-read-private",
    ],
  );
  assert.deepEqual(
    declaredPluginAuthScopeEntries(result.ok ? result.manifest : (() => { throw new Error("unreachable"); })()),
    [
      "google:https://www.googleapis.com/auth/gmail.readonly",
      "google:https://mail.google.com/",
      "google:openid",
      "google:email",
      "google:profile",
      "spotify:user-read-playback-state",
      "spotify:playlist-read-private",
    ],
  );
}

// 2. Manifest rejects auth block without "auth" permission, empty providers, unknown providers, duplicates, and malformed scopes.
{
  const invalidCases: Array<[string, Record<string, unknown>]> = [
    ["missing auth permission", baseManifest({ permissions: ["network"], auth: { google: { scopes: ["email"] } } })],
    ["empty auth object", baseManifest({ auth: {} })],
    ["unknown provider", baseManifest({ auth: { github: { scopes: ["repo"] } } })],
    ["empty scopes", baseManifest({ auth: { google: { scopes: [] } } })],
    ["duplicate scopes", baseManifest({ auth: { google: { scopes: ["email", "email"] } } })],
    ["non-googleapis host", baseManifest({ auth: { google: { scopes: ["https://evil.example/auth/gmail.readonly"] } } })],
    ["query string injection", baseManifest({ auth: { google: { scopes: ["https://www.googleapis.com/auth/gmail.readonly?x=1"] } } })],
    ["path traversal", baseManifest({ auth: { google: { scopes: ["https://www.googleapis.com/auth/../gmail.readonly"] } } })],
    ["whitespace in scope", baseManifest({ auth: { google: { scopes: ["email profile"] } } })],
    ["invalid spotify scope", baseManifest({ auth: { spotify: { scopes: ["https://api.spotify.com/scope"] } } })],
    ["v2 manifest auth", { ...baseManifest({ manifestVersion: 2, auth: { google: { scopes: ["email"] } } }), minOpenPetsVersion: undefined }],
  ];

  for (const [label, candidate] of invalidCases) {
    const result = validatePluginManifest(candidate);
    assert.equal(result.ok, false, `Expected manifest validation to fail for ${label}`);
  }
}

// 3. Scope parser and validator handle canonical entries and reject invalid syntax.
{
  assert.equal(isValidOauthScope("google", "https://www.googleapis.com/auth/gmail.readonly"), true);
  assert.equal(isValidOauthScope("google", "https://www.googleapis.com/auth/"), false);
  assert.equal(isValidOauthScope("google", "http://www.googleapis.com/auth/gmail.readonly"), false);
  assert.equal(isValidOauthScope("spotify", "user-library-read"), true);
  assert.equal(isValidOauthScope("spotify", "User-Library-Read"), false);

  assert.deepEqual(
    parseAuthScopeEntry("google:https://www.googleapis.com/auth/gmail.readonly"),
    { provider: "google", scope: "https://www.googleapis.com/auth/gmail.readonly" },
  );
  assert.equal(parseAuthScopeEntry("github:repo"), undefined);
  assert.equal(parseAuthScopeEntry("google:https://evil.example/auth/gmail.readonly"), undefined);
}

// 4. Plugin state store persists approvedAuthScopes and pendingApproval.addedAuthScopes cleanly across reload.
{
  const root = mkdtempSync(join(tmpdir(), "openpets-oauth-state-"));
  try {
    const statePath = join(root, "state.json");
    const store = new PluginStateStore({ statePath });
    store.initialize();
    store.upsertRecord({
      id: "community.gmail-reader",
      version: "1.0.0",
      source: "catalog",
      installPath: join(root, "plugins", "community.gmail-reader"),
      manifestPath: join(root, "plugins", "community.gmail-reader", "openpets.plugin.json"),
      manifestVersion: 3,
      runtime: "javascript",
      sdkVersion: "4.0.0",
      enabled: true,
      approvedPermissions: ["auth", "network"],
      approvedNetworkHosts: ["gmail.googleapis.com"],
      approvedAuthScopes: ["google:https://www.googleapis.com/auth/gmail.readonly"],
      config: {},
      update: {
        availableVersion: "1.1.0",
        pendingApproval: {
          version: "1.1.0",
          addedPermissions: [],
          addedNetworkHosts: [],
          addedAuthScopes: ["google:https://www.googleapis.com/auth/gmail.metadata"],
        },
      },
    });

    const reloaded = new PluginStateStore({ statePath });
    reloaded.initialize();
    const record = reloaded.getRecord("community.gmail-reader");
    assert.deepEqual(record?.approvedAuthScopes, ["google:https://www.googleapis.com/auth/gmail.readonly"]);
    assert.deepEqual(record?.update?.pendingApproval?.addedAuthScopes, [
      "google:https://www.googleapis.com/auth/gmail.metadata",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// 5. Team plugin policy blocks activation until declared OAuth scopes are approved.
{
  const blocked = resolveTeamPluginPolicy(
    "required",
    undefined,
    ["auth"],
    ["auth"],
    [],
    [],
    ["google:https://www.googleapis.com/auth/gmail.readonly"],
    [],
  );
  assert.deepEqual(blocked, { enabled: false, permissionBlocked: true });

  const approved = resolveTeamPluginPolicy(
    "required",
    undefined,
    ["auth"],
    ["auth"],
    [],
    [],
    ["google:https://www.googleapis.com/auth/gmail.readonly"],
    ["google:https://www.googleapis.com/auth/gmail.readonly"],
  );
  assert.deepEqual(approved, { enabled: true, permissionBlocked: false });
}

// 6. Explicit empty `approvedAuthScopes: []` persists as empty and never inherits legacy defaults.
{
  const root = mkdtempSync(join(tmpdir(), "openpets-oauth-empty-state-"));
  try {
    const statePath = join(root, "state.json");
    const store = new PluginStateStore({ statePath });
    store.initialize();
    store.upsertRecord({
      id: "community.narrow",
      version: "1.0.0",
      source: "catalog",
      installPath: join(root, "plugins", "community.narrow"),
      manifestPath: join(root, "plugins", "community.narrow", "openpets.plugin.json"),
      manifestVersion: 3,
      runtime: "javascript",
      sdkVersion: "4.0.0",
      enabled: true,
      approvedPermissions: ["auth"],
      approvedAuthScopes: [],
      config: {},
    });
    const reloaded = new PluginStateStore({ statePath });
    reloaded.initialize();
    const record = reloaded.getRecord("community.narrow")!;
    assert.deepEqual(record.approvedAuthScopes, []);
    assert.deepEqual(effectiveApprovedAuthScopeEntries(record), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// 7. Refresh rejects and deletes stored OAuth sessions whose scopes exceed current approval.
{
  const entries = new Map<string, string>();
  const secrets = {
    async get(pluginId: string, key: string) {
      return entries.get(`${pluginId}:${key}`);
    },
    async set(pluginId: string, key: string, value: string) {
      entries.set(`${pluginId}:${key}`, value);
    },
    async delete(pluginId: string, key: string) {
      entries.delete(`${pluginId}:${key}`);
    },
    async has(pluginId: string, key: string) {
      return entries.has(`${pluginId}:${key}`);
    },
  } as unknown as PluginSecretsStore;

  let fetchCalls = 0;
  const broker = new PluginOauthBroker(secrets, {
    fetchImpl: async () => {
      fetchCalls += 1;
      return new Response(JSON.stringify({ access_token: "fresh-token", expires_in: 3600 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const gmailScope = "https://www.googleapis.com/auth/gmail.readonly";
  const calendarScope = "https://www.googleapis.com/auth/calendar.events.readonly";

  await secrets.set("community.gmail-reader", "oauth:google", JSON.stringify({
    clientId: "client-id",
    refreshToken: "refresh-1",
    scopes: [gmailScope, "email"],
  }));

  // Within current approved scopes -> refresh succeeds and preserves stored scopes.
  const okRefresh = await broker.refresh("community.gmail-reader", "google", new Set([gmailScope, "email"]));
  assert.equal(okRefresh.accessToken, "fresh-token");
  assert.equal(fetchCalls, 1);
  const persistedAfterOk = JSON.parse((await secrets.get("community.gmail-reader", "oauth:google")) ?? "{}") as { scopes?: string[] };
  assert.deepEqual(persistedAfterOk.scopes, [gmailScope, "email"]);

  // After scopes shrink to `email` only -> refresh is rejected, token endpoint is not called, and session is cleared.
  await assert.rejects(
    () => broker.refresh("community.gmail-reader", "google", new Set(["email"])),
    (error: unknown) => error instanceof PluginOauthError && error.code === "invalid_grant",
  );
  assert.equal(fetchCalls, 1);
  assert.equal(await secrets.get("community.gmail-reader", "oauth:google"), undefined);

  // Legacy un-scoped stored session succeeds only while legacy default scopes remain approved.
  await secrets.set("openpets.calendar-airmail", "oauth:google", JSON.stringify({
    clientId: "client-id",
    refreshToken: "legacy-refresh",
  }));
  const legacyOk = await broker.refresh("openpets.calendar-airmail", "google", new Set([calendarScope]));
  assert.equal(legacyOk.accessToken, "fresh-token");
  assert.equal(fetchCalls, 2);

  await assert.rejects(
    () => broker.refresh("openpets.calendar-airmail", "google", new Set(["email"])),
    (error: unknown) => error instanceof PluginOauthError && error.code === "invalid_grant",
  );
  assert.equal(fetchCalls, 2);
  assert.equal(await secrets.get("openpets.calendar-airmail", "oauth:google"), undefined);
}

// 8. Effective scopes of a manifest without `auth` equal legacy defaults when `"auth"` is present.
{
  const parsed = validatePluginManifest(baseManifest());
  assert.equal(parsed.ok, true);
  assert.deepEqual(effectivePluginAuthScopeEntries(parsed.manifest), [
    "google:https://www.googleapis.com/auth/calendar.events.readonly",
    "spotify:user-read-playback-state",
    "spotify:user-modify-playback-state",
    "spotify:user-read-currently-playing",
  ]);
}

// 9. OAuth error sanitization preserves prose like `code=ECONNREFUSED` while redacting query/OAuth secrets.
{
  const entries = new Map<string, string>();
  const secrets = {
    async get(pluginId: string, key: string) { return entries.get(`${pluginId}:${key}`); },
    async set(pluginId: string, key: string, value: string) { entries.set(`${pluginId}:${key}`, value); },
    async delete(pluginId: string, key: string) { entries.delete(`${pluginId}:${key}`); },
    async has(pluginId: string, key: string) { return entries.has(`${pluginId}:${key}`); },
  } as unknown as PluginSecretsStore;
  await secrets.set("plug", "oauth:google", JSON.stringify({
    clientId: "client-id",
    refreshToken: "refresh-1",
    scopes: ["email"],
  }));
  const broker = new PluginOauthBroker(secrets, {
    fetchImpl: async () => new Response(JSON.stringify({
      error: "server_error",
      error_description: "upstream failed code=ECONNREFUSED url=https://auth.example/cb?code=secret123&token=tok456 access_token=ya29.secret client_secret=shh",
    }), { status: 500, headers: { "content-type": "application/json" } }),
  });

  await assert.rejects(
    () => broker.refresh("plug", "google", new Set(["email"])),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message.includes("code=ECONNREFUSED"), true, `expected prose preserved: ${error.message}`);
      assert.equal(error.message.includes("secret123"), false, `expected query code redacted: ${error.message}`);
      assert.equal(error.message.includes("tok456"), false, `expected query token redacted: ${error.message}`);
      assert.equal(error.message.includes("ya29.secret"), false, `expected access_token redacted: ${error.message}`);
      assert.equal(error.message.includes("shh"), false, `expected client_secret redacted: ${error.message}`);
      return true;
    },
  );
}

console.error("Plugin OAuth manifest and approval policy tests passed.");
