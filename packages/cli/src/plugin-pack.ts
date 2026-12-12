import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { deflateRawSync } from "node:zlib";

import { bundlePluginEntryIfNeeded } from "./plugin-dev.js";
import { validatePluginFolder } from "./plugin-validate.js";
import { resolveStudioToken } from "./studio-auth.js";

const DEFAULT_STUDIO_API_URL = "https://studio-api.openpets.dev";
const MAX_API_RESPONSE_BYTES = 1024 * 1024;
const MAX_PLUGIN_ARCHIVE_FILES = 170;
const MAX_PLUGIN_UNPACKED_BYTES = 32 * 1024 * 1024;
const MAX_PLUGIN_ZIP_BYTES = 16 * 1024 * 1024;
const LICENSE_CANDIDATES = ["LICENSE", "LICENSE.md", "LICENSE.txt"] as const;

export interface ZipEntry {
  readonly name: string;
  readonly data: Buffer;
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = crcTable[(crc ^ buffer[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Deterministic, cross-platform ZIP archive writer using deflate (method 8)
 * with fixed DOS timestamps so identical inputs yield identical SHA-256 hashes.
 */
export function buildDeterministicZip(entries: readonly ZipEntry[]): Buffer {
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  // Fixed DOS date/time: 2026-01-01 00:00:00
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const entry of sorted) {
    const nameBytes = Buffer.from(entry.name, "utf8");
    const checksum = crc32(entry.data);
    const deflated = deflateRawSync(entry.data, { level: 9 });
    const useDeflate = deflated.length < entry.data.length;
    const payload = useDeflate ? deflated : entry.data;
    const method = useDeflate ? 8 : 0;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBytes, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(entry.data.length, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBytes);
    offset += localHeader.length + nameBytes.length + payload.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(sorted.length, 8);
  endRecord.writeUInt16LE(sorted.length, 10);
  endRecord.writeUInt32LE(centralDirectory.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, endRecord]);
}

function normalizeRelativeZipPath(rawPath: string): string {
  const cleaned = rawPath.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!cleaned || cleaned.startsWith("/") || cleaned.split("/").some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new Error(`Invalid plugin relative path: ${rawPath}`);
  }
  return cleaned;
}

function flattenLocaleStrings(value: unknown, prefix = "", out: Record<string, string> = {}): Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return out;
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof item === "string") out[full] = item;
    else if (typeof item === "object" && item !== null && !Array.isArray(item)) flattenLocaleStrings(item, full, out);
  }
  return out;
}

function resolveManifestText(raw: string | undefined, enLocale: Record<string, string>): string {
  if (!raw) return "";
  if (!raw.startsWith("$t:")) return raw;
  const key = raw.slice(3);
  return enLocale[key] ?? key;
}

/**
 * Compute the strict allowlist of package files declared by openpets.plugin.json
 * plus locales/*.json and root LICENSE. Never includes test.js, README.md,
 * node_modules, .git, or editor dotfiles.
 */
export function collectAllowedPluginFiles(targetDir: string): {
  readonly manifest: Record<string, unknown>;
  readonly files: readonly string[];
  readonly resolvedName: string;
  readonly resolvedDescription: string;
} {
  const dir = resolve(targetDir);
  const manifestPath = join(dir, "openpets.plugin.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
  const relFiles = new Set<string>(["openpets.plugin.json"]);

  if (typeof manifest.entry === "string") {
    relFiles.add(normalizeRelativeZipPath(manifest.entry));
  }

  const assets = manifest.assets;
  if (typeof assets === "object" && assets !== null && !Array.isArray(assets)) {
    for (const bucket of Object.values(assets as Record<string, unknown>)) {
      if (typeof bucket !== "object" || bucket === null || Array.isArray(bucket)) continue;
      for (const spec of Object.values(bucket as Record<string, unknown>)) {
        if (typeof spec === "string") {
          relFiles.add(normalizeRelativeZipPath(spec));
        } else if (typeof spec === "object" && spec !== null && typeof (spec as Record<string, unknown>).path === "string") {
          relFiles.add(normalizeRelativeZipPath(String((spec as Record<string, unknown>).path)));
        }
      }
    }
  }

  const panels = manifest.panels;
  if (typeof panels === "object" && panels !== null && !Array.isArray(panels)) {
    for (const spec of Object.values(panels as Record<string, unknown>)) {
      if (typeof spec === "string") {
        relFiles.add(normalizeRelativeZipPath(spec));
      } else if (typeof spec === "object" && spec !== null && typeof (spec as Record<string, unknown>).entry === "string") {
        relFiles.add(normalizeRelativeZipPath(String((spec as Record<string, unknown>).entry)));
      }
    }
  }

  const localesDir = join(dir, "locales");
  let enLocale: Record<string, string> = {};
  if (existsSync(localesDir) && lstatSync(localesDir).isDirectory()) {
    for (const entry of readdirSync(localesDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      const rel = `locales/${entry.name}`;
      relFiles.add(rel);
      if (entry.name === "en.json") {
        try {
          enLocale = flattenLocaleStrings(JSON.parse(readFileSync(join(localesDir, entry.name), "utf8")));
        } catch {
          enLocale = {};
        }
      }
    }
  }

  for (const licenseFile of LICENSE_CANDIDATES) {
    const candidate = join(dir, licenseFile);
    if (existsSync(candidate) && lstatSync(candidate).isFile()) {
      relFiles.add(licenseFile);
      break;
    }
  }

  const files = [...relFiles].sort((a, b) => a.localeCompare(b));
  for (const rel of files) {
    const full = join(dir, rel);
    const stat = lstatSync(full);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error(`Plugin package file must be a regular file (no symlinks): ${rel}`);
    }
  }

  return {
    manifest,
    files,
    resolvedName: resolveManifestText(typeof manifest.name === "string" ? manifest.name : undefined, enLocale),
    resolvedDescription: resolveManifestText(typeof manifest.description === "string" ? manifest.description : undefined, enLocale),
  };
}

export interface PackPluginResult {
  readonly outputPath: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly id: string;
  readonly version: string;
  readonly files: readonly string[];
  readonly resolvedName: string;
  readonly resolvedDescription: string;
}

export async function packPluginFolder(
  targetDir: string,
  options: { readonly outPath?: string } = {},
): Promise<PackPluginResult> {
  const dir = resolve(targetDir);
  await bundlePluginEntryIfNeeded(dir);

  const validation = validatePluginFolder(dir, { profile: "marketplace" });
  if (!validation.ok) {
    const details = validation.issues.map((issue) => `  ${issue.path}: ${issue.message}`).join("\n");
    throw new Error(`Plugin marketplace validation failed (${validation.issues.length} issue${validation.issues.length === 1 ? "" : "s"}):\n${details}`);
  }

  const { manifest, files, resolvedName, resolvedDescription } = collectAllowedPluginFiles(dir);
  if (files.length > MAX_PLUGIN_ARCHIVE_FILES) {
    throw new Error(`Plugin package contains too many files (${files.length}; maximum is ${MAX_PLUGIN_ARCHIVE_FILES}).`);
  }
  const id = String(manifest.id ?? "");
  const version = String(manifest.version ?? "");
  let unpackedBytes = 0;
  const zipEntries: ZipEntry[] = files.map((name) => {
    const data = readFileSync(join(dir, name));
    unpackedBytes += data.length;
    if (unpackedBytes > MAX_PLUGIN_UNPACKED_BYTES) {
      throw new Error(`Plugin package unpacked size exceeds ${MAX_PLUGIN_UNPACKED_BYTES} bytes.`);
    }
    return { name, data };
  });
  const archiveBytes = buildDeterministicZip(zipEntries);
  if (archiveBytes.length > MAX_PLUGIN_ZIP_BYTES) {
    throw new Error(`Plugin package ZIP size (${archiveBytes.length} bytes) exceeds ${MAX_PLUGIN_ZIP_BYTES} bytes.`);
  }
  const sha256 = createHash("sha256").update(archiveBytes).digest("hex");
  const outputPath = resolve(options.outPath ?? join(dir, `${id}-${version}.zip`));
  mkdirSync(dirname(outputPath), { recursive: true });
  const tempPath = `${outputPath}.${process.pid}.tmp`;
  writeFileSync(tempPath, archiveBytes);
  renameSync(tempPath, outputPath);

  return {
    outputPath,
    sha256,
    bytes: archiveBytes.length,
    id,
    version,
    files,
    resolvedName,
    resolvedDescription,
  };
}

export interface PublishPluginOptions {
  readonly apiUrl?: string;
  readonly token?: string;
  readonly category?: string;
  readonly tags?: readonly string[];
  readonly changelog?: string;
  readonly sourceUrl?: string;
  readonly homepageUrl?: string;
  readonly license?: string;
  readonly icon?: string;
  readonly screenshots?: readonly string[];
  readonly fetchImpl?: typeof fetch;
}

export interface PublishPluginResult {
  readonly pluginId: string;
  readonly version: string;
  readonly releaseId?: string;
  readonly status: string;
  readonly reserved: boolean;
}

async function readBoundedJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > MAX_API_RESPONSE_BYTES) {
    throw new Error("Marketplace API response is too large.");
  }
  try {
    return text ? (JSON.parse(text) as unknown) : {};
  } catch {
    throw new Error(`Marketplace API returned HTTP ${response.status}: ${text.slice(0, 200)}`);
  }
}

export async function publishPluginFolder(
  targetDir: string,
  options: PublishPluginOptions = {},
): Promise<PublishPluginResult> {
  const dir = resolve(targetDir);
  const apiUrl = (options.apiUrl ?? process.env.OPENPETS_STUDIO_API_URL ?? DEFAULT_STUDIO_API_URL).replace(/\/+$/, "");
  const resolvedAuth = resolveStudioToken({ token: options.token, apiUrl });
  const token = resolvedAuth?.token;
  if (!token) {
    throw new Error(
      "Not signed in to OpenPets Studio.\n" +
        "  1) Recommended (browser 1-click): npx @open-pets/cli plugin login\n" +
        "  2) Headless / CI / agents: create a publish token at https://openpets.dev/plugins/publish#tokens\n" +
        "     then run: npx @open-pets/cli plugin login --token <token> (or set OPENPETS_STUDIO_TOKEN)",
    );
  }
  const fetchImpl = options.fetchImpl ?? fetch;

  const tempDir = mkdtempSync(join(tmpdir(), "openpets-pack-"));
  try {
    const packed = await packPluginFolder(dir, { outPath: join(tempDir, "plugin.zip") });

    // Check whether this plugin ID is already reserved by the authenticated publisher.
    const ownedRes = await fetchImpl(`${apiUrl}/api/marketplace/publisher/plugins`, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    const ownedBody = await readBoundedJson(ownedRes) as { readonly plugins?: readonly { readonly id: string }[]; readonly detail?: string };
    if (!ownedRes.ok) {
      throw new Error(ownedBody.detail || `Failed to query publisher plugins (HTTP ${ownedRes.status}).`);
    }
    let reserved = false;
    const isOwned = (ownedBody.plugins ?? []).some((item) => item.id === packed.id);
    if (!isOwned) {
      const reserveRes = await fetchImpl(`${apiUrl}/api/marketplace/publisher/plugins`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id: packed.id }),
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
      const reserveBody = await readBoundedJson(reserveRes) as { readonly detail?: string };
      if (!reserveRes.ok) {
        throw new Error(reserveBody.detail || `Failed to reserve plugin ID "${packed.id}" (HTTP ${reserveRes.status}).`);
      }
      reserved = true;
    }

    const readmePath = join(dir, "README.md");
    const readme = existsSync(readmePath) ? readFileSync(readmePath, "utf8").slice(0, 50_000) : "";
    const metadata: Record<string, unknown> = {
      name: packed.resolvedName || packed.id,
      description: packed.resolvedDescription,
      category: options.category || "extension",
      tags: options.tags ?? [],
      readme,
      changelog: options.changelog ?? "",
      license: options.license ?? "MIT",
      keepIcon: !options.icon,
      keepScreenshots: !(options.screenshots && options.screenshots.length > 0),
    };
    if (options.sourceUrl) metadata.sourceUrl = options.sourceUrl;
    if (options.homepageUrl) metadata.homepageUrl = options.homepageUrl;

    const form = new FormData();
    form.append("package", new Blob([readFileSync(packed.outputPath)], { type: "application/zip" }), `${packed.id}-${packed.version}.zip`);
    form.append("metadata", JSON.stringify(metadata));
    if (options.icon) {
      const iconPath = resolve(options.icon);
      form.append("icon", new Blob([readFileSync(iconPath)]), basename(iconPath));
    }
    for (const shot of options.screenshots ?? []) {
      const shotPath = resolve(shot);
      form.append("screenshots", new Blob([readFileSync(shotPath)]), basename(shotPath));
    }

    const submitRes = await fetchImpl(
      `${apiUrl}/api/marketplace/publisher/plugins/${encodeURIComponent(packed.id)}/releases`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
      },
    );
    const submitBody = await readBoundedJson(submitRes) as { readonly id?: string; readonly status?: string; readonly detail?: string };
    if (!submitRes.ok) {
      throw new Error(submitBody.detail || `Failed to submit release (HTTP ${submitRes.status}).`);
    }

    return {
      pluginId: packed.id,
      version: packed.version,
      releaseId: submitBody.id,
      status: submitBody.status ?? "pending",
      reserved,
    };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}
