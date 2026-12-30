import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";

import { motionMaxClipBytes } from "@open-pets/pet-format/motion";
import { maxCodexPetJsonBytes } from "@open-pets/pet-format/metadata";
import { motionMaxTotalBytes } from "@open-pets/pet-format/node/package-validation";
import { validatePetPackageMetadata } from "@open-pets/pet-format/package";
import { validatePetSpritesheetPath } from "install-pet/spritesheet";

import { builtInPet, legacyBuiltInPetId } from "../pets/built-in-pet.js";
import { transactionPattern, transactionRootName } from "../pets/pet-install-transaction-protocol.js";
import { assertSafePetId, getInstalledPetDir, getTeamPetDir } from "../pets/pet-paths.js";
import { warn } from "../shared/logger.js";
import { STUDIO_PROJECT_ID_PATTERN } from "../studio/studio-contract-types.js";
import type { InstalledPetState } from "./app-state-types.js";
import { isFileAccessError } from "./v5-domain.js";

const uuidV4Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const outfitVersionPattern = /^[a-zA-Z0-9_-]{3,64}:\d{1,9}$/;
const maxOutfitVersions = 16;

function isOutfitVersionList(value: unknown): value is readonly string[] {
  return Array.isArray(value)
    && value.length <= maxOutfitVersions
    && value.every((entry) => typeof entry === "string" && outfitVersionPattern.test(entry));
}

/** Validate and normalize a persisted installed-pet source descriptor. */
export function normalizeSource(value: unknown): InstalledPetState["source"] | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  if (value.kind === "codex" && typeof value.path === "string") {
    return { kind: "codex", path: value.path };
  }

  if (value.kind === "studio" && typeof value.projectId === "string" && STUDIO_PROJECT_ID_PATTERN.test(value.projectId)) {
    const { atlasVersion, outfitVersions } = value;
    const isKnownVersion = typeof atlasVersion === "number" && Number.isInteger(atlasVersion) && atlasVersion > 0;
    return {
      kind: "studio",
      projectId: value.projectId,
      ...(isKnownVersion ? { atlasVersion } : {}),
      ...(isOutfitVersionList(outfitVersions) ? { outfitVersions } : {}),
    };
  }

  if (
    value.kind === "team"
    && typeof value.organizationId === "string"
    && typeof value.itemId === "string"
    && typeof value.artifactVersionId === "string"
    && typeof value.releaseId === "string"
    && [
      value.organizationId,
      value.itemId,
      value.artifactVersionId,
      value.releaseId,
    ].every((part) => /^[A-Za-z0-9._:-]{1,160}$/.test(part))
  ) {
    return {
      kind: "team",
      organizationId: value.organizationId,
      itemId: value.itemId,
      artifactVersionId: value.artifactVersionId,
      releaseId: value.releaseId,
    };
  }

  if (value.catalogVersion !== 2 || typeof value.zip !== "string" || typeof value.preview !== "string") return undefined;

  const revision = typeof value.revision === "number"
    && Number.isInteger(value.revision)
    && value.revision >= 1
    && value.revision <= 1_000_000_000
    ? value.revision
    : undefined;
  const zipSha256 = typeof value.zipSha256 === "string" && /^[0-9a-f]{64}$/.test(value.zipSha256)
    ? value.zipSha256
    : undefined;

  return {
    kind: "catalog",
    catalogVersion: 2,
    zip: value.zip,
    preview: value.preview,
    ...(revision === undefined ? {} : { revision }),
    ...(zipSha256 === undefined ? {} : { zipSha256 }),
  };
}

/** Recover team pet ownership hints from team state during startup normalization. */
export function loadTeamPetOwnershipMap(userDataPath: string): ReadonlyMap<string, InstalledPetState["source"]> {
  const map = new Map<string, InstalledPetState["source"]>();
  try {
    const raw = JSON.parse(readFileSync(join(userDataPath, "openpets-team-state.json"), "utf8")) as unknown;
    if (!isRecord(raw) || typeof raw.organizationId !== "string" || !isRecord(raw.desiredPack) || !Array.isArray(raw.desiredPack.items)) {
      return map;
    }
    for (const item of raw.desiredPack.items) {
      if (!isRecord(item) || item.type !== "pet" || typeof item.id !== "string") continue;
      // Use sentinel version/release IDs so reconcileTeamPack does not assume the desired
      // version is already installed on disk and will re-verify/reinstall on next sync.
      const source = normalizeSource({
        kind: "team",
        organizationId: raw.organizationId,
        itemId: item.itemId,
        artifactVersionId: "recovered",
        releaseId: "recovered",
      });
      if (source) map.set(item.id, source);
    }
  } catch (error) {
    // Missing or unreadable team state; no team ownership metadata available.
    warn("state", "failed to read team ownership state; ignoring metadata", { error: String(error) });
    return map;
  }
  return map;
}

/** Normalize one installed-pet record while keeping companion identity intact if fields were damaged. */
export function normalizeInstalledPet(value: unknown): InstalledPetState | null {
  if (!isRecord(value) || typeof value.id !== "string") {
    return null;
  }

  try {
    assertSafePetId(value.id);
  } catch {
    return null;
  }

  // Keep any pet with a valid safe ID even if its displayName was damaged,
  // so its companion UUID, personality, and chat archive stay intact.
  const rawName = typeof value.displayName === "string" ? value.displayName.trim() : "";
  const displayName = (rawName || value.id).slice(0, 80);

  const source = normalizeSource(value.source);
  return {
    id: value.id,
    displayName,
    description: typeof value.description === "string" ? value.description : undefined,
    builtIn: value.id === builtInPet.id ? true : value.builtIn === true,
    protected: value.id !== builtInPet.id && value.protected === true,
    installed: true,
    source,
    broken: typeof value.broken === "boolean" ? value.broken : undefined,
    brokenReason: typeof value.brokenReason === "string" ? value.brokenReason : undefined,
  };
}

/**
 * Normalize the installed-pets list and report whether any corrupt records were dropped.
 * A V5 list without the built-in pet means the user removed it. It comes back when the list
 * is older or damaged, and when no other pet works.
 */
export function normalizeInstalledPets(
  value: Record<string, unknown>,
  recoveryUserDataPath?: string,
): { readonly pets: InstalledPetState[]; readonly droppedInvalid: boolean } {
  const hasValidInstalledArray = isRecord(value.pets) && Array.isArray(value.pets.installed);
  let droppedInvalid = !hasValidInstalledArray && (Object.hasOwn(value, "pets") || value.version !== undefined);
  const installed = hasValidInstalledArray ? (value.pets as { installed: unknown[] }).installed : [];

  const teamOwnership = recoveryUserDataPath ? loadTeamPetOwnershipMap(recoveryUserDataPath) : undefined;
  const seen = new Set<string>([builtInPet.id]);
  const normalized: InstalledPetState[] = [];
  let hasBuiltInPet = value.version !== 5;
  for (const raw of installed) {
    const pet = normalizeInstalledPet(raw);
    if (!pet) {
      droppedInvalid = true;
      continue;
    }
    if (pet.id === builtInPet.id) hasBuiltInPet = true;
    if (seen.has(pet.id)) continue;
    seen.add(pet.id);
    if (!pet.source && teamOwnership && recoveryUserDataPath) {
      const teamSource = teamOwnership.get(pet.id);
      if (teamSource && !existsSync(join(recoveryUserDataPath, "pets", pet.id))) {
        normalized.push({ ...pet, protected: true, source: teamSource });
        continue;
      }
    }
    normalized.push(pet);
  }

  // Only during startup recovery: if a V5 pets inventory was damaged/truncated while
  // companion records are still intact, retain pet entries for those companions so
  // their UUIDs, personalities, and chat archives survive (never run during normal uninstall).
  if (recoveryUserDataPath && teamOwnership && value.version === 5 && isRecord(value.companions) && Array.isArray(value.companions.companions)) {
    for (const entry of value.companions.companions) {
      if (!isRecord(entry) || typeof entry.petId !== "string") continue;
      if (entry.petId === builtInPet.id) hasBuiltInPet = true;
      if (seen.has(entry.petId)) continue;
      if (typeof entry.id !== "string" || !uuidV4Pattern.test(entry.id)) continue;
      try {
        assertSafePetId(entry.petId);
      } catch {
        continue;
      }
      const teamSource = teamOwnership.get(entry.petId);
      // Do not misclassify an orphaned team-pets/ directory as a personal pet if team state is unavailable.
      if (!teamSource && existsSync(join(recoveryUserDataPath, "team-pets", entry.petId)) && !existsSync(join(recoveryUserDataPath, "pets", entry.petId))) {
        continue;
      }
      const rawName = typeof entry.displayName === "string" ? entry.displayName.trim() : "";
      seen.add(entry.petId);
      normalized.push({
        id: entry.petId,
        displayName: (rawName || entry.petId).slice(0, 80),
        builtIn: false,
        protected: Boolean(teamSource),
        installed: true,
        ...(teamSource ? { source: teamSource } : {}),
      });
    }
  }

  const hasOtherWorkingPet = normalized.some((pet) => !pet.broken);
  const keepsBuiltInPet = hasBuiltInPet || droppedInvalid || !hasOtherWorkingPet;
  return { pets: keepsBuiltInPet ? [builtInPet, ...normalized] : normalized, droppedInvalid };
}

/** Identify pet IDs currently blocked by unresolved install transactions on disk. */
export function readUnresolvedTransactionPetIds(petsRoot: string): {
  readonly blockedPetIds: ReadonlySet<string>;
  readonly hasUnresolved: boolean;
  readonly unreadable: boolean;
} {
  const txRoot = join(petsRoot, transactionRootName);
  let entries: string[];
  try {
    const stats = lstatSync(txRoot);
    if (!stats.isDirectory() || stats.isSymbolicLink()) {
      return { blockedPetIds: new Set(), hasUnresolved: true, unreadable: true };
    }
    entries = readdirSync(txRoot);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return { blockedPetIds: new Set(), hasUnresolved: false, unreadable: false };
    }
    return { blockedPetIds: new Set(), hasUnresolved: true, unreadable: true };
  }

  const blockedPetIds = new Set<string>();
  let hasUnknownEntry = false;
  for (const name of entries) {
    const match = transactionPattern.exec(name);
    if (match?.[1]) blockedPetIds.add(match[1]);
    else hasUnknownEntry = true;
  }
  return { blockedPetIds, hasUnresolved: entries.length > 0, unreadable: hasUnknownEntry };
}

/** Scan `userData/pets/` for valid installed pets missing from recovered state. */
export function discoverInstalledPetsOnDisk(userDataPath: string): {
  readonly pets: InstalledPetState[];
  readonly complete: boolean;
} {
  const petsRoot = join(userDataPath, "pets");
  let resolvedPetsRoot: string;
  let entries: string[];
  try {
    const rootStats = statSync(petsRoot);
    if (!rootStats.isDirectory()) return { pets: [], complete: false };
    resolvedPetsRoot = realpathSync(petsRoot);
    entries = readdirSync(resolvedPetsRoot).sort();
  } catch (error) {
    const missing = typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
    return { pets: [], complete: missing };
  }

  const { blockedPetIds, hasUnresolved, unreadable } = readUnresolvedTransactionPetIds(resolvedPetsRoot);
  if (unreadable) return { pets: [], complete: false };
  let hadTransientError = false;
  const found: InstalledPetState[] = [];
  for (const entry of entries) {
    if (entry === builtInPet.id || entry === legacyBuiltInPetId || entry.startsWith(".")) continue;
    if (blockedPetIds.has(entry)) continue;
    try {
      assertSafePetId(entry);
      const petDir = join(resolvedPetsRoot, entry);
      const stats = statSync(petDir);
      if (!stats.isDirectory()) continue;
      const resolvedPetDir = realpathSync(petDir);
      const metadata = JSON.parse(readBoundedPetManifest(join(resolvedPetDir, "pet.json"))) as unknown;
      if (!isRecord(metadata)) continue;
      const rawName = typeof metadata.displayName === "string" && metadata.displayName.trim()
        ? metadata.displayName.trim()
        : typeof metadata.name === "string" && metadata.name.trim()
          ? metadata.name.trim()
          : entry;
      const description = typeof metadata.description === "string" ? metadata.description : undefined;
      found.push({
        id: entry,
        displayName: rawName.slice(0, 80),
        ...(description ? { description } : {}),
        builtIn: false,
        protected: false,
        installed: true,
      });
    } catch (error) {
      if (isFileAccessError(error)) hadTransientError = true;
    }
  }
  return { pets: found, complete: !hasUnresolved && !hadTransientError };
}

/** Validate installed pet manifest and artwork/clip files on disk, returning an error reason if broken. */
export function validateInstalledPetFiles(petId: string, source: InstalledPetState["source"]): string | undefined {
  try {
    const rawDir = source?.kind === "team"
      ? getTeamPetDir(petId)
      : getInstalledPetDir(petId);
    const dirStats = statSync(rawDir);
    if (!dirStats.isDirectory()) return "Installed pet directory is invalid.";
    const dir = realpathSync(rawDir);
    const petJsonPath = join(dir, "pet.json");
    const metadata = JSON.parse(readBoundedPetManifest(petJsonPath)) as unknown;
    if (isRecord(metadata) && metadata.format === "motion") {
      const petPackage = validatePetPackageMetadata(metadata, petId);
      if (petPackage.format !== "motion") throw new Error("Invalid Motion pet metadata.");
      const clipsDirectory = join(dir, "clips");
      const clipsStats = lstatSync(clipsDirectory);
      if (!clipsStats.isDirectory() || clipsStats.isSymbolicLink()) throw new Error("Motion clips directory is invalid.");
      let total = 0;
      for (const [clipId, clip] of Object.entries(petPackage.metadata.clips)) {
        const clipStats = (() => {
          try {
            return lstatSync(join(dir, clip.file));
          } catch {
            throw new Error(`Motion clip ${clipId} is missing.`);
          }
        })();
        if (!clipStats.isFile() || clipStats.isSymbolicLink() || clipStats.size <= 0 || clipStats.size > motionMaxClipBytes) {
          throw new Error(`Motion clip ${clipId} is invalid or too large.`);
        }
        total += clipStats.size;
        if (total > motionMaxTotalBytes) throw new Error("Motion clips exceed the aggregate size limit.");
      }
      return undefined;
    }
    const selectedPath = validatePetSpritesheetPath(isRecord(metadata) ? metadata.spritesheetPath : undefined);
    const spritesheetPath = join(dir, selectedPath);
    const otherPath = selectedPath === "spritesheet.svg" ? "spritesheet.webp" : "spritesheet.svg";
    if (existsSync(join(dir, otherPath))) return "Installed pet contains multiple spritesheets.";
    const spritesheet = statSync(spritesheetPath);
    if (!spritesheet.isFile()) return "Installed pet spritesheet is not a file.";
    if (spritesheet.size <= 0) return "Installed pet spritesheet is empty.";
    if (spritesheet.size > 100 * 1024 * 1024) return "Installed pet spritesheet is too large.";
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : "Installed pet files are invalid.";
  }
}

/** Read a symlink-free pet manifest within `maxCodexPetJsonBytes`. */
export function readBoundedPetManifest(path: string): string {
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stats = fstatSync(descriptor);
    if (!stats.isFile() || stats.size <= 0 || stats.size > maxCodexPetJsonBytes) throw new Error("Installed pet metadata is missing or too large.");
    const bytes = Buffer.alloc(maxCodexPetJsonBytes + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(descriptor, bytes, offset, bytes.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    if (offset > maxCodexPetJsonBytes) throw new Error("Installed pet metadata is too large.");
    return bytes.subarray(0, offset).toString("utf8");
  } finally {
    closeSync(descriptor);
  }
}
