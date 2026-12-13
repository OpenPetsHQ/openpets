import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  canonicalizeAuthScopeEntries,
  declaredPluginAuthScopeEntries,
  isValidOauthScope,
  parseAuthScopeEntry,
  validatePluginManifest,
} from "../src/plugin-manifest.js";
import { PluginStateStore } from "../src/plugin-state.js";
import { resolveTeamPluginPolicy } from "../src/team-reconciler.js";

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

console.error("Plugin OAuth manifest and approval policy tests passed.");
