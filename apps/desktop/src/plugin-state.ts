import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { canonicalizePluginPermissions, type KnownPluginRuntime, type PluginPermission } from "./plugin-manifest.js";

export const openPetsPluginStateFileName = "openpets-plugin-state.json";

export type PluginSource = "catalog" | "local" | "team";

export type TeamPluginOwnership = {
  readonly organizationId: string;
  readonly itemId: string;
  readonly artifactVersionId: string;
  readonly releaseId: string;
};

export type TeamPluginPendingApproval = {
  readonly permissions: readonly PluginPermission[];
  readonly networkHosts: readonly string[];
  readonly authScopes?: readonly string[];
  readonly previousEnabled?: boolean;
};

export type PluginPendingApprovalUpdate = {
  readonly version: string;
  readonly addedPermissions: readonly PluginPermission[];
  readonly addedNetworkHosts: readonly string[];
  readonly addedAuthScopes?: readonly string[];
  readonly detectedAt?: string;
};

export type PluginUpdateMetadata = {
  readonly availableVersion?: string;
  readonly checkedAt?: string;
  readonly catalogUrl?: string;
  readonly pendingApproval?: PluginPendingApprovalUpdate;
};

export type LocalPluginOverrideTarget = {
  readonly source: "catalog";
  readonly version: string;
  readonly installPath: string;
  readonly manifestPath: string;
  readonly bundled?: boolean;
  readonly manifestVersion?: 1 | 2 | 3;
  readonly runtime?: KnownPluginRuntime;
  readonly sdkVersion?: string;
  readonly approvedPermissions: readonly PluginPermission[];
  readonly approvedNetworkHosts?: readonly string[];
  readonly approvedAuthScopes?: readonly string[];
  readonly catalogDisabled?: boolean;
  readonly catalogDeprecated?: boolean;
  readonly catalogStatusReason?: string;
};

export type PluginStateRecord = {
  readonly id: string;
  readonly version: string;
  readonly manifestPath: string;
  readonly installPath: string;
  readonly source: PluginSource;
  readonly teamOwnership?: TeamPluginOwnership;
  readonly teamPolicy?: "required" | "optional";
  readonly teamPendingApproval?: TeamPluginPendingApproval;
  readonly teamApprovalToken?: string;
  readonly sourcePath?: string;
  readonly loadedFromDevRoot?: boolean;
  readonly localOverrideOf?: LocalPluginOverrideTarget;
  readonly lastReloadError?: string;
  readonly bundled?: boolean;
  readonly manifestVersion?: 1 | 2 | 3;
  readonly runtime?: KnownPluginRuntime;
  readonly sdkVersion?: string;
  readonly enabled: boolean;
  readonly approvedPermissions: readonly PluginPermission[];
  readonly approvedNetworkHosts?: readonly string[];
  readonly approvedAuthScopes?: readonly string[];
  readonly config: Record<string, unknown>;
  readonly brokenReason?: string;
  readonly catalogDisabled?: boolean;
  readonly catalogDeprecated?: boolean;
  readonly catalogStatusReason?: string;
  readonly update?: PluginUpdateMetadata;
};

export type OpenPetsPluginStateV1 = {
  readonly version: 1;
  readonly plugins: Record<string, PluginStateRecord>;
  readonly initialStarterSeedingComplete?: true;
};

export type PluginStateStoreOptions =
  | { readonly userDataPath: string; readonly statePath?: never }
  | { readonly statePath: string; readonly userDataPath?: never };

export class PluginStateStore {
  readonly statePath: string;
  #state: OpenPetsPluginStateV1 | null = null;

  constructor(options: PluginStateStoreOptions) {
    this.statePath = options.statePath ?? join(options.userDataPath, openPetsPluginStateFileName);
  }

  initialize(): OpenPetsPluginStateV1 {
    const state = normalizePluginState(readPluginStateFile(this.statePath));
    this.#commit(state);
    return this.snapshot();
  }

  read(): OpenPetsPluginStateV1 {
    const state = normalizePluginState(readPluginStateFile(this.statePath));
    this.#state = state;
    return this.snapshot();
  }

  listRecords(): PluginStateRecord[] {
    return Object.values(this.#getState().plugins).map(cloneRecord).sort((a, b) => a.id.localeCompare(b.id));
  }

  getRecord(id: string): PluginStateRecord | undefined {
    const record = this.#getState().plugins[id];
    return record ? cloneRecord(record) : undefined;
  }

  upsertRecord(record: PluginStateRecord): PluginStateRecord {
    const normalized = normalizePluginRecordForApi(record);
    const state = this.#getState();
    this.#commit({ ...state, plugins: { ...state.plugins, [normalized.id]: normalized } });
    return cloneRecord(normalized);
  }

  removeRecord(id: string): OpenPetsPluginStateV1 {
    const state = this.#getState();
    const plugins = { ...state.plugins };
    delete plugins[id];
    this.#commit({ ...state, plugins });
    return this.snapshot();
  }

  setEnabled(id: string, enabled: boolean): PluginStateRecord {
    return this.#updateRecord(id, { enabled });
  }

  updateConfig(id: string, patch: Record<string, unknown>): PluginStateRecord {
    if (!isPlainRecord(patch)) throw new Error("Plugin config patch must be an object.");
    assertJsonCompatibleConfigObject(patch);
    const existing = this.#requireRecord(id);
    return this.#replaceRecord({ ...existing, config: { ...existing.config, ...cloneJsonObject(patch) } });
  }

  replaceConfig(id: string, config: Record<string, unknown>): PluginStateRecord {
    if (!isPlainRecord(config)) throw new Error("Plugin config replacement must be an object.");
    assertJsonCompatibleConfigObject(config);
    const existing = this.#requireRecord(id);
    return this.#replaceRecord({ ...existing, config: cloneJsonObject(config) });
  }

  setBrokenReason(id: string, brokenReason: string): PluginStateRecord {
    if (brokenReason.trim() === "") throw new Error("Plugin broken reason must be a non-empty string.");
    return this.#updateRecord(id, { brokenReason });
  }

  clearBrokenReason(id: string): PluginStateRecord {
    const existing = this.#requireRecord(id);
    const { brokenReason: _brokenReason, ...record } = existing;
    return this.#replaceRecord(record);
  }

  snapshot(): OpenPetsPluginStateV1 {
    return cloneState(this.#getState());
  }

  markInitialStarterSeedingComplete(): void {
    this.#commit({ ...this.#getState(), initialStarterSeedingComplete: true });
  }

  #updateRecord(id: string, patch: Partial<PluginStateRecord>): PluginStateRecord {
    return this.#replaceRecord({ ...this.#requireRecord(id), ...patch });
  }

  #replaceRecord(record: PluginStateRecord): PluginStateRecord {
    const normalized = normalizePluginRecordForApi(record);
    const state = this.#getState();
    this.#commit({ ...state, plugins: { ...state.plugins, [normalized.id]: normalized } });
    return cloneRecord(normalized);
  }

  #requireRecord(id: string): PluginStateRecord {
    const record = this.#getState().plugins[id];
    if (!record) throw new Error(`Plugin is not installed: ${id}`);
    return record;
  }

  #getState(): OpenPetsPluginStateV1 {
    if (!this.#state) throw new Error("OpenPets plugin state has not been initialized.");
    return this.#state;
  }

  #commit(state: OpenPetsPluginStateV1): void {
    writePluginStateToDisk(this.statePath, state);
    this.#state = state;
  }
}

export function initializePluginState(options: PluginStateStoreOptions): PluginStateStore {
  const store = new PluginStateStore(options);
  store.initialize();
  return store;
}

function readPluginStateFile(path: string): unknown {
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch (error) {
    console.error(`Failed to read OpenPets plugin state from ${path}; using defaults.`, error);
    return undefined;
  }
}

function normalizePluginState(value: unknown): OpenPetsPluginStateV1 {
  const plugins: Record<string, PluginStateRecord> = {};
  if (isPlainRecord(value) && isPlainRecord(value.plugins)) {
    for (const [id, record] of Object.entries(value.plugins)) {
      const normalized = normalizePluginRecordFromDisk(id, record);
      if (normalized) plugins[normalized.id] = normalized;
    }
  }
  return {
    version: 1,
    plugins,
    ...(isPlainRecord(value) && value.initialStarterSeedingComplete === true
      ? { initialStarterSeedingComplete: true as const }
      : {}),
  };
}

function normalizePluginRecordFromDisk(key: string, value: unknown): PluginStateRecord | null {
  if (!isPlainRecord(value) || value.id !== key) return null;
  if (!isNonEmptyString(value.id) || !isNonEmptyString(value.version) || !isNonEmptyString(value.manifestPath) || !isNonEmptyString(value.installPath)) return null;
  if (value.source !== "catalog" && value.source !== "local" && value.source !== "team") return null;
  if (
    value.source === "team"
    && value.teamPolicy !== "required"
    && value.teamPolicy !== "optional"
  ) {
    return null;
  }
  if (typeof value.enabled !== "boolean" || !isPlainRecord(value.config)) return null;
  let approvedPermissions: readonly PluginPermission[];
  try {
    approvedPermissions = canonicalizePermissions(value.approvedPermissions);
  } catch {
    return null;
  }
  try {
    const teamOwnership = value.source === "team"
      ? normalizeTeamOwnership(value.teamOwnership)
      : undefined;
    if (value.source === "team" && !teamOwnership) return null;
    const teamPendingApproval = value.source === "team"
      ? normalizeTeamPendingApproval(value.teamPendingApproval)
      : undefined;
    return omitUndefined({
      id: value.id,
      version: value.version,
      manifestPath: value.manifestPath,
      installPath: value.installPath,
      source: value.source,
      sourcePath: value.source === "local" && isNonEmptyString(value.sourcePath) ? value.sourcePath : undefined,
      loadedFromDevRoot: value.source === "local" && value.loadedFromDevRoot === true ? true : undefined,
      localOverrideOf: value.source === "local" ? normalizeLocalOverrideTarget(value.localOverrideOf) : undefined,
      lastReloadError: value.source === "local" && isNonEmptyString(value.lastReloadError) ? value.lastReloadError : undefined,
      teamOwnership,
      teamPolicy: value.source === "team"
        && (value.teamPolicy === "required" || value.teamPolicy === "optional")
        ? value.teamPolicy
        : undefined,
      teamPendingApproval,
      teamApprovalToken: value.source === "team" && isApprovalToken(value.teamApprovalToken)
        ? value.teamApprovalToken
        : undefined,
      bundled: value.bundled === true ? true : undefined,
      manifestVersion: value.manifestVersion === 1 || value.manifestVersion === 2 || value.manifestVersion === 3 ? value.manifestVersion : undefined,
      runtime: value.runtime === "declarative" || value.runtime === "javascript" ? value.runtime : undefined,
      sdkVersion: isNonEmptyString(value.sdkVersion) ? value.sdkVersion : undefined,
      enabled: value.enabled,
      approvedPermissions,
      approvedNetworkHosts: normalizeStringArray(value.approvedNetworkHosts),
      approvedAuthScopes: normalizeApprovedAuthScopes(value.approvedAuthScopes),
      config: normalizeConfigObjectFromDisk(value.config),
      brokenReason: isNonEmptyString(value.brokenReason) ? value.brokenReason : undefined,
      catalogDisabled: typeof value.catalogDisabled === "boolean" ? value.catalogDisabled : undefined,
      catalogDeprecated: typeof value.catalogDeprecated === "boolean" ? value.catalogDeprecated : undefined,
      catalogStatusReason: isNonEmptyString(value.catalogStatusReason) ? value.catalogStatusReason : undefined,
      update: normalizeUpdateMetadata(value.update),
    }) as PluginStateRecord;
  } catch {
    return null;
  }
}

function normalizePluginRecordForApi(record: PluginStateRecord): PluginStateRecord {
  if (!isPlainRecord(record) || record.id.trim() === "" || record.version.trim() === "" || record.manifestPath.trim() === "" || record.installPath.trim() === "") throw new Error("Invalid plugin state record.");
  if (record.source !== "catalog" && record.source !== "local" && record.source !== "team") throw new Error("Invalid plugin state record.");
  if (
    record.source === "team"
    && record.teamPolicy !== "required"
    && record.teamPolicy !== "optional"
  ) {
    throw new Error("Invalid Team plugin policy.");
  }
  if (typeof record.enabled !== "boolean" || !isPlainRecord(record.config)) throw new Error("Invalid plugin state record.");
  assertJsonCompatibleConfigObject(record.config);
  const teamOwnership = record.source === "team"
    ? normalizeTeamOwnership(record.teamOwnership)
    : undefined;
  if (record.source === "team" && !teamOwnership) {
    throw new Error("Team plugin ownership is required.");
  }
  const teamPendingApproval = record.source === "team"
    ? normalizeTeamPendingApproval(record.teamPendingApproval)
    : undefined;
  return omitUndefined({
    id: record.id,
    version: record.version,
    manifestPath: record.manifestPath,
    installPath: record.installPath,
    source: record.source,
    sourcePath: record.source === "local" && isNonEmptyString(record.sourcePath) ? record.sourcePath : undefined,
    loadedFromDevRoot: record.source === "local" && record.loadedFromDevRoot === true ? true : undefined,
    localOverrideOf: record.source === "local" ? normalizeLocalOverrideTarget(record.localOverrideOf) : undefined,
    lastReloadError: record.source === "local" && isNonEmptyString(record.lastReloadError) ? record.lastReloadError : undefined,
    teamOwnership,
    teamPolicy: record.source === "team" ? record.teamPolicy : undefined,
    teamPendingApproval,
    teamApprovalToken: record.source === "team" && isApprovalToken(record.teamApprovalToken)
      ? record.teamApprovalToken
      : undefined,
    bundled: record.bundled === true ? true : undefined,
    manifestVersion: record.manifestVersion === 1 || record.manifestVersion === 2 || record.manifestVersion === 3 ? record.manifestVersion : undefined,
    runtime: record.runtime === "declarative" || record.runtime === "javascript" ? record.runtime : undefined,
    sdkVersion: isNonEmptyString(record.sdkVersion) ? record.sdkVersion : undefined,
    enabled: record.enabled,
    approvedPermissions: canonicalizePermissions(record.approvedPermissions),
    approvedNetworkHosts: normalizeStringArray(record.approvedNetworkHosts),
    approvedAuthScopes: normalizeApprovedAuthScopes(record.approvedAuthScopes),
    config: cloneJsonObject(record.config),
    brokenReason: isNonEmptyString(record.brokenReason) ? record.brokenReason : undefined,
    catalogDisabled: typeof record.catalogDisabled === "boolean" ? record.catalogDisabled : undefined,
    catalogDeprecated: typeof record.catalogDeprecated === "boolean" ? record.catalogDeprecated : undefined,
    catalogStatusReason: isNonEmptyString(record.catalogStatusReason) ? record.catalogStatusReason : undefined,
    update: normalizeUpdateMetadata(record.update),
  });
}

function omitUndefined<T extends Record<string, unknown>>(record: T): T {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined)) as T;
}

function normalizeStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const hosts = value.filter((item): item is string => isNonEmptyString(item));
  return hosts.length > 0 ? Array.from(new Set(hosts)) : undefined;
}

/**
 * Preserve an explicit empty `approvedAuthScopes` array so a plugin with zero
 * approved scopes is never misclassified as a pre-existing legacy record.
 */
function normalizeApprovedAuthScopes(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const scopes = value.filter((item): item is string => isNonEmptyString(item));
  return Array.from(new Set(scopes));
}

function canonicalizePermissions(value: unknown): PluginPermission[] {
  try {
    return canonicalizePluginPermissions(value);
  } catch (error) {
    const message = error instanceof Error ? error.message.replace("Plugin permissions", "Plugin approved permissions") : "Invalid plugin approved permissions.";
    throw new Error(message);
  }
}

function normalizeConfigObjectFromDisk(value: Record<string, unknown>): Record<string, unknown> {
  assertJsonCompatibleConfigObject(value);
  return cloneJsonObject(value);
}

function assertJsonCompatibleConfigObject(value: Record<string, unknown>): true {
  assertJsonCompatibleValue(value, "config");
  return true;
}

function assertJsonCompatibleValue(value: unknown, path: string): void {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`Plugin config value at ${path} must be JSON-compatible.`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertJsonCompatibleValue(item, `${path}[${index}]`));
    return;
  }
  if (isPlainRecord(value)) {
    for (const [key, item] of Object.entries(value)) assertJsonCompatibleValue(item, `${path}.${key}`);
    return;
  }
  throw new Error(`Plugin config value at ${path} must be JSON-compatible.`);
}

function normalizeUpdateMetadata(value: unknown): PluginUpdateMetadata | undefined {
  if (!isPlainRecord(value)) return undefined;
  const pendingApproval = normalizePendingApprovalUpdate(value.pendingApproval);
  const update = omitUndefined({
    availableVersion: isNonEmptyString(value.availableVersion) ? value.availableVersion : undefined,
    checkedAt: isNonEmptyString(value.checkedAt) ? value.checkedAt : undefined,
    catalogUrl: isNonEmptyString(value.catalogUrl) ? value.catalogUrl : undefined,
    pendingApproval,
  }) as PluginUpdateMetadata;
  return update.availableVersion || update.checkedAt || update.catalogUrl || update.pendingApproval
    ? update
    : undefined;
}

function normalizePendingApprovalUpdate(value: unknown): PluginPendingApprovalUpdate | undefined {
  if (!isPlainRecord(value) || !isNonEmptyString(value.version)) return undefined;
  let addedPermissions: PluginPermission[];
  try {
    addedPermissions = value.addedPermissions === undefined
      ? []
      : canonicalizePermissions(value.addedPermissions);
  } catch {
    return undefined;
  }
  const addedNetworkHosts = normalizeStringArray(value.addedNetworkHosts) ?? [];
  const addedAuthScopes = normalizeStringArray(value.addedAuthScopes);
  if (addedPermissions.length === 0 && addedNetworkHosts.length === 0 && !addedAuthScopes) return undefined;
  const detectedAt = isNonEmptyString(value.detectedAt) ? value.detectedAt : undefined;
  return omitUndefined({
    version: value.version.trim(),
    addedPermissions,
    addedNetworkHosts,
    addedAuthScopes,
    detectedAt,
  }) as PluginPendingApprovalUpdate;
}

function normalizeTeamOwnership(value: unknown): TeamPluginOwnership | undefined {
  if (!isPlainRecord(value)) return undefined;
  const organizationId = value.organizationId;
  const itemId = value.itemId;
  const artifactVersionId = value.artifactVersionId;
  const releaseId = value.releaseId;
  if (
    ![
      organizationId,
      itemId,
      artifactVersionId,
      releaseId,
    ].every(isNonEmptyString)
    || [
      organizationId,
      itemId,
      artifactVersionId,
      releaseId,
    ].some(
      (part) =>
        (part as string).length > 160
        || !/^[A-Za-z0-9._:-]+$/.test(part as string),
    )
  ) {
    return undefined;
  }
  return {
    organizationId: organizationId as string,
    itemId: itemId as string,
    artifactVersionId: artifactVersionId as string,
    releaseId: releaseId as string,
  };
}

function normalizeLocalOverrideTarget(value: unknown): LocalPluginOverrideTarget | undefined {
  if (!isPlainRecord(value) || value.source !== "catalog") return undefined;
  if (!isNonEmptyString(value.version) || !isNonEmptyString(value.installPath) || !isNonEmptyString(value.manifestPath)) {
    return undefined;
  }
  let approvedPermissions: PluginPermission[];
  try {
    approvedPermissions = canonicalizePermissions(value.approvedPermissions);
  } catch {
    return undefined;
  }
  return omitUndefined({
    source: "catalog" as const,
    version: value.version,
    installPath: value.installPath,
    manifestPath: value.manifestPath,
    bundled: value.bundled === true ? true : undefined,
    manifestVersion: value.manifestVersion === 1 || value.manifestVersion === 2 || value.manifestVersion === 3 ? value.manifestVersion : undefined,
    runtime: value.runtime === "declarative" || value.runtime === "javascript" ? value.runtime : undefined,
    sdkVersion: isNonEmptyString(value.sdkVersion) ? value.sdkVersion : undefined,
    approvedPermissions,
    approvedNetworkHosts: normalizeStringArray(value.approvedNetworkHosts),
    approvedAuthScopes: normalizeApprovedAuthScopes(value.approvedAuthScopes),
    catalogDisabled: typeof value.catalogDisabled === "boolean" ? value.catalogDisabled : undefined,
    catalogDeprecated: typeof value.catalogDeprecated === "boolean" ? value.catalogDeprecated : undefined,
    catalogStatusReason: isNonEmptyString(value.catalogStatusReason) ? value.catalogStatusReason : undefined,
  }) as LocalPluginOverrideTarget;
}

function normalizeTeamPendingApproval(value: unknown): TeamPluginPendingApproval | undefined {
  if (!isPlainRecord(value)) return undefined;
  let permissions: PluginPermission[];
  try {
    permissions = canonicalizePermissions(value.permissions);
  } catch {
    return undefined;
  }
  const networkHosts = normalizeStringArray(value.networkHosts) ?? [];
  const authScopes = normalizeStringArray(value.authScopes);
  if (permissions.length === 0 && networkHosts.length === 0 && !authScopes) return undefined;
  const previousEnabled = typeof value.previousEnabled === "boolean" ? value.previousEnabled : undefined;
  return omitUndefined({
    permissions,
    networkHosts,
    authScopes,
    previousEnabled,
  }) as TeamPluginPendingApproval;
}

function isApprovalToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

function writePluginStateToDisk(path: string, state: OpenPetsPluginStateV1): void {
  mkdirSync(dirname(path), { recursive: true });
  const tempPath = `${path}.${process.pid}.tmp`;
  writeFileSync(tempPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  renameSync(tempPath, path);
}

function cloneState(state: OpenPetsPluginStateV1): OpenPetsPluginStateV1 {
  return structuredClone(state) as OpenPetsPluginStateV1;
}

function cloneRecord(record: PluginStateRecord): PluginStateRecord {
  return structuredClone(record) as PluginStateRecord;
}

function cloneJsonObject(value: Record<string, unknown>): Record<string, unknown> {
  return structuredClone(value) as Record<string, unknown>;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}
