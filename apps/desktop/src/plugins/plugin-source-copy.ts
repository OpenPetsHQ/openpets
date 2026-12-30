import { promises as fs } from "node:fs";
import { dirname, join } from "node:path";

import { readLocalPluginSourceManifest } from "./plugin-local-loader.js";
import { OPENPETS_PLUGIN_MANIFEST_FILENAME } from "./plugin-manifest.js";

/** Gives a copy its own identity, so it runs beside the plugin it came from. */
export type PluginCopyIdentity = {
  readonly id: string;
  readonly name: string;
};

const maxCopyNameLength = 60;
const maxFolderAttempts = 200;
const maxExtraFileBytes = 256 * 1024;
const copiedDocuments = ["README.md", "LICENSE", "LICENSE.md", "LICENSE.txt"] as const;

/**
 * Write an installed plugin's files into a new, ordinary folder the user can
 * edit. Only the manifest, entry, declared files and documents are copied; the
 * installed package itself is never changed. Returns the new folder.
 */
export async function copyPluginSource(options: {
  readonly installPath: string;
  readonly parentFolder: string;
  readonly identity?: PluginCopyIdentity;
  readonly maxManifestBytes?: number;
}): Promise<string> {
  const source = await readLocalPluginSourceManifest({
    sourceFolder: options.installPath,
    maxManifestBytes: options.maxManifestBytes,
  });
  const { manifest } = source;
  if (manifest.manifestVersion !== 3 || source.entryText === undefined) {
    throw new Error("This plugin is too old to edit.");
  }

  const files = new Map<string, string | Buffer>(source.declaredFiles ?? []);
  files.set(manifest.entry, source.entryText);
  files.set(
    OPENPETS_PLUGIN_MANIFEST_FILENAME,
    options.identity ? withIdentity(source.manifestText, options.identity) : source.manifestText,
  );
  for (const name of copiedDocuments) {
    const text = await readDocument(join(options.installPath, name));
    if (text !== undefined) files.set(name, text);
  }

  const folderName = pluginFolderName(options.identity?.id ?? manifest.id);
  files.set("package.json", packageJsonText(folderName));

  const folder = await createUniqueFolder(options.parentFolder, folderName);
  try {
    for (const [relPath, contents] of files) {
      const filePath = join(folder, relPath);
      await fs.mkdir(dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, contents);
    }
  } catch (error) {
    await fs.rm(folder, { recursive: true, force: true });
    throw error;
  }
  return folder;
}

/** A free `local.*` identity for a separate version of a plugin. */
export function separateCopyIdentity(options: {
  readonly name: string;
  readonly originalId: string;
  readonly isTaken: (id: string) => boolean;
}): PluginCopyIdentity {
  const name = options.name.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, maxCopyNameLength).trim();
  if (!name) throw new Error("Give your version a name.");

  // Names in scripts without Latin letters fall back to the original plugin's own id.
  const slug = slugify(name) || slugify(options.originalId) || "plugin";
  const base = `local.${slug.slice(0, 50).replace(/-+$/, "")}`;
  let id = base;
  for (let suffix = 2; options.isTaken(id); suffix += 1) {
    id = `${base}-${suffix}`;
  }
  return { id, name };
}

function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function pluginFolderName(id: string): string {
  return id.replace(/^(?:openpets|local)\./, "");
}

function withIdentity(manifestText: string, identity: PluginCopyIdentity): string {
  const manifest = JSON.parse(manifestText) as Record<string, unknown>;
  const renamed = { ...manifest, id: identity.id, name: identity.name, version: "1.0.0" };
  return `${JSON.stringify(renamed, null, 2)}\n`;
}

/** Lets an agent install the SDK types and run a `test.js`, like a scaffolded plugin. */
function packageJsonText(name: string): string {
  const contents = {
    name,
    private: true,
    type: "module",
    scripts: { test: "node test.js" },
    devDependencies: { "@open-pets/plugin-sdk": "^5.0.0" },
  };
  return `${JSON.stringify(contents, null, 2)}\n`;
}

async function readDocument(path: string): Promise<string | undefined> {
  try {
    const stat = await fs.lstat(path);
    if (!stat.isFile() || stat.size > maxExtraFileBytes) return undefined;
    return await fs.readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

async function createUniqueFolder(parentFolder: string, name: string): Promise<string> {
  await fs.mkdir(parentFolder, { recursive: true });
  for (let attempt = 1; attempt <= maxFolderAttempts; attempt += 1) {
    const folder = join(parentFolder, attempt === 1 ? name : `${name}-${attempt}`);
    try {
      await fs.mkdir(folder);
      return folder;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw new Error("Could not create a folder for this plugin.");
}
