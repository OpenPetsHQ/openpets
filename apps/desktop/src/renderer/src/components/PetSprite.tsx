import defaultThumbUrl from "../../../../assets/built-in-pet/thumbnail.webp";
import { buildPetSpritePreviewModel, isAllowedPetActivityPreview, isAllowedPetClipPreview, type PetSpriteLayout } from "../pet-preview-state.js";

// Pet images and animated sprite frames shared by Control Center views. Only
// allow-listed image sources render; anything else falls back to the default thumbnail.

function isAllowedCatalogPreview(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname === "openpets.dev" &&
      url.port === "" &&
      url.username === "" &&
      url.password === "" &&
      (url.pathname.startsWith("/pets/") || url.pathname.startsWith("/studio/challenges/")) &&
      (url.pathname.endsWith(".webp") || url.pathname.endsWith(".svg"));
  } catch {
    return false;
  }
}

function isAllowedCodexPreview(value: string | undefined): value is string {
  return typeof value === "string" && /^openpets-codex:\/\/spritesheet\/[a-zA-Z0-9%][a-zA-Z0-9%_-]{0,128}$/u.test(value);
}

function isAllowedInstalledPetPreview(value: string | undefined): value is string {
  return typeof value === "string" && (
    isAllowedPetClipPreview(value) ||
    /^openpets-installed:\/\/spritesheet\/[a-zA-Z0-9%][a-zA-Z0-9%_-]{0,128}(?:\/[a-z0-9][a-z0-9_-]{0,31})?$/u.test(value) ||
    isAllowedPetActivityPreview(value)
  );
}

function isAllowedDefaultPetPreview(value: string | undefined): value is string {
  return typeof value === "string" && /^openpets-pet-preview:\/\/spritesheet\/default\?v=[a-z0-9_-]+-\d+-\d+$/u.test(value);
}

/** The bundled Hoodie Cat artwork, independent of which pet is the user's primary. */
export const builtInPetThumbnailUrl = defaultThumbUrl;

function isAllowedDataUrl(value: string | undefined): value is string {
  return typeof value === "string" && /^data:image\/(?:png|webp|jpeg|jpg);base64,[a-z0-9+/=]+$/iu.test(value);
}

const allowedStudioMediaPrefixes = [
  "/api/community/",
  "/api/creators/",
  "/api/companions/",
  "/api/challenges/covers/",
  "/api/uploads/",
  "/api/moments/",
  "/api/pet-choice/",
  "/api/marketplace/media/",
  "/api/projects/",
];

function isAllowedStudioMediaUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    if (url.username !== "" || url.password !== "") return false;
    if (url.pathname.includes("..") || url.pathname.includes("//")) return false;
    const isProductionStudio = url.protocol === "https:" && url.hostname === "studio-api.openpets.dev" && url.port === "";
    const isDevLoopback =
      import.meta.env.DEV
      && url.protocol === "http:"
      && (url.hostname === "127.0.0.1" || url.hostname === "localhost");
    if (!isProductionStudio && !isDevLoopback) return false;
    return allowedStudioMediaPrefixes.some((prefix) => url.pathname.startsWith(prefix));
  } catch {
    return false;
  }
}

export function safeStudioMediaUrl(value: string | undefined): string | undefined {
  return isAllowedStudioMediaUrl(value) ? value : undefined;
}

export function safePetImage(value: string | undefined): string | undefined {
  return isAllowedCatalogPreview(value)
    || isAllowedStudioMediaUrl(value)
    || isAllowedCodexPreview(value)
    || isAllowedInstalledPetPreview(value)
    || isAllowedDefaultPetPreview(value)
    || isAllowedDataUrl(value)
    ? value
    : undefined;
}

export function installedPetSpritesheetUrl(petId: string, outfitId?: string): string {
  const base = `openpets-installed://spritesheet/${encodeURIComponent(petId)}`;
  return outfitId && outfitId !== "default" ? `${base}/${encodeURIComponent(outfitId)}` : base;
}

export function imageDebug(value: string | undefined): string {
  if (!value) return "missing";
  if (value.startsWith("data:image/")) return `data:${value.slice(5, 16)}`;
  try {
    const url = new URL(value);
    return `${url.protocol}//${url.hostname}${url.pathname}`;
  } catch {
    return "invalid-url";
  }
}

export function logPetsEvent(event: string, fields: Record<string, unknown>): void {
  console.info(`[ControlCenterPets] ${JSON.stringify({ event, ...fields })}`);
}

function logPetsError(event: string, fields: Record<string, unknown>): void {
  console.error(`[ControlCenterPets] ${JSON.stringify({ event, ...fields })}`);
}

const spriteFrameSizes = {
  thumb: { width: 54, height: 58 },
  detail: { width: 144, height: 156 },
  mini: { width: 56, height: 61 },
} as const;

const spriteStates = {
  idle: { row: 0, frames: 6, duration: "1.65s" },
  "walk-right": { row: 1, frames: 8, duration: "1.06s" },
  "walk-left": { row: 2, frames: 8, duration: "1.06s" },
  wave: { row: 3, frames: 4, duration: "1.25s" },
  happy: { row: 4, frames: 5, duration: "1.35s" },
  failed: { row: 5, frames: 8, duration: "1.22s" },
  waiting: { row: 6, frames: 6, duration: "1.10s" },
  running: { row: 7, frames: 6, duration: "0.90s" },
  thinking: { row: 8, frames: 6, duration: "1.55s" },
} as const;

export type SpriteFrameState = keyof typeof spriteStates;

export function SpriteFrame({
  src,
  label,
  spriteLayout,
  state = "idle",
  size = "detail",
  playing = true,
}: {
  src?: string;
  label: string;
  spriteLayout?: PetSpriteLayout;
  state?: SpriteFrameState;
  size?: "thumb" | "detail" | "mini";
  playing?: boolean;
}) {
  const safeSrc = safePetImage(src);
  if (!safeSrc) return <img src={defaultThumbUrl} alt="" />;
  const frame = spriteFrameSizes[size];
  const sprite = spriteStates[state];
  const preview = buildPetSpritePreviewModel(spriteLayout, sprite, state === "idle");
  const xValues = preview.frameColumns.map((column) => String(-column * frame.width)).join(";");
  const x = -(preview.frameColumns[0] ?? 0) * frame.width;
  const y = -preview.row * frame.height;
  return (
    <svg className={`sprite-frame sprite-${state} sprite-${size}`} width={frame.width} height={frame.height} viewBox={`0 0 ${frame.width} ${frame.height}`} role="img" aria-label={label}>
      <image href={safeSrc} x={x} y={y} width={frame.width * preview.atlasColumns} height={frame.height * preview.atlasRows} preserveAspectRatio="none" onError={() => logPetsError("sprite-failed", { label, state, size, src: imageDebug(safeSrc) })}>
        {playing && preview.animated && <animate attributeName="x" values={xValues} dur={sprite.duration} repeatCount="indefinite" calcMode="discrete" />}
      </image>
    </svg>
  );
}

export function PetPreviewCard({
  src,
  label,
  spriteLayout,
  previewFormat = "atlas",
  previewWidth,
  previewHeight,
  state = "idle",
  size = "detail",
  playing = true,
}: {
  src?: string;
  label: string;
  spriteLayout?: PetSpriteLayout;
  previewFormat?: "image" | "atlas";
  previewWidth?: number;
  previewHeight?: number;
  state?: SpriteFrameState;
  size?: "thumb" | "detail" | "mini";
  playing?: boolean;
}) {
  const safeSrc = safePetImage(src);
  if (!safeSrc) return <img src={defaultThumbUrl} alt="" />;
  if (previewFormat === "image") {
    const frame = spriteFrameSizes[size];
    const aspect = previewWidth && previewHeight ? `${previewWidth} / ${previewHeight}` : "1 / 1";
    return (
      <div className={`pet-preview-image-shell sprite-${size}`} style={{ width: frame.width, height: frame.height, aspectRatio: aspect, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }} role="img" aria-label={label}>
        <img
          src={safeSrc}
          alt={label}
          style={{ width: "100%", height: "100%", objectFit: "contain", imageRendering: "auto" }}
          onError={() => logPetsError("preview-image-failed", { label, size, src: imageDebug(safeSrc) })}
        />
      </div>
    );
  }
  return <SpriteFrame src={src} label={label} spriteLayout={spriteLayout} state={state} size={size} playing={playing} />;
}

export function PetImage({ src, alt = "", debugLabel }: { src?: string; alt?: string; debugLabel: string }) {
  const safeSrc = safePetImage(src) || defaultThumbUrl;
  return <img src={safeSrc} alt={alt} draggable="false" onError={() => logPetsError("image-failed", { label: debugLabel, src: imageDebug(safeSrc) })} />;
}
