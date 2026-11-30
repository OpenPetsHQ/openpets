import { app } from "electron";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { validatePetPackageMetadata } from "@open-pets/pet-format/package";
import { enumerateMotionBallAssets, motionMaxClipBytes } from "@open-pets/pet-format/motion";
import { readBoundedRegularFile } from "@open-pets/pet-format/node/files";
import { builtInPet, builtInPetAssetDirectory } from "./built-in-pet.js";
import { debug } from "./logger.js";
import { getInstalledPetDir } from "./pet-paths.js";
import { installPetFromFolderWithResult } from "./pet-installation.js";

let installation: Promise<void> | undefined;

/**
 * Install the bundled Motion Hoodie Cat into the pets directory when it is
 * missing or differs from the bundle. Call after install recovery and before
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
    const result = await installPetFromFolderWithResult(source, builtInPet.id);
    if (result.petId !== builtInPet.id) throw new Error("Bundled built-in pet id does not match.");
  })().finally(() => {
    installation = undefined;
  });
  return installation;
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
    for (const name of assets) {
      const bundledBytes = await readBoundedRegularFile(join(source, name), motionMaxClipBytes, "Bundled built-in artwork");
      const installedBytes = await readBoundedRegularFile(join(installed, name), bundledBytes.length, "Installed built-in artwork");
      if (!installedBytes.equals(bundledBytes)) return false;
    }
    return true;
  } catch (reason: unknown) {
    debug("pet.install", "built-in artwork needs repair", {
      reason: reason instanceof Error ? reason.message : String(reason),
    });
    return false;
  }
}
