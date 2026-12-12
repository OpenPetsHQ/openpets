#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, link, mkdir, mkdtemp, open, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const usage = `Usage:
  node scripts/marketplace-publish.mjs prepare <plugin-directory> <output.zip>
  node scripts/marketplace-publish.mjs offline-batch <output-directory> <plugin-directory> [...]
  node scripts/marketplace-publish.mjs offline-local <output-directory> [source-root ...]
  node scripts/marketplace-publish.mjs offline-check [source-root ...]
  node scripts/marketplace-publish.mjs validate <package.zip>
  node scripts/marketplace-publish.mjs reserve <plugin-id>
  node scripts/marketplace-publish.mjs submit <package.zip> --metadata <metadata.json> [--icon <image>] [--screenshot <image> ...]
  node scripts/marketplace-publish.mjs import <package.zip> --metadata <metadata.json> [--icon <image>] [--screenshot <image> ...]
  node scripts/marketplace-publish.mjs publish-official [--dry-run] [--auto-approve] [--claim-team-custody] [plugin-dir ...]
Set OPENPETS_STUDIO_API_URL and OPENPETS_STUDIO_TOKEN for reserve/submit/import/publish-official.
For catalog migration, run import once per original ZIP and matching metadata; do not repackage the ZIPs.`;

async function validate(path) {
  const temp = await mkdtemp(join(tmpdir(), "openpets-validator-"));
  try {
    const validator = join(temp, "validator.cjs");
    const result = await build({
      absWorkingDir: root, entryPoints: ["scripts/marketplace-validator.mjs"], bundle: true,
      platform: "node", format: "cjs", target: "node20", external: ["sharp"],
      legalComments: "none", write: false, outfile: validator,
    });
    await writeFile(validator, result.outputFiles[0].contents);
    const nodePath = [join(root, "apps/desktop/node_modules"), join(root, "node_modules"), process.env.NODE_PATH].filter(Boolean).join(delimiter);
    const child = spawnSync(process.execPath, [validator, path], { encoding: "utf8", maxBuffer: 4 * 1024 * 1024, timeout: 30_000, env: { ...process.env, NODE_PATH: nodePath } });
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error(child.stderr.trim() || "Package validation failed.");
    return JSON.parse(child.stdout);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function prepare(source, destination, immutable = false) {
  const temp = await mkdtemp(join(tmpdir(), "openpets-package-"));
  try {
    const archive = join(temp, "plugin.zip");
    const zip = spawnSync(
      "zip",
      [
        "-Xqry",
        archive,
        ".",
        "-x",
        ".git/*",
        "*/.git/*",
        "node_modules/*",
        "*/node_modules/*",
        "test.js",
        "*.test.js",
        "*.test.mjs",
        "*.spec.js",
        "*.spec.mjs",
        "README.md",
        "marketplace.json",
        ".DS_Store",
        "*/.DS_Store",
        "Thumbs.db",
        "*/Thumbs.db",
      ],
      { cwd: resolve(source), encoding: "utf8", timeout: 60_000 },
    );
    if (zip.error) throw zip.error;
    if (zip.status !== 0) throw new Error(zip.stderr || zip.stdout || "zip failed.");
    const result = await validate(archive);
    // Copy via a temporary sibling so promotion is atomic even across filesystems.
    const target = resolve(typeof destination === "function" ? destination(result) : destination);
    await mkdir(dirname(target), { recursive: true });
    const siblingDir = await mkdtemp(join(dirname(target), ".openpets-package-"));
    const sibling = join(siblingDir, "package.zip");
    try {
      await copyFile(archive, sibling);
      if (immutable) {
        try {
          await link(sibling, target);
        } catch (error) {
          if (error.code !== "EEXIST") throw error;
          const [existing, candidate] = await Promise.all([readFile(target), readFile(sibling)]);
          if (!existing.equals(candidate)) throw new Error(`Immutable plugin artifact collision: ${target}`);
        }
      } else {
        await rename(sibling, target);
      }
    } finally {
      await rm(siblingDir, { recursive: true, force: true });
    }
    return result;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function offlineBatch(output, sources) {
  const rootPath = resolve(output);
  await mkdir(rootPath, { recursive: true });
  const releases = [];
  const identities = new Set();
  for (const source of sources) {
    const report = await prepare(source, ({ manifest }) => {
      if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(manifest.version)) {
        throw new Error("Offline releases require a canonical stable version.");
      }
      return join(rootPath, manifest.id, `${manifest.version}.zip`);
    }, true);
    const { id, version } = report.manifest;
    const identity = `${id}@${version}`;
    if (identities.has(identity)) throw new Error(`Duplicate plugin release: ${identity}`);
    identities.add(identity);
    const path = `${id}/${version}.zip`;
    const sha256 = createHash("sha256").update(await readFile(join(rootPath, path))).digest("hex");
    releases.push({ id, version, path, sha256, name: report.resolvedName, description: report.resolvedDescription });
  }
  releases.sort((a, b) => a.id.localeCompare(b.id) || a.version.localeCompare(b.version));
  const index = { version: 1, releases };
  const staging = await mkdtemp(join(rootPath, ".openpets-index-"));
  try {
    const indexPath = join(staging, "release-index.json");
    await writeFile(indexPath, `${JSON.stringify(index, null, 2)}\n`);
    await rename(indexPath, join(rootPath, "release-index.json"));
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return index;
}

async function localSources(roots) {
  const sources = [];
  for (const sourceRoot of roots) {
    let entries;
    try {
      entries = await readdir(sourceRoot, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith(".")) {
        sources.push(join(sourceRoot, entry.name));
      }
    }
  }
  sources.sort();
  if (sources.length === 0) throw new Error("No local plugin sources found.");
  return sources;
}

function sourceRoots(roots) {
  return roots.length ? roots : [join(root, "plugins/official"), join(root, "plugins/community")];
}

function options(args) {
  const result = { screenshots: [] };
  while (args.length) {
    const key = args.shift();
    const value = args.shift();
    if (!value || value.startsWith("--")) throw new Error(`Missing value for ${key}.`);
    if (key === "--screenshot") result.screenshots.push(value);
    else if (key === "--metadata" && !result.metadata) result.metadata = value;
    else if (key === "--icon" && !result.icon) result.icon = value;
    else throw new Error(`Unknown or repeated option: ${key}`);
  }
  if (!result.metadata) throw new Error("--metadata is required.");
  return result;
}

async function resolveSavedStudioToken(baseUrl) {
  const override = process.env.OPENPETS_CREDENTIALS_PATH?.trim();
  const xdg = process.env.XDG_CONFIG_HOME?.trim();
  const filePath = override || join(xdg || join(homedir(), ".config"), "openpets", "credentials.json");
  try {
    const parsed = JSON.parse(await readFile(filePath, "utf8"));
    const key = baseUrl.trim().replace(/\/+$/, "");
    const token = parsed?.studio?.[key]?.token;
    return typeof token === "string" && token.trim() ? token.trim() : null;
  } catch {
    return null;
  }
}

async function api(path, body, isJson = false, method = "POST") {
  const base = (process.env.OPENPETS_STUDIO_API_URL || "https://studio-api.openpets.dev").trim();
  const token = process.env.OPENPETS_STUDIO_TOKEN?.trim() || await resolveSavedStudioToken(base);
  if (!token) {
    throw new Error(
      "Studio API token is required. Run `npx @open-pets/cli plugin login --admin`, set OPENPETS_STUDIO_TOKEN, or create a token at https://openpets.dev/plugins/publish#tokens.",
    );
  }
  const url = new URL(path, base.endsWith("/") ? base : `${base}/`);
  const headers = { Authorization: `Bearer ${token}` };
  if (isJson) headers["Content-Type"] = "application/json";
  const response = await fetch(url, { method, headers, body: method === "GET" ? undefined : body, redirect: "error", signal: AbortSignal.timeout(30_000) });
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Studio API response body is unavailable.");
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1024 * 1024) throw new Error("Studio API response is too large.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  const text = Buffer.concat(chunks, size).toString("utf8");
  if (!response.ok) throw new Error(`Studio API HTTP ${response.status}: ${text.slice(0, 4096)}`);
  return JSON.parse(text);
}

async function readBounded(path, maxBytes) {
  const handle = await open(path, "r");
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > maxBytes) throw new Error(`File is invalid or too large: ${path}`);
    const buffer = Buffer.alloc(maxBytes + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > maxBytes) throw new Error(`File is too large: ${path}`);
    return buffer.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

async function attach(form, field, path, type) {
  const bytes = await readBounded(path, 16 * 1024 * 1024);
  form.append(field, new Blob([bytes], { type }), basename(path));
}

function imageType(path) {
  const types = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };
  const type = types[extname(path).toLowerCase()];
  if (!type) throw new Error(`Unsupported image extension: ${path}`);
  return type;
}

async function main(args) {
  const [command, first, ...rest] = args;
  if (command === "validate" && first && rest.length === 0) return validate(resolve(first));
  if (command === "prepare" && first && rest.length === 1) return prepare(first, rest[0]);
  if (command === "offline-batch" && first && rest.length > 0) return offlineBatch(first, rest);
  if (command === "offline-local" && first) return offlineBatch(first, await localSources(sourceRoots(rest)));
  if (command === "offline-check") {
    const sources = await localSources(sourceRoots([first, ...rest].filter(Boolean)));
    const temp = await mkdtemp(join(tmpdir(), "openpets-offline-check-"));
    try {
      return await offlineBatch(temp, sources);
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }
  if (command === "reserve" && first && rest.length === 0) {
    return api("/api/marketplace/publisher/plugins", JSON.stringify({ id: first }), true);
  }
  if ((command === "submit" || command === "import") && first) {
    const opts = options(rest);
    const report = await validate(resolve(first));
    const metadata = JSON.parse((await readBounded(opts.metadata, 1024 * 1024)).toString("utf8"));
    const form = new FormData();
    await attach(form, "package", first, "application/zip");
    form.append("metadata", JSON.stringify(metadata));
    if (opts.icon) await attach(form, "icon", opts.icon, imageType(opts.icon));
    for (const screenshot of opts.screenshots) await attach(form, "screenshots", screenshot, imageType(screenshot));
    const id = encodeURIComponent(report.manifest.id);
    const path = command === "import"
      ? `/api/marketplace/admin/import/${id}`
      : `/api/marketplace/publisher/plugins/${id}/releases`;
    return api(path, form);
  }
  if (command === "publish-official") {
    const allArgs = [first, ...rest].filter(Boolean);
    const dryRun = allArgs.includes("--dry-run");
    const autoApprove = allArgs.includes("--auto-approve");
    const claimTeamCustody = allArgs.includes("--claim-team-custody") || autoApprove;
    const explicitDirs = allArgs.filter((arg) => !arg.startsWith("--"));
    const sources = explicitDirs.length > 0
      ? explicitDirs.map((dir) => resolve(dir))
      : await localSources(sourceRoots([]));
    return publishOfficial(sources, { dryRun, autoApprove, claimTeamCustody });
  }
  throw new Error(usage);
}

async function readOptionalJson(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error && error.code === "ENOENT") return {};
    throw error;
  }
}

async function readOptionalText(path, maxChars) {
  try {
    return (await readFile(path, "utf8")).slice(0, maxChars);
  } catch (error) {
    if (error && error.code === "ENOENT") return "";
    throw error;
  }
}

function hasPublishedVersion(plugin, version) {
  return (plugin?.releases ?? []).some(
    (release) => release.version === version && (release.status === "approved" || release.status === "pending"),
  );
}

async function publishOfficial(sources, { dryRun = false, autoApprove = false, claimTeamCustody = false } = {}) {
  const owned = await api("/api/marketplace/publisher/plugins", undefined, false, "GET");
  const ownedById = new Map((owned.plugins ?? []).map((plugin) => [plugin.id, plugin]));
  let currentUserId = null;
  let ownershipById = null;
  if (claimTeamCustody) {
    const me = await api("/api/auth/me", undefined, false, "GET");
    currentUserId = me?.user?.id ?? null;
    if (!currentUserId) {
      throw new Error("Unable to resolve signed-in Studio account id for --claim-team-custody.");
    }
    const ownership = await api("/api/marketplace/admin/ownership/plugins", undefined, false, "GET");
    ownershipById = new Map((ownership.plugins ?? []).map((plugin) => [plugin.id, plugin]));
  }
  const summary = { submitted: [], skipped: [], planned: [], claimed: [] };
  const tempRoot = await mkdtemp(join(tmpdir(), "openpets-publish-official-"));
  try {
    for (const source of sources) {
      const archive = join(tempRoot, `${basename(source)}.zip`);
      const report = await prepare(source, archive);
      const { id, version } = report.manifest;
      let existing = ownedById.get(id);
      if (hasPublishedVersion(existing, version)) {
        summary.skipped.push({ id, version, reason: "already-published" });
        continue;
      }
      const custody = !existing && ownershipById ? ownershipById.get(id) : undefined;
      if (custody && custody.ownerId !== null && custody.ownerId !== currentUserId) {
        summary.skipped.push({ id, version, reason: "owned-by-another-account", ownerId: custody.ownerId });
        continue;
      }
      const needsClaim = Boolean(custody && custody.ownerId === null);
      if (needsClaim && dryRun) {
        let alreadyApproved = false;
        try {
          const publicListing = await api(`/api/marketplace/plugins/${encodeURIComponent(id)}`, undefined, false, "GET");
          alreadyApproved = hasPublishedVersion(publicListing, version);
        } catch {
          alreadyApproved = false;
        }
        if (alreadyApproved) {
          summary.skipped.push({ id, version, reason: "already-published" });
          continue;
        }
      }
      const extraMeta = await readOptionalJson(join(source, "marketplace.json"));
      const readme = extraMeta.readme || await readOptionalText(join(source, "README.md"), 50_000);
      const metadata = {
        name: extraMeta.name || report.resolvedName || id,
        description: extraMeta.description || report.resolvedDescription || "",
        category: extraMeta.category || "extension",
        tags: Array.isArray(extraMeta.tags) ? extraMeta.tags : [],
        readme,
        changelog: extraMeta.changelog || "",
        license: extraMeta.license || "MIT",
        keepIcon: true,
        keepScreenshots: true,
        ...(extraMeta.sourceUrl ? { sourceUrl: extraMeta.sourceUrl } : {}),
        ...(extraMeta.homepageUrl ? { homepageUrl: extraMeta.homepageUrl } : {}),
      };
      if (dryRun) {
        summary.planned.push({ id, version, needsReserve: !existing && !needsClaim, needsClaim });
        continue;
      }
      if (needsClaim) {
        await api(
          `/api/marketplace/admin/plugins/${encodeURIComponent(id)}/owner`,
          JSON.stringify({
            userId: currentUserId,
            expectedOwnerId: null,
            reason: "Claim team-custody monorepo plugin for marketplace release",
          }),
          true,
          "POST",
        );
        summary.claimed.push(id);
        const refreshed = await api("/api/marketplace/publisher/plugins", undefined, false, "GET");
        ownedById.clear();
        for (const plugin of refreshed.plugins ?? []) {
          ownedById.set(plugin.id, plugin);
        }
        existing = ownedById.get(id);
        if (hasPublishedVersion(existing, version)) {
          summary.skipped.push({ id, version, reason: "already-published" });
          continue;
        }
      } else if (!existing) {
        await api("/api/marketplace/publisher/plugins", JSON.stringify({ id }), true, "POST");
      }
      const form = new FormData();
      await attach(form, "package", archive, "application/zip");
      form.append("metadata", JSON.stringify(metadata));
      const release = await api(`/api/marketplace/publisher/plugins/${encodeURIComponent(id)}/releases`, form, false, "POST");
      let status = release.status ?? "pending";
      if (autoApprove && release.id) {
        const reviewed = await api(
          `/api/marketplace/admin/releases/${encodeURIComponent(release.id)}/review`,
          JSON.stringify({ decision: "approve", note: "Official plugin batch release" }),
          true,
          "POST",
        );
        status = reviewed.status ?? "approved";
      }
      summary.submitted.push({ id, version, releaseId: release.id, status });
    }
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
  return summary;
}

main(process.argv.slice(2)).then((result) => console.log(JSON.stringify(result))).catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
