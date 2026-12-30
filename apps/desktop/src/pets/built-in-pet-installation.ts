import { app } from "electron";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { validatePetPackageMetadata } from "@open-pets/pet-format/package";
import { enumerateMotionBallAssets, motionMaxClipBytes } from "@open-pets/pet-format/motion";
import { readBoundedRegularFile } from "@open-pets/pet-format/node/files";
import { builtInPet, builtInPetAssetDirectory } from "./built-in-pet.js";
import { debug } from "../shared/logger.js";
import { getAppStateSnapshot } from "../state/state-store.js";
import { getInstalledPetDir } from "./pet-paths.js";
import { installPetFromFolderWithResult } from "./pet-installation.js";

let installation: Promise<void> | undefined;

/**
 * Install the bundled Motion Hoodie Cat into the pets directory when it is
 * missing or differs from the bundle. This also renews the files of a cat the
 * user removed, without adding it back. Call after install recovery and before
 * carriers start. Compare encoded bytes without decoding intact artwork.
 */
export function ensureBuiltInPetInstalled(): Promise<void> {
  if (installation) return installation;
  installation = (async () => {
    const source = join(app.getAppPath(), "assets", builtInPetAssetDirectory);
    const bundled = await readFile(join(source, "pet.json"), "utf8");
    const pkg = validatePetPackageMetadata(JSON.parse(bundled) as unknown, builtInPet.id);
    if (pkg.format !== "motion") throw new Error("Bundled built-in pet must be a Motion package.");
    // Installation rewrites the manifest from validated metadata.
    const expected = Buffer.from(`${JSON.stringify(pkg.metadata, null, 2)}\n`);
    const assets = [
      "thumbnail.webp",
      ...enumerateMotionBallAssets(pkg.metadata).map((ball) => ball.file),
      ...Object.values(pkg.metadata.clips).map((clip) => clip.file),
    ];
    const installed = getInstalledPetDir(builtInPet.id);
    if (await matchesBuiltInPackage(installed, source, expected, assets)) return;
    debug("pet.install", "installing bundled built-in pet", { petId: builtInPet.id, reason: "missing, changed, or damaged files" });
    const isRemoved = !getAppStateSnapshot().pets.installed.some((pet) => pet.id === builtInPet.id);
    const result = await installPetFromFolderWithResult(source, builtInPet.id, { filesOnly: isRemoved });
    if (result.petId !== builtInPet.id) throw new Error("Bundled built-in pet id does not match.");
  })().finally(() => {
    installation = undefined;
  });
  return installation;
}

const verifyConcurrency = 8;

async function assetBytesMatch(installedPath: string, sourcePath: string): Promise<boolean> {
  const [sourceInfo, installedInfo] = await Promise.all([lstat(sourcePath), lstat(installedPath)]);
  if (
    sourceInfo.isSymbolicLink()
    || !sourceInfo.isFile()
    || installedInfo.isSymbolicLink()
    || !installedInfo.isFile()
    || sourceInfo.size !== installedInfo.size
  ) {
    return false;
  }
  const [bundledBytes, installedBytes] = await Promise.all([
    readBoundedRegularFile(sourcePath, motionMaxClipBytes, "Bundled built-in artwork"),
    readBoundedRegularFile(installedPath, sourceInfo.size, "Installed built-in artwork"),
  ]);
  return installedBytes.equals(bundledBytes);
}

async function matchesBuiltInPackage(
  installed: string,
  source: string,
  expectedManifest: Buffer,
  assets: readonly string[],
): Promise<boolean> {
  try {
    if (!(await lstat(installed)).isDirectory() || !(await lstat(join(installed, "clips"))).isDirectory()) return false;
    const manifest = await readBoundedRegularFile(join(installed, "pet.json"), expectedManifest.length, "Installed built-in manifest");
    if (!manifest.equals(expectedManifest)) return false;
    for (let index = 0; index < assets.length; index += verifyConcurrency) {
      const batch = assets.slice(index, index + verifyConcurrency);
      const results = await Promise.all(
        batch.map((name) => assetBytesMatch(join(installed, name), join(source, name))),
      );
      if (results.some((matched) => !matched)) return false;
    }
    return true;
  } catch (reason: unknown) {
    debug("pet.install", "built-in artwork needs repair", {
      reason: reason instanceof Error ? reason.message : String(reason),
    });
    return false;
  }
}
