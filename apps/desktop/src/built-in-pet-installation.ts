import { app } from "electron";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { validatePetPackageMetadata } from "@open-pets/pet-format/package";
import { builtInPet, builtInPetAssetDirectory } from "./built-in-pet.js";
import { debug } from "./logger.js";
import { getInstalledPetDir } from "./pet-paths.js";
import { installPetFromFolderWithResult } from "./pet-installation.js";

let installation: Promise<void> | undefined;

/**
 * Install the bundled Motion Hoodie Cat into the pets directory when it is
 * missing or differs from the bundle (an app update shipped new artwork).
 * Call after install recovery and before carriers start; every launch is
 * cheap because only the two manifests are compared.
 */
export function ensureBuiltInPetInstalled(): Promise<void> {
  if (installation) return installation;
  installation = (async () => {
    const source = join(app.getAppPath(), "assets", builtInPetAssetDirectory);
    const bundled = await readFile(join(source, "pet.json"), "utf8");
    const expected = serializeInstalledManifest(bundled);
    const installed = await readFile(join(getInstalledPetDir(builtInPet.id), "pet.json"), "utf8").catch(() => null);
    if (installed === expected) return;
    debug("pet.install", "installing bundled built-in pet", { petId: builtInPet.id, reason: installed === null ? "missing" : "updated" });
    const result = await installPetFromFolderWithResult(source, builtInPet.id);
    if (result.petId !== builtInPet.id) throw new Error("Bundled built-in pet id does not match.");
  })().finally(() => {
    installation = undefined;
  });
  return installation;
}

/** Installation rewrites pet.json from validated metadata; compare in that form. */
function serializeInstalledManifest(source: string): string {
  const metadata = validatePetPackageMetadata(JSON.parse(source) as unknown, builtInPet.id).metadata;
  return `${JSON.stringify(metadata, null, 2)}\n`;
}
