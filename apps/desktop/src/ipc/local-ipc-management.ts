import { getGlobalShortcutSnapshot } from "../app/global-shortcut-service.js";
import { applyUnifiedSettingsPatch, getUnifiedSettingsSnapshot } from "../app/preferences-coordinator.js";
import { buildAgentGuideData } from "../integrations/agent-provisioning-service.js";
import { getDefaultPetPaused, isDefaultPetVisible } from "../pets/companion-carriers.js";
import { readInstalledPetPresentation } from "../pets/installed-pet-layout.js";
import { getPetActivities } from "../pets/pet-activities.js";
import { getPetWardrobeSnapshot } from "../pets/pet-wardrobe.js";
import { getPluginService } from "../plugins/plugin-service.js";
import { getCompanionSnapshot } from "../state/companions-state.js";
import { queueProviderSettingsMutation } from "../state/plugin-platform-settings.js";
import { getAppStateSnapshot } from "../state/state-store.js";
import { getUpdateCoordinator } from "../updates/update-coordinator.js";
import {
  runTrackedMutation,
  summarizePatchKeys,
  type LocalIpcManagementHandlers,
  type LocalIpcPetCatalogQuery,
  type LocalIpcPluginMarketplaceQuery,
} from "./local-ipc-management-shared.js";
import { describe3dPet, type Pet3dFacts } from "./local-ipc-pet-3d-facts.js";
import { createLocalIpcPetHandlers } from "./local-ipc-pets.js";
import { createLocalIpcPluginHandlers } from "./local-ipc-plugins.js";
import { createLocalIpcProviderHandlers, getRedactedProvidersSnapshot } from "./local-ipc-providers.js";

export type {
  LocalIpcManagementHandlers,
  LocalIpcPetCatalogQuery,
  LocalIpcPluginMarketplaceQuery,
};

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
        let about3d: Pet3dFacts = {};
        let outfitsCount = 0;
        let activeOutfit: string | undefined;
        try {
          const presentation = await readInstalledPetPresentation(pet.id, pet.source?.kind === "team" ? "team" : "personal");
          format = presentation.format;
          about3d = describe3dPet(pet, presentation);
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
          ...about3d,
          primary: companion?.id === companions.primaryCompanionId,
          visible: companion?.visible ?? false,
          roamingEnabled: companion?.roamingEnabled ?? false,
          ...(companion ? { personality: companion.personality, bubbleLook: companion.bubbleLook ?? null } : {}),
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

    ...createLocalIpcPetHandlers(),
    ...createLocalIpcPluginHandlers(),
    ...createLocalIpcProviderHandlers(),
  };
}
