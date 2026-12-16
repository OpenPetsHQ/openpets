import { error as logError } from "../shared/logger.js";

export type PetRefreshRole = "default" | "agent" | "lan" | "pinned";

export interface PetRefresher {
  readonly refreshAll: () => void | Promise<void>;
  readonly refreshForPetId: (petId: string) => void | Promise<void>;
}

const refreshRoleOrder: readonly PetRefreshRole[] = ["default", "agent", "lan", "pinned"];
const registeredRefreshers = new Map<PetRefreshRole, PetRefresher>();

/**
 * Register a window-content refresher for one pet role during startup.
 * Keeps `pet-window-refresh.ts` acyclic above lower window modules without
 * cycle-dodging dynamic imports.
 */
export function registerPetRefresher(role: PetRefreshRole, refresher: PetRefresher): () => void {
  registeredRefreshers.set(role, refresher);
  return () => {
    if (registeredRefreshers.get(role) === refresher) {
      registeredRefreshers.delete(role);
    }
  };
}

/** Clear all registered refreshers (used in unit tests). */
export function clearPetRefreshers(): void {
  registeredRefreshers.clear();
}

/**
 * Re-render every window currently showing `petId`, whatever its role
 * (default, agent, LAN visitor, pinned). Used when a per-pet
 * presentation preference changes: horizontal flip or the worn outfit.
 */
export function refreshPetWindowsForPetId(petId: string, reason: string): void {
  for (const role of refreshRoleOrder) {
    const refresher = registeredRefreshers.get(role);
    if (!refresher) continue;
    try {
      void Promise.resolve(refresher.refreshForPetId(petId)).catch((error: unknown) => {
        logRefreshFailure(role, reason, error);
      });
    } catch (error: unknown) {
      logRefreshFailure(role, reason, error);
    }
  }
}

/**
 * Re-render every pet window of every role. Used when a global presentation
 * preference changes, such as the speech bubble size or pet scale.
 */
export function refreshAllPetWindows(reason: string): void {
  for (const role of refreshRoleOrder) {
    const refresher = registeredRefreshers.get(role);
    if (!refresher) continue;
    try {
      void Promise.resolve(refresher.refreshAll()).catch((error: unknown) => {
        logRefreshFailure(role, reason, error);
      });
    } catch (error: unknown) {
      logRefreshFailure(role, reason, error);
    }
  }
}

function logRefreshFailure(role: string, reason: string, error: unknown): void {
  logError("pet.window", `refresh ${role} pet on ${reason} failed`, error instanceof Error ? error : { error });
}
