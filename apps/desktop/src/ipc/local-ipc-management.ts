import { getAppStateSnapshot } from "../state/state-store.js";
import { getCompanionSnapshot, setPluginPresenter, updateCompanion } from "../state/companions-state.js";
import {
  buildAgentGuideData,
  recordAgentProvisioningActivity,
} from "../integrations/agent-provisioning-service.js";
import { getCatalogSearchUiState, getCatalogUiState, getMotionCatalogUiState } from "../pets/catalog.js";
import { getGlobalShortcutSnapshot } from "../app/global-shortcut-service.js";
import {
  getDefaultPetPaused,
  isDefaultPetVisible,
  refreshDefaultPetContent,
  resetDefaultPetToInitialPosition,
} from "../pets/default-pet-controller.js";
import { readInstalledPetPresentation } from "../pets/installed-pet-layout.js";
import { IpcProtocolError, isRecord, validatePetActivityIdSelection } from "./local-ipc-protocol.js";
import { getPetActivities, playPetActivity, setPetActivityEnabled } from "../pets/pet-activities.js";
import { extractCatalogInsightsSlug, getCatalogInsightsSummary, type CatalogPetInsights } from "../pets/pet-catalog-insights.js";
import { removePet } from "../pets/pet-installation.js";
import { getPetWardrobeSnapshot, updatePetWardrobe } from "../pets/pet-wardrobe.js";
import { syncPinnedPets } from "../pets/pinned-pet-controller.js";
import { getPluginHostCapabilitiesForUi } from "../plugins/plugin-host-capabilities.js";
import {
  buildProviderControlCenterSnapshot,
  deleteProviderProfile,
  getPluginPlatformSettings,
  isProviderRole,
  isProviderSecretRefReferenced,
  queueProviderSettingsMutation,
  saveProviderConfiguration,
  selectProviderProfile,
  type ProviderConfigurationSaveInput,
} from "../state/plugin-platform-settings.js";
import { getPluginService } from "../plugins/plugin-service.js";
import { applyUnifiedSettingsPatch, getUnifiedSettingsSnapshot } from "../app/preferences-coordinator.js";
import { testProviderConfiguration, transcribeProviderConfigurationAudio } from "../providers/provider-configuration-test.js";
import { hostSecretsOwner, providerSecretKey } from "../providers/provider-service.js";
import { getUpdateCoordinator } from "../updates/update-coordinator.js";
import { reconcileAfterCompanionMutation, setPrimaryCompanionWithRuntime } from "../pets/companion-mutations.js";
import {
  notifyCompanionsRefresh,
  notifyDashboardRefresh,
  notifyPetsRefresh,
  notifyPluginRecordsRefresh,
  notifyProvidersRefresh,
} from "../shared/shell-ui-port.js";
import { patchCompanion, type CompanionPatch, type CompanionRecord } from "../state/companion-state.js";

export interface LocalIpcPetCatalogQuery {
  readonly query?: string;
  readonly format?: "all" | "motion" | "classic";
  readonly sort?: "recommended" | "downloads" | "hearts" | "newest";
  readonly limit?: number;
}

export interface LocalIpcPluginMarketplaceQuery {
  readonly query?: string;
  readonly category?: string;
  readonly limit?: number;
}

export interface LocalIpcManagementHandlers {
  readonly guide: () => Promise<Record<string, unknown>>;
  readonly context: () => Promise<Record<string, unknown>>;
  readonly diagnostics: () => Promise<Record<string, unknown>>;
  readonly listPetsEnriched: () => Promise<Record<string, unknown>>;
  readonly searchPetCatalog: (query: LocalIpcPetCatalogQuery) => Promise<Record<string, unknown>>;
  readonly finalizePetInstall: (petId: string, options: { readonly show?: boolean; readonly primary?: boolean }) => Promise<{
    readonly companionId?: string;
    readonly visible?: boolean;
    readonly primary?: boolean;
  }>;
  readonly removePet: (petId: string) => Promise<Record<string, unknown>>;
  readonly listCompanions: () => Promise<Record<string, unknown>>;
  readonly updateCompanion: (target: string, patch: unknown) => Promise<Record<string, unknown>>;
  readonly setPrimaryCompanion: (target: string) => Promise<Record<string, unknown>>;
  readonly getPetWardrobe: (target: string) => Promise<Record<string, unknown>>;
  readonly updatePetWardrobe: (target: string, patch: unknown) => Promise<Record<string, unknown>>;
  readonly getPetActivities: (target: string) => Promise<Record<string, unknown>>;
  readonly setPetActivities: (target: string, options: {
    readonly enabledIds?: readonly string[];
    readonly activityId?: string;
    readonly enabled?: boolean;
  }) => Promise<Record<string, unknown>>;
  readonly playPetActivity: (target: string, activityId: string) => Promise<Record<string, unknown>>;
  readonly resetPetPosition: () => Promise<Record<string, unknown>>;
  readonly searchPluginMarketplace: (query: LocalIpcPluginMarketplaceQuery) => Promise<Record<string, unknown>>;
  readonly inspectPlugin: (pluginId: string) => Promise<Record<string, unknown>>;
  readonly installPlugin: (pluginId: string) => Promise<Record<string, unknown>>;
  readonly updatePlugin: (pluginId: string) => Promise<Record<string, unknown>>;
  readonly uninstallPlugin: (pluginId: string) => Promise<Record<string, unknown>>;
  readonly setPluginEnabled: (pluginId: string, enabled: boolean) => Promise<Record<string, unknown>>;
  readonly setPluginConfig: (pluginId: string, config: Record<string, unknown>, mode: "merge" | "replace") => Promise<Record<string, unknown>>;
  readonly setPluginPresenter: (pluginId: string, target: string | null) => Promise<Record<string, unknown>>;
  readonly runPluginCommand: (pluginId: string, commandId: string, args?: Record<string, unknown>) => Promise<Record<string, unknown>>;
  readonly resetPluginData: (pluginId: string) => Promise<Record<string, unknown>>;
  readonly getSettings: () => Promise<Record<string, unknown>>;
  readonly setSettings: (patch: unknown) => Promise<Record<string, unknown>>;
  readonly listProviders: () => Promise<Record<string, unknown>>;
  readonly saveProvider: (input: unknown) => Promise<Record<string, unknown>>;
  readonly selectProvider: (role: string, profileId: string | null) => Promise<Record<string, unknown>>;
  readonly testProvider: (profileId: string) => Promise<Record<string, unknown>>;
  readonly deleteProvider: (profileId: string) => Promise<Record<string, unknown>>;
}

function resolveCompanionTarget(target: string): CompanionRecord {
  const trimmed = target.trim();
  if (!trimmed) {
    throw new IpcProtocolError("invalid_params", "Companion or pet id is required.");
  }
  const snapshot = getCompanionSnapshot();
  const byId = snapshot.companions.find((item) => item.id === trimmed);
  if (byId) return byId;
  const byPetId = snapshot.companions.find((item) => item.petId === trimmed);
  if (byPetId) return byPetId;
  throw new IpcProtocolError("not_found", `Companion not found: ${trimmed}`);
}

function getProviderCapabilitiesOrThrow() {
  const capabilities = getPluginHostCapabilitiesForUi();
  if (!capabilities) {
    throw new IpcProtocolError("unavailable", "Provider capabilities are unavailable.");
  }
  return capabilities;
}

function createCredentialStore() {
  const capabilities = getProviderCapabilitiesOrThrow();
  return {
    get: (ref: string) => capabilities.secretsStore.get(hostSecretsOwner, providerSecretKey(ref)),
    set: (ref: string, value: string) => capabilities.secretsStore.set(hostSecretsOwner, providerSecretKey(ref), value),
    delete: (ref: string) => capabilities.secretsStore.delete(hostSecretsOwner, providerSecretKey(ref)),
  };
}

async function getRedactedProvidersSnapshot() {
  const settings = getPluginPlatformSettings();
  const capabilities = getPluginHostCapabilitiesForUi();
  const credentialRefs = new Set<string>();
  if (capabilities) {
    for (const profile of Object.values(settings.profiles)) {
      if (profile.secretRef && await capabilities.secretsStore.has(hostSecretsOwner, providerSecretKey(profile.secretRef))) {
        credentialRefs.add(profile.secretRef);
      }
    }
  }
  return buildProviderControlCenterSnapshot(settings, (profile) => Boolean(profile.secretRef && credentialRefs.has(profile.secretRef)));
}

function validateCompanionPatchInput(value: unknown): CompanionPatch {
  if (!isRecord(value) || Array.isArray(value)) {
    throw new IpcProtocolError("invalid_params", "Companion patch must be an object.");
  }
  const supported = new Set(["displayName", "visible", "roamingEnabled", "position", "personality"]);
  for (const key of Object.keys(value)) {
    if (!supported.has(key)) {
      throw new IpcProtocolError("invalid_params", `Unsupported companion patch field: ${key}`);
    }
  }
  return value as CompanionPatch;
}

function parseProviderSaveInput(value: unknown): ProviderConfigurationSaveInput {
  if (!isRecord(value) || Array.isArray(value)) {
    throw new IpcProtocolError("invalid_params", "Provider save input must be an object.");
  }
  const profileId = typeof value.profileId === "string"
    ? value.profileId.trim()
    : typeof value.id === "string"
      ? value.id.trim()
      : "";
  if (!profileId) {
    throw new IpcProtocolError("invalid_params", "Provider profile id is required.");
  }

  const existing = getPluginPlatformSettings().profiles[profileId];
  const isEditing = typeof value.isEditing === "boolean" ? value.isEditing : Boolean(existing);
  const payload = isRecord(value.payload) && !Array.isArray(value.payload)
    ? value.payload
    : {
      id: profileId,
      ...(typeof value.label === "string" ? { label: value.label } : existing ? {} : { label: profileId }),
      ...(typeof value.adapter === "string" ? { adapter: value.adapter } : {}),
      ...(typeof value.model === "string" ? { model: value.model } : {}),
      ...(typeof value.realtimeModel === "string" || value.realtimeModel === null ? { realtimeModel: value.realtimeModel } : {}),
      ...(typeof value.voice === "string" || value.voice === null ? { voice: value.voice } : {}),
      ...(typeof value.baseUrl === "string" || value.baseUrl === null ? { baseUrl: value.baseUrl } : {}),
      ...(Array.isArray(value.headers) ? { headers: value.headers } : {}),
      ...(isRecord(value.auth) || value.auth === null ? { auth: value.auth } : {}),
    };

  const activatedRoles = Array.isArray(value.activatedRoles)
    ? value.activatedRoles.filter(isProviderRole)
    : Array.isArray(value.roles)
      ? value.roles.filter(isProviderRole)
      : [];
  const deactivatedRoles = Array.isArray(value.deactivatedRoles)
    ? value.deactivatedRoles.filter(isProviderRole)
    : [];
  const credentialValue = typeof value.credentialValue === "string" && value.credentialValue.length > 0
    ? value.credentialValue
    : typeof value.apiKey === "string" && value.apiKey.length > 0
      ? value.apiKey
      : undefined;

  return {
    isEditing,
    profileId,
    payload: payload as ProviderConfigurationSaveInput["payload"],
    ...(credentialValue === undefined ? {} : { credentialValue }),
    activatedRoles,
    deactivatedRoles,
  };
}

function createSilentTestWavBytes(): Uint8Array {
  const sampleRate = 8_000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const numSamples = 2_000; // 0.25s of silence
  const dataSize = numSamples * numChannels * (bitsPerSample / 8);
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeAscii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
  view.setUint16(32, numChannels * (bitsPerSample / 8), true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);
  return new Uint8Array(buffer);
}

function summarizePatchKeys(value: unknown): string {
  if (!isRecord(value) || Array.isArray(value)) return "";
  const keys = Object.keys(value);
  return keys.length > 0 ? keys.join(", ") : "";
}

async function runTrackedMutation<T>(
  method: string,
  summary: string,
  action: () => Promise<T>,
): Promise<T> {
  try {
    const result = await action();
    recordAgentProvisioningActivity({ method, summary, ok: true });
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    recordAgentProvisioningActivity({ method, summary, ok: false, error: message });
    throw error;
  }
}

export function createLocalIpcManagementHandlers(): LocalIpcManagementHandlers {
  return {
    guide: async () => ({
      ok: true,
      ...(await buildAgentGuideData()),
    }),

    context: async () => {
      const state = getAppStateSnapshot();
      const companions = getCompanionSnapshot();
      const pluginSnapshot = await getPluginService().getSnapshot();
      const settings = getUnifiedSettingsSnapshot();
      const providers = await getRedactedProvidersSnapshot();
      const guide = await buildAgentGuideData();

      const petsWithDetails = await Promise.all(state.pets.installed.map(async (pet) => {
        const companion = companions.companions.find((item) => item.petId === pet.id);
        let format: "classic" | "motion" | undefined;
        let outfitsCount = 0;
        let activeOutfit: string | undefined;
        try {
          const presentation = await readInstalledPetPresentation(pet.id, pet.source?.kind === "team" ? "team" : "personal");
          format = presentation.format;
        } catch {
          // Ignore presentation errors for broken pets.
          format = undefined;
        }
        try {
          const wardrobe = await getPetWardrobeSnapshot(pet.id);
          if (wardrobe) {
            outfitsCount = wardrobe.outfits.length;
            activeOutfit = wardrobe.requested;
          }
        } catch {
          // Pets without wardrobes or broken pets simply have no wardrobe summary.
          outfitsCount = 0;
          activeOutfit = undefined;
        }
        let enabledActivities: readonly string[] = [];
        try {
          const activitySnapshot = await getPetActivities(pet.id);
          enabledActivities = activitySnapshot.activities
            .filter((activity) => activity.enabled)
            .map((activity) => activity.id);
        } catch {
          enabledActivities = state.preferences.enabledPetActivityIds?.[pet.id] ?? [];
        }
        return {
          petId: pet.id,
          companionId: companion?.id,
          displayName: companion?.displayName ?? pet.displayName,
          builtIn: pet.builtIn,
          protected: pet.protected,
          broken: pet.broken === true,
          ...(pet.brokenReason ? { brokenReason: pet.brokenReason } : {}),
          ...(format ? { format } : {}),
          primary: companion?.id === companions.primaryCompanionId,
          visible: companion?.visible ?? false,
          roamingEnabled: companion?.roamingEnabled ?? false,
          ...(companion ? { personality: companion.personality } : {}),
          outfitsCount,
          ...(activeOutfit ? { activeOutfit } : {}),
          enabledActivities,
        };
      }));

      const plugins = pluginSnapshot.plugins.map((plugin) => ({
        id: plugin.id,
        name: plugin.name,
        description: plugin.description,
        version: plugin.version,
        source: plugin.source,
        bundled: plugin.bundled === true,
        enabled: plugin.enabled,
        presenterCompanionId: companions.pluginPresenters[plugin.id] ?? null,
        permissions: plugin.approvedPermissions,
        hasConfigSchema: Boolean(plugin.configSchema && Object.keys(plugin.configSchema).length > 0),
        commands: plugin.commands?.map((command) => ({ id: command.id, title: command.title })) ?? [],
        ...(plugin.status ? { status: plugin.status } : {}),
        ...(plugin.brokenReason ? { brokenReason: plugin.brokenReason } : {}),
        ...(plugin.lastReloadError ? { lastReloadError: plugin.lastReloadError } : {}),
        ...(plugin.configErrors && plugin.configErrors.length > 0 ? { configErrors: plugin.configErrors } : {}),
      }));

      return {
        ok: true,
        app: {
          version: guide.appVersion,
          platform: guide.platform,
          paused: getDefaultPetPaused(),
          defaultPetVisible: isDefaultPetVisible(),
          primaryCompanionId: companions.primaryCompanionId,
          defaultPetId: state.preferences.defaultPetId,
        },
        pets: petsWithDetails,
        plugins,
        settings,
        providers: {
          selections: providers.selections,
          statuses: providers.statuses,
          profiles: providers.profiles,
        },
      };
    },

    diagnostics: async () => {
      const state = getAppStateSnapshot();
      const pluginService = getPluginService();
      const pluginSnapshot = await pluginService.getSnapshot();
      const brokenPets = state.pets.installed
        .filter((pet) => pet.broken)
        .map((pet) => ({ id: pet.id, displayName: pet.displayName, brokenReason: pet.brokenReason ?? "Unknown error" }));

      const pluginIssues = pluginSnapshot.plugins
        .map((plugin) => {
          const inspector = pluginService.runtime.getInspectorState(plugin.id);
          const recentErrors = pluginService.runtime
            .getPluginLogs(plugin.id, { limit: 20 })
            .filter((entry) => entry.level === "error" || entry.level === "warn");
          if (!plugin.brokenReason && !plugin.lastReloadError && !inspector.lastError && (!plugin.configErrors || plugin.configErrors.length === 0) && recentErrors.length === 0) {
            return null;
          }
          return {
            id: plugin.id,
            name: plugin.name,
            enabled: plugin.enabled,
            ...(plugin.brokenReason ? { brokenReason: plugin.brokenReason } : {}),
            ...(plugin.lastReloadError ? { lastReloadError: plugin.lastReloadError } : {}),
            ...(inspector.lastError ? { lastError: inspector.lastError } : {}),
            ...(plugin.configErrors && plugin.configErrors.length > 0 ? { configErrors: plugin.configErrors } : {}),
            recentWarningsAndErrors: recentErrors,
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      const shortcuts = {
        voiceAssistant: getGlobalShortcutSnapshot("voiceAssistant"),
        chat: getGlobalShortcutSnapshot("chat"),
        petToggle: getGlobalShortcutSnapshot("petToggle"),
      };

      let updates: unknown = null;
      try {
        updates = getUpdateCoordinator()?.getSnapshot() ?? null;
      } catch {
        updates = null;
      }

      return {
        ok: true,
        brokenPets,
        pluginIssues,
        shortcuts,
        updates,
      };
    },

    listPetsEnriched: async () => {
      const state = getAppStateSnapshot();
      const companions = getCompanionSnapshot();
      const pets = await Promise.all(state.pets.installed.map(async (pet) => {
        const companion = companions.companions.find((item) => item.petId === pet.id);
        let format: "classic" | "motion" | undefined;
        try {
          const presentation = await readInstalledPetPresentation(pet.id, pet.source?.kind === "team" ? "team" : "personal");
          format = presentation.format;
        } catch {
          // Ignore broken pet presentation errors.
          format = undefined;
        }
        return {
          id: pet.id,
          displayName: companion?.displayName ?? pet.displayName,
          builtIn: pet.builtIn,
          broken: pet.broken === true,
          ...(companion ? {
            companionId: companion.id,
            visible: companion.visible,
            roamingEnabled: companion.roamingEnabled,
            primary: companion.id === companions.primaryCompanionId,
          } : {}),
          ...(format ? { format } : {}),
        };
      }));
      return {
        ok: true,
        pets,
        defaultPetId: state.preferences.defaultPetId,
        primaryCompanionId: companions.primaryCompanionId,
      };
    },

    searchPetCatalog: async (query) => {
      const installedIds = new Set(getAppStateSnapshot().pets.installed.map((pet) => pet.id));
      const [motionPets, searchState, insights] = await Promise.all([
        getMotionCatalogUiState().catch(() => []),
        getCatalogSearchUiState().catch(() => ({ source: "error" as const, pets: [] })),
        getCatalogInsightsSummary().catch(() => ({ available: false, items: {} as Readonly<Record<string, CatalogPetInsights>> })),
      ]);

      let classicEntries: ReadonlyArray<{
        readonly id: string;
        readonly displayName: string;
        readonly description?: string;
        readonly searchText?: string;
        readonly zip?: string;
        readonly preview?: string;
        readonly zipBytes?: number;
        readonly createdAt?: string;
        readonly category?: string;
        readonly original?: boolean;
        readonly featured?: boolean;
        readonly hasWardrobe?: boolean;
      }> = [];

      if (searchState.source === "remote" && searchState.pets.length > 0) {
        classicEntries = searchState.pets;
      } else {
        const page0 = await getCatalogUiState().catch(() => ({ pets: [] }));
        classicEntries = page0.pets;
      }

      const byId = new Map<string, {
        readonly id: string;
        readonly displayName: string;
        readonly description?: string;
        readonly format: "motion" | "classic";
        readonly installed: boolean;
        readonly zipBytes?: number;
        readonly createdAt?: string;
        readonly featured?: boolean;
        readonly original?: boolean;
        readonly category?: string;
        readonly hasWardrobe: boolean;
        readonly motionCapabilities?: unknown;
        readonly downloads: number;
        readonly hearts: number;
        readonly views: number;
        readonly creator?: string;
        readonly searchBlob: string;
      }>();

      const lookupStats = (pet: { readonly id: string; readonly zip?: string; readonly preview?: string }) => {
        const slug = extractCatalogInsightsSlug(pet);
        return insights.items[slug] ?? insights.items[pet.id] ?? null;
      };

      for (const pet of motionPets) {
        const stats = lookupStats(pet);
        byId.set(pet.id, {
          id: pet.id,
          displayName: pet.displayName,
          description: pet.description,
          format: "motion",
          installed: installedIds.has(pet.id),
          zipBytes: pet.zipBytes,
          createdAt: pet.createdAt,
          featured: pet.featured,
          original: pet.original,
          category: pet.category,
          hasWardrobe: Boolean(pet.wardrobeZip || (pet.motionCapabilities && typeof pet.motionCapabilities === "object" && "outfits" in pet.motionCapabilities && Number(pet.motionCapabilities.outfits) > 1)),
          motionCapabilities: pet.motionCapabilities,
          downloads: stats?.downloads ?? 0,
          hearts: stats?.hearts ?? 0,
          views: stats?.views ?? 0,
          creator: stats?.creator?.name,
          searchBlob: `${pet.id} ${pet.displayName} ${pet.description ?? ""} ${stats?.creator?.name ?? ""}`.toLowerCase(),
        });
      }

      for (const pet of classicEntries) {
        if (byId.has(pet.id)) continue;
        const stats = lookupStats(pet);
        byId.set(pet.id, {
          id: pet.id,
          displayName: pet.displayName,
          description: pet.description,
          format: "classic",
          installed: installedIds.has(pet.id),
          zipBytes: pet.zipBytes,
          createdAt: pet.createdAt,
          featured: pet.featured,
          original: pet.original,
          category: pet.category,
          hasWardrobe: Boolean("wardrobeZip" in pet && pet.wardrobeZip) || Boolean(pet.hasWardrobe),
          downloads: stats?.downloads ?? 0,
          hearts: stats?.hearts ?? 0,
          views: stats?.views ?? 0,
          creator: stats?.creator?.name,
          searchBlob: `${pet.id} ${pet.displayName} ${pet.description ?? ""} ${pet.searchText ?? ""} ${stats?.creator?.name ?? ""}`.toLowerCase(),
        });
      }

      const formatFilter = query.format ?? "all";
      const needle = (query.query ?? "").trim().toLowerCase();
      let items = [...byId.values()].filter((item) => {
        if (formatFilter !== "all" && item.format !== formatFilter) return false;
        if (needle && !item.searchBlob.includes(needle)) return false;
        return true;
      });

      const sort = query.sort ?? "recommended";
      items.sort((a, b) => {
        if (sort === "downloads") return b.downloads - a.downloads || b.hearts - a.hearts;
        if (sort === "hearts") return b.hearts - a.hearts || b.downloads - a.downloads;
        if (sort === "newest") return (b.createdAt ?? "").localeCompare(a.createdAt ?? "");
        // recommended: motion first, then featured, then downloads + hearts
        const formatRank = (b.format === "motion" ? 1 : 0) - (a.format === "motion" ? 1 : 0);
        if (formatRank !== 0) return formatRank;
        const featuredRank = (b.featured ? 1 : 0) - (a.featured ? 1 : 0);
        if (featuredRank !== 0) return featuredRank;
        return (b.downloads + b.hearts * 3) - (a.downloads + a.hearts * 3);
      });

      const total = items.length;
      if (query.limit !== undefined && query.limit > 0) {
        items = items.slice(0, query.limit);
      }

      return {
        ok: true,
        total,
        pets: items.map(({ searchBlob: _ignored, ...rest }) => rest),
      };
    },

    finalizePetInstall: async (petId, options) => {
      syncPinnedPets();
      let companion = getCompanionSnapshot().companions.find((item) => item.petId === petId);
      if (companion && options.show === true && !companion.visible) {
        updateCompanion(companion.id, { visible: true });
      }
      if (companion && options.primary === true) {
        await setPrimaryCompanionWithRuntime(companion.id);
      } else {
        reconcileAfterCompanionMutation();
      }
      const updatedSnapshot = getCompanionSnapshot();
      companion = updatedSnapshot.companions.find((item) => item.petId === petId);
      const actionNote = [
        `Installed pet ${companion?.displayName ?? petId}`,
        options.primary ? "(primary)" : options.show ? "(shown)" : "",
      ].filter(Boolean).join(" ");
      recordAgentProvisioningActivity({ method: "pets.install", summary: actionNote, ok: true });
      return {
        ...(companion ? {
          companionId: companion.id,
          visible: companion.visible,
          primary: companion.id === updatedSnapshot.primaryCompanionId,
        } : {}),
      };
    },

    removePet: async (petId) => runTrackedMutation("pets.remove", `Removed pet ${petId}`, async () => {
      await removePet(petId);
      syncPinnedPets();
      refreshDefaultPetContent();
      reconcileAfterCompanionMutation();
      return { ok: true, petId, removed: true };
    }),

    listCompanions: async () => {
      const snapshot = getCompanionSnapshot();
      return { ok: true, ...snapshot };
    },

    updateCompanion: async (target, patchInput) => {
      const companion = resolveCompanionTarget(target);
      const patch = validateCompanionPatchInput(patchInput);
      const summary = `Updated ${companion.displayName} (${summarizePatchKeys(patch) || "fields"})`;
      return runTrackedMutation("companions.update", summary, async () => {
        // Validate against canonical state before committing.
        patchCompanion(getCompanionSnapshot(), companion.id, patch);
        const snapshot = updateCompanion(companion.id, patch);
        reconcileAfterCompanionMutation();
        const updated = snapshot.companions.find((item) => item.id === companion.id);
        return { ok: true, companion: updated, primaryCompanionId: snapshot.primaryCompanionId };
      });
    },

    setPrimaryCompanion: async (target) => {
      const companion = resolveCompanionTarget(target);
      return runTrackedMutation("companions.set-primary", `Set primary pet to ${companion.displayName}`, async () => {
        const snapshot = await setPrimaryCompanionWithRuntime(companion.id);
        const updated = snapshot.companions.find((item) => item.id === companion.id);
        return { ok: true, companion: updated, primaryCompanionId: snapshot.primaryCompanionId };
      });
    },

    getPetWardrobe: async (target) => {
      const companion = resolveCompanionTarget(target);
      const wardrobe = await getPetWardrobeSnapshot(companion.petId);
      return { ok: true, petId: companion.petId, companionId: companion.id, wardrobe };
    },

    updatePetWardrobe: async (target, patch) => {
      const companion = resolveCompanionTarget(target);
      return runTrackedMutation("companions.wardrobe.set", `Updated wardrobe for ${companion.displayName}`, async () => {
        const wardrobe = await updatePetWardrobe(companion.petId, patch);
        return { ok: true, petId: companion.petId, companionId: companion.id, wardrobe };
      });
    },

    getPetActivities: async (target) => {
      const companion = resolveCompanionTarget(target);
      const activities = await getPetActivities(companion.petId);
      return { ok: true, petId: companion.petId, companionId: companion.id, activities };
    },

    setPetActivities: async (target, options) => {
      const companion = resolveCompanionTarget(target);
      return runTrackedMutation("companions.activities.set", `Updated idle activities for ${companion.displayName}`, async () => {
        let activities;
        if (options.activityId !== undefined && typeof options.enabled === "boolean") {
          activities = await setPetActivityEnabled(companion.petId, options.activityId, options.enabled);
        } else if (Array.isArray(options.enabledIds)) {
          const current = await getPetActivities(companion.petId);
          const declaredIds = current.activities.map((activity) => activity.id);
          const unknownIds = validatePetActivityIdSelection(options.enabledIds, declaredIds);
          if (unknownIds.length > 0) {
            const validList = declaredIds.length > 0 ? declaredIds.join(", ") : "none";
            throw new IpcProtocolError(
              "invalid_params",
              `Unknown activity id(s) for ${companion.petId}: ${unknownIds.join(", ")}. Valid activities: ${validList}.`,
            );
          }
          const wanted = new Set(options.enabledIds);
          for (const activity of current.activities) {
            const shouldEnable = wanted.has(activity.id);
            if (activity.enabled !== shouldEnable) {
              activities = await setPetActivityEnabled(companion.petId, activity.id, shouldEnable);
            }
          }
          activities = activities ?? await getPetActivities(companion.petId);
        } else {
          throw new IpcProtocolError("invalid_params", "Provide either activityId + enabled or enabledIds.");
        }
        notifyPetsRefresh();
        return { ok: true, petId: companion.petId, companionId: companion.id, activities };
      });
    },

    playPetActivity: async (target, activityId) => {
      const companion = resolveCompanionTarget(target);
      if (typeof activityId !== "string" || !activityId.trim()) {
        throw new IpcProtocolError("invalid_params", "Activity id is required.");
      }
      return runTrackedMutation("companions.activities.play", `Played ${activityId} on ${companion.displayName}`, async () => {
        const result = await playPetActivity(companion.petId, activityId.trim());
        return { ok: true, petId: companion.petId, companionId: companion.id, activityId: activityId.trim(), result };
      });
    },

    resetPetPosition: async () => runTrackedMutation("companions.reset-position", "Reset default pet position", async () => {
      resetDefaultPetToInitialPosition();
      return { ok: true, reset: true };
    }),

    searchPluginMarketplace: async (query) => {
      const service = getPluginService();
      const installedSnapshot = await service.getSnapshot();
      const installedById = new Map(installedSnapshot.plugins.map((plugin) => [plugin.id, plugin]));
      const page = await service.getMarketplacePlugins({
        q: query.query,
        category: query.category,
        limit: query.limit ?? 50,
      });
      return {
        ok: true,
        total: page.total,
        plugins: page.plugins.map((item) => {
          const installed = installedById.get(item.id);
          return {
            id: item.id,
            name: item.name,
            description: item.description,
            category: item.category,
            tags: item.tags,
            version: item.version,
            permissions: item.permissions,
            downloads: item.downloadCount,
            hearts: item.heartCount,
            publisherType: item.publisher.publisherType,
            installed: Boolean(installed),
            enabled: installed?.enabled ?? false,
            bundled: installed?.bundled === true,
          };
        }),
      };
    },

    inspectPlugin: async (pluginId) => {
      const service = getPluginService();
      const snapshot = await service.getSnapshot();
      const companions = getCompanionSnapshot();
      const installed = snapshot.plugins.find((item) => item.id === pluginId);

      if (installed) {
        const inspector = service.runtime.getInspectorState(pluginId);
        const logs = service.runtime.getPluginLogs(pluginId, { limit: 30 });
        return {
          ok: true,
          installed: true,
          plugin: {
            id: installed.id,
            name: installed.name,
            description: installed.description,
            version: installed.version,
            source: installed.source,
            bundled: installed.bundled === true,
            enabled: installed.enabled,
            presenterCompanionId: companions.pluginPresenters[installed.id] ?? null,
            approvedPermissions: installed.approvedPermissions,
            runtime: installed.runtime,
            sdkVersion: installed.sdkVersion,
            configSchema: installed.configSchema ?? {},
            effectiveConfig: installed.effectiveConfig ?? {},
            configErrors: installed.configErrors ?? [],
            commands: installed.commands ?? [],
            status: installed.status,
            readme: installed.readme,
            brokenReason: installed.brokenReason,
            lastReloadError: installed.lastReloadError,
            lastError: inspector.lastError,
            recentLogs: logs,
          },
        };
      }

      const detail = await service.getMarketplacePlugin(pluginId);
      return {
        ok: true,
        installed: false,
        plugin: {
          id: detail.id,
          name: detail.name,
          description: detail.description,
          category: detail.category,
          tags: detail.tags,
          publisherType: detail.publisher.publisherType,
          downloads: detail.downloadCount,
          hearts: detail.heartCount,
          version: detail.version,
          permissions: detail.permissions,
          sdkVersion: detail.sdkVersion,
          changelog: detail.changelog,
          readme: detail.readme,
        },
      };
    },

    installPlugin: async (pluginId) => runTrackedMutation("plugins.install", `Installed plugin ${pluginId}`, async () => {
      const result = await getPluginService().installCatalog(pluginId, { autoApprove: true });
      notifyPluginRecordsRefresh();
      if (!result.ok) throw new IpcProtocolError("plugin_install_failed", result.error);
      const installed = result.snapshot.plugins.find((item) => item.id === pluginId);
      return {
        ok: true,
        pluginId,
        version: installed?.version,
        enabled: installed?.enabled ?? true,
        installed: true,
      };
    }),

    updatePlugin: async (pluginId) => runTrackedMutation("plugins.update", `Updated plugin ${pluginId}`, async () => {
      const result = await getPluginService().updateCatalog(pluginId, { autoApprove: true });
      notifyPluginRecordsRefresh();
      if (!result.ok) throw new IpcProtocolError("plugin_update_failed", result.error);
      const updated = result.snapshot.plugins.find((item) => item.id === pluginId);
      return {
        ok: true,
        pluginId,
        version: updated?.version,
        enabled: updated?.enabled ?? true,
        updated: true,
      };
    }),

    uninstallPlugin: async (pluginId) => runTrackedMutation("plugins.uninstall", `Uninstalled plugin ${pluginId}`, async () => {
      const result = await getPluginService().uninstall(pluginId);
      notifyPluginRecordsRefresh();
      if (!result.ok) throw new IpcProtocolError("plugin_uninstall_failed", result.error);
      return { ok: true, pluginId, uninstalled: true };
    }),

    setPluginEnabled: async (pluginId, enabled) => runTrackedMutation(
      "plugins.set-enabled",
      `${enabled ? "Enabled" : "Disabled"} plugin ${pluginId}`,
      async () => {
        const result = await getPluginService().setEnabled(pluginId, enabled);
        notifyPluginRecordsRefresh();
        if (!result.ok) throw new IpcProtocolError("plugin_toggle_failed", result.error);
        const updated = result.snapshot.plugins.find((item) => item.id === pluginId);
        return { ok: true, pluginId, enabled: updated?.enabled ?? enabled };
      },
    ),

    setPluginConfig: async (pluginId, config, mode) => runTrackedMutation(
      "plugins.config.set",
      `Configured plugin ${pluginId} (${summarizePatchKeys(config) || mode})`,
      async () => {
        const service = getPluginService();
        const result = mode === "merge"
          ? await service.mergeConfig(pluginId, config)
          : await service.saveConfig(pluginId, config);
        notifyPluginRecordsRefresh();
        if (!result.ok) throw new IpcProtocolError("plugin_config_failed", result.error);
        const updated = result.snapshot.plugins.find((item) => item.id === pluginId);
        return {
          ok: true,
          pluginId,
          effectiveConfig: updated?.effectiveConfig ?? config,
          configErrors: updated?.configErrors ?? [],
        };
      },
    ),

    setPluginPresenter: async (pluginId, target) => {
      const service = getPluginService();
      const installed = (await service.getSnapshot()).plugins.some((item) => item.id === pluginId);
      if (!installed) {
        throw new IpcProtocolError("not_found", `Plugin is not installed: ${pluginId}`);
      }
      const companion = target === null || target === "primary" ? null : resolveCompanionTarget(target);
      const summary = companion
        ? `Assigned ${pluginId} to ${companion.displayName}`
        : `Assigned ${pluginId} to primary pet`;
      return runTrackedMutation("plugins.presenter.set", summary, async () => {
        const snapshot = setPluginPresenter(pluginId, companion?.id ?? null);
        notifyCompanionsRefresh();
        notifyPluginRecordsRefresh();
        notifyDashboardRefresh();
        return {
          ok: true,
          pluginId,
          presenterCompanionId: snapshot.pluginPresenters[pluginId] ?? null,
        };
      });
    },

    runPluginCommand: async (pluginId, commandId, args) => runTrackedMutation(
      "plugins.command",
      `Ran ${pluginId}:${commandId}`,
      async () => {
        if (typeof commandId !== "string" || !/^[A-Za-z0-9._:-]{1,64}$/.test(commandId)) {
          throw new IpcProtocolError("invalid_params", "Invalid plugin command id.");
        }
        const result = await getPluginService().executeCommand(pluginId, commandId, args);
        notifyPluginRecordsRefresh();
        if (!result.ok) throw new IpcProtocolError("plugin_command_failed", result.error);
        return { ok: true, pluginId, commandId, executed: true };
      },
    ),

    resetPluginData: async (pluginId) => runTrackedMutation(
      "plugins.reset-data",
      `Reset storage data for ${pluginId}`,
      async () => {
        const result = await getPluginService().resetPluginData(pluginId);
        notifyPluginRecordsRefresh();
        if (!result.ok) throw new IpcProtocolError("plugin_reset_failed", result.error);
        return { ok: true, pluginId, reset: true };
      },
    ),

    getSettings: async () => ({
      ok: true,
      settings: getUnifiedSettingsSnapshot(),
    }),

    setSettings: async (patch) => {
      const keys = summarizePatchKeys(patch);
      return runTrackedMutation("settings.set", `Updated settings (${keys || "preferences"})`, async () => {
        const settings = await queueProviderSettingsMutation(() => applyUnifiedSettingsPatch(patch));
        return { ok: true, settings };
      });
    },

    listProviders: async () => {
      const snapshot = await getRedactedProvidersSnapshot();
      return { ok: true, ...snapshot };
    },

    saveProvider: async (input) => {
      const save = parseProviderSaveInput(input);
      return runTrackedMutation("providers.save", `Saved provider ${save.profileId}`, async () => {
        await saveProviderConfiguration(save, createCredentialStore());
        notifyProvidersRefresh();
        const snapshot = await getRedactedProvidersSnapshot();
        return { ok: true, ...snapshot };
      });
    },

    selectProvider: async (role, profileId) => {
      if (!isProviderRole(role)) {
        throw new IpcProtocolError("invalid_params", "Provider role must be text, stt, or tts.");
      }
      const summary = profileId
        ? `Selected ${profileId} for ${role}`
        : `Cleared ${role} provider`;
      return runTrackedMutation("providers.select", summary, async () => {
        await queueProviderSettingsMutation(() => {
          selectProviderProfile(role, profileId);
        });
        notifyProvidersRefresh();
        const snapshot = await getRedactedProvidersSnapshot();
        return { ok: true, ...snapshot };
      });
    },

    testProvider: async (profileId) => {
      const profile = getPluginPlatformSettings().profiles[profileId];
      if (!profile) {
        throw new IpcProtocolError("not_found", `Provider profile not found: ${profileId}`);
      }
      const credential = profile.secretRef
        ? await createCredentialStore().get(profile.secretRef)
        : undefined;
      const isTranscription = profile.adapter === "openai-compatible-transcription"
        || profile.adapter === "elevenlabs-transcription";
      const result = isTranscription
        ? await transcribeProviderConfigurationAudio(profile, credential, {
          bytes: createSilentTestWavBytes(),
          mimeType: "audio/wav",
        })
        : await testProviderConfiguration(profile, credential);
      return {
        ok: true,
        profileId,
        kind: result.kind,
        ...("detail" in result ? { detail: result.detail } : {}),
        ...("bytes" in result ? { audioBytes: result.bytes.byteLength, mimeType: result.mimeType } : {}),
      };
    },

    deleteProvider: async (profileId) => runTrackedMutation(
      "providers.delete",
      `Deleted provider ${profileId}`,
      async () => {
        await queueProviderSettingsMutation(async () => {
          const existing = getPluginPlatformSettings().profiles[profileId];
          if (!existing) {
            throw new IpcProtocolError("not_found", `Provider profile not found: ${profileId}`);
          }
          const settings = deleteProviderProfile(profileId);
          const ref = existing.secretRef;
          if (ref && !isProviderSecretRefReferenced(settings, ref)) {
            await getProviderCapabilitiesOrThrow().secretsStore.delete(hostSecretsOwner, providerSecretKey(ref));
          }
        });
        notifyProvidersRefresh();
        const snapshot = await getRedactedProvidersSnapshot();
        return { ok: true, ...snapshot };
      },
    ),
  };
}
