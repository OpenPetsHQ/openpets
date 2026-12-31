import { constants, promises as fs } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import sharp from "sharp";

import { pluginAssetMaxBytes, pluginPanelMaxBytes, pluginSvgIconMaxBytes, type OpenPetsJavascriptPluginManifest, type PluginAssetKind } from "./plugin-manifest.js";
import { SUPPORTED_LOCALES } from "../i18n/catalog.js";

/** Per-locale size cap for bundled `locales/<locale>.json` catalogs. */
const pluginLocaleMaxBytes = 256 * 1024;

/** One file a v3 manifest declares (asset or panel page). */
export type DeclaredPluginFile = {
  readonly kind: PluginAssetKind | "panel";
  readonly name: string;
  readonly relPath: string;
  readonly maxBytes: number;
};

export type TrustedPluginSprite = { pluginId: string; assetName: string; layout: { frameWidth: number; frameHeight: number; frames: number; durationMs: number }; version: string };
export type PluginAssetRequest = { pluginId: string; assetName: string; version: string };

/** Parse the only renderer-visible plugin asset route. All other paths are denied. */
export function parsePluginSpriteRequest(requestUrl: string, method: string): PluginAssetRequest | undefined {
  if (method !== "GET" && method !== "HEAD") return undefined;
  let url: URL;
  try { url = new URL(requestUrl); } catch { return undefined; }
  const parts = url.pathname.split("/").filter(Boolean);
  if (url.protocol !== "openpets-plugin-asset:" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(url.hostname) || parts.length !== 2 || parts[0] !== "sprites" || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(parts[1]) || url.hash || [...url.searchParams.keys()].some((key) => key !== "v" && key !== "rev")) return undefined;
  const version = url.searchParams.get("v");
  return version ? { pluginId: url.hostname, assetName: parts[1], version } : undefined;
}

/** Path-module independent containment predicate (testable with node:path.win32). */
export function isPathContained(root: string, target: string, relativePath: (from: string, to: string) => string = relative): boolean {
  const pathFromRoot = relativePath(root, target);
  return pathFromRoot !== "" && pathFromRoot !== ".." && !pathFromRoot.startsWith("../") && !pathFromRoot.startsWith("..\\") && !pathFromRoot.startsWith("/") && !pathFromRoot.startsWith("\\") && !/^[A-Za-z]:[\\/]/.test(pathFromRoot);
}

/** All bundled files a v3 plugin declares beyond manifest + entry. */
export function collectDeclaredPluginFiles(manifest: OpenPetsJavascriptPluginManifest): DeclaredPluginFile[] {
  if (manifest.manifestVersion !== 3) return [];
  const files: DeclaredPluginFile[] = [];
  const kinds: PluginAssetKind[] = ["icons", "images", "svgs", "sprites", "sounds"];
  for (const kind of kinds) {
    for (const [name, declaration] of Object.entries(manifest.assets?.[kind] ?? {})) {
      const relPath = kind === "sprites" ? declaration.path : declaration;
      const maxBytes = kind === "icons" && relPath.toLowerCase().endsWith(".svg")
        ? pluginSvgIconMaxBytes
        : pluginAssetMaxBytes[kind];
      files.push({ kind, name, relPath, maxBytes });
    }
  }
  for (const [name, relPath] of Object.entries(manifest.panels ?? {})) {
    files.push({ kind: "panel", name, relPath, maxBytes: pluginPanelMaxBytes });
  }
  return files;
}

import { sanitizeSvgText } from "../shared/html-document.js";

export { sanitizeSvgText };

const panelCsp = "default-src 'none'; script-src 'unsafe-inline' file:; style-src 'unsafe-inline' file:; img-src file: data:; media-src file: data:; font-src file: data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; object-src 'none'";
const panelWebRtcLockdownScript =
  'for (const k of ["RTCPeerConnection", "webkitRTCPeerConnection"]) { if (Object.getOwnPropertyDescriptor(globalThis, k)?.configurable !== false) { Object.defineProperty(globalThis, k, { value: undefined, writable: false, configurable: false }); } }';

/**
 * Inject the panel sandbox CSP, DNS-prefetch disable latch, and main-world
 * WebRTC lockdown into plugin panel HTML at install time so the loaded file:
 * document is locked down even before the session-level request filter applies.
 */
export function injectPanelCsp(html: string): string {
  const headInjection = [
    `<meta http-equiv="Content-Security-Policy" content="${panelCsp}">`,
    `<meta http-equiv="x-dns-prefetch-control" content="off">`,
    `<script>${panelWebRtcLockdownScript}</script>`,
  ].join("");
  const withoutExisting = html
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?Content-Security-Policy["']?[^>]*>/gi, "")
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?x-dns-prefetch-control["']?[^>]*>/gi, "");

  const headTag = findFirstOpeningTagOutsideComments(withoutExisting, "head");
  if (headTag) {
    return `${withoutExisting.slice(0, headTag.end)}${headInjection}${withoutExisting.slice(headTag.end)}`;
  }

  const htmlTag = findFirstOpeningTagOutsideComments(withoutExisting, "html");
  if (htmlTag) {
    return `${withoutExisting.slice(0, htmlTag.end)}<head>${headInjection}</head>${withoutExisting.slice(htmlTag.end)}`;
  }

  const doctypeMatch = /^\s*<!doctype\b[^>]*>/i.exec(withoutExisting);
  if (doctypeMatch) {
    const insertAt = doctypeMatch[0].length;
    return `${withoutExisting.slice(0, insertAt)}${headInjection}${withoutExisting.slice(insertAt)}`;
  }

  return `${headInjection}${withoutExisting}`;
}

function findFirstOpeningTagOutsideComments(
  html: string,
  tagName: "head" | "html",
): { readonly start: number; readonly end: number } | null {
  let index = 0;
  while (index < html.length) {
    const nextLt = html.indexOf("<", index);
    if (nextLt < 0) {
      return null;
    }
    if (html.startsWith("<!--", nextLt)) {
      const commentEnd = html.indexOf("-->", nextLt + 4);
      if (commentEnd < 0) {
        return null;
      }
      index = commentEnd + 3;
      continue;
    }
    if (html.startsWith("<!", nextLt) || html.startsWith("<?", nextLt)) {
      const declEnd = html.indexOf(">", nextLt + 2);
      if (declEnd < 0) {
        return null;
      }
      index = declEnd + 1;
      continue;
    }
    const candidate = html.slice(nextLt);
    const match = new RegExp(`^<${tagName}(?=[\\s>/])[^>]*>`, "i").exec(candidate);
    if (match) {
      return { start: nextLt, end: nextLt + match[0].length };
    }
    const scriptOrStyle = /^<(script|style)(?=[\s>/])[^>]*>/i.exec(candidate);
    if (scriptOrStyle) {
      const closePattern = new RegExp(`</${scriptOrStyle[1]}\\s*>`, "i");
      const closeMatch = closePattern.exec(html.slice(nextLt + scriptOrStyle[0].length));
      if (!closeMatch) {
        return null;
      }
      index = nextLt + scriptOrStyle[0].length + closeMatch.index + closeMatch[0].length;
      continue;
    }
    index = nextLt + 1;
  }
  return null;
}

/** Validate and transform a declared file's bytes before publishing. */
export function preparePluginFileBytes(file: DeclaredPluginFile, bytes: Buffer): Buffer {
  if (bytes.byteLength > file.maxBytes) throw new Error(`Plugin ${file.kind} file is too large: ${file.relPath}`);
  if (file.kind === "svgs" || (file.kind === "icons" && file.relPath.toLowerCase().endsWith(".svg"))) {
    return Buffer.from(sanitizeSvgText(bytes.toString("utf8")), "utf8");
  }
  if (file.kind === "panel") {
    return Buffer.from(injectPanelCsp(bytes.toString("utf8")), "utf8");
  }
  return bytes;
}

/** Verify sprite bytes at package boundaries, before a renderer can request them. */
export async function validatePluginSpriteBytes(file: DeclaredPluginFile, bytes: Buffer, manifest: OpenPetsJavascriptPluginManifest): Promise<void> {
  if (file.kind !== "sprites") return;
  const sprite = manifest.assets?.sprites?.[file.name];
  if (!sprite) throw new Error(`Plugin sprite is not declared: ${file.name}`);
  const metadata = await sharp(bytes, { limitInputPixels: 4_194_304, animated: false }).metadata();
  if (metadata.format !== "webp" || metadata.width !== sprite.frameWidth * sprite.frames || metadata.height !== sprite.frameHeight) throw new Error(`Plugin sprite dimensions are invalid: ${file.relPath}`);
}

async function readBoundedNoFollowFile(path: string, maxBytes: number, tooLargeMessage: string): Promise<Buffer> {
  const nofollow = typeof constants.O_NOFOLLOW === "number" ? constants.O_NOFOLLOW : 0;
  let handle: FileHandle | undefined;
  try {
    handle = await fs.open(path, constants.O_RDONLY | nofollow);
    const buffer = Buffer.alloc(maxBytes + 1);
    let offset = 0;
    while (offset <= maxBytes) {
      const { bytesRead } = await handle.read(buffer, offset, maxBytes + 1 - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
      if (offset > maxBytes) throw new Error(tooLargeMessage);
    }
    return buffer.subarray(0, offset);
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/** Read all declared files from a plugin source folder, validated and prepared. */
export async function readDeclaredPluginFiles(manifest: OpenPetsJavascriptPluginManifest, realSourceFolder: string): Promise<Map<string, Buffer>> {
  const canonicalRoot = await fs.realpath(realSourceFolder);
  const out = new Map<string, Buffer>();
  for (const file of collectDeclaredPluginFiles(manifest)) {
    const filePath = join(canonicalRoot, file.relPath);
    const realPath = await fs.realpath(filePath);
    if (!isPathContained(canonicalRoot, realPath)) {
      throw new Error(`Plugin declared file is invalid: ${file.relPath}`);
    }
    const stat = await fs.stat(realPath);
    if (!stat.isFile()) throw new Error(`Plugin declared file is invalid: ${file.relPath}`);
    if (stat.size > file.maxBytes) throw new Error(`Plugin ${file.kind} file is too large: ${file.relPath}`);
    const rawBytes = await readBoundedNoFollowFile(realPath, file.maxBytes, `Plugin ${file.kind} file is too large: ${file.relPath}`);
    const bytes = preparePluginFileBytes(file, rawBytes);
    await validatePluginSpriteBytes(file, bytes, manifest);
    out.set(file.relPath, bytes);
  }
  // Plugin i18n catalogs live under `locales/<locale>.json` by convention (not
  // manifest-declared); copy any that exist so install dirs ship translations.
  for (const locale of SUPPORTED_LOCALES) {
    const relPath = `locales/${locale}.json`;
    const filePath = join(canonicalRoot, relPath);
    let realPath: string;
    try {
      realPath = await fs.realpath(filePath);
    } catch (error) {
      const code = typeof error === "object" && error !== null && "code" in error ? (error as { code?: unknown }).code : undefined;
      if (code === "ENOENT" || code === "ENOTDIR") continue;
      throw error;
    }
    if (!isPathContained(canonicalRoot, realPath)) {
      throw new Error(`Plugin locale file is invalid: ${relPath}`);
    }
    const stat = await fs.stat(realPath);
    if (!stat.isFile()) continue;
    if (stat.size > pluginLocaleMaxBytes) throw new Error(`Plugin locale file is too large: ${relPath}`);
    out.set(relPath, await readBoundedNoFollowFile(realPath, pluginLocaleMaxBytes, `Plugin locale file is too large: ${relPath}`));
  }
  return out;
}

/** Write prepared declared files into a (temp) install directory. */
export async function writeDeclaredPluginFiles(targetDir: string, files: ReadonlyMap<string, Buffer>): Promise<void> {
  for (const [relPath, bytes] of files) {
    const filePath = join(targetDir, relPath);
    await fs.mkdir(join(filePath, ".."), { recursive: true, mode: 0o700 });
    await fs.writeFile(filePath, bytes, { mode: 0o600 });
  }
}

/** Resolve a declared asset name to its on-disk path inside an install dir. */
export function resolveDeclaredAssetPath(manifest: OpenPetsJavascriptPluginManifest, installPath: string, kind: PluginAssetKind, name: string): string {
  const declared = manifest.manifestVersion === 3 ? manifest.assets?.[kind]?.[name] : undefined;
  const relPath = kind === "sprites" && declared && typeof declared === "object" ? declared.path : declared as string | undefined;
  if (!relPath) throw new Error(`Plugin asset is not declared: ${kind}/${name}`);
  const root = resolve(installPath);
  const path = resolve(root, relPath);
  if (!isPathContained(root, path)) throw new Error(`Plugin asset escapes install path: ${kind}/${name}`);
  return path;
}

export function resolveTrustedPluginSprite(manifest: OpenPetsJavascriptPluginManifest, pluginId: string, assetName: string): TrustedPluginSprite {
  const sprite = manifest.manifestVersion === 3 ? manifest.assets?.sprites?.[assetName] : undefined;
  if (!sprite) throw new Error("Delivery courier is not declared by this plugin.");
  return { pluginId, assetName, layout: { frameWidth: sprite.frameWidth, frameHeight: sprite.frameHeight, frames: sprite.frames, durationMs: sprite.durationMs }, version: manifest.version };
}

/** Resolve a declared panel name to its on-disk path inside an install dir. */
export function resolveDeclaredPanelPath(manifest: OpenPetsJavascriptPluginManifest, installPath: string, name: string): string {
  const relPath = manifest.manifestVersion === 3 ? manifest.panels?.[name] : undefined;
  if (!relPath) throw new Error(`Plugin panel is not declared: ${name}`);
  return join(installPath, relPath);
}
