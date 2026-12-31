import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { win32 } from "node:path";
import { createContext, Script } from "node:vm";
import sharp from "sharp";

import { injectPanelCsp, isPathContained, parsePluginSpriteRequest, resolveDeclaredAssetPath } from "../../src/plugins/plugin-assets.js";
import { validatePluginManifest, type OpenPetsJavascriptPluginManifest } from "../../src/plugins/plugin-manifest.js";
import { getSafeSpritePreviews } from "../../src/plugins/plugin-service.js";
import { registerPluginAssetProtocol } from "../../src/plugins/plugin-asset-protocol.js";
import { isPluginIconDataUrl } from "../../src/renderer/src/plugin-icon.js";

const manifest: OpenPetsJavascriptPluginManifest = {
  manifestVersion: 3, id: "local.alpha", name: "Alpha", version: "1.2.3", runtime: "javascript", sdkVersion: "3.0.0", entry: "index.js", permissions: [],
  assets: { sprites: { courier: { path: "assets/courier.webp", frameWidth: 256, frameHeight: 256, frames: 6, durationMs: 720 } } },
};

assert.equal(parsePluginSpriteRequest("openpets-plugin-asset://local.alpha/sprites/courier?v=1.2.3", "GET")?.assetName, "courier");
assert.equal(parsePluginSpriteRequest("openpets-plugin-asset://local.alpha/sprites/other?v=1.2.3", "POST"), undefined, "unsupported methods are denied");
assert.equal(parsePluginSpriteRequest("openpets-plugin-asset://local.alpha/sprites/%2e%2e?v=1.2.3", "GET"), undefined, "traversal is denied");
assert.equal(parsePluginSpriteRequest("openpets-plugin-asset://local.alpha/images/courier?v=1.2.3", "GET"), undefined, "non-sprite paths are denied");
assert.throws(() => resolveDeclaredAssetPath(manifest, "/plugins/local.alpha", "sprites", "other"), /not declared/, "cross-plugin/undeclared asset names are denied");
assert.deepEqual(getSafeSpritePreviews(manifest), {
  courier: { url: "openpets-plugin-asset://local.alpha/sprites/courier?v=1.2.3", frameWidth: 256, frameHeight: 256, frames: 6, durationMs: 720 },
}, "snapshots expose host-built protocol URLs and trusted metadata only");
assert.equal(isPathContained("C:\\plugins\\local.alpha", "C:\\plugins\\local.alpha\\assets\\courier.webp", win32.relative), true);
assert.equal(isPathContained("C:\\plugins\\local.alpha", "C:\\plugins\\local.alpha-other\\courier.webp", win32.relative), false, "Windows sibling prefixes are not contained");
assert.equal(isPathContained("C:\\plugins\\local.alpha", "C:\\plugins\\outside\\courier.webp", win32.relative), false, "Windows traversal is not contained");
assert.equal(isPathContained("C:\\plugins\\local.alpha", "D:\\plugins\\local.alpha\\courier.webp", win32.relative), false, "Windows cross-volume paths are not contained");

const install = mkdtempSync(`${tmpdir()}/openpets-protocol-`);
const manifestPath = `${install}/openpets.plugin.json`;
mkdirSync(`${install}/assets`);
writeFileSync(manifestPath, JSON.stringify(manifest));
const handlers = new Map<string, (request: { url: string; method: string }) => Promise<Response>>();
registerPluginAssetProtocol({ handle: (scheme, handler) => handlers.set(scheme, handler) }, () => ({
  allowedPluginRoots: [install],
  stateStore: { getRecord: (id: string) => id === "local.alpha" ? { id, version: "1.2.3", enabled: true, installPath: install, manifestPath } : undefined },
}) as never, async (path) => (path === install ? "C:\\plugins\\local.alpha" : "D:\\plugins\\local.alpha\\assets\\courier.webp") as any);
const registered = handlers.get("openpets-plugin-asset");
assert.ok(registered, "plugin asset protocol is registered");
assert.equal((await registered!({ url: "openpets-plugin-asset://local.alpha/sprites/missing?v=1.2.3", method: "GET" })).status, 404, "registered handler denies undeclared assets");
assert.equal((await registered!({ url: "openpets-plugin-asset://local.beta/sprites/courier?v=1.2.3", method: "GET" })).status, 404, "registered handler denies cross-plugin lookup");
assert.equal((await registered!({ url: "openpets-plugin-asset://local.alpha/sprites/%2e%2e?v=1.2.3", method: "GET" })).status, 404, "registered handler denies traversal");
assert.equal((await registered!({ url: "openpets-plugin-asset://local.alpha/sprites/courier?v=1.2.3", method: "POST" })).status, 405, "registered handler denies methods");
assert.equal((await registered!({ url: "openpets-plugin-asset://local.alpha/sprites/courier?v=1.2.3", method: "GET" })).status, 404, "registered handler denies cross-volume assets");
rmSync(install, { recursive: true, force: true });

// Phase 2 unified icons & protocol checks:
// 1. cardIcon manifest validation
const validCardIcon = validatePluginManifest({
  ...manifest,
  sdkVersion: "4.0.0",
  minOpenPetsVersion: "5.0.0",
  cardIcon: "badge",
  assets: { icons: { badge: "assets/badge.png", alt: "assets/alt.svg" } },
});
assert.equal(validCardIcon.ok, true);
const undeclaredCardIcon = validatePluginManifest({
  ...manifest,
  sdkVersion: "4.0.0",
  minOpenPetsVersion: "5.0.0",
  cardIcon: "missing",
  assets: { icons: { badge: "assets/badge.png" } },
});
assert.equal(undeclaredCardIcon.ok, false);

// 1b. v3 manifests reject plaintext configSchema type: "secret"
const secretConfigManifest = validatePluginManifest({
  ...manifest,
  sdkVersion: "4.0.0",
  minOpenPetsVersion: "5.0.0",
  configSchema: {
    apiToken: { type: "secret", label: "API token" },
  },
});
assert.equal(secretConfigManifest.ok, false, "v3 manifests must reject plaintext configSchema type: secret");

// 1c. injectPanelCsp latches x-dns-prefetch-control off, locks RTCPeerConnection, and ignores commented <head>
const commentedPanelHtml = [
  "<!doctype html>",
  "<!--<head><title>fake</title></head>-->",
  "<html>",
  "<head>",
  '<meta http-equiv="x-dns-prefetch-control" content="on">',
  "<title>Real Panel</title>",
  "</head>",
  "<body><script>window.panelRan = true;</script></body>",
  "</html>",
].join("");
const hardenedPanelHtml = injectPanelCsp(commentedPanelHtml);
assert.equal(
  hardenedPanelHtml.includes("<!--<head><title>fake</title></head>-->"),
  true,
  "leading HTML comment must not receive the injected security headers",
);
const realHeadIndex = hardenedPanelHtml.indexOf("<html><head>");
const cspIndex = hardenedPanelHtml.indexOf('http-equiv="Content-Security-Policy"');
const dnsOffIndex = hardenedPanelHtml.indexOf('<meta http-equiv="x-dns-prefetch-control" content="off">');
assert.ok(realHeadIndex >= 0, "real <head> remains present");
assert.ok(cspIndex > realHeadIndex, "CSP meta must be injected inside the real <head>, outside comments");
assert.ok(dnsOffIndex > realHeadIndex, "x-dns-prefetch-control=off must be injected inside the real <head>");
assert.equal(
  /http-equiv\s*=\s*["']?x-dns-prefetch-control["']?\s+content\s*=\s*["']?on["']?/i.test(hardenedPanelHtml),
  false,
  "existing x-dns-prefetch-control=on tag must be stripped",
);

const inlineScriptMatch = /<script>([\s\S]*?)<\/script>/i.exec(hardenedPanelHtml.slice(realHeadIndex));
assert.ok(inlineScriptMatch?.[1], "injectPanelCsp must inject the main-world WebRTC lockdown script");
const panelVmGlobals: Record<string, unknown> = {
  RTCPeerConnection: function FakeRtc() {},
  webkitRTCPeerConnection: function FakeWebkitRtc() {},
};
const panelContext = createContext(panelVmGlobals);
new Script(inlineScriptMatch[1]).runInContext(panelContext);
assert.equal(panelVmGlobals.RTCPeerConnection, undefined);
assert.equal(panelVmGlobals.webkitRTCPeerConnection, undefined);
assert.equal(Object.getOwnPropertyDescriptor(panelVmGlobals, "RTCPeerConnection")?.configurable, false);
assert.equal(Object.getOwnPropertyDescriptor(panelVmGlobals, "webkitRTCPeerConnection")?.configurable, false);
// Re-running the lockdown script (e.g. from panel-preload + inline <script>) must be idempotent.
assert.doesNotThrow(() => new Script(inlineScriptMatch[1]).runInContext(panelContext));

const commentOnlyHeadlessHtml = "<!doctype html><!--<head>--><script>window.x = 1;</script>";
const hardenedHeadless = injectPanelCsp(commentOnlyHeadlessHtml);
const headlessCommentIndex = hardenedHeadless.indexOf("<!--<head>-->");
const headlessDnsOffIndex = hardenedHeadless.indexOf('<meta http-equiv="x-dns-prefetch-control" content="off">');
assert.ok(headlessDnsOffIndex > 0 && headlessDnsOffIndex < headlessCommentIndex, "headless comment-prefixed panel gets headers before comments and scripts");

// 2. Renderer icon data URL allowlist (SVG, PNG, WebP only)
assert.equal(isPluginIconDataUrl("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="), true);
assert.equal(isPluginIconDataUrl("data:image/png;base64,iVBORw0KGgo="), true);
assert.equal(isPluginIconDataUrl("data:image/webp;base64,UklGRh4AAABXRUJQ"), true);
assert.equal(isPluginIconDataUrl("data:text/html;base64,PHNjcmlwdD4="), false);

// 3. Disabled plugin sprite previews load in Control Center & local dev bypasses immutable cache
assert.equal(parsePluginSpriteRequest("openpets-plugin-asset://local.alpha/sprites/courier?v=1.2.3&rev=42", "GET")?.assetName, "courier");
assert.deepEqual(getSafeSpritePreviews(manifest, "42"), {
  courier: { url: "openpets-plugin-asset://local.alpha/sprites/courier?v=1.2.3&rev=42", frameWidth: 256, frameHeight: 256, frames: 6, durationMs: 720 },
});
const disabledInstall = mkdtempSync(`${tmpdir()}/openpets-disabled-sprite-`);
try {
  mkdirSync(`${disabledInstall}/assets`);
  const spriteManifest: OpenPetsJavascriptPluginManifest = {
    manifestVersion: 3,
    id: "local.alpha",
    name: "Alpha",
    version: "1.2.3",
    runtime: "javascript",
    sdkVersion: "4.0.0",
    minOpenPetsVersion: "5.0.0",
    entry: "index.js",
    permissions: [],
    assets: { sprites: { courier: { path: "assets/courier.webp", frameWidth: 32, frameHeight: 32, frames: 2, durationMs: 400 } } },
  };
  writeFileSync(`${disabledInstall}/openpets.plugin.json`, JSON.stringify(spriteManifest));
  const webpBytes = await sharp({ create: { width: 64, height: 32, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } } }).webp().toBuffer();
  writeFileSync(`${disabledInstall}/assets/courier.webp`, webpBytes);
  const disabledHandlers = new Map<string, (request: { url: string; method: string }) => Promise<Response>>();
  registerPluginAssetProtocol({ handle: (scheme, handler) => disabledHandlers.set(scheme, handler) }, () => ({
    allowedPluginRoots: [disabledInstall],
    stateStore: {
      getRecord: (id: string) => id === "local.alpha"
        ? { id, version: "1.2.3", enabled: false, source: "local", installPath: disabledInstall, manifestPath: `${disabledInstall}/openpets.plugin.json` }
        : undefined,
    },
  }) as never);
  const res = await disabledHandlers.get("openpets-plugin-asset")!({
    url: "openpets-plugin-asset://local.alpha/sprites/courier?v=1.2.3&rev=42",
    method: "GET",
  });
  assert.equal(res.status, 200, "disabled plugin sprite preview must load in Control Center");
  assert.equal(res.headers.get("cache-control"), "no-store", "local dev plugin sprites must bypass immutable cache");
} finally {
  rmSync(disabledInstall, { recursive: true, force: true });
}

console.log("Plugin asset protocol boundary tests passed.");
