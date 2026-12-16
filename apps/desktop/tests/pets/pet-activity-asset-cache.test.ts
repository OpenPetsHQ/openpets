import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PetActivityAssetCache, readAssetVersion, readPackageVersion } from "../../src/pets/pet-activity-asset-cache.js";

test("pinned activity reads reject package changes before or during decoding", async () => {
  const directory = await mkdtemp(join(tmpdir(), "openpets-activity-"));
  try {
    await mkdir(join(directory, "activities"));
    await writeFile(join(directory, "pet.json"), "original");
    const path = join(directory, "activities", "dance.webp");
    await writeFile(path, "original");
    const activity = { id: "dance", displayName: "Dance", outfitId: "default", spritesheetPath: "activities/dance.webp", frameCount: 4, fps: 4 };
    const packageVersion = await readPackageVersion(directory);
    const assetVersion = await readAssetVersion(directory, activity);
    const cache = new PetActivityAssetCache(async () => {
      await writeFile(path, "replacement");
      return Buffer.from("old bytes");
    });
    await assert.rejects(cache.readPinned(directory, activity, packageVersion, assetVersion));
    let read = false;
    const next = new PetActivityAssetCache(async () => { read = true; return Buffer.from("new bytes"); });
    await assert.rejects(next.readPinned(directory, activity, packageVersion, assetVersion));
    assert.equal(read, false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
