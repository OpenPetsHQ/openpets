import { existsSync, promises as fs } from "node:fs";
import { homedir } from "node:os";
import { basename, extname, isAbsolute, join, relative, resolve } from "node:path";

import type { PluginConfig, PluginConfigValidationError } from "./plugin-config.js";
import { getEffectivePluginConfig } from "./plugin-config.js";
import { t } from "../i18n/index.js";
import { ensureLoaded as ensurePluginLocales, resolvePluginText } from "./plugin-i18n.js";
import { resolveDeclaredAssetPath } from "./plugin-assets.js";
import {
  effectivePluginAuthScopeEntries,
  parseAuthScopeEntry,
  pluginCompatibilityReason,
  type OpenPetsPluginManifest,
  type PluginConfigField,
  type PluginIcon,
  type PluginPermission,
} from "./plugin-manifest.js";
import { readSafePluginManifest } from "./plugin-manifest-reader.js";
import type { PluginCommand, PluginLogLevel, PluginRuntimePublicState, PluginStatus } from "./plugin-sdk-bridge.js";
import type { PluginRuntime } from "./plugin-runtime.js";
import type { PluginOverview } from "./plugin-sdk-overview.js";
import type { PluginSource, PluginStateRecord, PluginUpdateMetadata } from "./plugin-state.js";

export type PluginLogFn = (level: PluginLogLevel, message: string, fields?: Record<string, unknown>) => void;

export type SafePluginRecord = {
  readonly id: string;
  readonly name?: string;
  readonly description?: string;
  readonly version: string;
  readonly icon?: PluginIcon;
  readonly iconDataUrl?: string;
  readonly source: PluginSource;
  readonly teamOwnership?: import("./plugin-state.js").TeamPluginOwnership;
  readonly teamPolicy?: "required" | "optional";
  readonly sourcePath?: string;
  readonly localOverride?: true;
  readonly lastReloadError?: string;
  readonly bundled?: boolean;
  readonly enabled: boolean;
  readonly brokenReason?: string;
  readonly approvedPermissions: readonly PluginPermission[];
  readonly approvedAuthScopes?: readonly string[];
  readonly runtime?: "declarative" | "javascript";
  readonly sdkVersion?: string;
  readonly catalogDisabled?: boolean;
  readonly catalogDeprecated?: boolean;
  readonly catalogStatusReason?: string;
  readonly update?: PluginUpdateMetadata;
  readonly configSchema?: OpenPetsPluginManifest["configSchema"];
  readonly effectiveConfig?: PluginConfig;
  readonly configErrors?: readonly PluginConfigValidationError[];
  /** Host-resolved plugin sprite URLs and animation metadata; never filesystem paths. */
  readonly spritePreviews?: Readonly<Record<string, { readonly url: string; readonly frameWidth: number; readonly frameHeight: number; readonly frames: number; readonly durationMs: number }>>;
  readonly commands?: readonly PluginCommand[];
  readonly status?: PluginStatus;
  readonly readme?: string;
};

export type PluginServiceSnapshot = { readonly plugins: readonly SafePluginRecord[] };
export type SafeCatalogPluginRecord = {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly runtime: "declarative" | "javascript";
  readonly icon?: PluginIcon;
  readonly iconDataUrl?: string;
  readonly sdkVersion?: string;
  readonly permissions: readonly PluginPermission[];
  readonly installed: boolean;
  readonly bundled?: boolean;
  readonly deprecated?: boolean;
  readonly statusReason?: string;
  readonly publisherType?: "official" | "community";
};
export type PluginCatalogSnapshot = { readonly plugins: readonly SafeCatalogPluginRecord[]; readonly error?: string };
export type PluginServiceResult =
  | { readonly ok: true; readonly cancelled?: true; readonly pluginId?: string; readonly snapshot: PluginServiceSnapshot }
  | { readonly ok: false; readonly error: string; readonly snapshot: PluginServiceSnapshot };
export type PluginOverviewActionResult =
  | { readonly ok: true; readonly overview: PluginOverview | null; readonly snapshot: PluginServiceSnapshot }
  | { readonly ok: false; readonly error: string; readonly overview: PluginOverview | null; readonly snapshot: PluginServiceSnapshot };
export type PluginConfigSoundPickResult =
  | { readonly ok: true; readonly sound: { readonly kind: "user-sound"; readonly id: string; readonly name?: string }; readonly snapshot: PluginServiceSnapshot }
  | { readonly ok: true; readonly canceled: true; readonly snapshot: PluginServiceSnapshot }
  | { readonly ok: false; readonly error: string; readonly snapshot: PluginServiceSnapshot };
export type DevPluginLoadResult =
  | { readonly path: string; readonly id?: string; readonly ok: true }
  | { readonly path: string; readonly ok: false; readonly error: string };
export type PluginFolderDialog = (options?: unknown) => Promise<{ readonly canceled: boolean; readonly filePaths: readonly string[] }>;
export type PluginPermissionDialog = (manifest: OpenPetsPluginManifest) => Promise<boolean>;

export interface PluginBackgroundUpdateOptions {
  readonly manual: boolean;
  readonly autoUpdatePlugins: boolean;
  readonly shouldSkipBackoff: (pluginId: string, version: string) => boolean;
  readonly recordFailure: (pluginId: string, version: string, error: string) => void;
  readonly clearFailure: (pluginId: string) => void;
  readonly now: () => number;
}

export function readInstalledPluginManifest(params: {
  readonly record: PluginStateRecord;
  readonly allowedPluginRoots: readonly string[];
  readonly maxManifestBytes?: number;
}): Promise<OpenPetsPluginManifest> {
  return readSafePluginManifest({
    installPath: params.record.installPath,
    manifestPath: params.record.manifestPath,
    allowedPluginRoots: params.allowedPluginRoots.filter((root) => existsSync(root)),
    maxManifestBytes: params.maxManifestBytes,
    expectedId: params.record.id,
    expectedVersion: params.record.version,
  });
}

export async function buildSafePluginRecord(params: {
  readonly record: PluginStateRecord;
  readonly allowedPluginRoots: readonly string[];
  readonly maxManifestBytes?: number;
  readonly currentAppVersion: string;
  readonly getRuntimeState: (id: string) => PluginRuntimePublicState;
}): Promise<SafePluginRecord> {
  const { record, allowedPluginRoots, maxManifestBytes, currentAppVersion, getRuntimeState } = params;
  const base = {
    id: record.id,
    version: record.version,
    source: record.source,
    sourcePath: record.sourcePath,
    localOverride: record.localOverrideOf ? true as const : undefined,
    lastReloadError: record.lastReloadError,
    teamOwnership: record.teamOwnership,
    teamPolicy: record.teamPolicy,
    bundled: record.bundled,
    enabled: record.enabled,
    brokenReason: record.brokenReason,
    approvedPermissions: record.approvedPermissions,
    approvedAuthScopes: record.approvedAuthScopes,
    runtime: record.runtime,
    sdkVersion: record.sdkVersion,
    catalogDisabled: record.catalogDisabled,
    catalogDeprecated: record.catalogDeprecated,
    catalogStatusReason: record.catalogStatusReason,
    update: record.update,
  };
  try {
    const manifest = await readInstalledPluginManifest({ record, allowedPluginRoots, maxManifestBytes });
    const incompatible = pluginCompatibilityReason(manifest, currentAppVersion);
    const config = getEffectivePluginConfig(manifest, record.config);
    const runtimeState = getRuntimeState(record.id);
    await ensurePluginLocales(record.id, record.installPath).catch(() => undefined);
    const localRev = record.source === "local" ? await readManifestMtimeRev(record.manifestPath) : undefined;
    const readme = await readPluginReadme(record.installPath);
    return {
      ...base,
      brokenReason: incompatible ?? sanitizePluginUiMessage(record.brokenReason),
      name: resolvePluginText(record.id, manifest.name) ?? manifest.name,
      description: resolvePluginText(record.id, manifest.description),
      icon: manifest.icon,
      iconDataUrl: await readPluginIconDataUrl(manifest, record.installPath),
      configSchema: resolveConfigSchemaText(record.id, manifest.configSchema),
      effectiveConfig: config.ok ? resolveConfigValueText(record.id, config.config) : undefined,
      configErrors: config.ok ? undefined : config.errors,
      spritePreviews: getSafeSpritePreviews(manifest, localRev),
      commands: runtimeState.commands.map((command) => resolveCommandText(record.id, command)),
      status: runtimeState.status,
      ...(readme ? { readme } : {}),
    };
  } catch (error) {
    return { ...base, brokenReason: sanitizePluginUiMessage(record.brokenReason) ?? safeError(error) };
  }
}

/** Resolve `$t:` references in a command form's field labels and submit label against the owning plugin's catalogs. */
export function resolveCommandFormText(pluginId: string, form: PluginCommand["form"]): PluginCommand["form"] {
  if (!form) return form;
  return {
    ...form,
    submitLabel: resolvePluginText(pluginId, form.submitLabel),
    fields: form.fields.map((field) => ({
      ...field,
      label: resolvePluginText(pluginId, field.label) ?? field.label,
      options: field.options?.map((option) => ({ ...option, label: resolvePluginText(pluginId, option.label) ?? option.label })),
    })),
  };
}

/** Resolve `$t:` references in command titles/descriptions/forms for Control Center snapshots and pet menus. */
export function resolveCommandText(pluginId: string, command: PluginCommand): PluginCommand {
  return {
    ...command,
    title: resolvePluginText(pluginId, command.title) ?? command.title,
    description: resolvePluginText(pluginId, command.description),
    form: resolveCommandFormText(pluginId, command.form),
  };
}

function collapseHomeDir(message: string): string {
  const home = homedir();
  if (!home || home === "/" || home === "\\") return message;
  return message.replaceAll(home, "~");
}

export function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Plugin manifest is unavailable.";
  return collapseHomeDir(message).slice(0, 240) || "Plugin install failed.";
}

export function resolvePermissionDialogManifest(
  manifest: OpenPetsPluginManifest,
  files?: ReadonlyMap<string, Buffer>,
  catalogName?: string,
  catalogDescription?: string,
): OpenPetsPluginManifest {
  const locales = readEnglishLocaleCatalog(files);
  return {
    ...manifest,
    name: catalogName ?? resolveManifestText(manifest.name, locales) ?? manifest.id,
    description: catalogDescription ?? resolveManifestText(manifest.description, locales) ?? manifest.description,
  };
}

function resolveManifestText(value: string | undefined, locales: Record<string, string>): string | undefined {
  if (!value) return undefined;
  if (!value.startsWith("$t:")) return value;
  return locales[value.slice(3)];
}

function readEnglishLocaleCatalog(files?: ReadonlyMap<string, Buffer>): Record<string, string> {
  const bytes = files?.get("locales/en.json");
  if (!bytes) return {};
  try { return flattenLocaleCatalog(JSON.parse(bytes.toString("utf8")) as unknown); }
  catch { return {}; }
}

function flattenLocaleCatalog(value: unknown, prefix = ""): Record<string, string> {
  if (!isRecord(value)) return {};
  const output: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (isRecord(entry)) Object.assign(output, flattenLocaleCatalog(entry, nextKey));
    else if (typeof entry === "string") output[nextKey] = entry;
  }
  return output;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function safeDetailedError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (!message) return safeError(error);
  return collapseHomeDir(message).slice(0, 220);
}

export function safeUrlHost(value: string): string | undefined {
  try { return new URL(value).hostname; }
  catch { return undefined; }
}

const pluginSvgIconDataUrlMaxBytes = 64 * 1024;
const pluginRasterIconDataUrlMaxBytes = 256 * 1024;
const pluginIconDataUrlCache = new Map<string, string>();
const maxPluginIconDataUrlCacheEntries = 128;

function iconMimeForRelPath(relPath: string): { readonly mime: string; readonly maxBytes: number } | undefined {
  const lower = relPath.toLowerCase();
  if (lower.endsWith(".svg")) return { mime: "image/svg+xml", maxBytes: pluginSvgIconDataUrlMaxBytes };
  if (lower.endsWith(".png")) return { mime: "image/png", maxBytes: pluginRasterIconDataUrlMaxBytes };
  if (lower.endsWith(".webp")) return { mime: "image/webp", maxBytes: pluginRasterIconDataUrlMaxBytes };
  return undefined;
}

async function readManifestMtimeRev(manifestPath: string): Promise<string | undefined> {
  try {
    const stat = await fs.stat(manifestPath);
    return String(Math.trunc(stat.mtimeMs));
  } catch {
    return undefined;
  }
}

async function readPluginIconDataUrl(manifest: OpenPetsPluginManifest, installPath: string): Promise<string | undefined> {
  if (manifest.manifestVersion !== 3 || manifest.runtime !== "javascript") return undefined;
  const icons = manifest.assets?.icons ?? {};
  const iconName = choosePluginIconAssetName(manifest.id, manifest.icon, icons, manifest.cardIcon);
  if (!iconName) return undefined;
  const relPath = icons[iconName];
  if (!relPath) return undefined;
  const format = iconMimeForRelPath(relPath);
  if (!format) return undefined;
  try {
    const iconPath = resolveDeclaredAssetPath(manifest, installPath, "icons", iconName);
    const stat = await fs.stat(iconPath);
    if (!stat.isFile() || stat.size <= 0 || stat.size > format.maxBytes) return undefined;
    const cacheKey = `${iconPath}:${stat.size}:${Math.trunc(stat.mtimeMs)}`;
    const cached = pluginIconDataUrlCache.get(cacheKey);
    if (cached) {
      pluginIconDataUrlCache.delete(cacheKey);
      pluginIconDataUrlCache.set(cacheKey, cached);
      return cached;
    }
    const bytes = await fs.readFile(iconPath);
    if (bytes.byteLength <= 0 || bytes.byteLength > format.maxBytes) return undefined;
    const dataUrl = `data:${format.mime};base64,${bytes.toString("base64")}`;
    if (pluginIconDataUrlCache.size >= maxPluginIconDataUrlCacheEntries) {
      const oldest = pluginIconDataUrlCache.keys().next().value;
      if (oldest) pluginIconDataUrlCache.delete(oldest);
    }
    pluginIconDataUrlCache.set(cacheKey, dataUrl);
    return dataUrl;
  } catch {
    return undefined;
  }
}

function choosePluginIconAssetName(
  pluginId: string,
  manifestIcon: PluginIcon | undefined,
  icons: Record<string, string>,
  cardIcon?: string,
): string | undefined {
  if (cardIcon && typeof icons[cardIcon] === "string" && iconMimeForRelPath(icons[cardIcon])) {
    return cardIcon;
  }
  const names = Object.keys(icons)
    .filter((name) => typeof icons[name] === "string" && iconMimeForRelPath(icons[name]) !== undefined)
    .sort((a, b) => a.localeCompare(b));
  if (names.length === 0) return undefined;
  if (names.length === 1) return names[0];
  const tail = pluginId.split(".").at(-1)?.toLowerCase();
  const manifestIconName = manifestIcon?.toLowerCase();
  return names.find((name) => name.toLowerCase() === tail)
    ?? names.find((name) => name.toLowerCase() === manifestIconName)
    ?? names.find((name) => tail && name.toLowerCase().includes(tail))
    ?? names.find((name) => manifestIconName && name.toLowerCase().includes(manifestIconName))
    ?? names[0];
}

export function safeSoundError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Plugin sound import failed.";
  if (/format is not supported|unsupported format|unsupported audio/i.test(message)) return "Plugin sound format is not supported.";
  if (/too large|size/i.test(message)) return "Plugin sound file is too large.";
  if (/missing|not found|ENOENT/i.test(message)) return "Plugin sound file is missing.";
  if (/permission|EACCES|EPERM/i.test(message)) return "Plugin sound file cannot be read.";
  return collapseHomeDir(message).slice(0, 160) || "Plugin sound import failed.";
}

export function safeCommandError(error: unknown, pluginId: string): string {
  const message = error instanceof Error ? error.message : "Plugin command failed.";
  const resolved = message.replace(
    /\$t:([A-Za-z0-9._:-]+)/g,
    (_match, key: string) => resolvePluginText(pluginId, `$t:${key}`) ?? key,
  );
  return collapseHomeDir(resolved).slice(0, 180) || "Plugin command failed.";
}

function sanitizePluginUiMessage(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return collapseHomeDir(value);
}

/** Resolve `$t:` references in a config field's display strings (label/description/options/nested itemSchema). */
function resolveConfigFieldText(pluginId: string, field: PluginConfigField): PluginConfigField {
  return {
    ...field,
    label: resolvePluginText(pluginId, field.label),
    description: resolvePluginText(pluginId, field.description),
    options: field.options?.map((option) => ({ ...option, label: resolvePluginText(pluginId, option.label) ?? option.label })),
    itemSchema: field.itemSchema ? Object.fromEntries(Object.entries(field.itemSchema).map(([key, sub]) => [key, resolveConfigFieldText(pluginId, sub)])) : field.itemSchema,
  };
}

function resolveConfigValueText(pluginId: string, config: PluginConfig): PluginConfig {
  return Object.fromEntries(Object.entries(config).map(([key, value]) => [key, typeof value === "string" ? resolvePluginText(pluginId, value) ?? value : value]));
}

/** Walk a manifest's `configSchema`, resolving every `$t:` display string against the plugin's catalogs. */
function resolveConfigSchemaText(pluginId: string, schema: OpenPetsPluginManifest["configSchema"]): OpenPetsPluginManifest["configSchema"] {
  if (!schema) return schema;
  return Object.fromEntries(Object.entries(schema).map(([key, field]) => [key, resolveConfigFieldText(pluginId, field)]));
}

export function getSafeSpritePreviews(manifest: OpenPetsPluginManifest, cacheBustRev?: string): SafePluginRecord["spritePreviews"] {
  if (manifest.runtime !== "javascript" || manifest.manifestVersion !== 3) return undefined;
  const revQuery = cacheBustRev ? `&rev=${encodeURIComponent(cacheBustRev)}` : "";
  return Object.fromEntries(Object.entries(manifest.assets?.sprites ?? {}).map(([name, sprite]) => [name, {
    url: `openpets-plugin-asset://${encodeURIComponent(manifest.id)}/sprites/${encodeURIComponent(name)}?v=${encodeURIComponent(manifest.version)}${revQuery}`,
    frameWidth: sprite.frameWidth,
    frameHeight: sprite.frameHeight,
    frames: sprite.frames,
    durationMs: sprite.durationMs,
  }]));
}

export function isPermissionSubset(next: readonly PluginPermission[], approved: readonly PluginPermission[]): boolean {
  const approvedSet = new Set(approved);
  return next.every((permission) => approvedSet.has(permission));
}

export function isStringSubset(next: readonly string[], approved: readonly string[]): boolean {
  const approvedSet = new Set(approved);
  return next.every((value) => approvedSet.has(value));
}

export function isUnderPath(child: string, parent: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export function isMissingPluginInstall(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "ENOENT";
}

export function isExpectedMissingPluginInstallPath(userDataPath: string, id: string, installPath: string, source: PluginSource): boolean {
  const root = resolve(userDataPath, source === "catalog" ? "plugins" : "plugins-dev");
  return resolve(installPath) === resolve(root, id);
}

export async function ensureRealDirectory(path: string): Promise<void> {
  await fs.mkdir(path, { recursive: true });
  const stat = await fs.lstat(path);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Plugin directory is invalid.");
}

export async function replaceInstallDirectory(root: string, installPath: string, tempPath: string): Promise<void> {
  const backupPath = join(root, `.bak-bundled-${process.pid}-${Date.now()}`);
  let hadExisting = false;
  try {
    await ensureRealDirectory(tempPath);
    try { await ensureRealDirectory(installPath); hadExisting = true; }
    catch (error) { if (getErrorCode(error) !== "ENOENT") throw error; }
    if (hadExisting) await fs.rename(installPath, backupPath);
    await fs.rename(tempPath, installPath);
    await fs.rm(backupPath, { recursive: true, force: true });
  } catch (error) {
    await fs.rm(installPath, { recursive: true, force: true }).catch(() => undefined);
    if (hadExisting) await fs.rename(backupPath, installPath).catch(() => undefined);
    throw error;
  }
}

export function getErrorCode(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error ? (error as { code?: unknown }).code : undefined;
}

export function isEntryDisabled(entry: object): boolean {
  return "disabled" in entry && entry.disabled === true;
}

export function isEntryDeprecated(entry: object): boolean {
  return "deprecated" in entry && entry.deprecated === true;
}

export function getStatusReason(entry: object): string | undefined {
  return "statusReason" in entry && typeof entry.statusReason === "string" ? entry.statusReason : undefined;
}

export function getSdkVersion(entry: object): string | undefined {
  return "sdkVersion" in entry && typeof entry.sdkVersion === "string" ? entry.sdkVersion : undefined;
}

function isLocalNetworkHost(host: string): boolean {
  if (typeof host !== "string") return false;
  const hostname = host.split(":")[0]?.toLowerCase() ?? "";
  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "::1") return true;
  const parts = hostname.split(".");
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

/** Plain-language summary of the access worth knowing about before a plugin runs. */
export function formatPluginAccessSummary(manifest: OpenPetsPluginManifest): string {
  const permissions = new Set<PluginPermission>(manifest.permissions);
  const hosts = "network" in manifest ? manifest.network?.hosts ?? [] : [];
  const localHosts = hosts.filter((host) => isLocalNetworkHost(host));
  const remoteHosts = hosts.filter((host) => !isLocalNetworkHost(host));
  const lines: string[] = [];

  if (remoteHosts.length > 0) lines.push(t("plugins.access.hosts", { hosts: remoteHosts.join(", ") }));
  if (localHosts.length > 0) lines.push(t("plugins.access.localHosts", { hosts: localHosts.join(", ") }));
  if (hosts.length > 0 && permissions.has("network:write")) lines.push(t("plugins.access.networkWrite"));
  for (const [provider, scopes] of authScopesByProvider(manifest)) {
    lines.push(t("plugins.access.signIn", { provider, scopes: scopes.join(", ") }));
  }
  if (permissions.has("system:openExternal")) lines.push(t("plugins.access.openExternal"));
  if (permissions.has("voice:listen")) lines.push(t("plugins.access.microphone"));
  if (permissions.has("clipboard")) lines.push(t("plugins.access.clipboard"));
  if (permissions.has("files")) lines.push(t("plugins.access.files"));
  if (permissions.has("ai")) lines.push(t("plugins.access.ai"));

  if (lines.length === 0) return t("plugins.access.none");
  return lines.map((line) => `• ${line}`).join("\n");
}

function authScopesByProvider(manifest: OpenPetsPluginManifest): Map<string, string[]> {
  const scopesByProvider = new Map<string, string[]>();
  for (const entry of effectivePluginAuthScopeEntries(manifest) ?? []) {
    const parsed = parseAuthScopeEntry(entry);
    if (!parsed) continue;
    const provider = parsed.provider.charAt(0).toUpperCase() + parsed.provider.slice(1);
    scopesByProvider.set(provider, [...(scopesByProvider.get(provider) ?? []), parsed.scope]);
  }
  return scopesByProvider;
}

const maxPluginReadmeBytes = 32 * 1024;

export type PluginCommandMenuItem = {
  readonly pluginId: string;
  readonly pluginName: string;
  readonly pluginIconDataUrl?: string;
  readonly commandId: string;
  readonly commandTitle: string;
  readonly form?: PluginCommand["form"];
  readonly placement?: "top" | "submenu";
  readonly priority?: number;
  readonly featured?: boolean;
};

export type PluginDynamicMenuItem = {
  readonly pluginId: string;
  readonly pluginName: string;
  readonly pluginIconDataUrl?: string;
  readonly itemId: string;
  readonly title: string;
  readonly enabled?: boolean;
  readonly checked?: boolean;
};

export function buildDefaultPetPluginCommands(
  records: ReadonlyArray<{
    readonly id: string;
    readonly name?: string;
    readonly enabled: boolean;
    readonly brokenReason?: string;
    readonly iconDataUrl?: string;
    readonly commands?: ReadonlyArray<PluginCommand>;
  }>,
  resolveText: (pluginId: string, text: string | undefined) => string | undefined,
  maxPlugins = Number.POSITIVE_INFINITY,
  maxCommandsPerPlugin = 8,
): PluginCommandMenuItem[] {
  return records
    .filter((plugin) => plugin.enabled && !plugin.brokenReason && plugin.commands && plugin.commands.length > 0)
    .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id) || a.id.localeCompare(b.id))
    .slice(0, maxPlugins)
    .flatMap((plugin) => [...(plugin.commands ?? [])].slice(0, maxCommandsPerPlugin).map((command) => ({
      pluginId: plugin.id,
      pluginName: resolveText(plugin.id, plugin.name) ?? plugin.id,
      pluginIconDataUrl: plugin.iconDataUrl,
      commandId: command.id,
      commandTitle: command.title,
      form: command.form,
      placement: command.placement,
      priority: command.priority,
      featured: command.featured,
    })));
}

export function buildDefaultPetPluginMenuItems(
  records: ReadonlyArray<{
    readonly id: string;
    readonly name?: string;
    readonly enabled: boolean;
    readonly brokenReason?: string;
    readonly iconDataUrl?: string;
  }>,
  runtime: Pick<PluginRuntime, "getPluginState">,
  resolveText: (pluginId: string, text: string | undefined) => string | undefined,
  maxPlugins = Number.POSITIVE_INFINITY,
  maxItemsPerPlugin = 8,
): PluginDynamicMenuItem[] {
  return records
    .filter((plugin) => plugin.enabled && !plugin.brokenReason)
    .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id) || a.id.localeCompare(b.id))
    .slice(0, maxPlugins)
    .flatMap((plugin) => {
      const items = runtime.getPluginState(plugin.id).menuItems ?? [];
      return [...items].slice(0, maxItemsPerPlugin).map((item) => ({
        pluginId: plugin.id,
        pluginName: resolveText(plugin.id, plugin.name) ?? plugin.id,
        pluginIconDataUrl: plugin.iconDataUrl,
        itemId: item.id,
        title: resolveText(plugin.id, item.title) ?? item.title,
        enabled: item.enabled,
        checked: item.checked,
      }));
    });
}

export async function pickPluginConfigSound(params: {
  readonly id: string;
  readonly stateStore: { getRecord(id: string): PluginStateRecord | undefined };
  readonly readManifest: (record: PluginStateRecord) => Promise<OpenPetsPluginManifest>;
  readonly importer?: (pluginId: string, selectedPath: string) => Promise<{ readonly kind: "user-sound"; readonly id: string; readonly name?: string }>;
  readonly picker?: PluginFolderDialog;
  readonly getSnapshot: () => Promise<PluginServiceSnapshot>;
  readonly soundError: (error: string) => Promise<PluginConfigSoundPickResult>;
  readonly log: PluginLogFn;
}): Promise<PluginConfigSoundPickResult> {
  const { id, stateStore, readManifest, importer, picker, getSnapshot, soundError, log } = params;
  log("debug", "Plugin config sound pick requested.", { pluginId: id });
  const record = stateStore.getRecord(id);
  if (!record) {
    log("warn", "Plugin config sound pick unavailable.", { pluginId: id, reason: "not-installed" });
    return soundError("Plugin is not installed.");
  }
  let manifest: OpenPetsPluginManifest;
  try {
    manifest = await readManifest(record);
  } catch {
    log("warn", "Plugin config sound pick unavailable.", { pluginId: id, reason: "manifest-unavailable" });
    return soundError("Plugin manifest is unavailable.");
  }
  if (!Object.values(manifest.configSchema ?? {}).some((field) => field.type === "sound")) {
    log("warn", "Plugin config sound pick unavailable.", { pluginId: id, reason: "no-sound-field" });
    return soundError("Plugin does not declare a sound config field.");
  }
  if (!importer) {
    log("warn", "Plugin config sound pick unavailable.", { pluginId: id, reason: "importer-unavailable" });
    return soundError("Plugin sound import is unavailable.");
  }
  if (!picker) {
    log("warn", "Plugin config sound pick unavailable.", { pluginId: id, reason: "picker-unavailable" });
    return soundError("Plugin sound picker is unavailable.");
  }
  log("debug", "Plugin config sound picker opened.", { pluginId: id });
  const selection = await picker({ properties: ["openFile"], filters: [{ name: "Audio", extensions: ["ogg", "mp3", "wav"] }] });
  if (selection.canceled || selection.filePaths.length === 0) {
    log("debug", "Plugin config sound pick canceled.", { pluginId: id, canceled: true });
    return { ok: true, canceled: true, snapshot: await getSnapshot() };
  }
  const selectedPath = selection.filePaths[0] ?? "";
  const selectedFields: Record<string, unknown> = { pluginId: id, basename: basename(selectedPath), ext: extname(selectedPath).toLowerCase() };
  try {
    selectedFields.sizeBytes = (await fs.stat(selectedPath)).size;
  } catch {
    selectedFields.reason = "stat-unavailable";
  }
  log("debug", "Plugin config sound file selected.", selectedFields);
  try {
    const sound = await importer(record.id, selectedPath);
    log("info", "Plugin config sound import succeeded.", { pluginId: id, soundId: sound.id, name: sound.name });
    return { ok: true, sound, snapshot: await getSnapshot() };
  } catch (error) {
    const reason = safeSoundError(error);
    log("warn", "Plugin config sound import failed.", { pluginId: id, reason });
    return soundError(reason);
  }
}

async function readPluginReadme(installPath: string): Promise<string | undefined> {
  const readmePath = join(installPath, "README.md");
  try {
    const stat = await fs.lstat(readmePath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size === 0 || stat.size > maxPluginReadmeBytes) {
      return undefined;
    }
    const content = (await fs.readFile(readmePath, "utf8")).trim();
    return content || undefined;
  } catch {
    return undefined;
  }
}
