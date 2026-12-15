import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";

import { assertSafeProjectHookPath, cliPackageName, configureProject, createClaudeMcpAddJsonArgs, createLocalDevCliCommand, createVersionPinnedCliCommand, installProjectLocalHooks, parseConfigureArgs, parseDoctorArgs, parseInstallArgs, parsePluginNewArgs, parseReactArgs, parseSayArgs, resolveConfiguredPet, runClaudeMcpAddJson, runDoctor, scaffoldPlugin } from "./index.js";
import { runDevinHookFromStdin } from "./devin-hook.js";
import {
  formatCliErrorForJson,
  parseScalarValue,
  runContextCommand,
  runDiagnosticsCommand,
  runGuideCommand,
  runPetCommand,
  runPluginManageSubcommand,
  runProviderCommand,
  runSettingsCommand,
  type ManageIo,
} from "./manage-commands.js";
import { pluginTemplateNames } from "./plugin-templates.js";
import { validatePluginFolder } from "./plugin-validate.js";
import { formatPluginLogLine, resolveSafeBundleOutputPath, runPluginList, runPluginLogs, runPluginReload, runPluginUnload, shouldIgnoreCliWatchPath } from "./plugin-dev.js";
import { packPluginFolder, publishPluginFolder } from "./plugin-pack.js";
import { clearStoredStudioCredential, loginStudio, resolveStudioToken } from "./studio-auth.js";

const packageVersion = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { readonly version: string }).version;

const parsed = parseConfigureArgs(["--agent", "claude", "--pet", "fixer", "--cwd", "/tmp/project", "--yes"]);
assert.equal(parsed.agent, "claude");
assert.equal(parsed.petId, "fixer");
assert.equal(parsed.cwd, "/tmp/project");
assert.equal(parsed.yes, true);
assert.equal(parseConfigureArgs(["--pet", "fixer", "--force"]).force, true);
assert.equal(parseConfigureArgs(["--pet", "fixer", "--replace"]).force, true);
assert.equal(parseConfigureArgs(["--pet", "fixer", "--local-dev"]).localDev, true);
assert.equal(parseConfigureArgs(["--pet=fixer"]).petId, "fixer");
assert.equal(parseConfigureArgs(["--agent", "opencode", "--pet", "fixer"]).agent, "opencode");
assert.equal(parseConfigureArgs(["--agent", "cursor", "--pet", "fixer"]).agent, "cursor");
assert.equal(parseConfigureArgs(["--agent", "zed", "--pet", "fixer"]).agent, "zed");
assert.equal(parseConfigureArgs(["--agent", "devin", "--pet", "fixer"]).agent, "devin");
assert.equal(parseConfigureArgs(["--agent", "cursor", "--pet", "fixer"]).cwd, process.cwd());
assert.equal(parseConfigureArgs(["--agent", "cursor", "--rules-only"]).cursorRulesMode, "only");
assert.equal(parseConfigureArgs(["--agent", "cursor", "--remove-rules"]).cursorRulesMode, "remove");
assert.equal(parseConfigureArgs(["--agent", "cursor", "--with-rules"]).cursorRulesMode, "with");
assert.equal(parseConfigureArgs(["--agent", "openclaw", "--yes"]).agent, "openclaw");
assert.throws(() => parseConfigureArgs(["--agent", "openclaw", "--cwd", process.cwd()]));
assert.throws(() => parseConfigureArgs(["--agent", "openclaw", `--cwd=${process.cwd()}`]));
assert.throws(() => parseConfigureArgs(["--agent", "openclaw", "--pet", "fixer"]));
assert.throws(() => parseConfigureArgs(["--agent", "openclaw", "--local-dev"]));
assert.equal(parseConfigureArgs(["--agent", "opencode", "--global", "--pet", "fixer"]).global, true);
assert.equal(parseConfigureArgs(["--agent", "opencode", "--pet", "fixer"]).global ?? false, false);
assert.throws(() => parseConfigureArgs(["--agent", "opencode", "--global", "--cwd", process.cwd()]));
assert.throws(() => parseConfigureArgs(["--agent", "opencode", "--global", `--cwd=${process.cwd()}`]));
assert.throws(() => parseConfigureArgs(["--agent", "claude", "--global"]));
assert.throws(() => parseConfigureArgs(["--agent", "cursor", "--global"]));
assert.throws(() => parseConfigureArgs(["--agent", "zed", "--global"]));
assert.throws(() => parseConfigureArgs(["--agent", "devin", "--global"]));
assert.throws(() => parseConfigureArgs(["--agent", "cursor", "--with-rules", "--rules-only"]));
assert.throws(() => parseConfigureArgs(["--agent", "claude", "--rules-only"]));
assert.throws(() => parseConfigureArgs(["--pet", "bad/pet"]));
assert.deepEqual(parseInstallArgs(["review-owl"]), { petId: "review-owl" });
assert.deepEqual(parseInstallArgs(["--from-zip", "my-pet.zip"]), { fromZip: "my-pet.zip" });
assert.deepEqual(parseInstallArgs(["--from-zip=my-pet.zip"]), { fromZip: "my-pet.zip" });
assert.deepEqual(parseInstallArgs(["--from-folder", "my-folder"]), { fromFolder: "my-folder" });
assert.deepEqual(parseInstallArgs(["--from-folder=my-folder"]), { fromFolder: "my-folder" });
assert.throws(() => parseInstallArgs([]));
assert.throws(() => parseInstallArgs(["bad/pet"]));
assert.throws(() => parseInstallArgs(["review-owl", "--from-zip", "my-pet.zip"]));
assert.throws(() => parseInstallArgs(["--from-zip", "my-pet.zip", "--from-folder", "my-folder"]));
assert.throws(() => parseInstallArgs(["--from-zip"]));
assert.throws(() => parseInstallArgs(["--from-folder"]));
assert.deepEqual(parseReactArgs(["success"]), { reaction: "success" });
assert.throws(() => parseReactArgs([]));
assert.throws(() => parseReactArgs(["bad"]));
assert.deepEqual(parseSayArgs(["Build", "finished"]), { message: "Build finished", reaction: undefined });
assert.deepEqual(parseSayArgs(["Build finished", "--reaction", "celebrating"]), { message: "Build finished", reaction: "celebrating" });
assert.deepEqual(parseSayArgs(["--reaction=success", "Tests", "passed"]), { message: "Tests passed", reaction: "success" });
assert.throws(() => parseSayArgs([]));
assert.throws(() => parseSayArgs(["Hello", "--reaction", "bad"]));
assert.throws(() => parseSayArgs(["Hello", "--unknown"]));

assert.deepEqual(parseDoctorArgs([]), { cwd: process.cwd(), json: false });
assert.equal(parseDoctorArgs(["--json"]).json, true);
assert.equal(parseDoctorArgs(["--cwd", "/tmp/project"]).cwd, "/tmp/project");
assert.equal(parseDoctorArgs(["--cwd=/tmp/project"]).cwd, "/tmp/project");
assert.deepEqual(parseDoctorArgs(["--cwd=/tmp/project", "--json"]), { cwd: "/tmp/project", json: true });
assert.throws(() => parseDoctorArgs(["--unknown"]));
assert.throws(() => parseDoctorArgs(["--cwd"]));

assert.deepEqual(parsePluginNewArgs(["My Plugin"]), { name: "My Plugin", id: "local.my-plugin", dir: "my-plugin", author: undefined, template: "blank" });
assert.equal(parsePluginNewArgs(["My Plugin", "--id", "acme.my-plugin"]).id, "acme.my-plugin");
assert.equal(parsePluginNewArgs(["My Plugin", "--dir", "/tmp/p"]).dir, "/tmp/p");
assert.equal(parsePluginNewArgs(["My Plugin", "--author=Jane"]).author, "Jane");
assert.equal(parsePluginNewArgs(["My Plugin", "--template", "tamagotchi"]).template, "tamagotchi");
assert.throws(() => parsePluginNewArgs([]));
assert.throws(() => parsePluginNewArgs(["x", "--id", ".bad"]));
assert.throws(() => parsePluginNewArgs(["x", "--id", "My.Plugin"]));
assert.throws(() => parsePluginNewArgs(["x", "--id", "ab"]));
assert.throws(() => parsePluginNewArgs(["x", "--unknown"]));
assert.throws(() => parsePluginNewArgs(["x", "--template", "nope"]));
assert.throws(() => parsePluginNewArgs(["!!!"]));

const pluginScaffoldDir = mkdtempSync(join(tmpdir(), "openpets-plugin-"));
try {
  const target = join(pluginScaffoldDir, "demo");
  const result = scaffoldPlugin({ name: "Demo Plugin", id: "local.demo", dir: target, author: "Jane Doe", template: "blank" });
  assert.equal(result.manifestPath, join(target, "openpets.plugin.json"));
  const manifest = JSON.parse(readFileSync(result.manifestPath, "utf8")) as { readonly manifestVersion: number; readonly id: string; readonly entry: string; readonly sdkVersion: string; readonly minOpenPetsVersion: string; readonly permissions: readonly string[] };
  assert.equal(manifest.manifestVersion, 3);
  assert.equal(manifest.id, "local.demo");
  assert.equal(manifest.entry, "index.js");
  assert.equal(manifest.sdkVersion, "4.0.0");
  assert.equal(manifest.minOpenPetsVersion, "5.0.0");
  assert.ok(manifest.permissions.includes("commands"));
  const packageJson = JSON.parse(readFileSync(join(target, "package.json"), "utf8")) as { readonly devDependencies: Record<string, string> };
  assert.equal(packageJson.devDependencies["@open-pets/plugin-sdk"], "^5.0.0");
  assert.ok(existsSync(join(target, "README.md")));
  assert.match(readFileSync(join(target, "README.md"), "utf8"), /Jane Doe/);
  assert.ok(existsSync(join(target, "test.js")));
  assert.equal(validatePluginFolder(target).ok, true, JSON.stringify(validatePluginFolder(target).issues));
  assert.equal(validatePluginFolder(target, { profile: "marketplace" }).ok, true, JSON.stringify(validatePluginFolder(target, { profile: "marketplace" }).issues));

  // Validator rejects unknown manifest fields, invalid cardIcon, duplicate network hosts, missing $t: keys, and runtime imports.
  const baseManifest = JSON.parse(readFileSync(result.manifestPath, "utf8")) as Record<string, unknown>;
  writeFileSync(result.manifestPath, JSON.stringify({ ...baseManifest, bogusField: true }, null, 2), "utf8");
  assert.equal(validatePluginFolder(target).ok, false, "unknown manifest fields must fail validation");
  writeFileSync(result.manifestPath, JSON.stringify({ ...baseManifest, cardIcon: "https://example.com/icon.png" }, null, 2), "utf8");
  assert.equal(validatePluginFolder(target).ok, false, "external URL cardIcon must fail validation");
  writeFileSync(result.manifestPath, JSON.stringify({ ...baseManifest, permissions: ["network"], network: { hosts: ["api.example.com", "api.example.com"] } }, null, 2), "utf8");
  assert.equal(validatePluginFolder(target).ok, false, "duplicate network hosts must fail validation");
  writeFileSync(result.manifestPath, JSON.stringify({ ...baseManifest, name: "$t:plugin.missing" }, null, 2), "utf8");
  assert.equal(validatePluginFolder(target).ok, false, "missing $t: locale key must fail validation");
  writeFileSync(result.manifestPath, JSON.stringify({ ...baseManifest, configSchema: { companion: { type: "pet", label: "Companion" } } }, null, 2), "utf8");
  assert.equal(validatePluginFolder(target).ok, false, "legacy pet config fields are removed");
  writeFileSync(result.manifestPath, JSON.stringify({ ...baseManifest, permissions: ["auth", "network"], network: { hosts: ["gmail.googleapis.com"] }, auth: { google: { scopes: ["https://www.googleapis.com/auth/gmail.readonly"] } } }, null, 2), "utf8");
  assert.equal(validatePluginFolder(target, { profile: "marketplace" }).ok, true, "declared OAuth scopes must pass validation");
  writeFileSync(result.manifestPath, JSON.stringify({ ...baseManifest, permissions: ["network"], network: { hosts: ["gmail.googleapis.com"] }, auth: { google: { scopes: ["https://www.googleapis.com/auth/gmail.readonly"] } } }, null, 2), "utf8");
  assert.equal(validatePluginFolder(target).ok, false, "auth block without auth permission must fail validation");
  writeFileSync(result.manifestPath, JSON.stringify({ ...baseManifest, permissions: ["auth"], auth: { google: { scopes: ["https://evil.example/auth/gmail.readonly"] } } }, null, 2), "utf8");
  assert.equal(validatePluginFolder(target).ok, false, "invalid Google OAuth scope must fail validation");
  writeFileSync(result.manifestPath, JSON.stringify(baseManifest, null, 2), "utf8");

  // Published JSON schema enforces auth permission, manifestVersion 3 only, and Google scope format.
  const schema = JSON.parse(readFileSync(new URL("../schemas/openpets.plugin.schema.json", import.meta.url), "utf8")) as {
    properties: { auth: { properties: { google: { properties: { scopes: { items: { pattern: string } } } } } } };
    allOf: Array<{ if?: Record<string, unknown>; then?: Record<string, unknown> }>;
  };
  const googleScopeRegex = new RegExp(schema.properties.auth.properties.google.properties.scopes.items.pattern);
  for (const good of ["openid", "email", "profile", "https://mail.google.com/", "https://www.googleapis.com/auth/gmail.readonly"]) {
    assert.equal(googleScopeRegex.test(good), true, `schema must accept Google scope ${good}`);
  }
  for (const bad of ["https://evil.example/auth/gmail.readonly", "https://www.googleapis.com/auth/", "https://www.googleapis.com/auth/../gmail.readonly", "https://www.googleapis.com/auth/gmail.readonly?x=1", "email profile"]) {
    assert.equal(googleScopeRegex.test(bad), false, `schema must reject Google scope ${bad}`);
  }
  const v1Rule = schema.allOf.find((rule) => JSON.stringify(rule.if) === JSON.stringify({ properties: { manifestVersion: { const: 1 } } }));
  assert.equal((v1Rule?.then as { properties?: { auth?: unknown } } | undefined)?.properties?.auth, false, "schema must reject auth on manifestVersion 1");
  const v2Rule = schema.allOf.find((rule) => JSON.stringify(rule.if) === JSON.stringify({ properties: { manifestVersion: { const: 2 } } }));
  assert.equal((v2Rule?.then as { properties?: { auth?: unknown } } | undefined)?.properties?.auth, false, "schema must reject auth on manifestVersion 2");
  const authPermRule = schema.allOf.find((rule) => JSON.stringify(rule.if) === JSON.stringify({ required: ["auth"] }));
  assert.deepEqual(authPermRule?.then, { properties: { permissions: { contains: { const: "auth" } } } }, "schema must require auth permission when auth block is declared");
  const originalEntry = readFileSync(join(target, "index.js"), "utf8");
  writeFileSync(join(target, "index.js"), `import { helper } from "./helper.js";\n${originalEntry}`, "utf8");
  assert.equal(validatePluginFolder(target, { profile: "marketplace" }).ok, false, "unbundled runtime import must fail marketplace validation");
  writeFileSync(join(target, "index.js"), originalEntry, "utf8");

  assert.throws(() => scaffoldPlugin({ name: "Demo Plugin", id: "local.demo", dir: target, template: "blank" }));

  // Every template scaffolds to a folder that passes both local and marketplace validation.
  for (const template of pluginTemplateNames) {
    const templateTarget = join(pluginScaffoldDir, `tpl-${template}`);
    scaffoldPlugin({ name: `Demo ${template}`, id: `local.demo-${template}`, dir: templateTarget, template });
    const validation = validatePluginFolder(templateTarget, { profile: "marketplace" });
    assert.equal(validation.ok, true, `${template}: ${JSON.stringify(validation.issues)}`);
  }

  // plugin pack builds a deterministic allowlist-only ZIP excluding test.js, package.json, and README.md.
  const packOut = join(pluginScaffoldDir, "demo.zip");
  const packed = await packPluginFolder(join(pluginScaffoldDir, "tpl-reminder"), { outPath: packOut });
  assert.equal(existsSync(packOut), true);
  assert.ok(packed.files.includes("openpets.plugin.json"));
  assert.ok(packed.files.includes("index.js"));
  assert.ok(packed.files.includes("locales/en.json"));
  assert.equal(packed.files.includes("test.js"), false, "pack must exclude test.js");
  assert.equal(packed.files.includes("package.json"), false, "pack must exclude package.json");
  assert.equal(packed.files.includes("README.md"), false, "pack must exclude README.md");
  const packedAgain = await packPluginFolder(join(pluginScaffoldDir, "tpl-reminder"), { outPath: join(pluginScaffoldDir, "demo-2.zip") });
  assert.equal(packedAgain.sha256, packed.sha256, "deterministic ZIP must produce identical sha256");

  // plugin publish reserves unreserved IDs and uploads multipart package + carry-forward metadata.
  const publishCalls: Array<{ readonly url: string; readonly method: string }> = [];
  const published = await publishPluginFolder(join(pluginScaffoldDir, "tpl-reminder"), {
    apiUrl: "https://studio-api.example.test",
    token: "secret-token",
    category: "utility",
    changelog: "Initial release",
    fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      publishCalls.push({ url, method });
      if (method === "GET" && url.endsWith("/api/marketplace/publisher/plugins")) {
        return new Response(JSON.stringify({ plugins: [] }), { status: 200 });
      }
      if (method === "POST" && url.endsWith("/api/marketplace/publisher/plugins")) {
        return new Response(JSON.stringify({ id: "local.demo-reminder" }), { status: 200 });
      }
      if (method === "POST" && url.endsWith("/api/marketplace/publisher/plugins/local.demo-reminder/releases")) {
        return new Response(JSON.stringify({ id: "rel-1", status: "pending" }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch,
  });
  assert.equal(published.reserved, true);
  assert.equal(published.status, "pending");
  assert.equal(publishCalls.length, 3);
  // The validator catches missing referenced files.
  rmSync(join(target, "index.js"));
  assert.equal(validatePluginFolder(target).ok, false);

  // Dev watch ignore rules & log formatting + safe bundle output path + CLI IPC commands.
  assert.throws(() => resolveSafeBundleOutputPath(target, "../escape.js"), /Unsafe plugin entry path/);
  assert.throws(() => resolveSafeBundleOutputPath(target, "/tmp/escape.js"), /Unsafe plugin entry path/);
  const symlinkEscapeTarget = join(pluginScaffoldDir, "outside-dist");
  mkdirSync(symlinkEscapeTarget, { recursive: true });
  symlinkSync(symlinkEscapeTarget, join(target, "dist-link"));
  assert.throws(() => resolveSafeBundleOutputPath(target, "dist-link/index.js"), /symlink/);
  // Dangling symlinks must also be rejected (existsSync returns false on dangling links).
  symlinkSync(join(pluginScaffoldDir, "nonexistent-escape.js"), join(target, "dangling.js"));
  assert.throws(() => resolveSafeBundleOutputPath(target, "dangling.js"), /symlink/);
  symlinkSync(join(pluginScaffoldDir, "nonexistent-dir"), join(target, "dangling-dir"));
  assert.throws(() => resolveSafeBundleOutputPath(target, "dangling-dir/index.js"), /symlink/);
  assert.ok(resolveSafeBundleOutputPath(target, "dist/index.js").endsWith(join("dist", "index.js")));
  assert.equal(shouldIgnoreCliWatchPath("node_modules/esbuild/index.js"), true);
  assert.equal(shouldIgnoreCliWatchPath(".git/HEAD"), true);
  assert.equal(shouldIgnoreCliWatchPath("test.js"), true);
  assert.equal(shouldIgnoreCliWatchPath("README.md"), true);
  assert.equal(shouldIgnoreCliWatchPath("locales/en.json"), false);
  assert.equal(shouldIgnoreCliWatchPath("index.js"), false);
  assert.match(formatPluginLogLine({ seq: 1, timestamp: 0, level: "info", source: "sdk", message: "hello" }), /\[INFO\] \[sdk\] hello/);

  const devClientCalls: string[] = [];
  const mockDevClient = {
    listPlugins: async () => { devClientCalls.push("list"); return { ok: true as const, plugins: [{ id: "local.demo", version: "1.0.0", source: "local" as const, enabled: true }] }; },
    reloadPlugin: async (id: string) => { devClientCalls.push(`reload:${id}`); return { ok: true as const, pluginId: id, version: "1.0.0", enabled: true }; },
    unloadLocalPlugin: async (id: string) => { devClientCalls.push(`unload:${id}`); return { ok: true as const, pluginId: id, restored: false }; },
    getPluginLogs: async (id: string) => { devClientCalls.push(`logs:${id}`); return { ok: true as const, pluginId: id, logs: [{ seq: 1, timestamp: 0, level: "info" as const, source: "sdk" as const, message: "ready" }] }; },
  };
  await runPluginList({ client: mockDevClient as never });
  await runPluginReload("local.demo", { client: mockDevClient as never });
  await runPluginLogs("local.demo", { client: mockDevClient as never });
  await runPluginUnload("local.demo", { client: mockDevClient as never });
  assert.deepEqual(devClientCalls, ["list", "reload:local.demo", "logs:local.demo", "unload:local.demo"]);

  // Studio CLI login (direct --token and browser callback), credential persistence, and logout.
  const credsPath = join(pluginScaffoldDir, "credentials.json");
  const mockAuthFetch: typeof fetch = (async (input, init) => {
    const url = String(input);
    const authHeader = new Headers(init?.headers).get("authorization");
    if (url.endsWith("/api/auth/me") && authHeader === "Bearer op_pat_testtoken") {
      return new Response(
        JSON.stringify({ user: { id: "u1", username: "alvin", email: "alvin@example.com", admin: true } }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ detail: "invalid token" }), { status: 401 });
  }) as typeof fetch;

  const directLogin = await loginStudio({
    apiUrl: "https://studio-api.example.test",
    token: "op_pat_testtoken",
    credentialsPath: credsPath,
    fetchImpl: mockAuthFetch,
  });
  assert.equal(directLogin.account.username, "alvin");
  assert.equal(directLogin.account.admin, true);
  assert.equal(resolveStudioToken({ apiUrl: "https://studio-api.example.test", credentialsPath: credsPath })?.token, "op_pat_testtoken");
  assert.equal(clearStoredStudioCredential("https://studio-api.example.test", credsPath), true);
  assert.equal(resolveStudioToken({ apiUrl: "https://studio-api.example.test", credentialsPath: credsPath }), null);

  // Browser callback login validates state & CORS and saves the returned token.
  let capturedAuthUrl = "";
  const browserLoginPromise = loginStudio({
    apiUrl: "https://studio-api.example.test",
    siteUrl: "https://openpets.dev",
    credentialsPath: credsPath,
    fetchImpl: mockAuthFetch,
    noBrowser: true,
    timeoutMs: 10_000,
    onAuthUrl: (url) => {
      capturedAuthUrl = url;
      const parsedUrl = new URL(url);
      const port = parsedUrl.searchParams.get("port");
      const state = parsedUrl.searchParams.get("state");
      void (async () => {
        const badState = await fetch(`http://127.0.0.1:${port}/callback`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: "https://openpets.dev" },
          body: JSON.stringify({ state: "wrong-state", token: "op_pat_testtoken" }),
        });
        assert.equal(badState.status, 400);
        const good = await fetch(`http://127.0.0.1:${port}/callback`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: "https://openpets.dev" },
          body: JSON.stringify({ state, token: "op_pat_testtoken", scopes: ["marketplace:publish"] }),
        });
        assert.equal(good.status, 200);
        assert.equal(good.headers.get("access-control-allow-origin"), "https://openpets.dev");
      })();
    },
  });
  const browserLogin = await browserLoginPromise;
  assert.match(capturedAuthUrl, /^https:\/\/openpets\.dev\/studio\/cli-auth\?/);
  assert.equal(browserLogin.account.username, "alvin");
  assert.equal(resolveStudioToken({ apiUrl: "https://studio-api.example.test", credentialsPath: credsPath })?.source, "credentials");
} finally {
  rmSync(pluginScaffoldDir, { recursive: true, force: true });
}

const pinned = createVersionPinnedCliCommand("1.2.3", ["mcp", "--pet", "fixer"]);
assert.deepEqual(pinned, { command: "npx", args: ["-y", `${cliPackageName}@1.2.3`, "mcp", "--pet", "fixer"] });
const localDev = createLocalDevCliCommand(["mcp", "--pet", "fixer"]);
assert.equal(localDev.command, process.execPath);
assert.deepEqual(localDev.args.slice(-3), ["mcp", "--pet", "fixer"]);

let listPetsCalled = false;
const offlineExplicitPet = await resolveConfiguredPet({
  listPets: async () => {
    listPetsCalled = true;
    throw new Error("desktop unavailable");
  },
}, "fixer");
assert.deepEqual(offlineExplicitPet, { id: "fixer", displayName: "fixer" });
assert.equal(listPetsCalled, false);

const mcpArgs = createClaudeMcpAddJsonArgs({ type: "stdio", command: pinned.command, args: pinned.args, env: {} });
assert.deepEqual(mcpArgs.slice(0, 3), ["mcp", "add-json", "openpets"]);
assert.equal(mcpArgs.at(-2), "--scope");
assert.equal(mcpArgs.at(-1), "local");
const mcpJson = JSON.parse(mcpArgs[3] ?? "{}") as { readonly command?: string; readonly args?: readonly string[] };
assert.equal(mcpJson.command, "npx");
assert.deepEqual(mcpJson.args, ["-y", `${cliPackageName}@1.2.3`, "mcp", "--pet", "fixer"]);

// Canonicalize sandbox roots that feed OPENCODE_CONFIG_DIR: platform temp dirs
// can sit beneath system symlinks (e.g. /var on macOS) that ancestor
// validation must reject. Validation itself never canonicalizes.
const dir = mkdtempSync(join(realpathSync(tmpdir()), "openpets-cli-"));
try {
  const project = join(dir, "project");
  const settingsDir = join(project, ".claude");
  mkdirSync(project);
  writeFileSync(join(dir, "placeholder"), "x", "utf8");
  assert.throws(() => assertSafeProjectHookPath(join(dir, "missing")));
  installProjectLocalHooks(project, "npx -y @open-pets/cli@1.2.3 hook --openpets-managed --project-local --pet fixer");
  const settingsPath = join(settingsDir, "settings.local.json");
  const settings = JSON.parse(readFileSync(settingsPath, "utf8")) as { readonly hooks?: Record<string, Array<{ readonly hooks: Array<{ readonly command: string }> }>> };
  assert.ok(settings.hooks?.UserPromptSubmit?.[0]?.hooks[0]?.command.includes("--project-local --pet fixer"));

  writeFileSync(settingsPath, JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "echo keep" }] }, { hooks: [{ type: "command", command: "npx -y @open-pets/cli@old hook --openpets-managed" }] }] } }), "utf8");
  installProjectLocalHooks(project, "npx -y @open-pets/cli@1.2.3 hook --openpets-managed --project-local --pet fixer");
  const updated = JSON.parse(readFileSync(settingsPath, "utf8")) as { readonly hooks?: Record<string, Array<{ readonly hooks: Array<{ readonly command: string; readonly timeout?: number }> }>> };
  const stopCommands = updated.hooks?.Stop?.flatMap((entry) => entry.hooks.map((hook) => hook.command)) ?? [];
  assert.ok(stopCommands.includes("echo keep"));
  assert.equal(stopCommands.some((command) => command.includes("@old")), false);
  assert.ok(stopCommands.some((command) => command.includes("--project-local --pet fixer")));
  assert.equal(updated.hooks?.UserPromptSubmit?.[0]?.hooks[0]?.timeout, 10);

  const badSettingsProject = join(dir, "bad-settings-project");
  mkdirSync(join(badSettingsProject, ".claude"), { recursive: true });
  mkdirSync(join(badSettingsProject, ".claude", "settings.local.json"));
  assert.throws(() => assertSafeProjectHookPath(badSettingsProject));

  const malformedHooksProject = join(dir, "malformed-hooks-project");
  mkdirSync(join(malformedHooksProject, ".claude"), { recursive: true });
  writeFileSync(join(malformedHooksProject, ".claude", "settings.local.json"), JSON.stringify({ hooks: { Stop: { bad: true } } }), "utf8");
  assert.throws(() => installProjectLocalHooks(malformedHooksProject, "npx -y @open-pets/cli@1.2.3 hook --openpets-managed --project-local --pet fixer"));

  const symlinkProject = join(dir, "symlink-project");
  const outside = join(dir, "outside-claude");
  mkdirSync(symlinkProject);
  mkdirSync(outside);
  symlinkSync(outside, join(symlinkProject, ".claude"));
  assert.throws(() => assertSafeProjectHookPath(symlinkProject));

  const binDir = join(dir, "bin");
  const logPath = join(dir, "claude-log.json");
  mkdirSync(binDir);
  const fakeClaude = join(binDir, "claude");
  writeFileSync(fakeClaude, `#!/usr/bin/env node\nconst fs = require('fs'); let log = []; try { log = JSON.parse(fs.readFileSync(${JSON.stringify(logPath)}, 'utf8')); } catch {} log.push({ cwd: process.cwd(), argv: process.argv.slice(2) }); fs.writeFileSync(${JSON.stringify(logPath)}, JSON.stringify(log)); process.exit(0);\n`, "utf8");
  chmodSync(fakeClaude, 0o700);
  const oldPath = process.env.PATH;
  process.env.PATH = `${binDir}:${oldPath ?? ""}`;
  try {
    runClaudeMcpAddJson(project, { type: "stdio", command: "npx", args: ["-y", "@open-pets/cli@1.2.3", "mcp", "--pet", "fixer"], env: {} }, true);
  } finally {
    process.env.PATH = oldPath;
  }
  const claudeLog = JSON.parse(readFileSync(logPath, "utf8")) as Array<{ readonly cwd: string; readonly argv: readonly string[] }>;
  assert.equal(claudeLog.at(-1)?.cwd, realpathSync(project));
  assert.deepEqual(claudeLog.at(-2)?.argv, ["mcp", "remove", "openpets", "--scope", "local"]);
  assert.deepEqual(claudeLog.at(-1)?.argv.slice(0, 3), ["mcp", "add-json", "openpets"]);
  const loggedMcpJson = JSON.parse(claudeLog.at(-1)?.argv[3] ?? "{}") as { readonly command?: string; readonly args?: readonly string[]; readonly env?: Record<string, unknown> };
  assert.equal(loggedMcpJson.command, "npx");
  assert.deepEqual(loggedMcpJson.args, ["-y", "@open-pets/cli@1.2.3", "mcp", "--pet", "fixer"]);
  assert.deepEqual(loggedMcpJson.env, {});
  assert.equal(claudeLog.at(-1)?.argv.at(-2), "--scope");
  assert.equal(claudeLog.at(-1)?.argv.at(-1), "local");

  const openClawPackageVersion = (JSON.parse(readFileSync(new URL("../../openclaw/package.json", import.meta.url), "utf8")) as { readonly version: string }).version;
  const openClawInventoryPath = join(dir, "openclaw-inventory.json");
  const openClawStatePath = join(dir, "openclaw-state.json");
  const openClawInventory = { plugins: Array.from({ length: 3_000 }, (_, index) => ({ id: `other-plugin-${index}`, enabled: false })) };
  writeFileSync(openClawInventoryPath, JSON.stringify(openClawInventory), "utf8");
  assert.ok(Buffer.byteLength(readFileSync(openClawInventoryPath), "utf8") > 16 * 1024, "OpenClaw inventory fixture must exceed the old output cap");
  writeFileSync(openClawStatePath, JSON.stringify({ installed: false, enabled: false }), "utf8");
  const fakeOpenClaw = join(binDir, "openclaw");
  writeFileSync(fakeOpenClaw, `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const inventoryPath = ${JSON.stringify(openClawInventoryPath)};
const statePath = ${JSON.stringify(openClawStatePath)};
const state = () => JSON.parse(fs.readFileSync(statePath, "utf8"));
const save = (next) => fs.writeFileSync(statePath, JSON.stringify(next));
if (args[0] === "--version") { fs.writeSync(1, "OpenClaw 2026.7.1\\n"); process.exit(0); }
if (args[0] === "plugins" && args[1] === "list") { const payload = JSON.parse(fs.readFileSync(inventoryPath, "utf8")); const current = state(); if (current.installed) payload.plugins.unshift({ id: "openpets", enabled: current.enabled }); fs.writeSync(1, JSON.stringify(payload)); process.exit(0); }
if (args[0] === "plugins" && args[1] === "inspect") { const current = state(); if (!current.installed) { fs.writeSync(2, "plugin not found\\n"); process.exit(1); } fs.writeSync(1, JSON.stringify({ plugin: { id: "openpets", enabled: current.enabled, status: current.enabled ? "loaded" : "disabled", dependencyStatus: { requiredInstalled: true } }, install: { source: "npm", spec: "@open-pets/openclaw@${openClawPackageVersion}" } })); process.exit(0); }
if (args[0] === "plugins" && args[1] === "install") { save({ installed: true, enabled: false }); process.exit(0); }
if (args[0] === "plugins" && args[1] === "enable") { save({ installed: true, enabled: true }); process.exit(0); }
process.exit(0);
`, "utf8");
  chmodSync(fakeOpenClaw, 0o700);
  process.env.PATH = `${binDir}:${oldPath ?? ""}`;
  try {
    await configureProject({ agent: "openclaw", cwd: process.cwd(), yes: true, force: false, localDev: false });
  } finally {
    process.env.PATH = oldPath;
  }
  assert.deepEqual(JSON.parse(readFileSync(openClawStatePath, "utf8")), { installed: true, enabled: true });

  const cliBinLink = join(binDir, "openpets");
  symlinkSync(new URL("./index.js", import.meta.url).pathname, cliBinLink);
  const symlinkedHelp = spawnSync(process.execPath, [cliBinLink, "--help"], { encoding: "utf8" });
  assert.equal(symlinkedHelp.status, 0);
  assert.match(symlinkedHelp.stdout, /Usage:/);

  const opencodeProject = join(dir, "opencode-project");
  mkdirSync(opencodeProject);
  await configureProject({ agent: "opencode", petId: "fixer", cwd: opencodeProject, yes: true, force: false, localDev: false });
  const opencodeConfigPath = join(opencodeProject, ".opencode", "opencode.jsonc");
  const opencodeInstructionPath = join(opencodeProject, ".opencode", "openpets.md");
  const opencodeConfig = JSON.parse(readFileSync(opencodeConfigPath, "utf8")) as { readonly mcp?: Record<string, { readonly command?: readonly string[] }>; readonly instructions?: readonly string[]; readonly plugin?: readonly unknown[] };
  assert.deepEqual(opencodeConfig.mcp?.openpets?.command, ["npx", "-y", `@open-pets/cli@${packageVersion}`, "mcp", "--pet", "fixer"]);
  assert.deepEqual(opencodeConfig.instructions, [".opencode/openpets.md"]);
  assert.deepEqual(opencodeConfig.plugin, [[`@open-pets/opencode@${packageVersion}`, { pet: "fixer" }]]);
  assert.match(readFileSync(opencodeInstructionPath, "utf8"), /OPENPETS:START/);
  await configureProject({ agent: "opencode", petId: "fixer", cwd: opencodeProject, yes: true, force: false, localDev: false });
  const opencodeConfigAgain = readFileSync(opencodeConfigPath, "utf8");
  assert.equal((opencodeConfigAgain.match(/@open-pets\/opencode/g) ?? []).length, 1);

  const existingTopLevel = join(dir, "opencode-existing-top");
  mkdirSync(existingTopLevel);
  writeFileSync(join(existingTopLevel, "opencode.json"), JSON.stringify({ theme: "x", mcp: { other: { type: "local", command: ["other"] } }, plugin: ["other-plugin"], instructions: ["README.md"] }, null, 2), "utf8");
  await configureProject({ agent: "opencode", petId: "fixer", cwd: existingTopLevel, yes: true, force: false, localDev: true });
  const existingConfig = JSON.parse(readFileSync(join(existingTopLevel, "opencode.json"), "utf8")) as { readonly theme?: string; readonly mcp?: Record<string, { readonly command?: readonly string[] }>; readonly plugin?: readonly unknown[]; readonly instructions?: readonly string[] };
  assert.equal(existingConfig.theme, "x");
  assert.deepEqual(existingConfig.mcp?.other?.command, ["other"]);
  assert.equal(existingConfig.mcp?.openpets?.command?.[0], "node");
  assert.ok(existingConfig.instructions?.includes("README.md"));
  assert.ok(existingConfig.instructions?.includes(".opencode/openpets.md"));
  assert.ok(existingConfig.plugin?.includes("other-plugin"));

  const lowerOwnerProject = join(dir, "opencode-lower-owner");
  mkdirSync(join(lowerOwnerProject, ".opencode"), { recursive: true });
  writeFileSync(join(lowerOwnerProject, "opencode.json"), JSON.stringify({ theme: "top" }, null, 2), "utf8");
  writeFileSync(join(lowerOwnerProject, ".opencode", "opencode.jsonc"), JSON.stringify({ mcp: { openpets: { type: "local", command: ["npx", "-y", "@open-pets/cli@0.0.1", "mcp", "--pet", "helper"], enabled: true } } }, null, 2), "utf8");
  await configureProject({ agent: "opencode", petId: "fixer", cwd: lowerOwnerProject, yes: true, force: false, localDev: false });
  const lowerTop = readFileSync(join(lowerOwnerProject, "opencode.json"), "utf8");
  const lowerOwned = JSON.parse(readFileSync(join(lowerOwnerProject, ".opencode", "opencode.jsonc"), "utf8")) as { readonly mcp?: Record<string, { readonly command?: readonly string[] }> };
  assert.equal(lowerTop.includes("@open-pets/cli"), false);
  assert.deepEqual(lowerOwned.mcp?.openpets?.command, ["npx", "-y", `@open-pets/cli@${packageVersion}`, "mcp", "--pet", "fixer"]);

  const customProject = join(dir, "opencode-custom");
  mkdirSync(customProject);
  writeFileSync(join(customProject, "opencode.json"), JSON.stringify({ mcp: { openpets: { type: "local", command: ["my-openpets-wrapper"] } } }), "utf8");
  await assert.rejects(() => configureProject({ agent: "opencode", petId: "fixer", cwd: customProject, yes: true, force: false, localDev: false }));
  assert.equal(readFileSync(join(customProject, "opencode.json"), "utf8").includes("@open-pets/cli"), false);

  const instructionProject = join(dir, "opencode-instruction");
  mkdirSync(join(instructionProject, ".opencode"), { recursive: true });
  writeFileSync(join(instructionProject, ".opencode", "openpets.md"), "User text\n", "utf8");
  await configureProject({ agent: "opencode", petId: "fixer", cwd: instructionProject, yes: true, force: false, localDev: false });
  const instructionText = readFileSync(join(instructionProject, ".opencode", "openpets.md"), "utf8");
  assert.match(instructionText, /User text/);
  assert.match(instructionText, /OPENPETS:START/);

  const symlinkOpenCodeProject = join(dir, "opencode-symlink");
  const outsideOpenCode = join(dir, "outside-opencode");
  mkdirSync(symlinkOpenCodeProject);
  mkdirSync(outsideOpenCode);
  writeFileSync(join(outsideOpenCode, "opencode.jsonc"), "{}\n", "utf8");
  writeFileSync(join(outsideOpenCode, "openpets.md"), "outside\n", "utf8");
  symlinkSync(outsideOpenCode, join(symlinkOpenCodeProject, ".opencode"));
  await assert.rejects(() => configureProject({ agent: "opencode", petId: "fixer", cwd: symlinkOpenCodeProject, yes: true, force: false, localDev: false }));

  // Dangling project config symlinks must be rejected without replacement.
  const danglingProject = join(dir, "opencode-dangling-project");
  mkdirSync(danglingProject);
  const danglingProjectTarget = join(danglingProject, "missing.jsonc");
  const danglingProjectConfig = join(danglingProject, "opencode.jsonc");
  symlinkSync(danglingProjectTarget, danglingProjectConfig);
  let danglingProjectError = "";
  try {
    await configureProject({ agent: "opencode", petId: "fixer", cwd: danglingProject, yes: true, force: false, localDev: false });
  } catch (error) {
    danglingProjectError = error instanceof Error ? error.message : String(error);
  }
  assert.match(danglingProjectError, /symlink/);
  assert.match(danglingProjectError, new RegExp(danglingProjectConfig.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(danglingProjectError, /use project-local/, "project errors must not suggest switching to project-local setup");
  assert.equal(lstatSync(danglingProjectConfig).isSymbolicLink(), true, "dangling project symlink must not be replaced");
  assert.equal(hasCliCheckEntry(danglingProjectTarget), false, "no contents may be created through the dangling link");

  // Dangling project instruction symlinks must be rejected without replacement.
  const danglingInstructionProject = join(dir, "opencode-dangling-instruction");
  mkdirSync(join(danglingInstructionProject, ".opencode"), { recursive: true });
  writeFileSync(join(danglingInstructionProject, "opencode.jsonc"), "{}\n", "utf8");
  const danglingInstructionTarget = join(danglingInstructionProject, ".opencode", "missing-target.md");
  const danglingInstruction = join(danglingInstructionProject, ".opencode", "openpets.md");
  symlinkSync(danglingInstructionTarget, danglingInstruction);
  await assert.rejects(() => configureProject({ agent: "opencode", petId: "fixer", cwd: danglingInstructionProject, yes: true, force: false, localDev: false }));
  assert.equal(lstatSync(danglingInstruction).isSymbolicLink(), true, "dangling instruction symlink must not be replaced");
  assert.equal(hasCliCheckEntry(danglingInstructionTarget), false);

  // Issue #188: global OpenCode configure uses the existing global setup path.
  // Project-local behaviour above remains the default and is unchanged.
  await assert.rejects(() => configureProject({ agent: "opencode", petId: "fixer", cwd: opencodeProject, yes: true, force: false, localDev: false, global: true, cwdProvided: true }));
  await assert.rejects(() => configureProject({ agent: "claude", petId: "fixer", cwd: opencodeProject, yes: true, force: false, localDev: false, global: true }));
  const previousOpenCodeConfigDir = process.env.OPENCODE_CONFIG_DIR;
  const opencodeGlobalDir = join(dir, "opencode-global-cli");
  process.env.OPENCODE_CONFIG_DIR = opencodeGlobalDir;
  const originalGlobalStdout = process.stdout.write;
  let globalOutput = "";
  process.stdout.write = ((chunk: string | Uint8Array): boolean => { globalOutput += String(chunk); return true; }) as typeof process.stdout.write;
  try {
    await configureProject({ agent: "opencode", petId: "fixer", cwd: process.cwd(), yes: true, force: false, localDev: false, global: true });
  } finally {
    process.stdout.write = originalGlobalStdout;
    if (previousOpenCodeConfigDir === undefined) delete process.env.OPENCODE_CONFIG_DIR;
    else process.env.OPENCODE_CONFIG_DIR = previousOpenCodeConfigDir;
  }
  const globalConfigPath = join(opencodeGlobalDir, "opencode.jsonc");
  const globalInstructionPath = join(opencodeGlobalDir, "openpets.md");
  assert.equal(existsSync(globalConfigPath), true);
  assert.match(readFileSync(globalConfigPath, "utf8"), /@open-pets\/opencode/);
  assert.match(readFileSync(globalInstructionPath, "utf8"), /OPENPETS:START/);
  assert.match(globalOutput, /global/i);
  assert.match(globalOutput, new RegExp(globalConfigPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  // Project files must not be created by the global path.
  assert.equal(existsSync(join(opencodeProject, ".opencode", "opencode.jsonc")), true, "project setup from earlier assertions must remain intact");

  const zedRoot = join(dir, "zed-global");
  mkdirSync(zedRoot);
  const zedEnvKeys = process.platform === "win32" ? ["APPDATA"] : ["FLATPAK_XDG_CONFIG_HOME", "XDG_CONFIG_HOME", "HOME"];
  const previousZedEnv = new Map(zedEnvKeys.map((key) => [key, process.env[key]]));
  for (const key of zedEnvKeys) delete process.env[key];
  if (process.platform === "win32") {
    process.env.APPDATA = zedRoot;
  } else if (process.platform === "darwin") {
    process.env.HOME = zedRoot;
  } else {
    process.env.XDG_CONFIG_HOME = zedRoot;
  }
  try {
    await configureProject({ agent: "zed", cwd: join(dir, "ignored-project"), yes: true, force: false, localDev: false });
    const zedSettingsPath = process.platform === "win32"
      ? join(zedRoot, "Zed", "settings.json")
      : process.platform === "darwin"
        ? join(zedRoot, ".config", "zed", "settings.json")
        : join(zedRoot, "zed", "settings.json");
    const zedSettings = JSON.parse(readFileSync(zedSettingsPath, "utf8")) as { readonly context_servers?: Record<string, { readonly command?: string; readonly args?: readonly string[] }>; };
    assert.equal(zedSettings.context_servers?.openpets?.command, "npx");
    assert.deepEqual(zedSettings.context_servers?.openpets?.args, ["-y", `@open-pets/mcp@${packageVersion}`]);

    writeFileSync(zedSettingsPath, JSON.stringify({ context_servers: { openpets: { command: "custom", args: ["serve"] }, other: { command: "other", args: [] } } }, null, 2), "utf8");
    await assert.rejects(() => configureProject({ agent: "zed", petId: "fixer", cwd: process.cwd(), yes: true, force: false, localDev: false }));
    await configureProject({ agent: "zed", petId: "fixer", cwd: process.cwd(), yes: true, force: true, localDev: false });
    const zedReplaced = JSON.parse(readFileSync(zedSettingsPath, "utf8")) as { readonly context_servers?: Record<string, { readonly command?: string; readonly args?: readonly string[] }> };
    assert.deepEqual(zedReplaced.context_servers?.other?.args, []);
    assert.deepEqual(zedReplaced.context_servers?.openpets?.args, ["-y", `@open-pets/mcp@${packageVersion}`, "--pet", "fixer"]);

    writeFileSync(zedSettingsPath, JSON.stringify({ context_servers: {
      openpets: { command: "npx", args: ["-y", `@open-pets/mcp@${packageVersion}`, "--pet", "fixer"], enabled: false, remote: true },
    } }, null, 2), "utf8");
    await assert.rejects(() => configureProject({ agent: "zed", petId: "fixer", cwd: process.cwd(), yes: true, force: false, localDev: false }));
    await configureProject({ agent: "zed", petId: "fixer", cwd: process.cwd(), yes: true, force: true, localDev: false });
    const zedRemoteCorrected = JSON.parse(readFileSync(zedSettingsPath, "utf8")) as { readonly context_servers?: Record<string, { readonly enabled?: boolean; readonly remote?: boolean }> };
    assert.equal(zedRemoteCorrected.context_servers?.openpets?.enabled, true);
    assert.equal(zedRemoteCorrected.context_servers?.openpets?.remote, undefined);
  } finally {
    for (const [key, value] of previousZedEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }

  // Devin Desktop and Devin CLI share the user-scope Devin MCP config.
  const devinRoot = join(dir, "devin-global");
  mkdirSync(devinRoot);
  const devinEnvKeys = process.platform === "win32" ? ["APPDATA", "USERPROFILE"] : ["XDG_CONFIG_HOME", "HOME"];
  const previousDevinEnv = new Map(devinEnvKeys.map((key) => [key, process.env[key]]));
  if (process.platform === "win32") {
    process.env.APPDATA = devinRoot;
    process.env.USERPROFILE = devinRoot;
  } else {
    process.env.XDG_CONFIG_HOME = devinRoot;
    process.env.HOME = devinRoot;
  }
  try {
    const devinConfigPath = join(devinRoot, "devin", "mcp_config.json");
    await configureProject({ agent: "devin", cwd: join(dir, "ignored-project"), yes: true, force: false, localDev: false });
    const devinConfig = JSON.parse(readFileSync(devinConfigPath, "utf8")) as { readonly mcpServers?: Record<string, { readonly command?: string; readonly args?: readonly string[] }> };
    assert.equal(devinConfig.mcpServers?.openpets?.command, "npx");
    assert.deepEqual(devinConfig.mcpServers?.openpets?.args, ["-y", `@open-pets/mcp@${packageVersion}`]);
    const devinHookCommand = `npx -y @open-pets/cli@${packageVersion} hook --openpets-managed --agent devin`;
    const devinCliConfig = JSON.parse(readFileSync(join(devinRoot, "devin", "config.json"), "utf8")) as { readonly hooks?: Record<string, readonly { readonly hooks: readonly { readonly command: string }[] }[]> };
    assert.equal(devinCliConfig.hooks?.Stop?.[0]?.hooks[0]?.command, devinHookCommand);
    const devinDesktopHooks = JSON.parse(readFileSync(join(devinRoot, ".codeium", "windsurf", "hooks.json"), "utf8")) as { readonly hooks?: Record<string, readonly { readonly command: string }[]> };
    assert.equal(devinDesktopHooks.hooks?.post_cascade_response?.[0]?.command, devinHookCommand);

    writeFileSync(devinConfigPath, JSON.stringify({ mcpServers: { openpets: { url: "https://example.test/mcp" }, other: { command: "other", args: [] } } }, null, 2), "utf8");
    await assert.rejects(() => configureProject({ agent: "devin", petId: "fixer", cwd: process.cwd(), yes: true, force: false, localDev: false }));
    await configureProject({ agent: "devin", petId: "fixer", cwd: process.cwd(), yes: true, force: true, localDev: false });
    const devinReplaced = JSON.parse(readFileSync(devinConfigPath, "utf8")) as { readonly mcpServers?: Record<string, { readonly command?: string; readonly args?: readonly string[] }> };
    assert.deepEqual(devinReplaced.mcpServers?.other?.args, []);
    assert.deepEqual(devinReplaced.mcpServers?.openpets?.args, ["-y", `@open-pets/mcp@${packageVersion}`, "--pet", "fixer"]);
    const devinRetargeted = readFileSync(join(devinRoot, ".codeium", "windsurf", "hooks.json"), "utf8");
    assert.equal((devinRetargeted.match(/--agent devin --pet fixer/g) ?? []).length, 4);

    // A Devin hook never fails or blocks the agent, whatever arrives on stdin.
    assert.equal(await runDevinHookFromStdin(Readable.from(["not json"])), 0);
    assert.equal(await runDevinHookFromStdin(Readable.from([JSON.stringify({ agent_action_name: "post_write_code" })])), 0);
  } finally {
    for (const [key, value] of previousDevinEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }

  const cursorProject = join(dir, "cursor-project");
  mkdirSync(cursorProject);
  await configureProject({ agent: "cursor", petId: "fixer", cwd: cursorProject, yes: true, force: false, localDev: false });
  const cursorConfigPath = join(cursorProject, ".cursor", "mcp.json");
  const cursorConfig = JSON.parse(readFileSync(cursorConfigPath, "utf8")) as { readonly mcpServers?: Record<string, { readonly command?: string; readonly args?: readonly string[] }> };
  assert.equal(cursorConfig.mcpServers?.openpets?.command, "npx");
  assert.deepEqual(cursorConfig.mcpServers?.openpets?.args, ["-y", `@open-pets/mcp@${packageVersion}`, "--pet", "fixer"]);
  assert.equal(readFileSync(cursorConfigPath, "utf8").includes("@open-pets/cli"), false);

  const cursorExistingProject = join(dir, "cursor-existing");
  mkdirSync(join(cursorExistingProject, ".cursor"), { recursive: true });
  writeFileSync(join(cursorExistingProject, ".cursor", "mcp.json"), JSON.stringify({ mcpServers: { other: { type: "stdio", command: "other", args: ["--token=hidden"], env: { SECRET: "hidden" } } }, topLevel: "keep" }, null, 2), "utf8");
  const originalStdoutWrite = process.stdout.write;
  let cursorOutput = "";
  process.stdout.write = ((chunk: string | Uint8Array): boolean => { cursorOutput += String(chunk); return true; }) as typeof process.stdout.write;
  try {
    await configureProject({ agent: "cursor", petId: "helper", cwd: cursorExistingProject, yes: true, force: false, localDev: false });
  } finally {
    process.stdout.write = originalStdoutWrite;
  }
  assert.equal(cursorOutput.includes("hidden"), false);
  const cursorExistingConfig = JSON.parse(readFileSync(join(cursorExistingProject, ".cursor", "mcp.json"), "utf8")) as { readonly mcpServers?: Record<string, { readonly command?: string; readonly args?: readonly string[]; readonly env?: unknown }>; readonly topLevel?: string };
  assert.deepEqual(cursorExistingConfig.mcpServers?.other?.args, ["--token=hidden"]);
  assert.deepEqual(cursorExistingConfig.mcpServers?.other?.env, { SECRET: "hidden" });
  assert.equal(cursorExistingConfig.topLevel, "keep");
  assert.deepEqual(cursorExistingConfig.mcpServers?.openpets?.args, ["-y", `@open-pets/mcp@${packageVersion}`, "--pet", "helper"]);

  const cursorConflictProject = join(dir, "cursor-conflict");
  mkdirSync(join(cursorConflictProject, ".cursor"), { recursive: true });
  writeFileSync(join(cursorConflictProject, ".cursor", "mcp.json"), JSON.stringify({ mcpServers: { openpets: { type: "stdio", command: "custom", args: [] }, other: { type: "stdio", command: "other", args: [] } } }, null, 2), "utf8");
  await assert.rejects(() => configureProject({ agent: "cursor", petId: "fixer", cwd: cursorConflictProject, yes: true, force: false, localDev: false }));
  await configureProject({ agent: "cursor", petId: "fixer", cwd: cursorConflictProject, yes: true, force: true, localDev: false });
  const cursorReplaced = JSON.parse(readFileSync(join(cursorConflictProject, ".cursor", "mcp.json"), "utf8")) as { readonly mcpServers?: Record<string, { readonly command?: string; readonly args?: readonly string[] }> };
  assert.equal(cursorReplaced.mcpServers?.other?.command, "other");
  assert.deepEqual(cursorReplaced.mcpServers?.openpets?.args, ["-y", `@open-pets/mcp@${packageVersion}`, "--pet", "fixer"]);

  const cursorRulesOnlyProject = join(dir, "cursor-rules-only");
  mkdirSync(cursorRulesOnlyProject);
  await configureProject({ agent: "cursor", cwd: cursorRulesOnlyProject, yes: true, force: false, localDev: false, cursorRulesMode: "only" });
  const cursorRulesPath = join(cursorRulesOnlyProject, ".cursor", "rules", "openpets.mdc");
  const cursorRulesContent = readFileSync(cursorRulesPath, "utf8");
  assert.match(cursorRulesContent, /OPENPETS:CURSOR_RULES:START/);
  assert.match(cursorRulesContent, /openpets_say/);
  assert.doesNotMatch(cursorRulesContent, /alwaysApply:\s*true/);
  assert.equal(existsSync(join(cursorRulesOnlyProject, ".cursor", "mcp.json")), false);

  await configureProject({ agent: "cursor", cwd: cursorRulesOnlyProject, yes: true, force: false, localDev: false, cursorRulesMode: "remove" });
  assert.equal(existsSync(cursorRulesPath), false);
  assert.equal(existsSync(join(cursorRulesOnlyProject, ".cursor", "rules")), true);

  const cursorWithRulesConflictProject = join(dir, "cursor-with-rules-conflict");
  mkdirSync(join(cursorWithRulesConflictProject, ".cursor", "rules"), { recursive: true });
  writeFileSync(join(cursorWithRulesConflictProject, ".cursor", "rules", "openpets.mdc"), "User rule SECRET=hidden\n", "utf8");
  await assert.rejects(() => configureProject({ agent: "cursor", petId: "fixer", cwd: cursorWithRulesConflictProject, yes: true, force: false, localDev: false, cursorRulesMode: "with" }));
  assert.equal(existsSync(join(cursorWithRulesConflictProject, ".cursor", "mcp.json")), false);
  assert.equal(readFileSync(join(cursorWithRulesConflictProject, ".cursor", "rules", "openpets.mdc"), "utf8"), "User rule SECRET=hidden\n");

  let cursorWithRulesOutput = "";
  process.stdout.write = ((chunk: string | Uint8Array): boolean => { cursorWithRulesOutput += String(chunk); return true; }) as typeof process.stdout.write;
  try {
    await configureProject({ agent: "cursor", petId: "fixer", cwd: cursorWithRulesConflictProject, yes: true, force: true, localDev: false, cursorRulesMode: "with" });
  } finally {
    process.stdout.write = originalStdoutWrite;
  }
  assert.match(cursorWithRulesOutput, /Rules backup:/);
  assert.equal(cursorWithRulesOutput.includes("hidden"), false);
  const cursorWithRulesConfig = JSON.parse(readFileSync(join(cursorWithRulesConflictProject, ".cursor", "mcp.json"), "utf8")) as { readonly mcpServers?: Record<string, { readonly args?: readonly string[] }> };
  assert.deepEqual(cursorWithRulesConfig.mcpServers?.openpets?.args, ["-y", `@open-pets/mcp@${packageVersion}`, "--pet", "fixer"]);
  assert.match(readFileSync(join(cursorWithRulesConflictProject, ".cursor", "rules", "openpets.mdc"), "utf8"), /OPENPETS:CURSOR_RULES:START/);
  const cursorRulesBackups = readdirSync(join(cursorWithRulesConflictProject, ".cursor", "rules")).filter((name) => name.includes("openpets-backup"));
  assert.equal(cursorRulesBackups.length, 1);
  assert.equal(readFileSync(join(cursorWithRulesConflictProject, ".cursor", "rules", cursorRulesBackups[0]!), "utf8"), "User rule SECRET=hidden\n");
} finally {
  rmSync(dir, { recursive: true, force: true });
}

async function captureDoctorJson(cwd: string): Promise<Record<string, unknown>> {
  const originalWrite = process.stdout.write.bind(process.stdout);
  let captured = "";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  process.stdout.write = ((chunk: any) => { captured += typeof chunk === "string" ? chunk : String(chunk); return true; }) as typeof process.stdout.write;
  const previousExitCode = process.exitCode;
  try {
    await runDoctor({ cwd, json: true });
  } finally {
    process.stdout.write = originalWrite;
    process.exitCode = previousExitCode;
  }
  return JSON.parse(captured) as Record<string, unknown>;
}

async function captureDoctorText(cwd: string): Promise<{ readonly text: string; readonly exitCode: number | undefined }> {
  const originalWrite = process.stdout.write.bind(process.stdout);
  let captured = "";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  process.stdout.write = ((chunk: any) => { captured += typeof chunk === "string" ? chunk : String(chunk); return true; }) as typeof process.stdout.write;
  const previousExitCode = process.exitCode;
  process.exitCode = undefined;
  try {
    await runDoctor({ cwd, json: false });
    return { text: captured, exitCode: process.exitCode };
  } finally {
    process.stdout.write = originalWrite;
    process.exitCode = previousExitCode;
  }
}

const doctorInstalledProject = mkdtempSync(join(tmpdir(), "openpets-doctor-installed-"));
mkdirSync(join(doctorInstalledProject, ".cursor"), { recursive: true });
writeFileSync(
  join(doctorInstalledProject, ".cursor", "mcp.json"),
  JSON.stringify({ mcpServers: { openpets: { type: "stdio", command: "npx", args: ["-y", `@open-pets/mcp@${packageVersion}`] } } }, null, 2),
  "utf8"
);
const doctorInstalledReport = await captureDoctorJson(doctorInstalledProject);
assert.equal((doctorInstalledReport.cursor as { status?: string }).status, "installed");
assert.ok("opencode" in doctorInstalledReport, "doctor --json must report OpenCode");
assert.ok("zed" in doctorInstalledReport, "doctor --json must report Zed");
assert.ok("devin" in doctorInstalledReport, "doctor --json must report Devin");
assert.ok("openclaw" in doctorInstalledReport, "doctor --json must report OpenClaw");
assert.ok("claude" in doctorInstalledReport && "cursor" in doctorInstalledReport && "app" in doctorInstalledReport, "doctor --json must preserve existing fields");
rmSync(doctorInstalledProject, { recursive: true, force: true });

const doctorMissingProject = mkdtempSync(join(tmpdir(), "openpets-doctor-missing-"));
const doctorMissingReport = await captureDoctorJson(doctorMissingProject);
assert.equal((doctorMissingReport.cursor as { status?: string }).status, "missing");
assert.ok("opencode" in doctorMissingReport, "doctor --json must report OpenCode even when Cursor is missing");
const doctorMissingText = await captureDoctorText(doctorMissingProject);
assert.match(doctorMissingText.text, /OpenCode/);
assert.match(doctorMissingText.text, /Claude hooks:/);
assert.match(doctorMissingText.text, /Cursor MCP:/);
assert.match(doctorMissingText.text, /Zed MCP:/);
assert.match(doctorMissingText.text, /Devin MCP:/);
assert.match(doctorMissingText.text, /OpenClaw:/);

// Valid Zed & Devin installs configured with --pet must report "installed" in doctor, not "needs-update".
const doctorConfigHome = mkdtempSync(join(realpathSync(tmpdir()), "openpets-doctor-xdg-"));
const prevXdgConfigHome = process.env.XDG_CONFIG_HOME;
try {
  process.env.XDG_CONFIG_HOME = doctorConfigHome;
  const zedDir = join(doctorConfigHome, "zed");
  mkdirSync(zedDir, { recursive: true });
  writeFileSync(
    join(zedDir, "settings.json"),
    JSON.stringify({ context_servers: { openpets: { command: "npx", args: ["-y", `@open-pets/mcp@${packageVersion}`, "--pet", "cat"] } } }, null, 2),
    "utf8",
  );
  const devinDir = join(doctorConfigHome, "devin");
  mkdirSync(devinDir, { recursive: true });
  writeFileSync(
    join(devinDir, "mcp_config.json"),
    JSON.stringify({ mcpServers: { openpets: { command: "npx", args: ["-y", `@open-pets/mcp@${packageVersion}`, "--pet", "cat"] } } }, null, 2),
    "utf8",
  );
  const devinHookCmd = `npx -y @open-pets/cli@${packageVersion} hook --openpets-managed --agent devin --pet cat`;
  writeFileSync(
    join(devinDir, "config.json"),
    [
      "{",
      "  // Commented JSONC config with trailing commas must still report installed.",
      "  \"hooks\": {",
      `    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "${devinHookCmd}", "timeout": 5 }] }],`,
      `    "PreToolUse": [{ "matcher": "^(edit|write|apply_patch|notebook_edit|exec)$", "hooks": [{ "type": "command", "command": "${devinHookCmd}", "timeout": 5 }] }],`,
      `    "PermissionRequest": [{ "hooks": [{ "type": "command", "command": "${devinHookCmd}", "timeout": 5 }] }],`,
      `    "Stop": [{ "hooks": [{ "type": "command", "command": "${devinHookCmd}", "timeout": 5 }] }],`,
      "  },",
      "}",
    ].join("\n"),
    "utf8",
  );
  const customPetDoctor = await captureDoctorJson(doctorMissingProject);
  if (process.platform === "linux") {
    assert.equal((customPetDoctor.zed as { status?: string }).status, "installed");
  }
  if (process.platform !== "win32") {
    const devinDoctor = customPetDoctor.devin as { mcp?: { status?: string }; hooks?: { cli?: { status?: string } } };
    assert.equal(devinDoctor.mcp?.status, "installed");
    assert.equal(devinDoctor.hooks?.cli?.status, "installed");
  }
} finally {
  if (prevXdgConfigHome === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = prevXdgConfigHome;
  rmSync(doctorConfigHome, { recursive: true, force: true });
}

// Issue #188: doctor must surface a symlinked global config as a useful
// diagnostic error without mutating anything.
const doctorSymlinkGlobalDir = mkdtempSync(join(realpathSync(tmpdir()), "openpets-doctor-opencode-symlink-"));
const doctorSymlinkTargetDir = mkdtempSync(join(realpathSync(tmpdir()), "openpets-doctor-opencode-target-"));
const doctorSymlinkTargetFile = join(doctorSymlinkTargetDir, "opencode.json");
writeFileSync(doctorSymlinkTargetFile, JSON.stringify({ theme: "dotfiles" }, null, 2), "utf8");
mkdirSync(join(doctorSymlinkGlobalDir, "opencode-home"));
const doctorSymlinkedConfig = join(doctorSymlinkGlobalDir, "opencode-home", "opencode.json");
mkdirSync(join(doctorSymlinkGlobalDir, "opencode-home"), { recursive: true });
symlinkSync(doctorSymlinkTargetFile, doctorSymlinkedConfig);
const previousDoctorEnv = process.env.OPENCODE_CONFIG_DIR;
process.env.OPENCODE_CONFIG_DIR = join(doctorSymlinkGlobalDir, "opencode-home");
const doctorSymlinkTargetBefore = readFileSync(doctorSymlinkTargetFile, "utf8");
let doctorSymlinkReport: Record<string, unknown>;
try {
  doctorSymlinkReport = await captureDoctorJson(doctorMissingProject);
} finally {
  if (previousDoctorEnv === undefined) delete process.env.OPENCODE_CONFIG_DIR;
  else process.env.OPENCODE_CONFIG_DIR = previousDoctorEnv;
}
const doctorOpencode = doctorSymlinkReport.opencode as { status?: string; message?: string; configDir?: string };
assert.equal(doctorOpencode.status, "error");
assert.match(doctorOpencode.message ?? "", new RegExp(doctorSymlinkedConfig.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
assert.match(doctorOpencode.message ?? "", /symlink/);
assert.match(doctorOpencode.message ?? "", new RegExp(doctorSymlinkTargetFile.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
assert.match(doctorOpencode.message ?? "", /project-local/, "global doctor errors suggest project-local setup as a fallback");
assert.equal(readFileSync(doctorSymlinkTargetFile, "utf8"), doctorSymlinkTargetBefore, "doctor must not modify symlink targets");
assert.equal(hasCliCheckEntry(join(doctorSymlinkGlobalDir, "opencode-home", "openpets.md")), false, "doctor must remain read-only");
process.env.OPENCODE_CONFIG_DIR = join(doctorSymlinkGlobalDir, "opencode-home");
let doctorSymlinkText: { readonly text: string; readonly exitCode: number | undefined };
try {
  doctorSymlinkText = await captureDoctorText(doctorMissingProject);
} finally {
  if (previousDoctorEnv === undefined) delete process.env.OPENCODE_CONFIG_DIR;
  else process.env.OPENCODE_CONFIG_DIR = previousDoctorEnv;
}
assert.match(doctorSymlinkText.text, /OpenCode/);
assert.match(doctorSymlinkText.text, /symlink/);
assert.equal(doctorSymlinkText.exitCode, 1, "genuine OpenCode diagnostic errors must set non-zero exit");
rmSync(doctorSymlinkGlobalDir, { recursive: true, force: true });
rmSync(doctorSymlinkTargetDir, { recursive: true, force: true });

// Dangling global symlinks must surface as doctor errors without mutation.
const doctorDanglingDir = mkdtempSync(join(realpathSync(tmpdir()), "openpets-doctor-dangling-"));
const doctorDanglingTarget = join(doctorDanglingDir, "missing-target.json");
const doctorDanglingConfig = join(doctorDanglingDir, "opencode.json");
symlinkSync(doctorDanglingTarget, doctorDanglingConfig);
const previousDanglingEnv = process.env.OPENCODE_CONFIG_DIR;
process.env.OPENCODE_CONFIG_DIR = doctorDanglingDir;
let doctorDanglingReport: Record<string, unknown>;
try {
  doctorDanglingReport = await captureDoctorJson(doctorMissingProject);
} finally {
  if (previousDanglingEnv === undefined) delete process.env.OPENCODE_CONFIG_DIR;
  else process.env.OPENCODE_CONFIG_DIR = previousDanglingEnv;
}
const doctorDangling = doctorDanglingReport.opencode as { status?: string; message?: string };
assert.equal(doctorDangling.status, "error");
assert.match(doctorDangling.message ?? "", new RegExp(doctorDanglingConfig.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
assert.match(doctorDangling.message ?? "", /symlink/);
assert.equal(lstatSync(doctorDanglingConfig).isSymbolicLink(), true, "doctor must not replace the dangling symlink");
assert.equal(hasCliCheckEntry(doctorDanglingTarget), false, "no contents may be created through the dangling link");
assert.equal(hasCliCheckEntry(join(doctorDanglingDir, "openpets.md")), false, "doctor must remain read-only");
rmSync(doctorDanglingDir, { recursive: true, force: true });
rmSync(doctorMissingProject, { recursive: true, force: true });

function hasCliCheckEntry(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ENOENT") return false;
    throw error;
  }
}

const invalidHook = spawnSync(process.execPath, [new URL("./index.js", import.meta.url).pathname, "hook", "--openpets-managed", "--pet", "bad/pet"], { input: JSON.stringify({ hook_event_name: "Notification" }), encoding: "utf8" });
assert.equal(invalidHook.status, 1);
const missingPetHook = spawnSync(process.execPath, [new URL("./index.js", import.meta.url).pathname, "hook", "--openpets-managed", "--pet"], { input: JSON.stringify({ hook_event_name: "Notification" }), encoding: "utf8" });
assert.equal(missingPetHook.status, 1);

for (const args of [["--help"], ["-h"], ["guide", "--help"], ["context", "--help"], ["diagnostics", "--help"], ["status", "--help"], ["doctor", "--help"], ["pets", "--help"], ["pet", "--help"], ["settings", "--help"], ["provider", "--help"], ["react", "--help"], ["say", "--help"], ["install", "--help"], ["configure", "--help"], ["configure", "-h"], ["plugin", "--help"], ["plugin", "new", "--help"], ["mcp", "--help"], ["hook", "--help"]]) {
  const help = spawnSync(process.execPath, [new URL("./index.js", import.meta.url).pathname, ...args], { encoding: "utf8" });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);
}

// Verify unified agent-provisioning management commands (including offline guide fallback,
// unified settings + quietHours, partial plugin config merge, stdin JSON, and --api-key-env).
assert.equal(parseScalarValue("true"), true);
assert.equal(parseScalarValue("false"), false);
assert.equal(parseScalarValue("1.25"), 1.25);
assert.deepEqual(parseScalarValue('["a","b"]'), ["a", "b"]);
assert.equal(parseScalarValue("hello"), "hello");

{
  const recorded: string[] = [];
  const createCaptureIo = (stdinText = "", env: NodeJS.ProcessEnv = {}): { readonly io: ManageIo; readonly readOut: () => string } => {
    let out = "";
    return {
      io: {
        stdout: (text) => { out += text; },
        readStdin: () => stdinText,
        env,
      },
      readOut: () => out,
    };
  };

  const fakeClient = {
    guide: async () => { throw new Error("not running"); },
    context: async () => ({ ok: true, pets: [], plugins: [] }),
    diagnostics: async () => ({ ok: true, brokenPets: [], pluginIssues: [] }),
    listPets: async () => ({ ok: true as const, defaultPetId: "builtin", pets: [{ id: "builtin", displayName: "Built-in", builtIn: true, broken: false }] }),
    searchPetCatalog: async (q: Record<string, unknown>) => { recorded.push(`pet.search:${JSON.stringify(q)}`); return { ok: true, total: 1, pets: [{ id: "hoodie-cat-motion", displayName: "Hoodie Cat", format: "motion", installed: false }] }; },
    installPet: async (id: string, opts?: Record<string, unknown>) => { recorded.push(`pet.install:${id}:${JSON.stringify(opts)}`); return { ok: true as const, petId: id, displayName: "Hoodie Cat", installed: true as const, visible: true, primary: true }; },
    removePet: async (id: string) => { recorded.push(`pet.remove:${id}`); return { ok: true }; },
    updateCompanion: async (id: string, patch: Record<string, unknown>) => { recorded.push(`pet.update:${id}:${JSON.stringify(patch)}`); return { ok: true }; },
    setPrimaryCompanion: async (id: string) => { recorded.push(`pet.primary:${id}`); return { ok: true }; },
    getPetWardrobe: async (id: string) => { recorded.push(`pet.wardrobe.get:${id}`); return { ok: true }; },
    updatePetWardrobe: async (id: string, patch: Record<string, unknown>) => { recorded.push(`pet.wardrobe.set:${id}:${JSON.stringify(patch)}`); return { ok: true }; },
    getPetActivities: async (id: string) => { recorded.push(`pet.activities.get:${id}`); return { ok: true }; },
    setPetActivities: async (id: string, opts: Record<string, unknown>) => { recorded.push(`pet.activities.set:${id}:${JSON.stringify(opts)}`); return { ok: true }; },
    playPetActivity: async (id: string, act: string) => { recorded.push(`pet.play:${id}:${act}`); return { ok: true }; },
    resetPetPosition: async () => { recorded.push("pet.reset-position"); return { ok: true }; },
    searchPlugins: async (q: Record<string, unknown>) => { recorded.push(`plugin.search:${JSON.stringify(q)}`); return { ok: true, total: 0, plugins: [] }; },
    inspectPlugin: async (id: string) => { recorded.push(`plugin.inspect:${id}`); return { ok: true, plugin: { id } }; },
    installPlugin: async (id: string) => { recorded.push(`plugin.install:${id}`); return { ok: true }; },
    updatePlugin: async (id: string) => { recorded.push(`plugin.update:${id}`); return { ok: true }; },
    uninstallPlugin: async (id: string) => { recorded.push(`plugin.uninstall:${id}`); return { ok: true }; },
    setPluginEnabled: async (id: string, en: boolean) => { recorded.push(`plugin.enabled:${id}:${en}`); return { ok: true }; },
    setPluginConfig: async (id: string, cfg: Record<string, unknown>, opts?: Record<string, unknown>) => { recorded.push(`plugin.config:${id}:${opts?.mode}:${JSON.stringify(cfg)}`); return { ok: true }; },
    setPluginPresenter: async (id: string, target: string | null) => { recorded.push(`plugin.presenter:${id}:${target}`); return { ok: true }; },
    runPluginCommand: async (id: string, cmd: string, args?: Record<string, unknown>) => { recorded.push(`plugin.run:${id}:${cmd}:${JSON.stringify(args ?? {})}`); return { ok: true }; },
    resetPluginData: async (id: string) => { recorded.push(`plugin.reset:${id}`); return { ok: true }; },
    getSettings: async () => ({ ok: true, settings: {} }),
    setSettings: async (patch: Record<string, unknown>) => { recorded.push(`settings.set:${JSON.stringify(patch)}`); return { ok: true, settings: patch }; },
    listProviders: async () => ({ ok: true, profiles: [] }),
    saveProvider: async (input: Record<string, unknown>) => { recorded.push(`provider.save:${JSON.stringify(input)}`); return { ok: true }; },
    selectProvider: async (role: string, id: string | null) => { recorded.push(`provider.select:${role}:${id}`); return { ok: true }; },
    testProvider: async (id: string) => { recorded.push(`provider.test:${id}`); return { ok: true, kind: "text", detail: "connected" }; },
    deleteProvider: async (id: string) => { recorded.push(`provider.delete:${id}`); return { ok: true }; },
  } as unknown as Parameters<typeof runGuideCommand>[1];

  // Offline guide fallback returns valid JSON with appRunning: false.
  const guideOut = createCaptureIo();
  await runGuideCommand(["--json"], fakeClient, guideOut.io);
  const parsedGuide = JSON.parse(guideOut.readOut()) as { ok: boolean; appRunning: boolean; commands: unknown[] };
  assert.equal(parsedGuide.ok, true);
  assert.equal(parsedGuide.appRunning, false);
  assert.ok(parsedGuide.commands.length > 10);

  await runContextCommand(["--json"], fakeClient, createCaptureIo().io);
  await runDiagnosticsCommand(["--json"], fakeClient, createCaptureIo().io);
  await runPetCommand(["search", "cat", "--format", "motion", "--limit", "5", "--json"], fakeClient, createCaptureIo().io);
  await runPetCommand(["install", "hoodie-cat-motion", "--primary", "--json"], fakeClient, createCaptureIo().io);
  await runPetCommand(["set", "hoodie-cat-motion", "--name", "Mochi", "--roaming", "true", "--json"], fakeClient, createCaptureIo().io);
  await runPetCommand(["personality", "hoodie-cat-motion", "--tone", "playful", "--length", "concise", "--json"], fakeClient, createCaptureIo().io);
  await runPetCommand(["play", "hoodie-cat-motion", "dance", "--json"], fakeClient, createCaptureIo().io);
  await runPluginManageSubcommand("config", ["openpets.focus-buddy", "--set", "workMinutes=50", "--set", "strict=false", "--json"], fakeClient, createCaptureIo().io);
  await runPluginManageSubcommand("config", ["openpets.focus-buddy", "--replace-json", "-", "--json"], fakeClient, createCaptureIo('{"workMinutes":25}').io);
  await runPluginManageSubcommand("presenter", ["openpets.focus-buddy", "primary", "--json"], fakeClient, createCaptureIo().io);
  await runSettingsCommand(["set", "--pet-scale", "1", "--quiet-hours", "true", "--quiet-start", "22:00", "--quiet-end", "08:00", "--allow-audio", "false", "--json"], fakeClient, createCaptureIo().io);
  await runProviderCommand(["save", "--id", "my-openai", "--adapter", "openai-compatible-text", "--model", "gpt-4o-mini", "--api-key-env", "TEST_API_KEY", "--roles", "text", "--json"], fakeClient, createCaptureIo("", { TEST_API_KEY: "sk-test" }).io);
  await runProviderCommand(["test", "my-openai", "--json"], fakeClient, createCaptureIo().io);

  assert.ok(recorded.includes('pet.install:hoodie-cat-motion:{"show":true,"primary":true}'));
  assert.ok(recorded.includes('pet.update:hoodie-cat-motion:{"displayName":"Mochi","roamingEnabled":true}'));
  assert.ok(recorded.includes('plugin.config:openpets.focus-buddy:merge:{"workMinutes":50,"strict":false}'));
  assert.ok(recorded.includes('plugin.config:openpets.focus-buddy:replace:{"workMinutes":25}'));
  assert.ok(recorded.includes("plugin.presenter:openpets.focus-buddy:null"));
  assert.ok(recorded.includes('settings.set:{"petScale":1,"quietHours":{"enabled":true,"start":"22:00","end":"08:00"},"allowPluginAudio":false}'));
  assert.ok(recorded.includes('provider.save:{"profileId":"my-openai","adapter":"openai-compatible-text","model":"gpt-4o-mini","credentialValue":"sk-test","activatedRoles":["text"]}'));
  assert.ok(recorded.includes("provider.test:my-openai"));

  const formattedErr = JSON.parse(formatCliErrorForJson(new Error("boom"))) as { ok: boolean; code: string; message: string };
  assert.deepEqual(formattedErr, { ok: false, code: "cli_error", message: "boom" });
}

const doctorHelp = spawnSync(process.execPath, [new URL("./index.js", import.meta.url).pathname, "doctor", "--help"], { encoding: "utf8" });
assert.equal(doctorHelp.status, 0);
assert.match(doctorHelp.stdout, /doctor/);

console.error("CLI contract validation passed.");
