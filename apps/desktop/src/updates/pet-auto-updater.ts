/**
 * Background catalog pet auto-update orchestrator.
 * Short-circuits on `catalog.v3.json` `generatedAt`, hydrates only pages for
 * installed catalog pets, verifies optional SHA-256 digests, and respects
 * per-pet failure backoff and source-lane isolation.
 */

import { createHash } from "node:crypto";
import type { CatalogPetV2, CatalogV3Index } from "@open-pets/pet-format/catalog-validation";

import type { InstalledPetState } from "../state/app-state-types.js";
import { evaluateCatalogPetUpdate } from "./pet-update-policy.js";
import { summarizeUpdateError, type PetUpdateLaneSnapshot } from "./update-coordinator-core.js";
import type { LaneCheckContext } from "./update-coordinator.js";

export interface PetAutoUpdaterDependencies {
  readonly currentAppVersion: string;
  readonly getInstalledPets: () => readonly InstalledPetState[];
  readonly fetchFreshCatalogIndex: () => Promise<CatalogV3Index>;
  readonly lookupCatalogPetsByIds: (
    petIds: readonly string[],
    index: CatalogV3Index,
  ) => Promise<ReadonlyMap<string, CatalogPetV2>>;
  readonly applyPetUpdate: (petId: string, catalogPet: CatalogPetV2) => Promise<{ readonly deferred?: boolean } | void>;
  readonly onCatalogRefreshed?: () => void;
  readonly log?: (level: "debug" | "info" | "warn", message: string, fields?: Record<string, unknown>) => void;
}

export async function checkAndApplyPetUpdates(
  context: LaneCheckContext,
  deps: PetAutoUpdaterDependencies,
  options: { readonly forceApply?: boolean } = {},
): Promise<PetUpdateLaneSnapshot> {
  const checkedAt = context.now();
  const forceApply = options.forceApply === true;
  const catalogInstalled = deps.getInstalledPets().filter(isEligibleCatalogPet);

  if (catalogInstalled.length === 0) {
    return {
      state: "current",
      updatedCount: 0,
      updatedIds: [],
      availableIds: [],
      deferredIds: [],
      checkedAt,
    };
  }

  const index = await deps.fetchFreshCatalogIndex();
  const petIds = catalogInstalled.map((pet) => pet.id);
  const cacheKey = buildPetCatalogCacheKey(index.generatedAt, deps.currentAppVersion, petIds);
  const persisted = context.stateStore.read();
  const hasPetBackoff = Object.keys(persisted.backoff).some((key) => key.startsWith("pets:"));

  if (
    !context.manual
    && !forceApply
    && !hasPetBackoff
    && persisted.lastPetCatalogGeneratedAt === cacheKey
  ) {
    deps.log?.("debug", "pet catalog cache key unchanged; skipping page fetches", {
      generatedAt: index.generatedAt,
    });
    return {
      state: "current",
      updatedCount: 0,
      updatedIds: [],
      availableIds: [],
      deferredIds: [],
      checkedAt,
    };
  }

  const catalogPets = await deps.lookupCatalogPetsByIds(petIds, index);

  const updatedIds: string[] = [];
  const availableIds: string[] = [];
  const deferredIds: string[] = [];
  const failures: { petId: string; reason: string }[] = [];

  for (const installed of catalogInstalled) {
    const catalogPet = catalogPets.get(installed.id);
    if (!catalogPet) {
      continue;
    }

    const evaluation = evaluateCatalogPetUpdate({
      installed,
      catalogPet,
      currentAppVersion: deps.currentAppVersion,
    });

    if (evaluation.status === "ineligible" || evaluation.status === "current") {
      continue;
    }

    if (evaluation.status === "incompatible") {
      deps.log?.("debug", "skipping incompatible catalog pet update", {
        petId: installed.id,
        requiredVersion: evaluation.requiredVersion,
      });
      continue;
    }

    if (!forceApply && !context.preferences.autoUpdatePets) {
      availableIds.push(installed.id);
      continue;
    }

    if (!forceApply && context.shouldSkipBackoff(installed.id, evaluation.targetKey)) {
      availableIds.push(installed.id);
      continue;
    }

    try {
      const outcome = await deps.applyPetUpdate(installed.id, catalogPet);
      context.clearFailure(installed.id);
      updatedIds.push(installed.id);
      if (outcome?.deferred) {
        deferredIds.push(installed.id);
      }
      deps.log?.("info", "background catalog pet update applied", {
        petId: installed.id,
        revision: evaluation.revision,
        deferredRefresh: outcome?.deferred === true,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Pet update failed.";
      context.recordFailure(installed.id, evaluation.targetKey, reason);
      availableIds.push(installed.id);
      if (forceApply) {
        failures.push({ petId: installed.id, reason: summarizeUpdateError(reason) });
      }
      deps.log?.("warn", "background catalog pet update failed", {
        petId: installed.id,
        reason,
      });
    }
  }

  if (availableIds.length === 0) {
    context.stateStore.update((current) => ({
      ...current,
      lastPetCatalogGeneratedAt: cacheKey,
    }));
  }

  if (updatedIds.length > 0) {
    deps.onCatalogRefreshed?.();
  }

  const state = updatedIds.length > 0
    ? "updated"
    : availableIds.length > 0
      ? "available"
      : "current";

  return {
    state,
    updatedCount: updatedIds.length,
    updatedIds,
    availableIds,
    deferredIds,
    ...(failures.length > 0 ? { failures } : {}),
    checkedAt,
  };
}

function isEligibleCatalogPet(pet: InstalledPetState): boolean {
  if (pet.builtIn) {
    return false;
  }
  return Boolean(pet.source && pet.source.kind !== "codex" && pet.source.kind !== "team" && "zip" in pet.source);
}

function buildPetCatalogCacheKey(generatedAt: string, appVersion: string, petIds: readonly string[]): string {
  const inventoryHash = createHash("sha256")
    .update([...petIds].sort().join(","))
    .digest("hex")
    .slice(0, 16);
  return `${generatedAt}|${appVersion}|${inventoryHash}`;
}
