import { createHash } from "node:crypto";
import { nativeImage, nativeTheme, type NativeImage } from "electron";
import sharp from "sharp";

/**
 * Monochrome Tabler stroke icons rendered as 16×16 @2x NativeImages for
 * native Electron context menus. On macOS, template images automatically adapt
 * to light mode, dark mode, disabled rows, and active hover highlights.
 */
export type MenuIconName =
  | "apps"
  | "controlCenter"
  | "download"
  | "externalLink"
  | "fetch"
  | "flip"
  | "focusWindow"
  | "folder"
  | "hide"
  | "microphone"
  | "outfit"
  | "pause"
  | "play"
  | "plugin"
  | "power"
  | "settings"
  | "show"
  | "size"
  | "sparkles"
  | "terminal"
  | "wander";

const menuIconPaths: Readonly<Record<MenuIconName, readonly string[]>> = {
  apps: [
    "M4 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4",
    "M4 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4",
    "M14 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4",
    "M14 7l6 0",
    "M17 4l0 6",
  ],
  controlCenter: [
    "M14.7 13.5c-1.1 -2 -1.441 -2.5 -2.7 -2.5c-1.259 0 -1.736 .755 -2.836 2.747c-.942 1.703 -2.846 1.845 -3.321 3.291c-.097 .265 -.145 .677 -.143 .962c0 1.176 .787 2 1.8 2c1.259 0 3 -1 4.5 -1s3.241 1 4.5 1c1.013 0 1.8 -.823 1.8 -2c0 -.285 -.049 -.697 -.146 -.962c-.475 -1.451 -2.512 -1.835 -3.454 -3.538",
    "M20.188 8.082a1.039 1.039 0 0 0 -.406 -.082h-.015c-.735 .012 -1.56 .75 -1.993 1.866c-.519 1.335 -.28 2.7 .538 3.052c.129 .055 .267 .082 .406 .082c.739 0 1.575 -.742 2.011 -1.866c.516 -1.335 .273 -2.7 -.54 -3.052l-.001 0",
    "M9.474 9c.055 0 .109 0 .163 -.011c.944 -.128 1.533 -1.346 1.32 -2.722c-.203 -1.297 -1.047 -2.267 -1.932 -2.267c-.055 0 -.109 0 -.163 .011c-.944 .128 -1.533 1.346 -1.32 2.722c.204 1.293 1.048 2.267 1.933 2.267",
    "M16.456 6.733c.214 -1.376 -.375 -2.594 -1.32 -2.722a1.164 1.164 0 0 0 -.162 -.011c-.885 0 -1.728 .97 -1.93 2.267c-.214 1.376 .375 2.594 1.32 2.722c.054 .007 .108 .011 .162 .011c.885 0 1.73 -.974 1.93 -2.267",
    "M5.69 12.918c.816 -.352 1.054 -1.719 .536 -3.052c-.436 -1.124 -1.271 -1.866 -2.009 -1.866c-.14 0 -.277 .027 -.407 .082c-.816 .352 -1.054 1.719 -.536 3.052c.436 1.124 1.271 1.866 2.009 1.866c.14 0 .277 -.027 .407 -.082",
  ],
  download: [
    "M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2",
    "M7 11l5 5l5 -5",
    "M12 4l0 12",
  ],
  externalLink: [
    "M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6",
    "M11 13l9 -9",
    "M15 4h5v5",
  ],
  fetch: [
    "M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0",
    "M6 5.3a9 9 0 0 1 0 13.4",
    "M18 5.3a9 9 0 0 0 0 13.4",
  ],
  flip: [
    "M12 3l0 18",
    "M16 7l0 10l5 0l-5 -10",
    "M8 7l0 10l-5 0l5 -10",
  ],
  focusWindow: [
    "M3 17a1 1 0 0 1 1 -1h3a1 1 0 0 1 1 1v3a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1l0 -3",
    "M4 12v-6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-6",
    "M12 8h4v4",
    "M16 8l-5 5",
  ],
  folder: [
    "M5 19l2.757 -7.351a1 1 0 0 1 .936 -.649h12.307a1 1 0 0 1 .986 1.164l-.996 5.211a2 2 0 0 1 -1.964 1.625h-14.026a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2h4l3 3h7a2 2 0 0 1 2 2v2",
  ],
  hide: [
    "M10.585 10.587a2 2 0 0 0 2.829 2.828",
    "M16.681 16.673a8.717 8.717 0 0 1 -4.681 1.327c-3.6 0 -6.6 -2 -9 -6c1.272 -2.12 2.712 -3.678 4.32 -4.674m2.86 -1.146a9.055 9.055 0 0 1 1.82 -.18c3.6 0 6.6 2 9 6c-.666 1.11 -1.379 2.067 -2.138 2.87",
    "M3 3l18 18",
  ],
  microphone: [
    "M9 5a3 3 0 0 1 3 -3a3 3 0 0 1 3 3v5a3 3 0 0 1 -3 3a3 3 0 0 1 -3 -3l0 -5",
    "M5 10a7 7 0 0 0 14 0",
    "M8 21l8 0",
    "M12 17l0 4",
  ],
  outfit: [
    "M15 4l6 2v5h-3v8a1 1 0 0 1 -1 1h-10a1 1 0 0 1 -1 -1v-8h-3v-5l6 -2a3 3 0 0 0 6 0",
  ],
  pause: [
    "M6 6a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v12a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1l0 -12",
    "M14 6a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v12a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1l0 -12",
  ],
  play: [
    "M7 4v16l13 -8l-13 -8",
  ],
  plugin: [
    "M4 7h3a1 1 0 0 0 1 -1v-1a2 2 0 0 1 4 0v1a1 1 0 0 0 1 1h3a1 1 0 0 1 1 1v3a1 1 0 0 0 1 1h1a2 2 0 0 1 0 4h-1a1 1 0 0 0 -1 1v3a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-1a2 2 0 0 0 -4 0v1a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1h1a2 2 0 0 0 0 -4h-1a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1",
  ],
  power: [
    "M7 6a7.75 7.75 0 1 0 10 0",
    "M12 4l0 8",
  ],
  settings: [
    "M10.325 4.317c.426 -1.756 2.924 -1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543 -.94 3.31 .826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756 .426 1.756 2.924 0 3.35a1.724 1.724 0 0 0 -1.066 2.573c.94 1.543 -.826 3.31 -2.37 2.37a1.724 1.724 0 0 0 -2.572 1.065c-.426 1.756 -2.924 1.756 -3.35 0a1.724 1.724 0 0 0 -2.573 -1.066c-1.543 .94 -3.31 -.826 -2.37 -2.37a1.724 1.724 0 0 0 -1.065 -2.572c-1.756 -.426 -1.756 -2.924 0 -3.35a1.724 1.724 0 0 0 1.066 -2.573c-.94 -1.543 .826 -3.31 2.37 -2.37c1 .608 2.296 .07 2.572 -1.065",
    "M9 12a3 3 0 1 0 6 0a3 3 0 0 0 -6 0",
  ],
  show: [
    "M10 12a2 2 0 1 0 4 0a2 2 0 0 0 -4 0",
    "M21 12c-2.4 4 -5.4 6 -9 6c-3.6 0 -6.6 -2 -9 -6c2.4 -4 5.4 -6 9 -6c3.6 0 6.6 2 9 6",
  ],
  size: [
    "M4 11v8a1 1 0 0 0 1 1h8m-9 -14v-1a1 1 0 0 1 1 -1h1m5 0h2m5 0h1a1 1 0 0 1 1 1v1m0 5v2m0 5v1a1 1 0 0 1 -1 1h-1",
    "M4 12h7a1 1 0 0 1 1 1v7",
  ],
  sparkles: [
    "M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2m0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2m-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6",
  ],
  terminal: [
    "M8 9l3 3l-3 3",
    "M13 15l3 0",
    "M3 6a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2l0 -12",
  ],
  wander: [
    "M11 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0",
    "M7 21l3 -4",
    "M16 21l-2 -4l-3 -3l1 -6",
    "M6 12l2 -3l4 -1l3 3l3 1",
  ],
};

const iconCache = new Map<string, Promise<NativeImage | undefined>>();
const dataUrlIconCache = new Map<string, Promise<NativeImage | undefined>>();
const maxCachedDataUrlIcons = 64;
const maxPluginIconSvgBytes = 128 * 1024;
const svgDataUrlPrefix = "data:image/svg+xml;base64,";

function strokeColorForPlatform(): { readonly color: string; readonly key: string; readonly template: boolean } {
  if (process.platform === "darwin") {
    return { color: "#000000", key: "template", template: true };
  }
  const dark = Boolean(nativeTheme?.shouldUseDarkColors);
  return {
    color: dark ? "#e5e7eb" : "#1f2937",
    key: dark ? "dark" : "light",
    template: false,
  };
}

function buildSvgMarkup(name: MenuIconName, strokeColor: string): string {
  const paths = menuIconPaths[name]
    .map((d) => `<path d="${d}" />`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="${strokeColor}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
}

/**
 * Returns a cached 16×16 @2x NativeImage for a native menu item, or undefined
 * if running in a headless test environment without Electron nativeImage.
 */
export function getMenuIcon(name: MenuIconName): Promise<NativeImage | undefined> {
  if (!nativeImage || typeof nativeImage.createFromBuffer !== "function") {
    return Promise.resolve(undefined);
  }
  const { color, key, template } = strokeColorForPlatform();
  const cacheKey = `${name}:${key}`;
  const existing = iconCache.get(cacheKey);
  if (existing) {
    return existing;
  }

  const pending = sharp(Buffer.from(buildSvgMarkup(name, color)))
    .resize(32, 32)
    .png()
    .toBuffer()
    .then((buffer) => {
      const image = nativeImage.createFromBuffer(buffer, { scaleFactor: 2 });
      if (image.isEmpty()) {
        return undefined;
      }
      if (template) {
        image.setTemplateImage(true);
      }
      return image;
    })
    .catch(() => {
      iconCache.delete(cacheKey);
      return undefined;
    });

  iconCache.set(cacheKey, pending);
  return pending;
}

export async function loadMenuIcons<const T extends readonly MenuIconName[]>(
  names: T,
): Promise<Record<T[number], NativeImage | undefined>> {
  const entries = await Promise.all(
    names.map(async (name) => [name, await getMenuIcon(name)] as const),
  );
  return Object.fromEntries(entries) as Record<T[number], NativeImage | undefined>;
}

/**
 * Rasterize a plugin's color SVG `iconDataUrl` (e.g. Noto Emoji or brand mark)
 * into a cached 16×16 @2x NativeImage for native context menus. Returns
 * undefined when unavailable or invalid so callers can fall back cleanly.
 */
export function getMenuIconFromDataUrl(dataUrl: string | undefined): Promise<NativeImage | undefined> {
  if (!dataUrl) {
    return Promise.resolve(undefined);
  }
  const match = /^data:image\/(svg\+xml|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/u.exec(dataUrl);
  if (!match) {
    return Promise.resolve(undefined);
  }
  if (!nativeImage || typeof nativeImage.createFromBuffer !== "function") {
    return Promise.resolve(undefined);
  }
  const mimeSubtype = match[1];
  const encoded = match[2];
  const maxBytes = mimeSubtype === "svg+xml" ? maxPluginIconSvgBytes : 256 * 1024;
  if (!encoded || encoded.length > maxBytes * 2) {
    return Promise.resolve(undefined);
  }
  const cacheKey = createHash("sha256").update(dataUrl).digest("hex");
  const existing = dataUrlIconCache.get(cacheKey);
  if (existing) {
    return existing;
  }

  const iconBytes = Buffer.from(encoded, "base64");
  if (iconBytes.byteLength === 0 || iconBytes.byteLength > maxBytes) {
    return Promise.resolve(undefined);
  }

  const pending = sharp(iconBytes)
    .resize(32, 32, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer()
    .then((buffer) => {
      const image = nativeImage.createFromBuffer(buffer, { scaleFactor: 2 });
      return image.isEmpty() ? undefined : image;
    })
    .catch(() => {
      dataUrlIconCache.delete(cacheKey);
      return undefined;
    });

  if (dataUrlIconCache.size >= maxCachedDataUrlIcons) {
    const oldest = dataUrlIconCache.keys().next().value;
    if (oldest) dataUrlIconCache.delete(oldest);
  }
  dataUrlIconCache.set(cacheKey, pending);
  return pending;
}
