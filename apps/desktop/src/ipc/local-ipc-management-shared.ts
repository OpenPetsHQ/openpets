import { recordAgentProvisioningActivity } from "../integrations/agent-provisioning-service.js";
import { getCompanionSnapshot } from "../state/companions-state.js";
import type { CompanionRecord } from "../state/companion-state.js";
import { IpcProtocolError, isRecord } from "./local-ipc-protocol.js";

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

export function resolveCompanionTarget(target: string): CompanionRecord {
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

export function summarizePatchKeys(value: unknown): string {
  if (!isRecord(value) || Array.isArray(value)) return "";
  const keys = Object.keys(value);
  return keys.length > 0 ? keys.join(", ") : "";
}

export async function runTrackedMutation<T>(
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
