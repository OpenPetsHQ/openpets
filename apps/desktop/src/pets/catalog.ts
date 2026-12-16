import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { app } from "electron";
import { isCuratedCatalogPet } from "@open-pets/pet-format/catalog-v3";

import { createCatalogRemoteClient } from "./catalog-remote.js";
import { validateCatalogV2, type CatalogPetPackageMeta, type CatalogPetV2, type CatalogV2, type CatalogV3Index, type CatalogV3SearchPet } from "@open-pets/pet-format/catalog-validation";
import { isVersionNewer } from "../updates/update-version.js";

export const catalogUrl = "https://openpets.dev/pets/catalog.v2.json";
export const catalogV3Url = "https://openpets.dev/pets/catalog.v3.json";
export const catalogMotionUrl = "https://openpets.dev/pets/motion/catalog.v1.json";
const fixtureRelativePath = "catalog.v2.fixture.json";

/** A catalog pet as shown in Control Center; `requiresOpenPetsVersion` is set when this app is too old to install it. */
export type CatalogUiPet = CatalogPetV2 & { readonly requiresOpenPetsVersion?: string };

export interface CatalogUiState {
  readonly source: "remote" | "fixture" | "error";
  readonly pets: readonly CatalogUiPet[];
  readonly motionPets?: readonly CatalogUiPet[];
  readonly generatedAt?: string;
  readonly error?: string;
  readonly fallbackReason?: string;
  readonly version?: 2 | 3;
  readonly total?: number;
  readonly categories?: readonly { readonly id: "western" | "asian"; readonly label: string; readonly count: number }[];
  readonly page?: number;
  readonly pageCount?: number;
  readonly supportsCategories?: boolean;
  readonly originalsCount?: number;
  readonly featuredCount?: number;
}

export interface CatalogSearchUiState {
  readonly source: "remote" | "error";
  readonly pets: readonly CatalogV3SearchPet[];
  readonly total?: number;
  readonly error?: string;
}

let catalogRemote = createCatalogRemoteClient({ v2Url: catalogUrl, v3Url: catalogV3Url, motionUrl: catalogMotionUrl });

export function resetCatalogRemoteCache(): void {
  catalogRemote = createCatalogRemoteClient({ v2Url: catalogUrl, v3Url: catalogV3Url, motionUrl: catalogMotionUrl });
}

export interface FreshCatalogV3LookupSession {
  readonly index: CatalogV3Index;
  lookupPets(petIds: readonly string[]): Promise<ReadonlyMap<string, CatalogPetV2>>;
}

/**
 * Fetch fresh uncached catalog indexes (Classic v3 + Motion v1) so background
 * update checks observe newly published pet revisions during long-running sessions.
 */
export async function openFreshCatalogV3LookupSession(): Promise<FreshCatalogV3LookupSession> {
  const freshRemote = createCatalogRemoteClient({ v2Url: catalogUrl, v3Url: catalogV3Url, motionUrl: catalogMotionUrl });
  const [index, motionPets] = await Promise.all([
    freshRemote.getV3Index(),
    freshRemote.getMotionCatalog().catch(() => [] as readonly CatalogPetV2[]),
  ]);
  const motionById = new Map(motionPets.map((pet) => [pet.id, pet]));

  return {
    index,
    async lookupPets(petIds: readonly string[]): Promise<ReadonlyMap<string, CatalogPetV2>> {
      const requested = new Set(petIds);
      const found = new Map<string, CatalogPetV2>();
      if (requested.size === 0) {
        return found;
      }
      for (const id of requested) {
        const motionPet = motionById.get(id);
        if (motionPet) {
          found.set(id, motionPet);
        }
      }
      const remainingIds = [...requested].filter((id) => !found.has(id));
      if (remainingIds.length === 0) {
        return found;
      }
      const searchPets = await freshRemote.getV3Search(index);
      const remainingSet = new Set(remainingIds);
      const pagesToFetch = new Set<number>();
      for (const item of searchPets) {
        if (remainingSet.has(item.id)) {
          pagesToFetch.add(item.catalogPage);
        }
      }
      for (const pageNumber of pagesToFetch) {
        const pagePets = await freshRemote.getV3Page(pageNumber, index);
        for (const pet of pagePets) {
          if (remainingSet.has(pet.id)) {
            found.set(pet.id, pet);
          }
        }
      }
      return found;
    },
  };
}

export async function getCatalogUiState(): Promise<CatalogUiState> {
  const remoteV3 = await tryLoadRemoteCatalogV3Index();

  if (remoteV3.ok) {
    const firstPage = await tryLoadSurfaceableCatalogV3Page(0, remoteV3.index);
    if (!firstPage.ok) {
      return getV2OrFixtureCatalogUiState(`v3 page unavailable: ${firstPage.error}`);
    }
    return {
      source: "remote",
      pets: withInstallRequirements(filterSurfaceablePets(firstPage.pets)),
      generatedAt: remoteV3.index.generatedAt,
      version: 3,
      total: surfaceableTotal(remoteV3.index),
      categories: remoteV3.index.filters.categories,
      page: 0,
      pageCount: surfaceablePageCount(remoteV3.index),
      supportsCategories: true,
      originalsCount: remoteV3.index.filters.originalsCount,
      featuredCount: remoteV3.index.filters.featuredCount,
    };
  }

  return getV2OrFixtureCatalogUiState(remoteV3.error);
}

/**
 * Load the optional remote Motion catalog independently so Classic catalog
 * browsing never waits on Motion latency, while late Motion responses still
 * populate the renderer when they arrive.
 */
export async function getMotionCatalogUiState(): Promise<readonly CatalogUiPet[]> {
  return withInstallRequirements(await tryLoadRemoteMotionCatalog());
}

export async function getCatalogPageUiState(page: number): Promise<CatalogUiState> {
  if (!Number.isInteger(page) || page < 0) throw new Error("Catalog page must be a non-negative integer.");
  const remoteV3 = await tryLoadRemoteCatalogV3Index();
  if (!remoteV3.ok) return { source: "error", pets: [], error: remoteV3.error };
  if (page >= surfaceablePageCount(remoteV3.index)) throw new Error("Catalog page is out of range.");
  const pageResult = await tryLoadSurfaceableCatalogV3Page(page, remoteV3.index);
  if (!pageResult.ok) return { source: "error", pets: [], error: pageResult.error };

  return {
    source: "remote",
    pets: withInstallRequirements(filterSurfaceablePets(pageResult.pets)),
    generatedAt: remoteV3.index.generatedAt,
    version: 3,
    total: surfaceableTotal(remoteV3.index),
    categories: remoteV3.index.filters.categories,
    page,
    pageCount: surfaceablePageCount(remoteV3.index),
    supportsCategories: true,
    originalsCount: remoteV3.index.filters.originalsCount,
    featuredCount: remoteV3.index.filters.featuredCount,
  };
}

export async function getCatalogSearchUiState(): Promise<CatalogSearchUiState> {
  const remoteV3 = await tryLoadRemoteCatalogV3Index();
  if (!remoteV3.ok) return { source: "error", pets: [], error: remoteV3.error };

  try {
    const surfacedPets = getSurfaceableSearchPets(await catalogRemote.getV3Search(remoteV3.index), remoteV3.index);
    return { source: "remote", pets: surfacedPets, total: surfacedPets.length };
  } catch (error) {
    return { source: "error", pets: [], error: error instanceof Error ? error.message : "unknown error" };
  }
}

/** Look up an installable catalog pet; rejects pets that need a newer OpenPets. */
export async function getCatalogPet(petId: string): Promise<CatalogPetV2> {
  const pet = await findCatalogPet(petId);
  const required = getRequiredOpenPetsVersion(pet);
  if (required) throw new Error(`${pet.displayName} needs OpenPets ${required} or newer. Update OpenPets to install it.`);
  return pet;
}

async function findCatalogPet(petId: string): Promise<CatalogPetV2> {
  let v3LookupSucceeded = false;
  const remoteV3 = await tryLoadRemoteCatalogV3Index();
  if (remoteV3.ok) {
    try {
      const searchPets = await catalogRemote.getV3Search(remoteV3.index);
      v3LookupSucceeded = true;
      const searchPet = searchPets.find((pet) => pet.id === petId);
      if (searchPet) {
        const page = await catalogRemote.getV3Page(searchPet.catalogPage, remoteV3.index);
        const pet = page.find((candidate) => candidate.id === petId);
        if (pet) return pet;
      }
    } catch {
      // Fall through so visible pets remain installable during partial v3 outages.
      v3LookupSucceeded = false;
    }
  }

  // When v3 is unavailable, check Classic v2/fixture before the optional Motion
  // catalog so Classic fallback installs never wait on Motion latency.
  if (!v3LookupSucceeded) {
    let fallbackError: unknown = null;
    try {
      const catalog = await getV2CatalogOrFixture();
      const pet = catalog.pets.find((candidate) => candidate.id === petId);
      if (pet) return pet;
    } catch (error) {
      fallbackError = error;
    }

    const motionPets = await tryLoadRemoteMotionCatalog();
    const motionPet = motionPets.find((candidate) => candidate.id === petId);
    if (motionPet) return motionPet;

    if (fallbackError) throw fallbackError;
    throw new Error(`Pet is not available in the validated catalog: ${petId}`);
  }

  const motionPets = await tryLoadRemoteMotionCatalog();
  const motionPet = motionPets.find((candidate) => candidate.id === petId);
  if (motionPet) return motionPet;

  const catalog = await getV2CatalogOrFixture();
  const pet = catalog.pets.find((candidate) => candidate.id === petId);
  if (!pet) throw new Error(`Pet is not available in the validated catalog: ${petId}`);
  return pet;
}

async function getV2OrFixtureCatalogUiState(remoteV3Error: string): Promise<CatalogUiState> {

  const remote = await tryLoadRemoteCatalog();

  if (remote.ok) {
    return {
      source: "remote",
      pets: withInstallRequirements(remote.catalog.pets),
      generatedAt: remote.catalog.generatedAt,
      error: `v3 unavailable: ${remoteV3Error}`,
      fallbackReason: "v3_to_v2_remote",
      version: 2,
      total: remote.catalog.pets.length,
      supportsCategories: false,
    };
  }

  const fixture = await tryLoadFixtureCatalog();

  if (fixture.ok) {
    return {
      source: "fixture",
      pets: withInstallRequirements(fixture.catalog.pets),
      generatedAt: fixture.catalog.generatedAt,
      error: `Catalog unavailable: ${remoteV3Error}; v2 unavailable: ${remote.error}`,
      version: 2,
      total: fixture.catalog.pets.length,
      supportsCategories: false,
    };
  }

  return {
    source: "error",
    pets: [],
    error: `Catalog unavailable: ${remoteV3Error}; v2 unavailable: ${remote.error}. Fixture unavailable: ${fixture.error}`,
  };
}

function getRequiredOpenPetsVersion(pet: CatalogPetPackageMeta): string | undefined {
  return pet.minOpenPetsVersion && isVersionNewer(pet.minOpenPetsVersion, app.getVersion()) ? pet.minOpenPetsVersion : undefined;
}

function withInstallRequirements(pets: readonly CatalogPetV2[]): readonly CatalogUiPet[] {
  return pets.map((pet) => {
    const required = getRequiredOpenPetsVersion(pet);
    return required ? { ...pet, requiresOpenPetsVersion: required } : pet;
  });
}

function filterSurfaceablePets<T extends { readonly original?: boolean; readonly featured?: boolean }>(pets: readonly T[]): readonly T[] {
  return pets.filter(isCuratedCatalogPet);
}

function getSurfaceableSearchPets(pets: readonly CatalogV3SearchPet[], index: CatalogV3Index): readonly CatalogV3SearchPet[] {
  // Page numbers come from the unfiltered order so they line up with the paged listing.
  return filterSurfaceablePets(pets)
    .map((pet, surfaceIndex) => ({
      ...pet,
      catalogPage: Math.floor(surfaceIndex / index.pageSize),
    }));
}

function surfaceableTotal(index: CatalogV3Index): number {
  return (index.filters.originalsCount ?? 0) + (index.filters.featuredCount ?? 0);
}

function surfaceablePageCount(index: CatalogV3Index): number {
  return Math.ceil(surfaceableTotal(index) / index.pageSize);
}

async function tryLoadRemoteMotionCatalog(): Promise<readonly CatalogPetV2[]> {
  try {
    return await catalogRemote.getMotionCatalog();
  } catch {
    // Motion catalog is optional until live entries are published; never block Classic browsing.
    return [];
  }
}

async function tryLoadRemoteCatalogV3Index(): Promise<{ readonly ok: true; readonly index: CatalogV3Index } | { readonly ok: false; readonly error: string }> {
  try {
    const index = await catalogRemote.getV3Index();
    return { ok: true, index };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "unknown error" };
  }
}

async function tryLoadSurfaceableCatalogV3Page(page: number, index: CatalogV3Index): Promise<{ readonly ok: true; readonly pets: readonly CatalogPetV2[] } | { readonly ok: false; readonly error: string }> {
  try {
    return { ok: true, pets: await catalogRemote.getCuratedPage(page, index) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "unknown error" };
  }
}

async function tryLoadRemoteCatalog(): Promise<{ readonly ok: true; readonly catalog: CatalogV2 } | { readonly ok: false; readonly error: string }> {
  try {
    return { ok: true, catalog: await catalogRemote.getV2Catalog() };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "unknown error" };
  }
}

async function getV2CatalogOrFixture(): Promise<CatalogV2> {
  const remote = await tryLoadRemoteCatalog();
  if (remote.ok) return remote.catalog;
  const fixture = await tryLoadFixtureCatalog();
  if (fixture.ok) return fixture.catalog;
  throw new Error(`Catalog unavailable: ${remote.error}. Fixture unavailable: ${fixture.error}`);
}

async function tryLoadFixtureCatalog(): Promise<{ readonly ok: true; readonly catalog: CatalogV2 } | { readonly ok: false; readonly error: string }> {
  try {
    return { ok: true, catalog: validateCatalogV2(await loadFixtureCatalog()) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "unknown error" };
  }
}

async function loadFixtureCatalog(): Promise<unknown> {
  const fixturePath = join(app.getAppPath(), fixtureRelativePath);
  return JSON.parse(await readFile(fixturePath, "utf8")) as unknown;
}
