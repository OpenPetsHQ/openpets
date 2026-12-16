/**
 * Pure policy for v5 hash-verified catalog pet auto-updates and deferred
 * visual refresh while a pet carrier is busy.
 */

import { createHash } from "node:crypto";
import type { CatalogPetV2 } from "@open-pets/pet-format/catalog-validation";

import type { InstalledPetState } from "../state/app-state-types.js";
import { isVersionNewer } from "./update-version.js";

export interface EffectiveCatalogPetPackage {
  readonly zipUrl: string;
  readonly sha256?: string;
  readonly revision?: number;
}

export type CatalogPetUpdateEvaluation =
  | { readonly status: "ineligible"; readonly reason: string }
  | { readonly status: "incompatible"; readonly requiredVersion: string }
  | { readonly status: "current" }
  | {
      readonly status: "update-available";
      readonly zipUrl: string;
      readonly expectedSha256?: string;
      readonly revision?: number;
      readonly targetKey: string;
    };

export function resolveEffectiveCatalogPetPackage(catalogPet: CatalogPetV2): EffectiveCatalogPetPackage {
  if (catalogPet.wardrobeZip) {
    return {
      zipUrl: catalogPet.wardrobeZip,
      sha256: catalogPet.wardrobeZipSha256,
      revision: catalogPet.revision,
    };
  }
  return {
    zipUrl: catalogPet.zip,
    sha256: catalogPet.zipSha256,
    revision: catalogPet.revision,
  };
}

export function evaluateCatalogPetUpdate(input: {
  readonly installed: InstalledPetState;
  readonly catalogPet: CatalogPetV2;
  readonly currentAppVersion: string;
}): CatalogPetUpdateEvaluation {
  const { installed, catalogPet, currentAppVersion } = input;
  if (installed.builtIn) {
    return { status: "ineligible", reason: "built-in" };
  }
  if (!installed.source || installed.source.kind === "codex" || installed.source.kind === "team" || !("zip" in installed.source)) {
    return { status: "ineligible", reason: "non-catalog" };
  }

  if (catalogPet.minOpenPetsVersion && isVersionNewer(catalogPet.minOpenPetsVersion, currentAppVersion)) {
    return { status: "incompatible", requiredVersion: catalogPet.minOpenPetsVersion };
  }

  const effective = resolveEffectiveCatalogPetPackage(catalogPet);
  const urlChanged = effective.zipUrl !== installed.source.zip;
  const shaChanged = effective.sha256 !== undefined && effective.sha256 !== installed.source.zipSha256;
  const revisionAdvanced = effective.revision !== undefined
    && (installed.source.revision === undefined || effective.revision > installed.source.revision);

  if (!urlChanged && !shaChanged && !revisionAdvanced) {
    return { status: "current" };
  }

  const targetKey = effective.sha256
    ?? (effective.revision !== undefined ? `rev:${effective.revision}:${effective.zipUrl}` : effective.zipUrl);

  return {
    status: "update-available",
    zipUrl: effective.zipUrl,
    expectedSha256: effective.sha256,
    revision: effective.revision,
    targetKey,
  };
}

/** Verify downloaded pet ZIP bytes against an optional catalog SHA-256 digest before extraction. */
export function verifyBufferSha256(bytes: Buffer, expectedSha256: string | undefined): void {
  if (!expectedSha256) {
    return;
  }
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== expectedSha256.toLowerCase()) {
    throw new Error("Catalog pet archive SHA-256 verification failed.");
  }
}

export type PetRefreshReason = "install" | "remove" | "background-update";

export interface DeferredPetRefreshQueue {
  requestRefresh(petId: string, reason: PetRefreshReason): "refreshed" | "deferred";
  flushIfIdle(petId?: string): readonly string[];
  clear(petId?: string): void;
  hasPending(petId: string): boolean;
  getPendingIds(): readonly string[];
}

export function createDeferredPetRefreshQueue(options: {
  readonly isPetBusy: (petId: string) => boolean;
  readonly onRefresh: (petId: string) => void;
}): DeferredPetRefreshQueue {
  const pending = new Set<string>();

  return {
    requestRefresh(petId, reason) {
      if (reason !== "background-update") {
        pending.delete(petId);
        options.onRefresh(petId);
        return "refreshed";
      }
      if (options.isPetBusy(petId)) {
        pending.add(petId);
        return "deferred";
      }
      pending.delete(petId);
      options.onRefresh(petId);
      return "refreshed";
    },

    flushIfIdle(petId) {
      const targets = petId ? (pending.has(petId) ? [petId] : []) : [...pending];
      const flushed: string[] = [];
      for (const id of targets) {
        if (!options.isPetBusy(id)) {
          pending.delete(id);
          options.onRefresh(id);
          flushed.push(id);
        }
      }
      return flushed;
    },

    clear(petId) {
      if (petId === undefined) {
        pending.clear();
      } else {
        pending.delete(petId);
      }
    },

    hasPending(petId) {
      return pending.has(petId);
    },

    getPendingIds() {
      return [...pending];
    },
  };
}
