import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const validator = resolve("web/studio/tools/plugin-validator.cjs");
const publisher = resolve("scripts/marketplace-publish.mjs");
const source = resolve("plugins/official/openpets.calendar-airmail");

async function fixture(t, mutate, sourceDir = source) {
  const root = await mkdtemp(join(tmpdir(), "openpets-marketplace-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, "plugin");
  await cp(sourceDir, folder, { recursive: true });
  await writeFile(join(folder, "spare.txt"), "extra file");
  if (mutate) await mutate(folder);
  const archive = join(root, "plugin.zip");
  execFileSync("zip", ["-qr", archive, "."], { cwd: folder });
  return archive;
}

function run(path) {
  return spawnSync(process.execPath, [validator, path], { encoding: "utf8" });
}

test("official package with sprites validates and resolves listing metadata", async (t) => {
  execFileSync(process.execPath, [resolve("scripts/build-marketplace-validator.mjs"), "--check"]);
  const result = run(await fixture(t));
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.manifest.id, "openpets.calendar-airmail");
  assert.ok(report.resolvedName && !report.resolvedName.startsWith("$t:"));
  assert.ok(report.resolvedDescription);
  assert.equal(report.validation.valid, true);
  assert.match(report.iconDataUrl, /^data:image\/svg\+xml;base64,/);
});

test("rejects malformed archives and invalid archive paths", async (t) => {
  const archive = await fixture(t);
  const original = await readFile(archive);
  await writeFile(archive, Buffer.from("not a zip"));
  assert.notEqual(run(archive).status, 0);
  const validPath = Buffer.from("spare.txt");
  const badPath = Buffer.from("../BAD.md");
  assert.equal(validPath.length, badPath.length);
  assert.notEqual(original.indexOf(validPath), -1);
  let offset = 0;
  while ((offset = original.indexOf(validPath, offset)) !== -1) {
    badPath.copy(original, offset);
    offset += badPath.length;
  }
  await writeFile(archive, original);
  assert.notEqual(run(archive).status, 0);
});

test("rejects invalid manifests, missing assets, bad sprites and invalid locales", async (t) => {
  const cases = [
    async (dir) => writeFile(join(dir, "openpets.plugin.json"), "{}"),
    async (dir) => rm(join(dir, "assets/calendar.svg")),
    async (dir) => writeFile(join(dir, "assets/couriers/courier-airdog.webp"), "invalid image"),
    async (dir) => writeFile(join(dir, "locales/en.json"), '{"plugin.name": 7}'),
  ];
  for (const mutate of cases) {
    const result = run(await fixture(t, mutate));
    assert.notEqual(result.status, 0, result.stdout);
    assert.ok(JSON.parse(result.stderr).error);
  }
});

test("catalog projection accepts network hosts with network permission and rejects inconsistent declarations", async (t) => {
  assert.equal(run(await fixture(t)).status, 0);
  for (const change of [
    (manifest) => { delete manifest.network; },
    (manifest) => { manifest.permissions = manifest.permissions.filter((permission) => permission !== "network"); },
  ]) {
    const archive = await fixture(t, async (dir) => {
      const path = join(dir, "openpets.plugin.json");
      const manifest = JSON.parse(await readFile(path, "utf8"));
      change(manifest);
      await writeFile(path, JSON.stringify(manifest));
    });
    const result = run(archive);
    assert.notEqual(result.status, 0, result.stdout);
    assert.ok(JSON.parse(result.stderr).error);
  }
});

test("every official package validates for marketplace catalog publication", async (t) => {
  const official = resolve("plugins/official");
  const entries = await readdir(official, { withFileTypes: true });
  for (const entry of entries.filter((item) => item.isDirectory() && item.name.startsWith("openpets."))) {
    const archive = await fixture(t, undefined, join(official, entry.name));
    const result = run(archive);
    assert.equal(result.status, 0, `${entry.name}: ${result.stderr}`);
  }
});

test("publisher submits and imports the validated ID with bearer session and multipart metadata", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "openpets-publish-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const archive = join(dir, "plugin.zip");
  const prepared = spawnSync(process.execPath, [publisher, "prepare", source, archive], { encoding: "utf8" });
  assert.equal(prepared.status, 0, prepared.stderr);
  const metadata = join(dir, "metadata.json");
  await writeFile(metadata, JSON.stringify({ name: "Example", description: "Test", sourceUrl: "https://example.test/source" }));
  let request;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    request = { url: req.url, authorization: req.headers.authorization, contentType: req.headers["content-type"], body: Buffer.concat(chunks).toString("latin1") };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: "pending" }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  async function invoke(command) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [publisher, command, archive, "--metadata", metadata], {
        env: { ...process.env, OPENPETS_STUDIO_API_URL: `http://127.0.0.1:${server.address().port}`, OPENPETS_STUDIO_TOKEN: "test-session" },
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => { stdout += chunk; });
      child.stderr.on("data", (chunk) => { stderr += chunk; });
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, stdout, stderr }));
    });
  }
  const result = await invoke("submit");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).status, "pending");
  assert.equal(request.url, "/api/marketplace/publisher/plugins/openpets.calendar-airmail/releases");
  assert.equal(request.authorization, "Bearer test-session");
  assert.match(request.contentType, /^multipart\/form-data;/);
  assert.match(request.body, /name="package"/);
  assert.match(request.body, /name="metadata"/);
  const imported = await invoke("import");
  assert.equal(imported.status, 0, imported.stderr);
  assert.equal(request.url, "/api/marketplace/admin/import/openpets.calendar-airmail");
  assert.equal(request.authorization, "Bearer test-session");
  assert.match(request.body, /name="package"/);
  assert.match(request.body, /https:\/\/example\.test\/source/);
});

test("publisher rejects an oversized API response", async (t) => {
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end("x".repeat(1024 * 1024 + 1));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [publisher, "reserve", "openpets.test"], {
      env: { ...process.env, OPENPETS_STUDIO_API_URL: `http://127.0.0.1:${server.address().port}`, OPENPETS_STUDIO_TOKEN: "test-session" },
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stderr }));
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /response is too large/);
});

test("validator accepts SDK 3 (v4.1) and SDK 4 (v5) packages while rejecting SDK 2 and missing description", async (t) => {
  const legacyZip = resolve("web/studio/studio/marketplace/bootstrap/openpets.focus-buddy-1.2.1.zip");
  const defaultSdk3 = run(legacyZip);
  assert.equal(defaultSdk3.status, 0, defaultSdk3.stderr);
  assert.match(JSON.parse(defaultSdk3.stdout).manifest.sdkVersion, /^3\./);

  const legacyResult = spawnSync(process.execPath, [validator, "--legacy-import", legacyZip], { encoding: "utf8" });
  assert.equal(legacyResult.status, 0, legacyResult.stderr);
  const parsed = JSON.parse(legacyResult.stdout);
  assert.equal(parsed.manifest.id, "openpets.focus-buddy");
  assert.match(parsed.manifest.sdkVersion, /^3\./);

  const sdk2Zip = await fixture(t, async (dir) => {
    const path = join(dir, "openpets.plugin.json");
    const manifest = JSON.parse(await readFile(path, "utf8"));
    manifest.sdkVersion = "2.0.0";
    await writeFile(path, JSON.stringify(manifest));
  });
  assert.notEqual(run(sdk2Zip).status, 0);

  const missingDesc = await fixture(t, async (dir) => {
    const path = join(dir, "openpets.plugin.json");
    const manifest = JSON.parse(await readFile(path, "utf8"));
    delete manifest.description;
    await writeFile(path, JSON.stringify(manifest));
  });
  const descResult = run(missingDesc);
  assert.notEqual(descResult.status, 0);
  assert.match(JSON.parse(descResult.stderr).error, /description/i);
});

test("external plugins do not require locales/en.json without $t: and nested locales flatten cleanly", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "openpets-marketplace-ext-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const plainDir = join(root, "plain");
  await mkdir(plainDir, { recursive: true });
  await writeFile(join(plainDir, "openpets.plugin.json"), JSON.stringify({
    manifestVersion: 3,
    id: "community.plain",
    name: "Plain Plugin",
    version: "1.0.0",
    description: "No locale folder required.",
    runtime: "javascript",
    sdkVersion: "4.0.0",
    minOpenPetsVersion: "5.0.0",
    entry: "index.js",
    permissions: ["network:write"],
    network: { hosts: ["api.example.com"] },
  }));
  await writeFile(join(plainDir, "index.js"), "export function register(api) { api.register({ start() {} }); }\n");
  const plainZip = join(root, "plain.zip");
  execFileSync("zip", ["-qr", plainZip, "."], { cwd: plainDir });
  const plainResult = run(plainZip);
  assert.equal(plainResult.status, 0, plainResult.stderr);
  assert.equal(JSON.parse(plainResult.stdout).resolvedName, "Plain Plugin");

  const nestedDir = join(root, "nested");
  await mkdir(join(nestedDir, "locales"), { recursive: true });
  await writeFile(join(nestedDir, "openpets.plugin.json"), JSON.stringify({
    manifestVersion: 3,
    id: "community.nested",
    name: "$t:plugin.name",
    version: "1.0.0",
    description: "$t:plugin.description",
    runtime: "javascript",
    sdkVersion: "4.0.0",
    minOpenPetsVersion: "5.0.0",
    entry: "index.js",
    permissions: ["network:local"],
    network: { hosts: ["127.0.0.1:8080"] },
  }));
  await writeFile(join(nestedDir, "locales", "en.json"), JSON.stringify({
    plugin: { name: "Nested Name", description: "Nested Desc" },
  }));
  await writeFile(join(nestedDir, "index.js"), "export function register(api) { api.register({ start() {} }); }\n");
  const nestedZip = join(root, "nested.zip");
  execFileSync("zip", ["-qr", nestedZip, "."], { cwd: nestedDir });
  const nestedResult = run(nestedZip);
  assert.equal(nestedResult.status, 0, nestedResult.stderr);
  const nestedReport = JSON.parse(nestedResult.stdout);
  assert.equal(nestedReport.resolvedName, "Nested Name");
  assert.equal(nestedReport.resolvedDescription, "Nested Desc");

  const officialNoLocale = await fixture(t, async (dir) => {
    const path = join(dir, "openpets.plugin.json");
    const manifest = JSON.parse(await readFile(path, "utf8"));
    manifest.name = "Plain Official";
    manifest.description = "Official plugin without locale";
    await writeFile(path, JSON.stringify(manifest));
    await rm(join(dir, "locales"), { recursive: true, force: true });
  });
  const officialResult = run(officialNoLocale);
  assert.notEqual(officialResult.status, 0, "official openpets.* plugins still require locales/en.json");
});

test("validator accepts manifest-declared OAuth scopes and rejects invalid auth declarations", async (t) => {
  const validGmail = await fixture(t, async (dir) => {
    const path = join(dir, "openpets.plugin.json");
    const manifest = JSON.parse(await readFile(path, "utf8"));
    manifest.network = { hosts: ["gmail.googleapis.com"] };
    manifest.auth = { google: { scopes: ["https://www.googleapis.com/auth/gmail.readonly", "email"] } };
    await writeFile(path, JSON.stringify(manifest));
  });
  const validResult = run(validGmail);
  assert.equal(validResult.status, 0, validResult.stderr);
  assert.deepEqual(
    JSON.parse(validResult.stdout).manifest.auth,
    { google: { scopes: ["https://www.googleapis.com/auth/gmail.readonly", "email"] } },
  );

  for (const mutateManifest of [
    (manifest) => {
      manifest.permissions = manifest.permissions.filter((permission) => permission !== "auth");
      manifest.auth = { google: { scopes: ["https://www.googleapis.com/auth/gmail.readonly"] } };
    },
    (manifest) => {
      manifest.auth = { google: { scopes: ["https://evil.example/auth/gmail.readonly"] } };
    },
    (manifest) => {
      manifest.auth = { github: { scopes: ["repo"] } };
    },
  ]) {
    const invalidArchive = await fixture(t, async (dir) => {
      const path = join(dir, "openpets.plugin.json");
      const manifest = JSON.parse(await readFile(path, "utf8"));
      mutateManifest(manifest);
      await writeFile(path, JSON.stringify(manifest));
    });
    const invalidResult = run(invalidArchive);
    assert.notEqual(invalidResult.status, 0, invalidResult.stdout);
    assert.ok(JSON.parse(invalidResult.stderr).error);
  }
});

test("publish-official skips already-published versions and submits changed official plugins", async (t) => {
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push({ method: req.method, url: req.url });
    res.writeHead(200, { "content-type": "application/json" });
    if (req.method === "GET" && req.url === "/api/marketplace/publisher/plugins") {
      res.end(JSON.stringify({ plugins: [] }));
      return;
    }
    if (req.method === "POST" && req.url === "/api/marketplace/publisher/plugins") {
      res.end(JSON.stringify({ id: "openpets.calendar-airmail" }));
      return;
    }
    res.end(JSON.stringify({ id: "rel-1", status: "pending" }));
  });
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  t.after(() => new Promise((resolveClose) => server.close(resolveClose)));

  const result = await new Promise((resolveRun, reject) => {
    const child = spawn(process.execPath, [publisher, "publish-official", source], {
      env: {
        ...process.env,
        OPENPETS_STUDIO_API_URL: `http://127.0.0.1:${server.address().port}`,
        OPENPETS_STUDIO_TOKEN: "test-session",
      },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (status) => resolveRun({ status, stdout, stderr }));
  });
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.submitted.length, 1);
  assert.equal(parsed.submitted[0].id, "openpets.calendar-airmail");
  assert.deepEqual(
    requests.map((r) => `${r.method} ${r.url}`),
    [
      "GET /api/marketplace/publisher/plugins",
      "POST /api/marketplace/publisher/plugins",
      "POST /api/marketplace/publisher/plugins/openpets.calendar-airmail/releases",
    ],
  );
});

test("publish-official claims team-custody plugins, skips externally owned ones, and auto-approves", async (t) => {
  const usageBuddySource = resolve("plugins/community/regis.usage-buddy");
  const walkaboutSource = resolve("plugins/community/openpets.walkabout");
  const requests = [];
  let claimedUsageBuddy = false;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const bodyText = Buffer.concat(chunks).toString("utf8");
    requests.push({ method: req.method, url: req.url, bodyText });
    res.writeHead(200, { "content-type": "application/json" });
    if (req.method === "GET" && req.url === "/api/marketplace/publisher/plugins") {
      res.end(JSON.stringify({
        plugins: claimedUsageBuddy ? [{ id: "regis.usage-buddy", releases: [] }] : [],
      }));
      return;
    }
    if (req.method === "GET" && req.url === "/api/auth/me") {
      res.end(JSON.stringify({ user: { id: "admin-1", admin: true } }));
      return;
    }
    if (req.method === "GET" && req.url === "/api/marketplace/admin/ownership/plugins") {
      res.end(JSON.stringify({
        plugins: [
          { id: "regis.usage-buddy", ownerId: null },
          { id: "openpets.walkabout", ownerId: "other-user" },
        ],
      }));
      return;
    }
    if (req.method === "POST" && req.url === "/api/marketplace/admin/plugins/regis.usage-buddy/owner") {
      claimedUsageBuddy = true;
      res.end(JSON.stringify({ pluginId: "regis.usage-buddy", ownerId: "admin-1" }));
      return;
    }
    if (req.method === "POST" && req.url === "/api/marketplace/publisher/plugins/regis.usage-buddy/releases") {
      res.end(JSON.stringify({ id: "rel-usage-1", status: "pending" }));
      return;
    }
    if (req.method === "POST" && req.url === "/api/marketplace/admin/releases/rel-usage-1/review") {
      res.end(JSON.stringify({ id: "rel-usage-1", status: "approved" }));
      return;
    }
    res.end(JSON.stringify({}));
  });
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  t.after(() => new Promise((resolveClose) => server.close(resolveClose)));

  const result = await new Promise((resolveRun, reject) => {
    const child = spawn(
      process.execPath,
      [publisher, "publish-official", "--claim-team-custody", "--auto-approve", usageBuddySource, walkaboutSource],
      {
        env: {
          ...process.env,
          OPENPETS_STUDIO_API_URL: `http://127.0.0.1:${server.address().port}`,
          OPENPETS_STUDIO_TOKEN: "admin-session",
        },
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (status) => resolveRun({ status, stdout, stderr }));
  });
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.deepEqual(parsed.claimed, ["regis.usage-buddy"]);
  assert.equal(parsed.submitted.length, 1);
  assert.equal(parsed.submitted[0].id, "regis.usage-buddy");
  assert.equal(parsed.submitted[0].status, "approved");
  assert.deepEqual(parsed.skipped, [
    { id: "openpets.walkabout", version: "2.0.2", reason: "owned-by-another-account", ownerId: "other-user" },
  ]);
  const ownerReq = requests.find((r) => r.url === "/api/marketplace/admin/plugins/regis.usage-buddy/owner");
  assert.ok(ownerReq, "claims team-custody plugin via admin ownership endpoint");
  assert.equal(JSON.parse(ownerReq.bodyText).userId, "admin-1");
  assert.equal(JSON.parse(ownerReq.bodyText).expectedOwnerId, null);
});
