import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { customSceneLimits, isCustomSceneId } from "./custom-scene-contract.js";

const fileExtension = ".webp";

/** Background images the user added for their pets, one file per scene. */
export function customScenesDirectory(domainRootPath: string): string {
  return join(domainRootPath, "scenes");
}

/** Oldest first; the folder itself is the only record of which scenes exist. */
export async function listCustomScenes(directory: string): Promise<readonly string[]> {
  let fileNames: string[];
  try {
    fileNames = await readdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  return fileNames
    .filter((fileName) => fileName.endsWith(fileExtension))
    .map((fileName) => fileName.slice(0, -fileExtension.length))
    .filter(isCustomSceneId)
    .sort();
}

/** Stores an image the Control Center already scaled down, and returns its new scene id. */
export async function addCustomScene(directory: string, bytes: unknown): Promise<string> {
  if (!(bytes instanceof Uint8Array) || !isWebp(bytes)) {
    throw new Error("Scene image must be a WebP image.");
  }
  if (bytes.byteLength > customSceneLimits.maxBytes) {
    throw new Error("Scene image is too large.");
  }
  if ((await listCustomScenes(directory)).length >= customSceneLimits.maxScenes) {
    throw new Error("Too many scene images.");
  }

  // The time prefix keeps ids, and so the picker, in the order scenes were added.
  const id = `custom-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`;
  const path = scenePath(directory, id);
  const temporaryPath = `${path}.tmp`;
  await mkdir(directory, { recursive: true });
  try {
    await writeFile(temporaryPath, bytes, { flag: "wx" });
    await rename(temporaryPath, path);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }
  return id;
}

/** Pets still using a removed scene fall back to their default one. */
export async function removeCustomScene(directory: string, id: unknown): Promise<void> {
  await rm(scenePath(directory, id), { force: true });
}

export async function readCustomScene(directory: string, id: unknown): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await readFile(scenePath(directory, id)));
}

function scenePath(directory: string, id: unknown): string {
  if (!isCustomSceneId(id)) throw new Error("Invalid scene id.");
  return join(directory, `${id}${fileExtension}`);
}

function isWebp(bytes: Uint8Array): boolean {
  const header = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, 12)).toString("latin1");
  return header.startsWith("RIFF") && header.slice(8) === "WEBP";
}
