import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Author-time manifest validation (§18.5): `openpets plugin validate <dir>`
 * checks the manifest shape, permissions, config schema, network hosts,
 * declared assets/panels, and that every referenced file exists with a sane
 * size — before the plugin ever reaches the app.
 *
 * This mirrors the desktop validator's rules; the desktop remains the source
 * of truth at install time.
 */

export type PluginValidationIssue = { readonly path: string; readonly message: string };
export type PluginValidationResult = { readonly ok: boolean; readonly issues: readonly PluginValidationIssue[] };
export type PluginValidationOptions = { readonly profile?: "local" | "marketplace" };

const v2Permissions = ["pet:speak", "pet:reaction", "pet:move", "schedule", "storage", "status", "commands", "network"];
const v3Permissions = [
  ...v2Permissions,
  "pet:interact", "pet:pin", "pet:animate", "pet:speak:dynamic", "pet:drop", "pets:read", "pets:manage",
  "audio", "events", "ui:toast", "ui:panel", "ui:delivery", "ui:session", "notify", "bus", "ai", "secrets", "voice:speak", "voice:listen",
  "auth", "files", "system:openExternal", "system:metrics", "clipboard", "network:write", "network:local",
];
const allowedTopLevelFieldsV3 = new Set([
  "$schema", "manifestVersion", "id", "name", "description", "version", "runtime",
  "icon", "cardIcon", "sdkVersion", "minOpenPetsVersion", "maxOpenPetsVersion",
  "entry", "permissions", "network", "auth", "configSchema", "assets", "panels",
]);
const supportedOauthProviders = new Set(["google", "spotify"]);
const googleShortOauthScopes = new Set(["openid", "email", "profile"]);
const spotifyOauthScopePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const maxOauthScopesPerProvider = 32;
const maxOauthScopeLength = 256;
const supportedPluginIcons = new Set(["plugin", "bell", "timer", "github", "heart", "sparkles", "coffee", "focus", "droplet"]);
const configFieldTypesV2 = ["text", "textarea", "number", "boolean", "select", "time", "multiSelect", "list"];
const configFieldTypesV3 = [...configFieldTypesV2, "date", "secret", "sound"];
const assetKinds = ["icons", "images", "svgs", "sprites", "sounds"] as const;
const assetExtensions: Record<string, readonly string[]> = {
  icons: [".png", ".webp", ".svg"],
  images: [".png", ".webp", ".jpg", ".jpeg", ".gif"],
  svgs: [".svg"],
  sprites: [".webp"],
  sounds: [".ogg", ".mp3", ".wav"],
};
const assetMaxBytes: Record<string, number> = { icons: 256 * 1024, images: 1024 * 1024, svgs: 256 * 1024, sprites: 5 * 1024 * 1024, sounds: 1024 * 1024 };
const svgIconMaxBytes = 64 * 1024;
const maxEntryBytes = 1024 * 1024;
const maxPanelBytes = 1024 * 1024;
const maxLocaleBytes = 256 * 1024;
const assetNamePattern = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const canonicalSemverPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/**
 * Manifest-time local/private host detector aligned with desktop validator and
 * runtime `isPrivateIp` (IPv4 only — host grammar rejects IPv6). Full dotted-quad
 * match so `127.0.0.1.attacker.com` is never classified local.
 */
function isManifestLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  const parts = host.split(".");
  if (parts.length !== 4) return false;
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : NaN));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = octets;
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function isValidOauthScope(provider: "google" | "spotify", value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > maxOauthScopeLength) {
    return false;
  }
  if (value.trim() !== value || /[\s\0-\x1F\x7F]/.test(value)) {
    return false;
  }
  if (provider === "spotify") {
    return value.length <= 128 && spotifyOauthScopePattern.test(value);
  }
  if (googleShortOauthScopes.has(value) || value === "https://mail.google.com/") {
    return true;
  }
  try {
    const parsed = new URL(value);
    if (
      parsed.protocol !== "https:"
      || parsed.hostname !== "www.googleapis.com"
      || parsed.port !== ""
      || parsed.username !== ""
      || parsed.password !== ""
      || parsed.search !== ""
      || parsed.hash !== ""
    ) {
      return false;
    }
    if (!parsed.pathname.startsWith("/auth/") || parsed.pathname.length <= "/auth/".length) {
      return false;
    }
    const suffix = parsed.pathname.slice("/auth/".length);
    if (suffix.includes("..") || !/^[A-Za-z0-9._:/-]+$/.test(suffix)) {
      return false;
    }
    return parsed.href === value;
  } catch {
    return false;
  }
}

function flattenLocaleObject(value: unknown, where: string, fail: (path: string, message: string) => void, prefix = "", out: Record<string, string> = {}): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail(where, "Locale file must be a JSON object of strings.");
    return out;
  }
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (typeof entry === "string") {
      out[nextKey] = entry;
    } else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      flattenLocaleObject(entry, where, fail, nextKey, out);
    } else {
      fail(`${where}.${nextKey}`, "Locale values must be strings.");
    }
  }
  return out;
}

function collectTranslationKeys(value: unknown, keys: Set<string> = new Set()): Set<string> {
  if (typeof value === "string" && value.startsWith("$t:")) {
    keys.add(value.slice(3));
  } else if (Array.isArray(value)) {
    for (const item of value) collectTranslationKeys(item, keys);
  } else if (value && typeof value === "object") {
    for (const entry of Object.values(value as Record<string, unknown>)) collectTranslationKeys(entry, keys);
  }
  return keys;
}

export function validatePluginFolder(sourceDir: string, options: PluginValidationOptions = {}): PluginValidationResult {
  const profile = options.profile ?? "local";
  const issues: PluginValidationIssue[] = [];
  const fail = (path: string, message: string) => issues.push({ path, message });
  const dir = resolve(sourceDir);
  const manifestPath = join(dir, "openpets.plugin.json");
  if (!existsSync(manifestPath)) return { ok: false, issues: [{ path: "openpets.plugin.json", message: "Manifest file not found." }] };

  let manifest: Record<string, unknown>;
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
    manifest = parsed as Record<string, unknown>;
  } catch (error) {
    return { ok: false, issues: [{ path: "openpets.plugin.json", message: `Manifest is not valid JSON: ${error instanceof Error ? error.message : String(error)}` }] };
  }

  for (const key of Object.keys(manifest)) {
    if (!allowedTopLevelFieldsV3.has(key)) {
      fail(`$.${key}`, `Unknown manifest field "${key}".`);
    }
  }

  const manifestVersion = manifest.manifestVersion;
  if (manifestVersion !== 1 && manifestVersion !== 2 && manifestVersion !== 3) fail("$.manifestVersion", "manifestVersion must be 1, 2, or 3.");
  if (typeof manifest.id !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(manifest.id)) fail("$.id", "id must be 3-64 lowercase reverse-DNS characters (a-z, 0-9, dot, dash, underscore).");
  if (typeof manifest.name !== "string" || manifest.name.trim() === "" || manifest.name.length > 120) fail("$.name", "name must be a non-empty string (max 120 chars).");
  if (manifest.description !== undefined && (typeof manifest.description !== "string" || manifest.description.trim() === "" || manifest.description.length > 1000)) {
    fail("$.description", "description must be a non-empty string (max 1000 chars).");
  } else if (profile === "marketplace" && manifest.description === undefined) {
    fail("$.description", "description is required for marketplace packages.");
  }
  if (typeof manifest.version !== "string" || !canonicalSemverPattern.test(manifest.version)) fail("$.version", "version must be canonical semver (x.y.z without leading zeros).");
  if (manifest.icon !== undefined && (typeof manifest.icon !== "string" || !supportedPluginIcons.has(manifest.icon))) {
    fail("$.icon", `icon must be one of ${[...supportedPluginIcons].join(", ")}.`);
  }

  if (manifestVersion === 1) {
    fail("$.runtime", "Current OpenPets requires JavaScript SDK protocol 4.");
    return { ok: issues.length === 0, issues };
  }

  if (manifest.runtime !== "javascript") fail("$.runtime", 'runtime must be "javascript" for manifestVersion 2/3.');
  if (manifestVersion !== 3 || typeof manifest.sdkVersion !== "string" || !/^4\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(manifest.sdkVersion)) {
    fail("$.sdkVersion", "Current OpenPets requires manifestVersion 3 and SDK protocol 4.");
  }
  const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
  const min = manifest.minOpenPetsVersion;
  const max = manifest.maxOpenPetsVersion;
  const compareStable = (a: string, b: string): number => {
    const left = a.split(".");
    const right = b.split(".");
    for (let i = 0; i < 3; i += 1) {
      if (left[i] !== right[i]) return left[i].length === right[i].length ? (left[i] > right[i] ? 1 : -1) : left[i].length > right[i].length ? 1 : -1;
    }
    return 0;
  };
  if (typeof min !== "string" || !stableVersion.test(min) || compareStable(min, "5.0.0") < 0) fail("$.minOpenPetsVersion", "minOpenPetsVersion must be a stable version of at least 5.0.0.");
  if (max !== undefined && (typeof max !== "string" || !stableVersion.test(max) || (typeof min === "string" && stableVersion.test(min) && compareStable(max, min) < 0))) fail("$.maxOpenPetsVersion", "maxOpenPetsVersion must be a stable version not below the minimum.");

  // entry
  if (typeof manifest.entry !== "string" || manifest.entry.startsWith("/") || manifest.entry.includes("\\") || manifest.entry.split("/").some((seg) => seg === ".." || seg === ".") || !/\.(?:mjs|js)$/.test(manifest.entry)) {
    fail("$.entry", "entry must be a clean relative .js or .mjs path (without leading ./ or ..).");
  } else {
    checkFile(dir, manifest.entry, maxEntryBytes, "$.entry", fail);
    const entryAbsPath = join(dir, manifest.entry);
    if (existsSync(entryAbsPath) && lstatSync(entryAbsPath).isFile()) {
      const source = readFileSync(entryAbsPath, "utf8");
      if (/^\s*import\s+[\s\S]*?from\s+["'](?:\.\.?\/|[^"']+)/m.test(source)) {
        fail("$.entry", "Plugin entry contains runtime import statements; OpenPets loads a single bundled JS entry file. Bundle multi-file plugins before loading or packing.");
      }
    }
  }

  // permissions
  const allowed = manifestVersion === 3 ? v3Permissions : v2Permissions;
  const perms = Array.isArray(manifest.permissions) ? manifest.permissions as unknown[] : [];
  if (!Array.isArray(manifest.permissions)) fail("$.permissions", "permissions must be an array.");
  else {
    const seen = new Set<string>();
    manifest.permissions.forEach((permission, index) => {
      if (typeof permission !== "string" || !allowed.includes(permission)) fail(`$.permissions[${index}]`, `Permission ${String(permission)} is not valid for manifestVersion ${String(manifestVersion)}.`);
      else if (seen.has(permission)) fail(`$.permissions[${index}]`, `Duplicate permission ${permission}.`);
      seen.add(String(permission));
    });
  }

  // network
  const hasAnyNetworkPerm = perms.some((p) => p === "network" || p === "network:write" || p === "network:local");
  if (manifest.network !== undefined) {
    const network = manifest.network as Record<string, unknown>;
    const isLocalAllowed = perms.includes("network:local");
    if (typeof network !== "object" || network === null || Array.isArray(network) || !Array.isArray(network.hosts)) {
      fail("$.network.hosts", "network.hosts must be an array of exact host names.");
    } else {
      const seenHosts = new Set<string>();
      network.hosts.forEach((host, index) => {
        const hostname = typeof host === "string" ? host.split(":")[0] : "";
        const isLocalHost = typeof host === "string" && isManifestLocalHostname(hostname);

        if (typeof host !== "string" || !/^[a-z0-9.-]+(?::\d{1,5})?$/i.test(host) || host.includes("*")) {
          fail(`$.network.hosts[${index}]`, "network hosts must be exact host names (no wildcards).");
        } else if (seenHosts.has(host.toLowerCase())) {
          fail(`$.network.hosts[${index}]`, `Duplicate network host "${host}".`);
        } else if (["169.254.169.254", "metadata.google.internal", "169.254.170.2", "fd00:ec2::254"].includes(host.toLowerCase())) {
          fail(`$.network.hosts[${index}]`, "This host is unconditionally blocked for security reasons.");
        } else if (isLocalHost && !isLocalAllowed) {
          fail(`$.network.hosts[${index}]`, 'Local/private network hosts require the "network:local" permission.');
        } else if (isLocalHost && !/:\d{1,5}$/.test(host)) {
          fail(`$.network.hosts[${index}]`, "network:local hosts must include a port (e.g. '127.0.0.1:8765').");
        }
        if (typeof host === "string") seenHosts.add(host.toLowerCase());
      });
    }
    if (!hasAnyNetworkPerm) {
      fail("$.network", 'Declaring network.hosts requires a network permission ("network", "network:write", or "network:local").');
    }
  } else if (hasAnyNetworkPerm) {
    fail("$.network", "Network permissions require a network.hosts allowlist.");
  }

  // auth
  if (manifest.auth !== undefined) {
    if (manifestVersion !== 3) {
      fail("$.auth", "auth requires manifestVersion 3.");
    } else if (typeof manifest.auth !== "object" || manifest.auth === null || Array.isArray(manifest.auth)) {
      fail("$.auth", "auth must be an object keyed by OAuth provider.");
    } else {
      if (!perms.includes("auth")) {
        fail("$.auth", 'Declaring auth scopes requires the "auth" permission.');
      }
      const authObj = manifest.auth as Record<string, unknown>;
      const providerKeys = Object.keys(authObj);
      const validProviders: Array<"google" | "spotify"> = [];
      for (const key of providerKeys) {
        if (!supportedOauthProviders.has(key)) {
          fail(`$.auth.${key}`, `Unsupported OAuth provider "${key}".`);
        } else {
          validProviders.push(key as "google" | "spotify");
        }
      }
      if (validProviders.length === 0) {
        fail("$.auth", "auth must declare at least one supported OAuth provider.");
      }
      for (const provider of validProviders) {
        const providerPath = `$.auth.${provider}`;
        const providerConfig = authObj[provider];
        if (typeof providerConfig !== "object" || providerConfig === null || Array.isArray(providerConfig)) {
          fail(providerPath, `auth.${provider} must be an object.`);
          continue;
        }
        const configObj = providerConfig as Record<string, unknown>;
        for (const key of Object.keys(configObj)) {
          if (key !== "scopes") {
            fail(`${providerPath}.${key}`, `Unknown field "${key}" in auth.${provider}.`);
          }
        }
        if (!Array.isArray(configObj.scopes) || configObj.scopes.length === 0) {
          fail(`${providerPath}.scopes`, `auth.${provider}.scopes must be a non-empty array.`);
          continue;
        }
        if (configObj.scopes.length > maxOauthScopesPerProvider) {
          fail(`${providerPath}.scopes`, `auth.${provider}.scopes may declare at most ${maxOauthScopesPerProvider} scopes.`);
          continue;
        }
        const seenScopes = new Set<string>();
        configObj.scopes.forEach((scope, index) => {
          const scopePath = `${providerPath}.scopes[${index}]`;
          if (!isValidOauthScope(provider, scope)) {
            fail(scopePath, `Invalid ${provider} OAuth scope.`);
            return;
          }
          if (seenScopes.has(scope)) {
            fail(scopePath, `Duplicate ${provider} OAuth scope "${scope}".`);
            return;
          }
          seenScopes.add(scope);
        });
      }
    }
  }

  // configSchema
  const declaredSprites = new Set<string>();
  const declaredIcons = new Set<string>();
  if (manifest.assets && typeof manifest.assets === "object" && !Array.isArray(manifest.assets)) {
    const assetsObj = manifest.assets as Record<string, unknown>;
    if (assetsObj.sprites && typeof assetsObj.sprites === "object" && !Array.isArray(assetsObj.sprites)) {
      for (const name of Object.keys(assetsObj.sprites as Record<string, unknown>)) declaredSprites.add(name);
    }
    if (assetsObj.icons && typeof assetsObj.icons === "object" && !Array.isArray(assetsObj.icons)) {
      for (const name of Object.keys(assetsObj.icons as Record<string, unknown>)) declaredIcons.add(name);
    }
  }
  if (manifest.cardIcon !== undefined) {
    if (typeof manifest.cardIcon !== "string" || !assetNamePattern.test(manifest.cardIcon) || !declaredIcons.has(manifest.cardIcon)) {
      fail("$.cardIcon", "cardIcon must reference a declared assets.icons entry.");
    }
  }

  if (manifest.configSchema !== undefined) {
    const schema = manifest.configSchema as Record<string, unknown>;
    if (typeof schema !== "object" || schema === null || Array.isArray(schema)) fail("$.configSchema", "configSchema must be an object.");
    else {
      const allowedTypes = manifestVersion === 3 ? configFieldTypesV3 : configFieldTypesV2;
      for (const [key, field] of Object.entries(schema)) {
        if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(key)) fail(`$.configSchema.${key}`, "Config field keys must be simple identifiers.");
        if (typeof field !== "object" || field === null || Array.isArray(field)) { fail(`$.configSchema.${key}`, "Config field must be an object."); continue; }
        const fieldObj = field as Record<string, unknown>;
        const type = fieldObj.type;
        if (typeof type !== "string" || !allowedTypes.includes(type)) fail(`$.configSchema.${key}.type`, `Config field type ${String(type)} is not supported for manifestVersion ${String(manifestVersion)}.`);
        if (type === "secret" && fieldObj.default !== undefined) fail(`$.configSchema.${key}.default`, "Secret config fields must not declare defaults.");
        if (fieldObj.presentation === "sprite-grid") {
          if (type !== "select" || !Array.isArray(fieldObj.options) || fieldObj.options.length === 0) {
            fail(`$.configSchema.${key}.presentation`, "sprite-grid presentation requires a select field with options.");
          } else {
            fieldObj.options.forEach((opt, idx) => {
              const sprite = typeof opt === "object" && opt !== null ? (opt as Record<string, unknown>).previewSprite : undefined;
              if (typeof sprite !== "string" || !declaredSprites.has(sprite)) {
                fail(`$.configSchema.${key}.options[${idx}].previewSprite`, "sprite-grid options must reference a declared assets.sprites entry.");
              }
            });
          }
        }
      }
    }
  }

  // v3 assets + panels
  if (manifestVersion !== 3) {
    if (manifest.assets !== undefined) fail("$.assets", "assets need manifestVersion 3.");
    if (manifest.panels !== undefined) fail("$.panels", "panels need manifestVersion 3.");
    return { ok: issues.length === 0, issues };
  }
  if (manifest.assets !== undefined) {
    const assets = manifest.assets as Record<string, unknown>;
    if (typeof assets !== "object" || assets === null || Array.isArray(assets)) fail("$.assets", "assets must be an object.");
    else {
      for (const [kind, group] of Object.entries(assets)) {
        if (!assetKinds.includes(kind as (typeof assetKinds)[number])) { fail(`$.assets.${kind}`, `Unknown asset kind ${kind}.`); continue; }
        if (typeof group !== "object" || group === null || Array.isArray(group)) { fail(`$.assets.${kind}`, `assets.${kind} must be an object.`); continue; }
        const entries = Object.entries(group as Record<string, unknown>);
        if (entries.length > 64) fail(`$.assets.${kind}`, `assets.${kind} may declare at most 64 entries.`);
        for (const [name, declaration] of entries) {
          const where = `$.assets.${kind}.${name}`;
          if (!assetNamePattern.test(name)) fail(where, "Asset names must be simple lowercase identifiers.");
          if (kind === "sprites") {
            if (!isSpriteDeclaration(declaration)) { fail(where, "Sprite assets require path, frameWidth, frameHeight, frames, and durationMs metadata."); continue; }
            if (!declaration.path.toLowerCase().endsWith(".webp") || declaration.path.startsWith("/") || declaration.path.includes("\\") || declaration.path.split("/").some((s) => s === ".." || s === ".")) { fail(`${where}.path`, "Sprite path must be a safe relative WebP path."); continue; }
            checkFile(dir, declaration.path, assetMaxBytes.sprites, where, fail);
            const dimensions = readWebpDimensions(join(dir, declaration.path));
            if (!dimensions || dimensions.width !== declaration.frameWidth * declaration.frames || dimensions.height !== declaration.frameHeight) fail(where, "Sprite decoded dimensions must equal frameWidth * frames by frameHeight.");
            continue;
          }
          const relPath = declaration;
          if (typeof relPath !== "string" || relPath.startsWith("/") || relPath.includes("\\") || relPath.split("/").some((s) => s === ".." || s === ".")) { fail(where, "Asset path must be a safe relative path."); continue; }
          if (!(assetExtensions[kind] ?? []).some((extension) => relPath.toLowerCase().endsWith(extension))) fail(where, `Asset must end with one of ${(assetExtensions[kind] ?? []).join(", ")}.`);
          else {
            const maxBytes = kind === "icons" && relPath.toLowerCase().endsWith(".svg") ? svgIconMaxBytes : (assetMaxBytes[kind] ?? 1024 * 1024);
            checkFile(dir, relPath, maxBytes, where, fail);
          }
        }
      }
    }
  }
  if (manifest.panels !== undefined) {
    const panels = manifest.panels as Record<string, unknown>;
    if (typeof panels !== "object" || panels === null || Array.isArray(panels)) fail("$.panels", "panels must be an object.");
    else {
      const entries = Object.entries(panels);
      if (entries.length > 8) fail("$.panels", "panels may declare at most 8 entries.");
      for (const [name, relPath] of entries) {
        const where = `$.panels.${name}`;
        if (!assetNamePattern.test(name)) fail(where, "Panel names must be simple lowercase identifiers.");
        if (typeof relPath !== "string" || !relPath.toLowerCase().endsWith(".html") || relPath.startsWith("/") || relPath.includes("\\") || relPath.split("/").some((s) => s === ".." || s === ".")) { fail(where, "Panel path must be a safe relative .html path."); continue; }
        checkFile(dir, relPath, maxPanelBytes, where, fail);
      }
    }
  }

  // locales & $t: resolution
  const translationKeys = collectTranslationKeys(manifest);
  const enLocalePath = join(dir, "locales", "en.json");
  const isOfficialId = typeof manifest.id === "string" && manifest.id.startsWith("openpets.");
  const requiresEnLocale = translationKeys.size > 0 || (profile === "marketplace" && isOfficialId);
  if (existsSync(enLocalePath)) {
    checkFile(dir, "locales/en.json", maxLocaleBytes, "locales/en.json", fail);
    try {
      const english = flattenLocaleObject(JSON.parse(readFileSync(enLocalePath, "utf8")) as unknown, "locales/en.json", fail);
      for (const key of translationKeys) {
        if (typeof english[key] !== "string" || !english[key].trim()) {
          fail("locales/en.json", `Missing translation key "$t:${key}" referenced in openpets.plugin.json.`);
        }
      }
    } catch (error) {
      fail("locales/en.json", `Invalid JSON in locales/en.json: ${error instanceof Error ? error.message : String(error)}`);
    }
  } else if (requiresEnLocale) {
    fail("locales/en.json", "locales/en.json is required when manifest uses $t: keys or for official plugins.");
  }

  return { ok: issues.length === 0, issues };
}

function isSpriteDeclaration(value: unknown): value is { path: string; frameWidth: number; frameHeight: number; frames: number; durationMs: number } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  if (Object.keys(item).some((key) => !["path", "frameWidth", "frameHeight", "frames", "durationMs"].includes(key))) return false;

  if (typeof item.path !== "string") return false;
  if (!isIntegerInRange(item.frameWidth, 32, 512)) return false;
  if (!isIntegerInRange(item.frameHeight, 32, 512)) return false;
  if (!isIntegerInRange(item.frames, 1, 16)) return false;
  if (!isIntegerInRange(item.durationMs, 100, 4000)) return false;

  return true;
}

function isIntegerInRange(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= minimum && value <= maximum;
}

function readWebpDimensions(path: string): { width: number; height: number } | undefined {
  try {
    const bytes = readFileSync(path);
    if (bytes.length < 30 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP") return undefined;
    const chunk = bytes.toString("ascii", 12, 16);
    if (chunk === "VP8X") return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
    if (chunk === "VP8L") return readVp8lDimensions(bytes);
    if (chunk === "VP8 " && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  } catch {}
  return undefined;
}

function readVp8lDimensions(bytes: Buffer): { width: number; height: number } | undefined {
  if (bytes[20] !== 0x2f) return undefined;

  const bits = bytes.readUInt32LE(21);
  const width = (bits & 0x3fff) + 1;
  const height = ((bits >> 14) & 0x3fff) + 1;
  return { width, height };
}

function checkFile(dir: string, relPath: string, maxBytes: number, where: string, fail: (path: string, message: string) => void): void {
  const filePath = join(dir, relPath);
  if (!existsSync(filePath)) { fail(where, `Referenced file does not exist: ${relPath}`); return; }
  const stat = lstatSync(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) { fail(where, `Referenced path must be a regular file: ${relPath}`); return; }
  if (stat.size > maxBytes) fail(where, `File is too large (${stat.size} bytes; max ${maxBytes}): ${relPath}`);
}
