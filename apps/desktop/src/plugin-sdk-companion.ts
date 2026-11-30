import { randomUUID } from "node:crypto";
import { isCompanionActionId, type CompanionActionId, type CompanionActionOptions, type CompanionActionResult, type CompanionCapabilities, type CompanionState, type CompanionStateHandle } from "@open-pets/plugin-sdk/companion";
import type { PresentationOwnerToken } from "./companion-presentation.js";

import type { OpenPetsPetInfo } from "@open-pets/plugin-sdk";

export type PluginCompanionInfo = OpenPetsPetInfo;
export interface PluginPresentationEngine {
  capabilities(): Promise<CompanionCapabilities>;
  perform(owner: PresentationOwnerToken, action: CompanionActionId, options?: CompanionActionOptions): Promise<CompanionActionResult>;
  holdState(owner: PresentationOwnerToken, state: CompanionState): Promise<CompanionStateHandle>;
}
export interface PluginPresentationProvider {
  resolve(pluginId: string, companionId: string | null): { companionId: string; engine: PluginPresentationEngine } | null;
  resolveIdentity(pluginId: string, companionId: string | null): string | null;
  list(): PluginCompanionInfo[];
  onChange(handler: (pets: PluginCompanionInfo[]) => void): () => void;
  invalidateOwner(owner: PresentationOwnerToken): void;
}

export function createPluginCompanionApi(options: {
  provider: PluginPresentationProvider;
  owner: PresentationOwnerToken;
  isCurrentGeneration: () => boolean;
  requireActive: () => void;
}) {
  const handles = new Map<string, CompanionStateHandle>();
  function target(id: string | null) {
    return options.provider.resolve(options.owner.pluginId, id);
  }
  function validateState(state: unknown): CompanionState {
    if (typeof state !== "string" || !["idle", "listening", "processing", "speaking", "resting", "focusing"].includes(state)) throw new TypeError("Invalid companion state");
    return state as CompanionState;
  }
  return {
    target,
    async capabilities(id: string | null) {
      options.requireActive();
      return await target(id)?.engine.capabilities() ?? { available: false as const };
    },
    async perform(id: string | null, action: unknown, rawOptions: unknown) {
      options.requireActive();
      if (!isCompanionActionId(action)) throw new TypeError("Invalid companion action id");
      if (rawOptions !== undefined && (typeof rawOptions !== "object" || rawOptions === null || Array.isArray(rawOptions))) throw new TypeError("Invalid companion action options");
      const expiresAt = rawOptions === undefined ? undefined : (rawOptions as { expiresAt?: unknown }).expiresAt;
      if (expiresAt !== undefined && !Number.isSafeInteger(expiresAt)) throw new TypeError("Invalid action deadline");
      const resolved = target(id);
      if (!resolved) return { requestId: randomUUID(), companionId: null, actionId: action, status: "unsupported" as const };
      return resolved.engine.perform(options.owner, action, expiresAt === undefined ? {} : { expiresAt: expiresAt as number });
    },
    async holdState(id: string | null, state: unknown) {
      options.requireActive();
      const value = validateState(state);
      const resolved = target(id);
      if (!resolved) throw new Error("No available companion presenter.");
      const handle = await resolved.engine.holdState(options.owner, value);
      if (!options.isCurrentGeneration()) {
        await handle.release();
        throw new Error("Plugin is no longer active.");
      }
      handles.set(handle.token, handle);
      return { token: handle.token, companionId: handle.companionId };
    },
    async update(token: unknown, state: unknown) {
      options.requireActive();
      const handle = handles.get(String(token));
      if (!handle) throw new Error("State handle invalidated.");
      await handle.update(validateState(state));
    },
    async release(token: unknown) {
      const handle = handles.get(String(token));
      if (!handle) return;
      handles.delete(String(token));
      await handle.release();
    },
  };
}
