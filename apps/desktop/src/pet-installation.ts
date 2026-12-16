import { lstat, realpath, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";

import { assertPetPackageFiles } from "install-pet/spritesheet";
import { getAppStateSnapshot, installPetState, removePetState, setDefaultPet, upsertPetState, type OpenPetsStateV1 } from "./app-state.js";
import { getCatalogPet } from "./catalog.js";
import { assertMotionPetUnlocked, syncInstalledMotionPetCatalog, toCachedMotionCatalogMeta } from "./motion-unlocks-service.js";
import type { CatalogPetV2 } from "@open-pets/pet-format/catalog-validation";
import { resolveEffectiveCatalogPetPackage, verifyBufferSha256, type PetRefreshReason } from "./pet-update-policy.js";
import { maxCodexPetJsonBytes } from "@open-pets/pet-format/metadata";
import { validatePetPackageMetadata } from "@open-pets/pet-format/package";
import type { PetPackage } from "@open-pets/pet-format/package-types";
import { builtInPet } from "./built-in-pet.js";
import { defaultPetZipLimits, detectPetZipFormat, extractPetZip as extractPetArchive } from "@open-pets/pet-format/node/archive";
import { readBoundedRegularFile } from "@open-pets/pet-format/node/files";
import { assertOutputPathInside, hasSupportedZipMagic } from "@open-pets/pet-format/node/paths";
import { validateDesktopPetPackageAssets } from "./pet-atlas-validation.js";
import { assertInsideRoot, assertSafePetId, getPetsRoot } from "./pet-paths.js";
import { assertNoUnresolvedPetInstallTransaction, createPetInstallCandidate, createPetInstallStagingCandidate, getCanonicalInstalledPetDir, runPetInstallTransaction, withPetInstallLock } from "./pet-install-transaction.js";

const { maxZipDownloadBytes } = defaultPetZipLimits;
const downloadStallTimeoutMs = 30_000;
const downloadMaxDurationMs = 10 * 60_000;
const progressThrottleMs = 120;

export interface PetInstallProgress {
  readonly petId: string;
  readonly phase: "downloading" | "verifying" | "extracting";
  readonly receivedBytes?: number;
  readonly totalBytes?: number;
}

let installationChangeHandler: ((petId: string, removed: boolean, reason: PetRefreshReason) => void) | null = null;
let installProgressHandler: ((progress: PetInstallProgress | null) => void) | null = null;

/** Main supplies window effects only after the install transaction has committed. */
export function setPetInstallationChangeHandler(handler: typeof installationChangeHandler): void {
  installationChangeHandler = handler;
}

/** Main supplies Control Center progress notifications during catalog pet downloads. */
export function setPetInstallProgressHandler(handler: typeof installProgressHandler): void {
  installProgressHandler = handler;
}

function notifyInstallProgress(progress: PetInstallProgress | null): void {
  try {
    installProgressHandler?.(progress);
  } catch {
    // Progress broadcasting is best-effort UI feedback and must not interrupt installs.
    return;
  }
}

function notifyPetInstallationChanged(petId: string, removed = false, reason?: PetRefreshReason): void {
  try {
    const resolvedReason: PetRefreshReason = reason ?? (removed ? "remove" : "install");
    installationChangeHandler?.(petId, removed, resolvedReason);
  } catch (error) {
    // A presentation failure must not turn an already committed install into a reported rollback.
    console.error("Pet installation presentation refresh failed.", { petId, error });
  }
}

export interface LocalPetInstallResult {
  readonly state: OpenPetsStateV1;
  readonly petId: string;
  readonly displayName: string;
}

export async function installPet(petId: string): Promise<OpenPetsStateV1> {
  assertSafePetId(petId);
  return withPetInstallLock(petId, async () => {
    const petsRoot = getPetsRoot();
    await assertNoUnresolvedPetInstallTransaction(petsRoot, petId);
    if (getAppStateSnapshot().pets.installed.some((pet) => pet.id === petId)) {
      throw new Error(`Pet is already installed: ${petId}`);
    }

    // The lock intentionally covers catalog lookup and download: an install
    // must not recreate a removed or duplicate ID after its preflight check.
    const catalogPet = await getCatalogPet(petId);
    await assertMotionPetUnlocked(catalogPet);
    // The historical wardrobeZip field carries the full package, including activity-only extras.
    const effectivePackage = resolveEffectiveCatalogPetPackage(catalogPet);
    const zipUrl = effectivePackage.zipUrl;
    const expectedTotalBytes = catalogPet.wardrobeZip
      ? catalogPet.wardrobeZipBytes ?? catalogPet.zipBytes
      : catalogPet.zipBytes;

    try {
      notifyInstallProgress({
        petId,
        phase: "downloading",
        receivedBytes: 0,
        ...(expectedTotalBytes ? { totalBytes: expectedTotalBytes } : {}),
      });
      const zip = await downloadPetZip(zipUrl, (receivedBytes, headerTotalBytes) => {
        const totalBytes = headerTotalBytes ?? expectedTotalBytes;
        notifyInstallProgress({
          petId,
          phase: "downloading",
          receivedBytes,
          ...(totalBytes ? { totalBytes } : {}),
        });
      });
      notifyInstallProgress({ petId, phase: "verifying" });
      verifyBufferSha256(zip, effectivePackage.sha256);
      const candidate = await createPetInstallCandidate(petsRoot, petId);
      try {
        notifyInstallProgress({ petId, phase: "extracting" });
        await extractPetZip(zip, candidate);
        const { metadata } = await validateExtractedPet(candidate);
        if (metadata.id !== petId || metadata.id !== catalogPet.id) {
          throw new Error("Catalog pet package id does not match the requested pet.");
        }
        const state = await runPetInstallTransaction({
          petsRoot,
          petId: metadata.id,
          candidateDir: candidate,
          lockAlreadyHeld: true,
          validateCandidate: async (directory) => {
            const { metadata: validated } = await validateExtractedPet(directory);
            if (validated.id !== catalogPet.id) throw new Error("Catalog pet package id does not match the requested pet.");
          },
          mutateState: () => installPetState(
            {
              id: catalogPet.id,
              displayName: catalogPet.displayName,
              description: catalogPet.description,
              source: {
                kind: "catalog",
                catalogVersion: 2,
                zip: zipUrl,
                preview: catalogPet.preview,
                ...(effectivePackage.revision === undefined ? {} : { revision: effectivePackage.revision }),
                ...(effectivePackage.sha256 === undefined ? {} : { zipSha256: effectivePackage.sha256 }),
              },
            },
            catalogPet.format === "motion"
              ? { catalogMeta: toCachedMotionCatalogMeta(catalogPet) ?? null }
              : undefined,
          ),
        });
        if (catalogPet.format === "motion") {
          syncInstalledMotionPetCatalog(catalogPet);
        }
        notifyPetInstallationChanged(petId, false, "install");
        return state;
      } catch (error) {
        await rm(candidate, { recursive: true, force: true });
        throw error;
      }
    } finally {
      notifyInstallProgress(null);
    }
  });
}

/**
 * Replace an installed catalog pet with its full catalog package. Reuses the backup-and-promote install
 * transaction, so a failed download or invalid package leaves the current pet
 * untouched. Wardrobe preferences are keyed by pet id and survive the swap.
 */
export async function installPetWardrobe(petId: string): Promise<OpenPetsStateV1> {
  assertSafePetId(petId);
  return withPetInstallLock(petId, async () => {
    const petsRoot = getPetsRoot();
    await assertNoUnresolvedPetInstallTransaction(petsRoot, petId);
    const installed = getAppStateSnapshot().pets.installed.find((pet) => pet.id === petId);
    if (!installed || installed.builtIn) throw new Error(`Pet is not installed: ${petId}`);
    // Local folder/ZIP imports have no source; replacing them with the catalog
    // package would discard local edits, so only catalog installs qualify.
    if (!installed.source || !("zip" in installed.source)) {
      throw new Error("Only pets installed from the catalog can get pet extras from the catalog.");
    }
    const catalogPet = await getCatalogPet(petId);
    if (!catalogPet.wardrobeZip) throw new Error("This pet has no extras in the catalog.");
    const wardrobeZip = catalogPet.wardrobeZip;
    const zip = await downloadPetZip(wardrobeZip);
    verifyBufferSha256(zip, catalogPet.wardrobeZipSha256);
    const candidate = await createPetInstallCandidate(petsRoot, petId);
    try {
      await extractPetZip(zip, candidate);
      const petPackage = await validateExtractedPet(candidate);
      if (petPackage.format !== "classic") throw new Error("Catalog full package does not contain pet extras.");
      const { metadata } = petPackage;
      if (metadata.id !== petId) throw new Error("Catalog wardrobe package id does not match the installed pet.");
      if (!metadata.wardrobe && !metadata.activities?.length) throw new Error("Catalog full package does not contain pet extras.");
      const state = await runPetInstallTransaction({
        petsRoot,
        petId,
        candidateDir: candidate,
        lockAlreadyHeld: true,
        validateCandidate: async (directory) => {
          const validated = await validateExtractedPet(directory);
          if (validated.format !== "classic" || validated.metadata.id !== petId || (!validated.metadata.wardrobe && !validated.metadata.activities?.length)) throw new Error("Catalog full package changed during installation.");
        },
        mutateState: () => upsertPetState({
          id: petId,
          displayName: installed.displayName,
          description: installed.description,
          source: {
            kind: "catalog",
            catalogVersion: 2,
            zip: wardrobeZip,
            preview: catalogPet.preview,
            ...(catalogPet.revision === undefined ? {} : { revision: catalogPet.revision }),
            ...(catalogPet.wardrobeZipSha256 === undefined ? {} : { zipSha256: catalogPet.wardrobeZipSha256 }),
          },
        }),
      });
      notifyPetInstallationChanged(petId, false, "install");
      return state;
    } catch (error) {
      await rm(candidate, { recursive: true, force: true });
      throw error;
    }
  });
}

/**
 * Update an installed catalog pet (Classic or Motion) in-place using the atomic
 * install transaction, verifying optional SHA-256 metadata before extraction.
 */
export async function updateCatalogPet(
  petId: string,
  options: {
    readonly catalogPet?: CatalogPetV2;
    readonly reason?: "install" | "background-update";
  } = {},
): Promise<OpenPetsStateV1> {
  assertSafePetId(petId);
  return withPetInstallLock(petId, async () => {
    const petsRoot = getPetsRoot();
    await assertNoUnresolvedPetInstallTransaction(petsRoot, petId);
    const installed = getAppStateSnapshot().pets.installed.find((pet) => pet.id === petId);
    if (!installed || installed.builtIn) {
      throw new Error(`Pet is not installed: ${petId}`);
    }
    if (!installed.source || installed.source.kind === "codex" || installed.source.kind === "team" || !("zip" in installed.source)) {
      throw new Error("Only pets installed from the catalog can be updated from the catalog.");
    }
    const catalogPet = options.catalogPet ?? await getCatalogPet(petId);
    const effective = resolveEffectiveCatalogPetPackage(catalogPet);
    const zip = await downloadPetZip(effective.zipUrl);
    verifyBufferSha256(zip, effective.sha256);
    const candidate = await createPetInstallCandidate(petsRoot, petId);
    try {
      await extractPetZip(zip, candidate);
      const petPackage = await validateExtractedPet(candidate);
      if (petPackage.metadata.id !== petId || petPackage.metadata.id !== catalogPet.id) {
        throw new Error("Catalog pet update package id does not match the installed pet.");
      }
      const state = await runPetInstallTransaction({
        petsRoot,
        petId,
        candidateDir: candidate,
        lockAlreadyHeld: true,
        validateCandidate: async (directory) => {
          const validated = await validateExtractedPet(directory);
          if (validated.metadata.id !== petId) {
            throw new Error("Catalog pet update package changed during installation.");
          }
        },
        mutateState: () => upsertPetState(
          {
            id: petId,
            displayName: installed.displayName,
            description: installed.description,
            source: {
              kind: "catalog",
              catalogVersion: 2,
              zip: effective.zipUrl,
              preview: catalogPet.preview,
              ...(effective.revision === undefined ? {} : { revision: effective.revision }),
              ...(effective.sha256 === undefined ? {} : { zipSha256: effective.sha256 }),
            },
          },
          catalogPet.format === "motion"
            ? { catalogMeta: toCachedMotionCatalogMeta(catalogPet) ?? null }
            : undefined,
        ),
      });
      if (catalogPet.format === "motion") {
        syncInstalledMotionPetCatalog(catalogPet);
      }
      notifyPetInstallationChanged(petId, false, options.reason ?? "install");
      return state;
    } catch (error) {
      await rm(candidate, { recursive: true, force: true });
      throw error;
    }
  });
}

export async function installPetFromZipFile(zipPath: string): Promise<OpenPetsStateV1> {
  return (await installPetFromZipFileWithResult(zipPath)).state;
}

export async function installPetFromZipFileWithResult(zipPath: string): Promise<LocalPetInstallResult> {
  const zip = await readBoundedRegularFile(zipPath, maxZipDownloadBytes, "pet zip");
  return installPetFromZipBufferWithResult(zip);
}

export interface PetZipUrlInstallOptions {
  /** Hard cap on downloaded bytes; never above the shared local ZIP limit. */
  readonly maxBytes: number;
  /** Rejects URLs the caller does not accept; also applied to the final response URL. */
  readonly validateUrl: (value: string) => void;
}

/**
 * Downloads a user-confirmed pet ZIP and installs it through the same path as
 * a local ZIP import, so validation and limits stay identical.
 */
export async function installPetFromZipUrlWithResult(
  zipUrl: string,
  options: PetZipUrlInstallOptions,
): Promise<LocalPetInstallResult> {
  const maxBytes = Math.min(options.maxBytes, maxZipDownloadBytes);
  const zip = await downloadZip(zipUrl, maxBytes, options.validateUrl);
  return installPetFromZipBufferWithResult(zip);
}

async function installPetFromZipBufferWithResult(zip: Buffer): Promise<LocalPetInstallResult> {
  validateZipMagic(zip);
  const petsRoot = getPetsRoot();
  const candidate = await createPetInstallStagingCandidate(petsRoot);
  try {
    await extractPetZip(zip, candidate);
    const { metadata } = await validateExtractedPet(candidate);
    const state = await runPetInstallTransaction({
      petsRoot,
      petId: metadata.id,
      candidateDir: candidate,
      validateCandidate: async (directory) => {
        const candidatePackage = await validateExtractedPet(directory);
        if (candidatePackage.metadata.id !== metadata.id) throw new Error("Pet package id changed during installation.");
      },
      mutateState: () => upsertPetState({ id: metadata.id, displayName: metadata.displayName, description: metadata.description }),
    });
    notifyPetInstallationChanged(metadata.id);
    return { state, petId: metadata.id, displayName: metadata.displayName };
  } catch (error) {
    await rm(candidate, { recursive: true, force: true });
    throw error;
  }
}

export async function installPetFromFolder(folderPath: string): Promise<OpenPetsStateV1> {
  return (await installPetFromFolderWithResult(folderPath)).state;
}

export async function installPetFromFolderWithResult(folderPath: string, expectedId?: string): Promise<LocalPetInstallResult> {
  const sourceDir = resolve(folderPath);
  const sourceStats = await lstat(sourceDir);
  if (sourceStats.isSymbolicLink()) throw new Error("Pet folder cannot be a symlink.");
  if (!sourceStats.isDirectory()) throw new Error("Pet folder must be a directory.");
  if (await realpath(sourceDir) !== sourceDir) throw new Error("Pet folder path is not canonical.");
  const parsed = JSON.parse((await readBoundedRegularFile(join(sourceDir, "pet.json"), maxCodexPetJsonBytes, "pet.json")).toString("utf8")) as unknown;
  const parsedId = isRecord(parsed) && typeof parsed.id === "string" ? parsed.id : basename(sourceDir);
  const petPackage = validatePetPackageMetadata(parsed, parsedId);
  const { metadata } = petPackage;
  if (expectedId !== undefined && metadata.id !== expectedId) throw new Error("Pet package id does not match the expected pet.");
  assertSafePetId(metadata.id);
  const petsRoot = getPetsRoot();
  const candidate = await createPetInstallCandidate(petsRoot, metadata.id);
  try {
    assertInsideRoot(petsRoot, candidate);
    await validateDesktopPetPackageAssets(sourceDir, petPackage, { copyTo: candidate });
    await writeFile(join(candidate, "pet.json"), `${JSON.stringify(metadata, null, 2)}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
    const state = await runPetInstallTransaction({
      petsRoot,
      petId: metadata.id,
      candidateDir: candidate,
      validateCandidate: async (directory) => {
        const candidatePackage = await validateExtractedPet(directory);
        if (candidatePackage.metadata.id !== metadata.id) throw new Error("Pet package id changed during installation.");
      },
      mutateState: () => upsertPetState({ id: metadata.id, displayName: metadata.displayName, description: metadata.description }),
    });
    notifyPetInstallationChanged(metadata.id);
    return { state, petId: metadata.id, displayName: metadata.displayName };
  } catch (error) {
    await rm(candidate, { recursive: true, force: true });
    throw error;
  }
}

export async function removePet(petId: string): Promise<OpenPetsStateV1> {
  return withPetOperation(petId, async () => {
    if (petId === builtInPet.id) {
      throw new Error("Built-in pet cannot be removed.");
    }
    assertSafePetId(petId);
    const petsRoot = getPetsRoot();
    await assertNoUnresolvedPetInstallTransaction(petsRoot, petId);
    const dir = await getCanonicalInstalledPetDir(petsRoot, petId);
    const state = removePetState(petId);
    notifyPetInstallationChanged(petId, true);
    try {
      await rm(dir, { recursive: true, force: true });
    } catch (error) {
      throw new Error(`Pet was removed from OpenPets state, but local files could not be deleted from ${dir}. You may need to remove them manually. ${error instanceof Error ? error.message : ""}`.trim());
    }
    return state;
  });
}

export async function setDefaultInstalledPet(petId: string): Promise<OpenPetsStateV1> {
  if (petId === builtInPet.id) return setDefaultPet(petId);
  return withPetOperation(petId, async () => {
    assertSafePetId(petId);
    await assertNoUnresolvedPetInstallTransaction(getPetsRoot(), petId);
    return setDefaultPet(petId);
  });
}

export async function withPetOperation<T>(key: string, callback: () => Promise<T>): Promise<T> {
  return withPetInstallLock(key, callback);
}

async function downloadPetZip(
  zipUrl: string,
  onProgress?: (receivedBytes: number, totalBytes?: number) => void,
): Promise<Buffer> {
  return downloadZip(zipUrl, maxZipDownloadBytes, validateZipUrl, onProgress);
}

async function downloadZip(
  zipUrl: string,
  maxBytes: number,
  validateUrl: (value: string) => void,
  onProgress?: (receivedBytes: number, totalBytes?: number) => void,
): Promise<Buffer> {
  validateUrl(zipUrl);
  const controller = new AbortController();
  let timedOut = false;
  let stallTimeout: ReturnType<typeof setTimeout> | null = null;

  const armStallTimeout = (): void => {
    if (stallTimeout !== null) clearTimeout(stallTimeout);
    stallTimeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, downloadStallTimeoutMs);
    stallTimeout.unref?.();
  };

  const overallTimeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, downloadMaxDurationMs);
  overallTimeout.unref?.();
  armStallTimeout();

  try {
    const response = await fetch(zipUrl, {
      signal: controller.signal,
      redirect: "error",
      credentials: "omit",
    });

    validateUrl(response.url);
    if (response.url !== zipUrl) throw new Error("Zip download final URL changed.");
    if (!response.ok) throw new Error(`Zip download failed with HTTP ${response.status}.`);

    const contentLengthHeader = response.headers.get("content-length");
    const parsedLength = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : NaN;
    const headerTotalBytes = Number.isFinite(parsedLength) && parsedLength > 0 && parsedLength <= maxBytes
      ? parsedLength
      : undefined;

    const buffer = await readLimitedResponse(response, maxBytes, (receivedBytes) => {
      armStallTimeout();
      onProgress?.(receivedBytes, headerTotalBytes);
    });
    validateZipMagic(buffer);
    return buffer;
  } catch (error) {
    // Stop any partially read body (oversize, bad status) instead of leaving it streaming.
    controller.abort();
    if (timedOut) throw new Error("Zip download timed out.");
    throw error;
  } finally {
    if (stallTimeout !== null) clearTimeout(stallTimeout);
    clearTimeout(overallTimeout);
  }
}

function validateZipUrl(value: string): void {
  const url = new URL(value);
  if (url.protocol !== "https:") throw new Error("Zip URL must use https.");
  if (url.hostname !== "zip.openpets.dev") throw new Error("Zip URL host is not allowed.");
  if (!url.pathname.startsWith("/pets/")) throw new Error("Zip URL path is not allowed.");
  if (url.username || url.password) throw new Error("Zip URL cannot include credentials.");
  if (url.port) throw new Error("Zip URL cannot include a custom port.");
}

async function readLimitedResponse(
  response: Response,
  maxBytes: number,
  onChunk?: (receivedBytes: number) => void,
): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Zip response body is unavailable for bounded reading.");

  const chunks: Uint8Array[] = [];
  let total = 0;
  let lastProgressAt = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) throw new Error("Zip download is too large.");
    chunks.push(value);
    const now = Date.now();
    if (now - lastProgressAt >= progressThrottleMs) {
      lastProgressAt = now;
      onChunk?.(total);
    }
  }
  onChunk?.(total);

  return Buffer.concat(chunks, total);
}

function validateZipMagic(buffer: Buffer): void {
  if (!hasSupportedZipMagic(buffer)) {
    throw new Error("Downloaded file has an unsupported zip signature.");
  }
}

async function extractPetZip(zip: Buffer, tempDir: string): Promise<void> {
  const format = await detectPetZipFormat(zip);
  const files = await extractPetArchive(zip, tempDir, { format });
  if (format === "classic") assertPetPackageFiles(files);
}

async function validateExtractedPet(tempDir: string): Promise<PetPackage> {
  const petJsonPath = join(tempDir, "pet.json");
  assertOutputPathInside(tempDir, petJsonPath);

  const parsed = JSON.parse((await readBoundedRegularFile(petJsonPath, maxCodexPetJsonBytes, "pet.json")).toString("utf8")) as unknown;
  const parsedId = isRecord(parsed) && typeof parsed.id === "string" ? parsed.id : basename(tempDir);
  const petPackage = validatePetPackageMetadata(parsed, parsedId);
  assertSafePetId(petPackage.metadata.id);
  await validateDesktopPetPackageAssets(tempDir, petPackage, { exactPackage: true });
  return petPackage;
}


function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
