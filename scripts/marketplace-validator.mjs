import { open } from "node:fs/promises";
import { createHash } from "node:crypto";
import { readPluginManifestFromZip } from "../apps/desktop/src/plugins/plugin-package.ts";
import { collectDeclaredPluginFiles, validatePluginSpriteBytes } from "../apps/desktop/src/plugins/plugin-assets.ts";
import { validatePluginCatalog } from "../apps/desktop/src/plugins/plugin-catalog-validation.ts";
import { pluginCompatibilityReason } from "../apps/desktop/src/plugins/plugin-manifest.ts";

const MAX_ZIP_BYTES = 16 * 1024 * 1024;
const MAX_LOCALE_BYTES = 256 * 1024;

async function readZip(path) {
  const handle = await open(path, "r");
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_ZIP_BYTES) throw new Error("Plugin ZIP is not a bounded regular file.");
    const bytes = Buffer.alloc(MAX_ZIP_BYTES + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > MAX_ZIP_BYTES) throw new Error("Plugin ZIP is too large.");
    return bytes.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

function flattenLocaleObject(value, path, prefix = "", output = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Plugin locale must be a JSON object of strings: ${path}`);
  }
  for (const [key, entry] of Object.entries(value)) {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (typeof entry === "string") {
      output[nextKey] = entry;
    } else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      flattenLocaleObject(entry, path, nextKey, output);
    } else {
      throw new Error(`Plugin locale values must be strings: ${path} (${nextKey})`);
    }
  }
  return output;
}

function parseLocale(bytes, path) {
  if (bytes.length > MAX_LOCALE_BYTES) throw new Error(`Plugin locale is too large: ${path}`);
  const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  return flattenLocaleObject(value, path);
}

function manifestUsesTranslationKeys(manifest) {
  const walk = (value) => {
    if (typeof value === "string") return value.startsWith("$t:");
    if (Array.isArray(value)) return value.some(walk);
    if (value && typeof value === "object") return Object.values(value).some(walk);
    return false;
  };
  return walk(manifest);
}

function resolveText(value, english, label) {
  if (typeof value !== "string") {
    throw new Error(`Plugin ${label} is required.`);
  }
  const result = value.startsWith("$t:") ? english[value.slice(3)] : value;
  if (typeof result !== "string" || !result.trim() || result.includes("$t:")) {
    throw new Error(`Plugin ${label} does not resolve to text.`);
  }
  return result;
}

const sdk3VersionPattern = /^3\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:[-+][0-9A-Za-z.-]+)?$/;

function validateLegacyCompatibility(manifest) {
  if (!manifest.sdkVersion || !sdk3VersionPattern.test(manifest.sdkVersion)) {
    throw new Error("Legacy import packages must target SDK 3.x.");
  }
}

function validateSubmissionCompatibility(manifest) {
  // While OpenPets v4.1 is the current public desktop release and v5 is in development,
  // accept both SDK 3.x (OpenPets v4.1) and SDK 4.x (OpenPets v5+) submissions.
  if (typeof manifest.sdkVersion === "string" && sdk3VersionPattern.test(manifest.sdkVersion)) {
    return;
  }
  const incompatible = pluginCompatibilityReason(manifest, manifest.minOpenPetsVersion ?? "0.0.0");
  if (incompatible) throw new Error(incompatible);
}

export async function validateMarketplacePackage(path, options = {}) {
  const legacyImport = Boolean(options.legacyImport);
  const zip = await readZip(path);
  const { manifest, declaredFiles } = await readPluginManifestFromZip({ zip });
  if (manifest.manifestVersion !== 3 || manifest.runtime !== "javascript") {
    throw new Error("Marketplace packages must use manifest version 3 and JavaScript.");
  }
  if (legacyImport) {
    validateLegacyCompatibility(manifest);
  } else {
    validateSubmissionCompatibility(manifest);
  }
  const files = declaredFiles ?? new Map();
  const localeBytes = files.get("locales/en.json");
  const requiresEnglishLocale = manifest.id.startsWith("openpets.") || manifestUsesTranslationKeys(manifest);
  if (!localeBytes && requiresEnglishLocale) {
    throw new Error("Plugin locales/en.json is required.");
  }
  let english = {};
  for (const [name, bytes] of files) {
    if (name.startsWith("locales/")) {
      const catalog = parseLocale(bytes, name);
      if (name === "locales/en.json") english = catalog;
    }
  }
  const resolvedName = resolveText(manifest.name, english, "name");
  const resolvedDescription = resolveText(manifest.description, english, "description");
  for (const file of collectDeclaredPluginFiles(manifest)) {
    await validatePluginSpriteBytes(file, files.get(file.relPath), manifest);
  }
  const icons = manifest.assets?.icons ?? {};
  const iconMime = (relPath) => {
    const lower = typeof relPath === "string" ? relPath.toLowerCase() : "";
    if (lower.endsWith(".svg")) return "image/svg+xml";
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".webp")) return "image/webp";
    return undefined;
  };
  const supportedNames = Object.keys(icons).filter((name) => iconMime(icons[name]) !== undefined).sort();
  const tail = manifest.id.split(".").at(-1).toLowerCase();
  const preferred = typeof manifest.icon === "string" ? manifest.icon.toLowerCase() : "";
  const iconName = (manifest.cardIcon && iconMime(icons[manifest.cardIcon]) ? manifest.cardIcon : undefined)
    ?? supportedNames.find((name) => name.toLowerCase() === tail)
    ?? supportedNames.find((name) => name.toLowerCase() === preferred)
    ?? supportedNames.find((name) => name.toLowerCase().includes(tail))
    ?? supportedNames.find((name) => preferred && name.toLowerCase().includes(preferred))
    ?? supportedNames[0];
  const iconPath = iconName && icons[iconName];
  const mime = iconPath ? iconMime(iconPath) : undefined;
  const iconBytes = iconPath ? files.get(iconPath) : undefined;
  const iconDataUrl = mime && iconBytes
    ? `data:${mime};base64,${iconBytes.toString("base64")}`
    : undefined;
  validatePluginCatalog({
    version: 2,
    generatedAt: new Date(0).toISOString(),
    plugins: [{
      id: manifest.id,
      name: resolvedName,
      description: resolvedDescription,
      version: manifest.version,
      runtime: manifest.runtime,
      icon: manifest.icon,
      iconDataUrl,
      sdkVersion: manifest.sdkVersion,
      minOpenPetsVersion: manifest.minOpenPetsVersion,
      maxOpenPetsVersion: manifest.maxOpenPetsVersion,
      permissions: manifest.permissions,
      network: manifest.network,
      ...(manifest.auth ? { auth: manifest.auth } : {}),
      downloadUrl: `https://studio-api.openpets.dev/api/marketplace/plugins/${encodeURIComponent(manifest.id)}/releases/${encodeURIComponent(manifest.version)}/download`,
      sha256: createHash("sha256").update(zip).digest("hex"),
    }],
  });
  return {
    manifest,
    resolvedName,
    resolvedDescription,
    ...(iconDataUrl ? { iconDataUrl } : {}),
    files: [...files.keys()].sort(),
    validation: { valid: true },
  };
}

async function main() {
  const args = process.argv.slice(2);
  let legacyImport = false;
  let zipPath;
  for (const arg of args) {
    if (arg === "--legacy-import" && !legacyImport) {
      legacyImport = true;
    } else if (!arg.startsWith("-") && !zipPath) {
      zipPath = arg;
    } else {
      throw new Error("Usage: node plugin-validator.cjs [--legacy-import] <package.zip>");
    }
  }
  if (!zipPath) throw new Error("Usage: node plugin-validator.cjs [--legacy-import] <package.zip>");
  console.log(JSON.stringify(await validateMarketplacePackage(zipPath, { legacyImport })));
}

main().catch((error) => {
  console.error(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
});
