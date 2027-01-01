import { getAppStateSnapshot } from "../state/state-store.js";
import { getCompanionSnapshot, updateCompanion } from "../state/companions-state.js";
import { patchCompanion, type CompanionPatch } from "../state/companion-state.js";
import { recordAgentProvisioningActivity } from "../integrations/agent-provisioning-service.js";
import { getCatalogSearchUiState, getCatalogUiState, getMotionCatalogUiState } from "../pets/catalog.js";
import {
  refreshDefaultPetContent,
  resetDefaultPetToInitialPosition,
  syncPinnedPets,
} from "../pets/companion-carriers.js";
import { applyCompanionPatch, reconcileAfterCompanionMutation, setPrimaryCompanionWithRuntime } from "../pets/companion-mutations.js";
import { readInstalledPetPresentation } from "../pets/installed-pet-layout.js";
import { getPetActivities, playPetActivity, setPetActivityEnabled } from "../pets/pet-activities.js";
import { extractCatalogInsightsSlug, getCatalogInsightsSummary, type CatalogPetInsights } from "../pets/pet-catalog-insights.js";
import { removePet } from "../pets/pet-installation.js";
import { getPetWardrobeSnapshot, updatePetWardrobe } from "../pets/pet-wardrobe.js";
import { notifyPetsRefresh } from "../shared/shell-ui-port.js";
import { IpcProtocolError, isRecord, validatePetActivityIdSelection } from "./local-ipc-protocol.js";
import {
  resolveCompanionTarget,
  runTrackedMutation,
  summarizePatchKeys,
  type LocalIpcManagementHandlers,
} from "./local-ipc-management-shared.js";
import { describe3dPet, type Pet3dFacts } from "./local-ipc-pet-3d-facts.js";

function validateCompanionPatchInput(value: unknown): CompanionPatch {
  if (!isRecord(value) || Array.isArray(value)) {
    throw new IpcProtocolError("invalid_params", "Companion patch must be an object.");
  }
  const supported = new Set(["displayName", "visible", "roamingEnabled", "position", "personality", "bubbleLook"]);
  for (const key of Object.keys(value)) {
    if (!supported.has(key)) {
      throw new IpcProtocolError("invalid_params", `Unsupported companion patch field: ${key}`);
    }
  }
  return value as CompanionPatch;
}

export type LocalIpcPetHandlers = Pick<
  LocalIpcManagementHandlers,
  | "listPetsEnriched"
  | "searchPetCatalog"
  | "finalizePetInstall"
  | "removePet"
  | "listCompanions"
  | "updateCompanion"
  | "setPrimaryCompanion"
  | "getPetWardrobe"
  | "updatePetWardrobe"
  | "getPetActivities"
  | "setPetActivities"
  | "playPetActivity"
  | "resetPetPosition"
>;

export function createLocalIpcPetHandlers(): LocalIpcPetHandlers {
  return {
    listPetsEnriched: async () => {
      const state = getAppStateSnapshot();
      const companions = getCompanionSnapshot();
      const pets = await Promise.all(state.pets.installed.map(async (pet) => {
        const companion = companions.companions.find((item) => item.petId === pet.id);
        let format: "classic" | "motion" | undefined;
        let about3d: Pet3dFacts = {};
        try {
          const presentation = await readInstalledPetPresentation(pet.id, pet.source?.kind === "team" ? "team" : "personal");
          format = presentation.format;
          about3d = describe3dPet(pet, presentation);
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
          ...about3d,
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
        const snapshot = applyCompanionPatch(companion.id, patch);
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
  };
}
