import { allowedReactions } from "../ipc/local-ipc-protocol.js";
import type {
  KnownPluginRuntime,
  PluginAuthDeclaration,
  PluginAuthProviderConfig,
  PluginIcon,
  PluginOauthProvider,
  PluginPermission,
  PluginRuntime,
} from "./plugin-contract-types.js";
export type {
  KnownPluginRuntime,
  PluginAuthDeclaration,
  PluginAuthProviderConfig,
  PluginIcon,
  PluginOauthProvider,
  PluginPermission,
  PluginRuntime,
} from "./plugin-contract-types.js";

export const OPENPETS_PLUGIN_MANIFEST_FILENAME = "openpets.plugin.json";
export const openPetsPluginManifestFilename = OPENPETS_PLUGIN_MANIFEST_FILENAME;

export type PluginJavascriptPermission = Exclude<PluginPermission, "timer">;
/** Permissions flagged sensitive in the UI (louder consent, global toggles). */
export const sensitivePluginPermissions: ReadonlySet<PluginPermission> = new Set(["voice:listen", "clipboard", "pet:speak:dynamic", "network:local", "network:write"]);
export type PluginConfigFieldType = "text" | "textarea" | "number" | "boolean" | "select" | "time" | "date" | "multiSelect" | "list" | "secret" | "sound";

/** Asset kinds a v3 plugin can declare and bundle. */
export type PluginAssetKind = "icons" | "images" | "svgs" | "sprites" | "sounds";
/** Manifest `assets` block: per-kind maps of asset name -> relative file path. */
export type PluginSpriteAsset = { path: string; frameWidth: number; frameHeight: number; frames: number; durationMs: number };
export type PluginAssetsDeclaration = Partial<Omit<Record<PluginAssetKind, Record<string, string>>, "sprites">> & { sprites?: Record<string, PluginSpriteAsset> };

export type PluginConfigField = {
  type: PluginConfigFieldType;
  label?: string;
  description?: string;
  default?: string | number | boolean | string[] | Array<Record<string, unknown>>;
  options?: Array<{ label: string; value: string; previewSprite?: string }>;
  presentation?: "sprite-grid";
  min?: number;
  max?: number;
  step?: number;
  maxLength?: number;
  maxItems?: number;
  itemSchema?: Record<string, PluginConfigField>;
};

export type PluginStringConfigRef = { config: string };
export type PluginAction = { type: "pet.speak"; message: string | PluginStringConfigRef } | { type: "pet.react"; reaction: string | PluginStringConfigRef };
export type PluginTimerEveryMinutes = number | { config: string };
export type PluginTrigger = { on: "timer"; everyMinutes: PluginTimerEveryMinutes; actions: PluginAction[] };

export type OpenPetsDeclarativePluginManifest = {
  manifestVersion: 1;
  id: string;
  name: string;
  description?: string;
  version: string;
  runtime: PluginRuntime;
  icon?: PluginIcon;
  permissions: PluginPermission[];
  configSchema?: Record<string, PluginConfigField>;
  triggers: PluginTrigger[];
};

export type OpenPetsJavascriptPluginManifest = {
  manifestVersion: 2 | 3;
  id: string;
  name: string;
  description?: string;
  version: string;
  runtime: "javascript";
  sdkVersion: string;
  /** Optional inclusive OpenPets application-version bounds (v3 only). */
  minOpenPetsVersion?: string;
  maxOpenPetsVersion?: string;
  entry: string;
  icon?: PluginIcon;
  /** v3 only: declared key in assets.icons used as the plugin's card/menu icon. */
  cardIcon?: string;
  permissions: PluginJavascriptPermission[];
  network?: { hosts: string[] };
  /** v3 only: declared OAuth providers and scopes requested through `ctx.auth.oauth`. */
  auth?: PluginAuthDeclaration;
  configSchema?: Record<string, PluginConfigField>;
  /** v3 only: bundled asset declarations (name -> relative path). */
  assets?: PluginAssetsDeclaration;
  /** v3 only: sandboxed panel pages (name -> relative .html path). */
  panels?: Record<string, string>;
};

export type OpenPetsPluginManifest = OpenPetsDeclarativePluginManifest | OpenPetsJavascriptPluginManifest;

export type PluginManifestValidationError = {
  path: string;
  code: string;
  message: string;
};

export type PluginManifestValidationResult =
  | { ok: true; manifest: OpenPetsPluginManifest; errors: [] }
  | { ok: false; errors: PluginManifestValidationError[] };

// "$schema" is tolerated everywhere so manifests can opt into editor validation.
const topLevelFields = new Set(["$schema", "manifestVersion", "id", "name", "description", "version", "runtime", "icon", "permissions", "configSchema", "triggers"]);
const jsTopLevelFields = new Set(["$schema", "manifestVersion", "id", "name", "description", "version", "runtime", "sdkVersion", "entry", "icon", "permissions", "network", "configSchema"]);
const jsV3TopLevelFields = new Set([...jsTopLevelFields, "auth", "cardIcon", "assets", "panels", "minOpenPetsVersion", "maxOpenPetsVersion"]);
const configFieldFields = new Set(["type", "label", "description", "default", "options", "presentation", "min", "max", "step", "maxLength", "maxItems", "itemSchema"]);
const configOptionFields = new Set(["label", "value", "previewSprite"]);
const triggerFields = new Set(["on", "everyMinutes", "actions"]);
const speakActionFields = new Set(["type", "message"]);
const reactActionFields = new Set(["type", "reaction"]);
const supportedConfigTypes = new Set(["text", "textarea", "number", "boolean", "select", "time", "date", "multiSelect", "list", "secret", "sound"]);
const deferredConfigTypes = new Set(["multi-select", "schedule", "connection"]);
const deferredConfigFeatures = new Set(["dynamicOptions"]);
const supportedPluginIcons = new Set(["plugin", "bell", "timer", "github", "heart", "sparkles", "coffee", "focus", "droplet"]);
export const pluginV3Permissions = [
  "pet:interact",
  "pet:pin",
  "pet:animate",
  "pet:speak:dynamic",
  "pet:drop",
  "pets:read",
  "pets:manage",
  "audio",
  "events",
  "ui:toast",
  "ui:panel",
  "ui:delivery",
  "ui:session",
  "notify",
  "bus",
  "ai",
  "secrets",
  "voice:speak",
  "voice:listen",
  "auth",
  "files",
  "system:openExternal",
  "system:metrics",
  "clipboard",
  "network:write",
  "network:local",
] as const satisfies readonly PluginPermission[];
export const pluginPermissions = ["pet:speak", "pet:reaction", "pet:move", "timer", "schedule", "storage", "status", "commands", "network", ...pluginV3Permissions] as const satisfies readonly PluginPermission[];
const javascriptPluginPermissionsV2 = ["pet:speak", "pet:reaction", "pet:move", "schedule", "storage", "status", "commands", "network"] as const satisfies readonly PluginJavascriptPermission[];
const javascriptPluginPermissionsV3 = [...javascriptPluginPermissionsV2, ...pluginV3Permissions] as const satisfies readonly PluginJavascriptPermission[];
export const pluginPermissionSet: ReadonlySet<string> = new Set(pluginPermissions);
const declarativePluginPermissionSet: ReadonlySet<string> = new Set(["pet:speak", "pet:reaction", "timer"]);
const pluginAssetKinds = ["icons", "images", "svgs", "sprites", "sounds"] as const satisfies readonly PluginAssetKind[];
const pluginAssetExtensions: Record<PluginAssetKind, readonly string[]> = {
  icons: [".png", ".webp", ".svg"],
  images: [".png", ".webp", ".jpg", ".jpeg", ".gif"],
  svgs: [".svg"],
  sprites: [".webp"],
  sounds: [".ogg", ".mp3", ".wav"],
};
/** Per-file size caps enforced when asset files are published/installed. */
export const pluginSvgIconMaxBytes = 64 * 1024;
export const pluginAssetMaxBytes: Record<PluginAssetKind, number> = {
  icons: 256 * 1024,
  images: 1024 * 1024,
  svgs: 256 * 1024,
  sprites: 5 * 1024 * 1024,
  sounds: 1024 * 1024,
};
export const pluginPanelMaxBytes = 1024 * 1024;
const assetNamePattern = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const semanticVersionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export const pluginOauthProviders = ["google", "spotify"] as const satisfies readonly PluginOauthProvider[];
const pluginOauthProviderSet: ReadonlySet<string> = new Set(pluginOauthProviders);

/**
 * Built-in minimal OAuth scopes kept only for already-published manifests that
 * request `auth` without declaring an explicit `auth` block. Manifests that
 * declare `auth` are restricted strictly to their declared and approved scopes.
 */
export const legacyDefaultOauthScopes: Readonly<Record<PluginOauthProvider, readonly string[]>> = {
  google: ["https://www.googleapis.com/auth/calendar.events.readonly"],
  spotify: [
    "user-read-playback-state",
    "user-modify-playback-state",
    "user-read-currently-playing",
  ],
};

const googleShortOauthScopes: ReadonlySet<string> = new Set(["openid", "email", "profile"]);
const spotifyOauthScopePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const maxPluginOauthScopesPerProvider = 32;
export const maxPluginOauthScopeLength = 256;

export function isSupportedOauthProvider(value: unknown): value is PluginOauthProvider {
  return typeof value === "string" && pluginOauthProviderSet.has(value);
}

export function isValidOauthScope(provider: PluginOauthProvider, value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  if (value.length === 0 || value.length > maxPluginOauthScopeLength) {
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

export function formatAuthScopeEntry(provider: PluginOauthProvider, scope: string): string {
  return `${provider}:${scope}`;
}

export function parseAuthScopeEntry(
  entry: string,
): { readonly provider: PluginOauthProvider; readonly scope: string } | undefined {
  const separator = entry.indexOf(":");
  if (separator <= 0) {
    return undefined;
  }
  const provider = entry.slice(0, separator);
  const scope = entry.slice(separator + 1);
  if (!isSupportedOauthProvider(provider) || !isValidOauthScope(provider, scope)) {
    return undefined;
  }
  return { provider, scope };
}

export function canonicalizeAuthScopeEntries(auth?: PluginAuthDeclaration): string[] {
  if (!auth) {
    return [];
  }
  const entries: string[] = [];
  const seen = new Set<string>();
  for (const provider of pluginOauthProviders) {
    const scopes = auth[provider]?.scopes ?? [];
    for (const scope of scopes) {
      if (!isValidOauthScope(provider, scope)) {
        continue;
      }
      const formatted = formatAuthScopeEntry(provider, scope);
      if (seen.has(formatted)) {
        continue;
      }
      seen.add(formatted);
      entries.push(formatted);
    }
  }
  return entries;
}

export function declaredPluginAuthScopeEntries(manifest: OpenPetsPluginManifest): string[] | undefined {
  if (!("auth" in manifest) || !manifest.auth) {
    return undefined;
  }
  const entries = canonicalizeAuthScopeEntries(manifest.auth);
  return entries.length > 0 ? entries : undefined;
}

export const legacyDefaultAuthScopeEntries: readonly string[] = canonicalizeAuthScopeEntries({
  google: { scopes: legacyDefaultOauthScopes.google },
  spotify: { scopes: legacyDefaultOauthScopes.spotify },
});

/**
 * Effective OAuth scopes a manifest grants at runtime.
 * Manifests without an explicit `auth` block fall back to the minimal legacy
 * defaults only when `"auth"` is declared, so dropping `auth` in an update
 * cannot bypass approval expansion checks.
 */
export function effectivePluginAuthScopeEntries(manifest: OpenPetsPluginManifest): string[] | undefined {
  if (!manifest.permissions.includes("auth")) {
    return undefined;
  }
  if ("auth" in manifest && manifest.auth !== undefined) {
    const entries = canonicalizeAuthScopeEntries(manifest.auth);
    return entries.length > 0 ? entries : undefined;
  }
  return [...legacyDefaultAuthScopeEntries];
}

export function effectiveCatalogAuthScopeEntries(
  permissions: readonly PluginPermission[],
  auth?: PluginAuthDeclaration,
): string[] | undefined {
  if (!permissions.includes("auth")) {
    return undefined;
  }
  if (auth !== undefined) {
    const entries = canonicalizeAuthScopeEntries(auth);
    return entries.length > 0 ? entries : undefined;
  }
  return [...legacyDefaultAuthScopeEntries];
}

/**
 * Effective approved OAuth scopes for an existing installed plugin record.
 * Explicit `approvedAuthScopes` (including an empty array) are respected
 * strictly; only genuinely legacy records persisted before `approvedAuthScopes`
 * existed inherit `legacyDefaultAuthScopeEntries`.
 */
export function effectiveApprovedAuthScopeEntries(record: {
  readonly approvedPermissions: readonly PluginPermission[];
  readonly approvedAuthScopes?: readonly string[];
}): string[] {
  if (record.approvedAuthScopes !== undefined) {
    return [...record.approvedAuthScopes];
  }
  if (record.approvedPermissions.includes("auth")) {
    return [...legacyDefaultAuthScopeEntries];
  }
  return [];
}

export function canonicalizePluginPermissions(value: unknown): PluginPermission[] {
  if (!Array.isArray(value)) throw new Error("Plugin permissions must be an array.");
  const seen = new Set<string>();
  for (const permission of value) {
    if (typeof permission !== "string" || !pluginPermissionSet.has(permission)) throw new Error(`Invalid plugin permission: ${String(permission)}`);
    if (seen.has(permission)) throw new Error(`Duplicate plugin permission: ${permission}`);
    seen.add(permission);
  }
  return pluginPermissions.filter((permission) => seen.has(permission));
}

export function validatePluginManifest(input: unknown): PluginManifestValidationResult {
  const errors: PluginManifestValidationError[] = [];
  if (!isRecord(input)) {
    return { ok: false, errors: [{ path: "$", code: "invalid_manifest", message: "Plugin manifest must be a JSON object." }] };
  }

  if (input.manifestVersion === 2 || input.manifestVersion === 3) return validateJavascriptPluginManifest(input, input.manifestVersion);

  rejectUnknownFields(input, topLevelFields, "$", errors);
  if (input.manifestVersion !== 1) addError(errors, "$.manifestVersion", "invalid_manifest_version", "manifestVersion must be 1, 2, or 3.");
  validateString(input.id, "$.id", "id", errors, /^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/);
  validateString(input.name, "$.name", "name", errors);
  if (input.description !== undefined) validateString(input.description, "$.description", "description", errors);
  validateString(input.version, "$.version", "version", errors, semanticVersionPattern);
  validatePluginIcon(input.icon, errors);

  if (input.runtime === "javascript") {
    addError(errors, "$.runtime", "unsupported_runtime", 'Runtime "javascript" is recognized but unsupported in manifest v1. Use "declarative".');
  } else if (input.runtime !== "declarative") {
    addError(errors, "$.runtime", "invalid_runtime", 'runtime must be "declarative".');
  }

  const permissions = validatePermissions(input.permissions, errors, declarativePluginPermissionSet);
  const configFields = validateConfigSchema(input.configSchema, errors);
  validateTriggers(input.triggers, permissions, configFields, errors);

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, manifest: input as OpenPetsPluginManifest, errors: [] };
}

function validateJavascriptPluginManifest(input: Record<string, unknown>, manifestVersion: 2 | 3): PluginManifestValidationResult {
  const errors: PluginManifestValidationError[] = [];
  rejectUnknownFields(input, manifestVersion === 3 ? jsV3TopLevelFields : jsTopLevelFields, "$", errors);
  validateString(input.id, "$.id", "id", errors, /^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/);
  validateString(input.name, "$.name", "name", errors);
  if (input.description !== undefined) validateString(input.description, "$.description", "description", errors);
  validateString(input.version, "$.version", "version", errors, semanticVersionPattern);
  validatePluginIcon(input.icon, errors);
  if (input.runtime !== "javascript") addError(errors, "$.runtime", "invalid_runtime", `manifestVersion ${manifestVersion} runtime must be "javascript".`);
  validateString(input.sdkVersion, "$.sdkVersion", "sdkVersion", errors, semanticVersionPattern);
  validateEntryPath(input.entry, errors);
  validateJavascriptPermissions(input.permissions, manifestVersion, errors);
  validateConfigSchema(input.configSchema, errors, manifestVersion);
  validateNetwork(input.network, input.permissions, errors);
  if (manifestVersion === 3) {
    validateAuth(input.auth, input.permissions, errors);
    validateAppVersionBounds(input, errors);
    validateAssets(input.assets, errors);
    validateCardIcon(input.cardIcon, input.assets, errors);
    validateSpriteGridPreviews(input.configSchema, input.assets, errors);
    validatePanels(input.panels, errors);
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, manifest: input as OpenPetsPluginManifest, errors: [] };
}

/** Current runtime policy, separate from schema validation so old packages remain inspectable. */
export function pluginCompatibilityReason(
  plugin: {
    readonly runtime: string;
    readonly manifestVersion?: number;
    readonly sdkVersion?: string;
    readonly minOpenPetsVersion?: string;
    readonly maxOpenPetsVersion?: string;
  },
  appVersion: string,
): string | undefined {
  if (plugin.runtime !== "javascript" || (plugin.manifestVersion !== undefined && plugin.manifestVersion !== 3)) {
    return "This plugin was built for an older OpenPets format and needs an update for OpenPets 5 (SDK 4).";
  }
  if (!plugin.sdkVersion || !semanticVersionPattern.test(plugin.sdkVersion)) {
    return "Plugin must declare a valid OpenPets SDK 4 version.";
  }
  const sdkMajor = Number.parseInt(plugin.sdkVersion.split(".")[0], 10);
  if (sdkMajor < 4) {
    return `This plugin was built for an older OpenPets SDK (${plugin.sdkVersion}) and needs an update for OpenPets 5 (SDK 4).`;
  }
  if (sdkMajor > 4) {
    return `This plugin requires a newer OpenPets SDK (${plugin.sdkVersion}) than this app supports.`;
  }
  const min = plugin.minOpenPetsVersion;
  const max = plugin.maxOpenPetsVersion;
  const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
  if (!min || !stable.test(min) || comparePluginVersions(min, "5.0.0") < 0
      || (max !== undefined && (!stable.test(max) || comparePluginVersions(max, min) < 0))) {
    return "Plugin requires a valid minimum OpenPets version of at least 5.0.0.";
  }
  if (!semanticVersionPattern.test(appVersion)) {
    return "The OpenPets application version is invalid.";
  }
  const appCore = appVersion.split("+")[0].split("-")[0];
  const prereleaseFloor = appVersion.includes("-") && appCore === min;
  if ((!prereleaseFloor && comparePluginVersions(appVersion, min) < 0)
      || (max !== undefined && comparePluginVersions(appVersion, max) > 0)) {
    return "Plugin is incompatible with this OpenPets version.";
  }
  return undefined;
}

/** SemVer precedence, including prereleases; build metadata does not affect ordering. */
export function comparePluginVersions(a: string, b: string): number {
  const splitVersion = (version: string): [string, string | undefined] => {
    const withoutBuild = version.split("+")[0];
    const separator = withoutBuild.indexOf("-");
    return separator < 0 ? [withoutBuild, undefined] : [withoutBuild.slice(0, separator), withoutBuild.slice(separator + 1)];
  };
  const [leftCore, leftPre] = splitVersion(a);
  const [rightCore, rightPre] = splitVersion(b);
  const compareNumeric = (left: string, right: string): number =>
    left.length === right.length ? (left === right ? 0 : left > right ? 1 : -1) : left.length > right.length ? 1 : -1;
  const leftParts = leftCore.split(".");
  const rightParts = rightCore.split(".");
  for (let i = 0; i < 3; i += 1) {
    const result = compareNumeric(leftParts[i] ?? "0", rightParts[i] ?? "0");
    if (result) return result;
  }
  if (leftPre === undefined || rightPre === undefined) return leftPre === rightPre ? 0 : leftPre === undefined ? 1 : -1;
  const leftIds = leftPre.split(".");
  const rightIds = rightPre.split(".");
  for (let i = 0; i < Math.max(leftIds.length, rightIds.length); i += 1) {
    const left = leftIds[i];
    const right = rightIds[i];
    if (left === undefined || right === undefined) return left === right ? 0 : left === undefined ? -1 : 1;
    if (left === right) continue;
    const leftNumeric = /^\d+$/.test(left);
    const rightNumeric = /^\d+$/.test(right);
    if (leftNumeric && rightNumeric) return compareNumeric(left, right);
    if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
    return left > right ? 1 : -1;
  }
  return 0;
}

function validateAppVersionBounds(input: Record<string, unknown>, errors: PluginManifestValidationError[]): void {
  const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
  const minimum = input.minOpenPetsVersion;
  const maximum = input.maxOpenPetsVersion;
  for (const [field, value] of [["minOpenPetsVersion", minimum], ["maxOpenPetsVersion", maximum]] as const) {
    if (value === undefined) continue;
    if (typeof value !== "string" || value.length > 80 || !stableVersion.test(value)) {
      addError(errors, `$.${field}`, "invalid_format", `${field} must be a canonical stable version.`);
    }
  }
  if (typeof minimum !== "string" || typeof maximum !== "string" || minimum.length > 80 || maximum.length > 80 || !stableVersion.test(minimum) || !stableVersion.test(maximum)) return;
  const lower = minimum.split(".");
  const upper = maximum.split(".");
  for (let index = 0; index < 3; index += 1) {
    const left = lower[index];
    const right = upper[index];
    if (left === right) continue;
    if (left.length > right.length || (left.length === right.length && left > right)) {
      addError(errors, "$.maxOpenPetsVersion", "invalid_range", "maxOpenPetsVersion must not be less than minOpenPetsVersion.");
    }
    break;
  }
}

function validateSpriteGridPreviews(schema: unknown, assets: unknown, errors: PluginManifestValidationError[]): void {
  if (!isRecord(schema) || !isRecord(assets) || !isRecord(assets.sprites)) return;
  for (const [fieldName, field] of Object.entries(schema)) {
    if (!isRecord(field) || field.presentation !== "sprite-grid" || !Array.isArray(field.options)) continue;
    for (const [index, option] of field.options.entries()) {
      if (!isRecord(option) || typeof option.previewSprite !== "string" || !Object.prototype.hasOwnProperty.call(assets.sprites, option.previewSprite)) addError(errors, `$.configSchema.${fieldName}.options[${index}].previewSprite`, "invalid_preview_sprite", "sprite-grid options must reference a declared sprite.");
    }
  }
}

function validateJavascriptPermissions(value: unknown, manifestVersion: 2 | 3, errors: PluginManifestValidationError[]): Set<string> {
  const allowed = new Set<string>(manifestVersion === 3 ? javascriptPluginPermissionsV3 : javascriptPluginPermissionsV2);
  const permissions = validatePermissions(value, errors);
  for (const permission of permissions) if (!allowed.has(permission)) addError(errors, "$.permissions", "invalid_permission", `Permission ${permission} is not valid for manifestVersion ${manifestVersion} javascript plugins.`);
  return permissions;
}

function validateRelativeAssetPath(value: unknown, allowedExtensions: readonly string[], path: string, errors: PluginManifestValidationError[]): void {
  if (typeof value !== "string" || value.trim() === "") return addError(errors, path, "invalid_asset_path", "Asset path must be a non-empty string.");
  if (value.startsWith("/") || value.includes("\\") || value.split("/").includes("..") || value.split("/").includes(".")) {
    return addError(errors, path, "invalid_asset_path", "Asset path must be a safe relative path.");
  }
  if (!allowedExtensions.some((extension) => value.toLowerCase().endsWith(extension))) {
    addError(errors, path, "invalid_asset_format", `Asset must end with one of ${allowedExtensions.join(", ")}.`);
  }
}

function validateAssets(value: unknown, errors: PluginManifestValidationError[]): void {
  if (value === undefined) return;
  if (!isRecord(value)) return addError(errors, "$.assets", "invalid_assets", "assets must be an object.");
  rejectUnknownFields(value, new Set(pluginAssetKinds), "$.assets", errors);
  for (const kind of pluginAssetKinds) {
    const group = value[kind];
    if (group === undefined) continue;
    if (!isRecord(group)) { addError(errors, `$.assets.${kind}`, "invalid_assets", `assets.${kind} must be an object.`); continue; }
    const entries = Object.entries(group);
    if (entries.length > 64) addError(errors, `$.assets.${kind}`, "too_many_assets", `assets.${kind} may declare at most 64 entries.`);
    for (const [name, assetValue] of entries) {
      const path = `$.assets.${kind}.${name}`;
      if (!assetNamePattern.test(name)) addError(errors, path, "invalid_asset_name", "Asset names must be simple lowercase identifiers.");
      if (kind !== "sprites") validateRelativeAssetPath(assetValue, pluginAssetExtensions[kind], path, errors);
      else validateSpriteAsset(assetValue, path, errors);
    }
  }
}

function validateSpriteAsset(value: unknown, path: string, errors: PluginManifestValidationError[]): void {
  if (!isRecord(value)) { addError(errors, path, "invalid_sprite", "Sprite assets must declare path and frame metadata."); return; }
  rejectUnknownFields(value, new Set(["path", "frameWidth", "frameHeight", "frames", "durationMs"]), path, errors);
  validateRelativeAssetPath(value.path, pluginAssetExtensions.sprites, `${path}.path`, errors);
  for (const [key, min, max] of [["frameWidth", 32, 512], ["frameHeight", 32, 512], ["frames", 1, 16], ["durationMs", 100, 4000]] as const) {
    if (typeof value[key] !== "number" || !Number.isInteger(value[key]) || value[key] < min || value[key] > max) addError(errors, `${path}.${key}`, "invalid_sprite_metadata", `${key} must be an integer between ${min} and ${max}.`);
  }
}

function validatePanels(value: unknown, errors: PluginManifestValidationError[]): void {
  if (value === undefined) return;
  if (!isRecord(value)) return addError(errors, "$.panels", "invalid_panels", "panels must be an object.");
  const entries = Object.entries(value);
  if (entries.length > 8) addError(errors, "$.panels", "too_many_panels", "panels may declare at most 8 entries.");
  for (const [name, panelPath] of entries) {
    const path = `$.panels.${name}`;
    if (!assetNamePattern.test(name)) addError(errors, path, "invalid_panel_name", "Panel names must be simple lowercase identifiers.");
    validateRelativeAssetPath(panelPath, [".html"], path, errors);
  }
}

function validatePluginIcon(value: unknown, errors: PluginManifestValidationError[]): void {
  if (value === undefined) return;
  if (typeof value !== "string" || !supportedPluginIcons.has(value)) addError(errors, "$.icon", "invalid_icon", "icon must be one of plugin, bell, timer, github, heart, sparkles, coffee, focus, or droplet.");
}

function validateCardIcon(value: unknown, assetsValue: unknown, errors: PluginManifestValidationError[]): void {
  if (value === undefined) return;
  if (typeof value !== "string" || !assetNamePattern.test(value)) {
    addError(errors, "$.cardIcon", "invalid_card_icon", "cardIcon must name a declared assets.icons entry.");
    return;
  }
  const icons = isRecord(assetsValue) && isRecord(assetsValue.icons) ? assetsValue.icons : undefined;
  if (!icons || typeof icons[value] !== "string") {
    addError(errors, "$.cardIcon", "undeclared_card_icon", `cardIcon "${value}" must reference a declared assets.icons entry.`);
  }
}

function validateEntryPath(value: unknown, errors: PluginManifestValidationError[]): void {
  validateString(value, "$.entry", "entry", errors);
  if (typeof value !== "string") return;
  if (value.startsWith("/") || value.includes("\\") || value.split("/").includes("..") || !/\.(?:mjs|js)$/.test(value)) addError(errors, "$.entry", "invalid_entry", "entry must be a relative .js or .mjs path.");
}

/**
 * Manifest-time local/private host detector aligned with runtime `isPrivateIp`
 * (IPv4 only — host grammar rejects IPv6). Full dotted-quad match so
 * `127.0.0.1.attacker.com` is never classified local. localhost is case-insensitive.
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

function validateNetwork(value: unknown, permissionsValue: unknown, errors: PluginManifestValidationError[]): void {
  if (value === undefined) return;
  if (!isRecord(value) || !Array.isArray(value.hosts)) return addError(errors, "$.network.hosts", "invalid_network_hosts", "network.hosts must be an array.");
  rejectUnknownFields(value, new Set(["hosts"]), "$.network", errors);

  const isLocalAllowed = Array.isArray(permissionsValue) && permissionsValue.includes("network:local");

  const seen = new Set<string>();
  value.hosts.forEach((host, index) => {
    const hostname = typeof host === "string" ? host.split(":")[0] : "";
    const isLocalHost = typeof host === "string" && isManifestLocalHostname(hostname);

    if (typeof host !== "string" || !/^[a-z0-9.-]+(?::\d{1,5})?$/i.test(host) || host.includes("*") || host.trim() !== host) {
      addError(errors, `$.network.hosts[${index}]`, "invalid_network_host", "network hosts must be exact host names.");
    } else if (["169.254.169.254", "metadata.google.internal", "169.254.170.2", "fd00:ec2::254"].includes(host.toLowerCase())) {
      addError(errors, `$.network.hosts[${index}]`, "blocked_host", "This host is unconditionally blocked for security reasons.");
    } else if (isLocalHost && !isLocalAllowed) {
      addError(errors, `$.network.hosts[${index}]`, "missing_local_network_permission", 'Local/private network hosts require the "network:local" permission.');
    } else if (isLocalHost && !/:\d{1,5}$/.test(host)) {
      addError(errors, `$.network.hosts[${index}]`, "missing_port", "network:local hosts must include a port (e.g. '127.0.0.1:8765').");
    } else if (seen.has(host)) {
      addError(errors, `$.network.hosts[${index}]`, "duplicate_network_host", "Duplicate network host.");
    }
    seen.add(String(host));
  });
}

function validateAuth(
  value: unknown,
  permissionsValue: unknown,
  errors: PluginManifestValidationError[],
): void {
  if (value === undefined) {
    return;
  }
  if (!isRecord(value)) {
    addError(errors, "$.auth", "invalid_auth", "auth must be an object keyed by OAuth provider.");
    return;
  }

  const hasAuthPermission = Array.isArray(permissionsValue) && permissionsValue.includes("auth");
  if (!hasAuthPermission) {
    addError(errors, "$.auth", "missing_auth_permission", 'Declaring auth scopes requires the "auth" permission.');
  }

  rejectUnknownFields(value, pluginOauthProviderSet, "$.auth", errors);

  const declaredProviders = Object.keys(value).filter((key) => pluginOauthProviderSet.has(key));
  if (declaredProviders.length === 0) {
    addError(errors, "$.auth", "empty_auth", "auth must declare at least one supported OAuth provider.");
    return;
  }

  for (const provider of declaredProviders) {
    const providerPath = `$.auth.${provider}`;
    const providerConfig = value[provider];
    if (!isRecord(providerConfig)) {
      addError(errors, providerPath, "invalid_auth_provider", `auth.${provider} must be an object.`);
      continue;
    }
    rejectUnknownFields(providerConfig, new Set(["scopes"]), providerPath, errors);
    if (!Array.isArray(providerConfig.scopes) || providerConfig.scopes.length === 0) {
      addError(errors, `${providerPath}.scopes`, "invalid_auth_scopes", `auth.${provider}.scopes must be a non-empty array.`);
      continue;
    }
    if (providerConfig.scopes.length > maxPluginOauthScopesPerProvider) {
      addError(
        errors,
        `${providerPath}.scopes`,
        "too_many_auth_scopes",
        `auth.${provider}.scopes may declare at most ${maxPluginOauthScopesPerProvider} scopes.`,
      );
      continue;
    }

    const seen = new Set<string>();
    const typedProvider = provider as PluginOauthProvider;
    providerConfig.scopes.forEach((scope, index) => {
      const scopePath = `${providerPath}.scopes[${index}]`;
      if (!isValidOauthScope(typedProvider, scope)) {
        addError(errors, scopePath, "invalid_auth_scope", `Invalid ${provider} OAuth scope.`);
        return;
      }
      if (seen.has(scope)) {
        addError(errors, scopePath, "duplicate_auth_scope", `Duplicate ${provider} OAuth scope.`);
        return;
      }
      seen.add(scope);
    });
  }
}

function validatePermissions(value: unknown, errors: PluginManifestValidationError[], allowedPermissions: ReadonlySet<string> = pluginPermissionSet): Set<string> {
  const permissions = new Set<string>();
  if (!Array.isArray(value)) {
    addError(errors, "$.permissions", "invalid_permissions", "permissions must be an array.");
    return permissions;
  }
  value.forEach((permission, index) => {
    if (typeof permission !== "string" || !allowedPermissions.has(permission)) {
      addError(errors, `$.permissions[${index}]`, "invalid_permission", `Permission must be one of ${[...allowedPermissions].join(", ")}.`);
      return;
    }
    if (permissions.has(permission)) {
      addError(errors, `$.permissions[${index}]`, "duplicate_permission", `Duplicate permission ${permission}.`);
      return;
    }
    permissions.add(permission);
  });
  return permissions;
}

type ConfigFieldSets = { text: Set<string>; select: Set<string>; number: Set<string>; schema: Record<string, unknown> };

function validateConfigSchema(value: unknown, errors: PluginManifestValidationError[], manifestVersion: 1 | 2 | 3 = 1): ConfigFieldSets {
  const fields: ConfigFieldSets = { text: new Set(), select: new Set(), number: new Set(), schema: isRecord(value) ? value : {} };
  if (value === undefined) return fields;
  if (!isRecord(value)) {
    addError(errors, "$.configSchema", "invalid_config_schema", "configSchema must be an object.");
    return fields;
  }
  const v3OnlyTypes = new Set(["date", "secret", "sound"]);
  for (const [key, field] of Object.entries(value)) {
    const path = `$.configSchema.${key}`;
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(key)) addError(errors, path, "invalid_config_key", "Config field keys must be simple identifiers.");
    if (!isRecord(field)) {
      addError(errors, path, "invalid_config_field", "Config field must be an object.");
      continue;
    }
    rejectUnknownFields(field, configFieldFields, path, errors);
    for (const feature of deferredConfigFeatures) {
      if (Object.prototype.hasOwnProperty.call(field, feature)) addError(errors, `${path}.${feature}`, "deferred_config_feature", `${feature} is deferred and unsupported in v1.`);
    }
    const typeUnsupported = typeof field.type !== "string" || !supportedConfigTypes.has(field.type) || (manifestVersion < 3 && v3OnlyTypes.has(field.type));
    if (typeUnsupported) {
      const code = typeof field.type === "string" && (deferredConfigTypes.has(field.type) || (manifestVersion < 3 && v3OnlyTypes.has(field.type))) ? "deferred_config_type" : "invalid_config_type";
      addError(errors, `${path}.type`, code, "Config field type is not supported for this manifest version.");
    } else {
      validateConfigFieldSemantics(field, path, errors, manifestVersion);
      if (field.type === "number") fields.number.add(key);
      if (field.type === "text") fields.text.add(key);
      if (field.type === "select") fields.select.add(key);
    }
  }
  return fields;
}

function validateConfigFieldSemantics(field: Record<string, unknown>, path: string, errors: PluginManifestValidationError[], manifestVersion: 1 | 2 | 3 = 1): void {
  if (field.label !== undefined) validateString(field.label, `${path}.label`, "label", errors);
  if (field.description !== undefined) validateString(field.description, `${path}.description`, "description", errors);
  if (field.type !== "select" && field.type !== "multiSelect" && field.options !== undefined) addError(errors, `${path}.options`, "invalid_options", "options are only valid for select config fields.");
  if ((field.type === "text" || field.type === "textarea") && field.default !== undefined && typeof field.default !== "string") addError(errors, `${path}.default`, "invalid_default", "Default must be a string.");
  if (field.type === "number" && field.default !== undefined && (typeof field.default !== "number" || !Number.isFinite(field.default))) addError(errors, `${path}.default`, "invalid_default", "Default must be a finite number.");
  if (field.type === "boolean" && field.default !== undefined && typeof field.default !== "boolean") addError(errors, `${path}.default`, "invalid_default", "Default must be a boolean.");
  if (field.type === "time" && field.default !== undefined && (typeof field.default !== "string" || !isValidTime(field.default))) addError(errors, `${path}.default`, "invalid_default", "Default must be HH:mm between 00:00 and 23:59.");
  if (field.type === "date" && field.default !== undefined && (typeof field.default !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(field.default))) addError(errors, `${path}.default`, "invalid_default", "Default must be YYYY-MM-DD.");
  if (field.type === "secret" && field.default !== undefined) addError(errors, `${path}.default`, "invalid_default", "Secret config fields must not declare defaults.");
  if (field.presentation !== undefined && (field.type !== "select" || field.presentation !== "sprite-grid")) addError(errors, `${path}.presentation`, "invalid_presentation", "sprite-grid presentation is only valid for select fields.");
  if (field.type === "select" || field.type === "multiSelect") validateSelectField(field, path, errors);
  if (field.type === "list") {
    if (field.maxItems !== undefined && (typeof field.maxItems !== "number" || !Number.isInteger(field.maxItems) || field.maxItems < 0)) addError(errors, `${path}.maxItems`, "invalid_max_items", "maxItems must be a non-negative integer.");
    if (field.itemSchema !== undefined) validateConfigSchema(field.itemSchema, errors, manifestVersion);
  }
}

function isValidTime(value: string): boolean { const m = /^(\d{2}):(\d{2})$/.exec(value); return !!m && Number(m[1]) <= 23 && Number(m[2]) <= 59; }

function validateSelectField(field: Record<string, unknown>, path: string, errors: PluginManifestValidationError[]): void {
  if (!Array.isArray(field.options) || field.options.length === 0) {
    addError(errors, `${path}.options`, "invalid_options", "select config fields must have non-empty options.");
    return;
  }
  const values = validateOptions(field.options, path, errors);
  if (field.default !== undefined) {
    if (field.type === "multiSelect") {
      if (!Array.isArray(field.default) || field.default.some((item) => typeof item !== "string" || !values.has(item))) addError(errors, `${path}.default`, "invalid_default", "Multi-select default must match option values.");
    } else if (typeof field.default !== "string") addError(errors, `${path}.default`, "invalid_default", "Select default must be a string.");
    else if (!values.has(field.default)) addError(errors, `${path}.default`, "invalid_default", "Select default must match one of the option values.");
  }
}

function validateOptions(value: unknown, path: string, errors: PluginManifestValidationError[]): Set<string> {
  const values = new Set<string>();
  if (!Array.isArray(value)) {
    addError(errors, `${path}.options`, "invalid_options", "options must be an array.");
    return values;
  }
  value.forEach((option, index) => {
    const optionPath = `${path}.options[${index}]`;
    if (!isRecord(option)) return addError(errors, optionPath, "invalid_option", "Option must be an object.");
    rejectUnknownFields(option, configOptionFields, optionPath, errors);
    validateString(option.label, `${optionPath}.label`, "option label", errors);
    validateString(option.value, `${optionPath}.value`, "option value", errors);
    if (option.previewSprite !== undefined && (typeof option.previewSprite !== "string" || !assetNamePattern.test(option.previewSprite))) addError(errors, `${optionPath}.previewSprite`, "invalid_preview_sprite", "previewSprite must be a declared sprite name.");
    if (typeof option.value === "string" && option.value.trim() !== "") {
      if (values.has(option.value)) addError(errors, `${optionPath}.value`, "duplicate_option_value", `Duplicate option value ${option.value}.`);
      values.add(option.value);
    }
  });
  return values;
}

function validateTriggers(value: unknown, permissions: Set<string>, configFields: ConfigFieldSets, errors: PluginManifestValidationError[]): void {
  if (!Array.isArray(value)) return addError(errors, "$.triggers", "invalid_triggers", "triggers must be an array.");
  value.forEach((trigger, index) => {
    const path = `$.triggers[${index}]`;
    if (!isRecord(trigger)) return addError(errors, path, "invalid_trigger", "Trigger must be an object.");
    rejectUnknownFields(trigger, triggerFields, path, errors);
    if (trigger.on !== "timer") addError(errors, `${path}.on`, "invalid_trigger", 'Only timer triggers are supported in v1.');
    requirePermission(permissions, "timer", path, errors);
    validateEveryMinutes(trigger.everyMinutes, configFields.number, `${path}.everyMinutes`, errors);
    if (!Array.isArray(trigger.actions)) return addError(errors, `${path}.actions`, "invalid_actions", "actions must be an array.");
    trigger.actions.forEach((action, actionIndex) => validateAction(action, permissions, configFields, `${path}.actions[${actionIndex}]`, errors));
  });
}

function validateEveryMinutes(value: unknown, numberConfigFields: Set<string>, path: string, errors: PluginManifestValidationError[]): void {
  if (typeof value === "number") {
    if (!Number.isInteger(value) || value < 5) addError(errors, path, "invalid_timer_interval", "Timer interval must be an integer of at least 5 minutes.");
    return;
  }
  if (!isRecord(value) || Object.keys(value).length !== 1 || !Object.prototype.hasOwnProperty.call(value, "config") || typeof value.config !== "string") {
    addError(errors, path, "invalid_timer_interval", "Timer interval must be an integer or { config: string }.");
    return;
  }
  if (!numberConfigFields.has(value.config)) addError(errors, `${path}.config`, "invalid_timer_config_reference", "Timer config reference must point to a number config field.");
}

function validateStringOrConfigRef(value: unknown, allowedFields: Set<string>, path: string, label: string, fieldType: string, errors: PluginManifestValidationError[]): void {
  if (typeof value === "string") return validateString(value, path, label, errors);
  if (!isRecord(value) || Object.keys(value).length !== 1 || !Object.prototype.hasOwnProperty.call(value, "config") || typeof value.config !== "string") {
    addError(errors, path, "invalid_config_reference", `${label} must be a non-empty string or { config: string }.`);
    return;
  }
  if (!allowedFields.has(value.config)) addError(errors, `${path}.config`, "invalid_config_reference", `${label} config reference must point to a ${fieldType} config field.`);
}

function validateReactionSelectReference(schema: Record<string, unknown>, fieldName: string, path: string, errors: PluginManifestValidationError[]): void {
  if (!Object.prototype.hasOwnProperty.call(schema, fieldName)) return;
  const field = schema[fieldName];
  if (!isRecord(field) || field.type !== "select") return;
  const reactions = new Set<string>(allowedReactions);
  if (!Object.prototype.hasOwnProperty.call(field, "default") || typeof field.default !== "string" || !reactions.has(field.default)) {
    addError(errors, `${path}.config`, "invalid_reaction_config_reference", "Reaction select config must have a valid OpenPets reaction default.");
  }
  if (Array.isArray(field.options)) {
    for (const option of field.options) {
      if (isRecord(option) && typeof option.value === "string" && !reactions.has(option.value)) addError(errors, `${path}.config`, "invalid_reaction_config_reference", "Reaction select options must be valid OpenPets reactions.");
    }
  }
}

function validateAction(value: unknown, permissions: Set<string>, configFields: ConfigFieldSets, path: string, errors: PluginManifestValidationError[]): void {
  if (!isRecord(value)) return addError(errors, path, "invalid_action", "Action must be an object.");
  if (value.type === "pet.speak") {
    rejectUnknownFields(value, speakActionFields, path, errors);
    validateStringOrConfigRef(value.message, configFields.text, `${path}.message`, "message", "text", errors);
    requirePermission(permissions, "pet:speak", path, errors);
  } else if (value.type === "pet.react") {
    rejectUnknownFields(value, reactActionFields, path, errors);
    validateStringOrConfigRef(value.reaction, configFields.select, `${path}.reaction`, "reaction", "select", errors);
    if (isRecord(value.reaction) && typeof value.reaction.config === "string" && configFields.select.has(value.reaction.config)) validateReactionSelectReference(configFields.schema, value.reaction.config, `${path}.reaction`, errors);
    requirePermission(permissions, "pet:reaction", path, errors);
  } else {
    addError(errors, `${path}.type`, "invalid_action", "Action type must be pet.speak or pet.react.");
  }
}

function requirePermission(permissions: Set<string>, permission: string, path: string, errors: PluginManifestValidationError[]): void {
  if (!permissions.has(permission)) addError(errors, path, "missing_permission", `Missing required permission ${permission}.`);
}

function rejectUnknownFields(record: Record<string, unknown>, allowed: ReadonlySet<string>, path: string, errors: PluginManifestValidationError[]): void {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) addError(errors, `${path}.${key}`, "unknown_field", `Unknown field ${key}.`);
  }
}

function validateString(value: unknown, path: string, label: string, errors: PluginManifestValidationError[], pattern?: RegExp): void {
  if (typeof value !== "string" || value.trim() === "") return addError(errors, path, "invalid_string", `${label} must be a non-empty string.`);
  if (pattern && !pattern.test(value)) addError(errors, path, "invalid_format", `${label} has an invalid format.`);
}

function addError(errors: PluginManifestValidationError[], path: string, code: string, message: string): void {
  errors.push({ path, code, message });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
