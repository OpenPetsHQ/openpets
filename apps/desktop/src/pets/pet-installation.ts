import { constants } from "node:fs";
import { lstat, open, realpath, rm, stat, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";

import { assertPetPackageFiles } from "install-pet/spritesheet";
import { getAppStateSnapshot } from "../state/state-store.js";
import { installPetState, removePetState, restoreBuiltInPetState, upsertPetState } from "../state/installed-pets-state.js";
import { setDefaultPet } from "../state/preferences-state.js";
import type { OpenPetsStateV1, StudioPetSource } from "../state/app-state-types.js";
import { fetchBoundedResponse } from "../shared/bounded-http.js";
import { getCatalogPet } from "./catalog.js";
import { assertMotionPetUnlocked, syncInstalledMotionPetCatalog, toCachedMotionCatalogMeta } from "../studio/motion-unlocks-service.js";
import type { CatalogPetV2 } from "@open-pets/pet-format/catalog-validation";
import { resolveEffectiveCatalogPetPackage, verifyBufferSha256, type PetRefreshReason } from "../updates/pet-update-policy.js";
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
    if (petId === builtInPet.id) {
      const state = restoreBuiltInPetState();
      notifyPetInstallationChanged(petId, false, "install");
      return state;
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
        const state = await runPetInstallTransaction({
          petsRoot,
          petId,
          candidateDir: candidate,
          lockAlreadyHeld: true,
          validateCandidate: async (directory) => {
            const { metadata } = await validateExtractedPet(directory);
            if (metadata.id !== petId || metadata.id !== catalogPet.id) {
              throw new Error("Catalog pet package id does not match the requested pet.");
            }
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
      const state = await runPetInstallTransaction({
        petsRoot,
        petId,
        candidateDir: candidate,
        lockAlreadyHeld: true,
        validateCandidate: async (directory) => {
          const petPackage = await validateExtractedPet(directory);
          if (petPackage.format !== "classic") throw new Error("Catalog full package does not contain pet extras.");
          const { metadata } = petPackage;
          if (metadata.id !== petId) throw new Error("Catalog wardrobe package id does not match the installed pet.");
          if (!metadata.wardrobe && !metadata.activities?.length) throw new Error("Catalog full package does not contain pet extras.");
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
      const state = await runPetInstallTransaction({
        petsRoot,
        petId,
        candidateDir: candidate,
        lockAlreadyHeld: true,
        validateCandidate: async (directory) => {
          const petPackage = await validateExtractedPet(directory);
          if (petPackage.metadata.id !== petId || petPackage.metadata.id !== catalogPet.id) {
            throw new Error("Catalog pet update package id does not match the installed pet.");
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

export async function installPetFromZipFileWithResult(zipPath: string): Promise<LocalPetInstallResult> {
  const zip = await readBoundedUserPickedFile(zipPath, maxZipDownloadBytes, "pet zip");
  return installPetFromZipBufferWithResult(zip);
}

export interface PetZipUrlInstallOptions {
  /** Hard cap on downloaded bytes; never above the shared local ZIP limit. */
  readonly maxBytes: number;
  /** Rejects URLs the caller does not accept; also applied to the final response URL. */
  readonly validateUrl: (value: string) => void;
  /** The Studio project the ZIP comes from, or null for one hosted elsewhere. */
  readonly studioProjectId: string | null;
  /** Which pictures of the project the ZIP holds, when the caller knows. */
  readonly studioVersion?: Pick<StudioPetSource, "atlasVersion" | "outfitVersions">;
  /** The user's own copy of an official pet takes that pet's place; nothing else from Studio may. */
  readonly replacesOfficialPet?: boolean;
}

/**
 * Downloads a user-confirmed pet ZIP and installs it through the same path as
 * a local ZIP import, so validation and limits stay identical. A Studio pet
 * remembers its project, and reports progress under that project's id because
 * its pet id is only known once the package has been read.
 */
export async function installPetFromZipUrlWithResult(
  zipUrl: string,
  options: PetZipUrlInstallOptions,
): Promise<LocalPetInstallResult> {
  const maxBytes = Math.min(options.maxBytes, maxZipDownloadBytes);
  const projectId = options.studioProjectId;
  if (projectId === null) {
    return installPetFromZipBufferWithResult(await downloadZip(zipUrl, maxBytes, options.validateUrl));
  }
  try {
    const zip = await downloadZip(zipUrl, maxBytes, options.validateUrl, (receivedBytes, totalBytes) => {
      notifyInstallProgress({
        petId: projectId,
        phase: "downloading",
        receivedBytes,
        ...(totalBytes ? { totalBytes } : {}),
      });
    });
    notifyInstallProgress({ petId: projectId, phase: "extracting" });
    return await installPetFromZipBufferWithResult(zip, {
      kind: "studio",
      projectId,
      ...options.studioVersion,
    }, options.replacesOfficialPet);
  } finally {
    notifyInstallProgress(null);
  }
}

/**
 * A Studio pet can carry the id of the official pet it was copied from. Someone
 * else's must never replace that one; the user's own copy may, when they ask.
 */
function assertStudioPetIdAvailable(petId: string, replacesOfficialPet: boolean): void {
  if (petId === builtInPet.id) {
    throw new Error(`This pet uses the id of ${builtInPet.displayName}, which comes with OpenPets.`);
  }
  const existing = getAppStateSnapshot().pets.installed.find((pet) => pet.id === petId);
  const isOfficial = existing?.source !== undefined && "zip" in existing.source;
  if (isOfficial && replacesOfficialPet) {
    return;
  }
  if (existing?.source && existing.source.kind !== "studio") {
    throw new Error(`You already have another version of this pet (${existing.displayName}). Remove it first to add this one.`);
  }
}

async function installPetFromZipBufferWithResult(
  zip: Buffer,
  studioSource: StudioPetSource | null = null,
  replacesOfficialPet = false,
): Promise<LocalPetInstallResult> {
  validateZipMagic(zip);
  const petsRoot = getPetsRoot();
  const candidate = await createPetInstallStagingCandidate(petsRoot);
  try {
    await extractPetZip(zip, candidate);
    const petPackage = await readExtractedPetPackage(candidate);
    const { metadata } = petPackage;
    if (studioSource !== null) {
      assertStudioPetIdAvailable(metadata.id, replacesOfficialPet);
    }
    const state = await runPetInstallTransaction({
      petsRoot,
      petId: metadata.id,
      candidateDir: candidate,
      validateCandidate: async (directory) => {
        await validateDesktopPetPackageAssets(directory, petPackage, { exactPackage: true });
      },
      mutateState: () => upsertPetState({
        id: metadata.id,
        displayName: metadata.displayName,
        description: metadata.description,
        ...(studioSource === null ? {} : { source: studioSource }),
      }),
    });
    notifyPetInstallationChanged(metadata.id);
    return { state, petId: metadata.id, displayName: metadata.displayName };
  } catch (error) {
    await rm(candidate, { recursive: true, force: true });
    throw error;
  }
}

export async function installPetFromFolderWithResult(
  folderPath: string,
  expectedId?: string,
  options: {
    /** Renew the files of a pet that is not on the user's list, without adding it. */
    readonly filesOnly?: boolean;
  } = {},
): Promise<LocalPetInstallResult> {
  const sourceDir = await realpath(resolve(folderPath));
  const sourceStats = await lstat(sourceDir);
  if (!sourceStats.isDirectory()) throw new Error("Pet folder must be a directory.");
  const parsed = JSON.parse((await readBoundedRegularFile(join(sourceDir, "pet.json"), maxCodexPetJsonBytes, "pet.json")).toString("utf8")) as unknown;
  const parsedId = isRecord(parsed) && typeof parsed.id === "string" ? parsed.id : basename(sourceDir);
  const petPackage = validatePetPackageMetadata(parsed, parsedId);
  const { metadata } = petPackage;
  if (expectedId !== undefined && metadata.id !== expectedId) throw new Error("Pet package id does not match the expected pet.");
  assertSafePetId(metadata.id);
  const petsRoot = getPetsRoot();
  const candidate = await createPetInstallCandidate(petsRoot, metadata.id);
  try {
    const canonicalPetsRoot = await realpath(petsRoot);
    assertInsideRoot(canonicalPetsRoot, candidate);
    await validateDesktopPetPackageAssets(sourceDir, petPackage, { copyTo: candidate });
    await writeFile(join(candidate, "pet.json"), `${JSON.stringify(metadata, null, 2)}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
    const state = await runPetInstallTransaction({
      petsRoot: canonicalPetsRoot,
      petId: metadata.id,
      candidateDir: candidate,
      mutateState: () => options.filesOnly
        ? getAppStateSnapshot()
        : upsertPetState({ id: metadata.id, displayName: metadata.displayName, description: metadata.description }),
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
    assertSafePetId(petId);
    const petsRoot = getPetsRoot();
    await assertNoUnresolvedPetInstallTransaction(petsRoot, petId);
    const dir = await getCanonicalInstalledPetDir(petsRoot, petId);
    const state = removePetState(petId);
    notifyPetInstallationChanged(petId, true);
    // The built-in pet's files stay: it is the fallback when no other pet works.
    if (petId === builtInPet.id) return state;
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
  let lastProgressAt = 0;
  let lastLoadedBytes = 0;
  let lastTotalBytes: number | undefined;
  const lease = await fetchBoundedResponse(zipUrl, {
    timeoutMs: downloadMaxDurationMs,
    stallTimeoutMs: downloadStallTimeoutMs,
    maxBytes,
    redirect: "error",
    credentials: "omit",
    unrefTimeout: true,
    requireBody: true,
    timeoutMessage: "Zip download timed out.",
    oversizedMessage: "Zip download is too large.",
    missingBodyMessage: "Zip response body is unavailable for bounded reading.",
    onProgress: (receivedBytes, totalBytes) => {
      lastLoadedBytes = receivedBytes;
      lastTotalBytes = totalBytes;
      const now = Date.now();
      if (now - lastProgressAt >= progressThrottleMs) {
        lastProgressAt = now;
        onProgress?.(receivedBytes, totalBytes);
      }
    },
  });

  try {
    const response = lease.response;
    validateUrl(response.url);
    if (response.url !== zipUrl) throw new Error("Zip download final URL changed.");
    if (!response.ok) throw new Error(`Zip download failed with HTTP ${response.status}.`);

    const contentLengthHeader = response.headers.get("content-length");
    const parsedLength = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : NaN;
    const headerTotalBytes = Number.isFinite(parsedLength) && parsedLength > 0 && parsedLength <= maxBytes
      ? parsedLength
      : undefined;
    lastTotalBytes = headerTotalBytes;

    const buffer = await lease.readBytes();
    onProgress?.(buffer.byteLength, lastTotalBytes ?? lastLoadedBytes);
    validateZipMagic(buffer);
    return buffer;
  } finally {
    await lease.release();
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

async function readBoundedUserPickedFile(path: string, maxBytes: number, label: string): Promise<Buffer> {
  const resolved = resolve(path);
  const stats = await stat(resolved);
  if (!stats.isFile()) throw new Error(`${label} must be a file.`);
  if (stats.size <= 0 || stats.size > maxBytes) throw new Error(`${label} size is invalid.`);
  const file = await open(resolved, constants.O_RDONLY);
  try {
    const openedStats = await file.stat();
    if (!openedStats.isFile() || openedStats.size <= 0 || openedStats.size > maxBytes) {
      throw new Error(`${label} size is invalid.`);
    }
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, maxBytes + 1));
    while (true) {
      const remaining = maxBytes + 1 - totalBytes;
      const { bytesRead } = await file.read(chunk, 0, Math.min(chunk.length, remaining), null);
      if (bytesRead === 0) break;
      totalBytes += bytesRead;
      if (totalBytes > maxBytes) {
        throw new Error(`${label} size is invalid.`);
      }
      chunks.push(Buffer.from(chunk.subarray(0, bytesRead)));
    }
    if (totalBytes <= 0) {
      throw new Error(`${label} size is invalid.`);
    }
    return chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, totalBytes);
  } finally {
    await file.close();
  }
}

async function readExtractedPetPackage(tempDir: string): Promise<PetPackage> {
  const petJsonPath = join(tempDir, "pet.json");
  assertOutputPathInside(tempDir, petJsonPath);

  const parsed = JSON.parse((await readBoundedRegularFile(petJsonPath, maxCodexPetJsonBytes, "pet.json")).toString("utf8")) as unknown;
  const parsedId = isRecord(parsed) && typeof parsed.id === "string" ? parsed.id : basename(tempDir);
  const petPackage = validatePetPackageMetadata(parsed, parsedId);
  assertSafePetId(petPackage.metadata.id);
  return petPackage;
}

async function validateExtractedPet(tempDir: string): Promise<PetPackage> {
  const petPackage = await readExtractedPetPackage(tempDir);
  await validateDesktopPetPackageAssets(tempDir, petPackage, { exactPackage: true });
  return petPackage;
}


function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
