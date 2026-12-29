import { useEffect, useState } from "react";
import defaultThumbUrl from "../../../../assets/built-in-pet/thumbnail.webp";
import {
  buildPetSpritePreviewModel,
  isSafePetImageUrl,
  isSafeStudioMediaUrl,
  type PetSpriteLayout,
} from "../pet-preview-state.js";

// Pet images and animated sprite frames shared by Control Center views. Main
// process parsers and protocol handlers validate origins and paths; this layer
// performs only a lightweight scheme guard before falling back to the default thumbnail.

/** The bundled Hoodie Cat artwork, independent of which pet is the user's primary. */
export const builtInPetThumbnailUrl = defaultThumbUrl;

export function safeStudioMediaUrl(value: string | undefined): string | undefined {
  return isSafeStudioMediaUrl(value, import.meta.env.DEV) ? value : undefined;
}

export function safePetImage(value: string | undefined): string | undefined {
  return isSafePetImageUrl(value, import.meta.env.DEV) ? value : undefined;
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
  playing,
}: {
  src?: string;
  label: string;
  spriteLayout?: PetSpriteLayout;
  state?: SpriteFrameState;
  size?: "thumb" | "detail" | "mini";
  /** Leave out for a plain picture: a pet with a standing pose then holds it instead of playing its idle loop. */
  playing?: boolean;
}) {
  const safeSrc = safePetImage(src);
  if (!safeSrc) return <img src={defaultThumbUrl} alt="" />;
  const frame = spriteFrameSizes[size];
  const sprite = spriteStates[state];
  const preview = buildPetSpritePreviewModel(spriteLayout, sprite, state === "idle" && playing !== true);
  const xValues = preview.frameColumns.map((column) => String(-column * frame.width)).join(";");
  const x = -(preview.frameColumns[0] ?? 0) * frame.width;
  const y = -preview.row * frame.height;
  const animating = playing !== false && preview.animated;
  return (
    <svg
      key={animating ? `playing-${state}` : `static-${state}`}
      className={`sprite-frame sprite-${state} sprite-${size}`}
      width={frame.width}
      height={frame.height}
      viewBox={`0 0 ${frame.width} ${frame.height}`}
      role="img"
      aria-label={label}
    >
      <image href={safeSrc} x={x} y={y} width={frame.width * preview.atlasColumns} height={frame.height * preview.atlasRows} preserveAspectRatio="none" onError={() => logPetsError("sprite-failed", { label, state, size, src: imageDebug(safeSrc) })}>
        {animating && <animate attributeName="x" values={xValues} dur={sprite.duration} repeatCount="indefinite" calcMode="discrete" />}
      </image>
    </svg>
  );
}

function StaticOrAnimatedPetImage({
  safeSrc,
  safeAnimatedSrc,
  label,
  size,
  previewWidth,
  previewHeight,
  playing,
}: {
  readonly safeSrc: string;
  readonly safeAnimatedSrc?: string;
  readonly label: string;
  readonly size: "thumb" | "detail" | "mini";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly playing: boolean;
}) {
  const [animatedReady, setAnimatedReady] = useState(false);
  const shouldPlayAnimated = Boolean(playing && safeAnimatedSrc && safeAnimatedSrc !== safeSrc);

  useEffect(() => {
    setAnimatedReady(false);
  }, [shouldPlayAnimated, safeAnimatedSrc]);

  const frame = spriteFrameSizes[size];
  const aspect = previewWidth && previewHeight ? `${previewWidth} / ${previewHeight}` : "1 / 1";
  return (
    <div
      className={`pet-preview-image-shell sprite-${size}`}
      style={{
        width: frame.width,
        height: frame.height,
        aspectRatio: aspect,
        overflow: "hidden",
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr)",
        gridTemplateRows: "minmax(0, 1fr)",
        placeItems: "center",
      }}
      role="img"
      aria-label={label}
    >
      <img
        src={safeSrc}
        alt={label}
        style={{
          gridArea: "1 / 1",
          width: "100%",
          height: "100%",
          minWidth: 0,
          minHeight: 0,
          objectFit: "contain",
          imageRendering: "auto",
          opacity: shouldPlayAnimated && animatedReady ? 0 : 1,
        }}
        onError={() => logPetsError("preview-image-failed", { label, size, src: imageDebug(safeSrc) })}
      />
      {shouldPlayAnimated && safeAnimatedSrc && (
        <img
          ref={(node) => {
            if (node && node.complete && node.naturalWidth > 0) {
              setAnimatedReady(true);
            }
          }}
          src={safeAnimatedSrc}
          alt=""
          aria-hidden="true"
          style={{
            gridArea: "1 / 1",
            width: "100%",
            height: "100%",
            minWidth: 0,
            minHeight: 0,
            objectFit: "contain",
            imageRendering: "auto",
            opacity: animatedReady ? 1 : 0,
          }}
          onLoad={() => setAnimatedReady(true)}
          onError={() => {
            setAnimatedReady(false);
            logPetsError("preview-clip-failed", { label, size, src: imageDebug(safeAnimatedSrc) });
          }}
        />
      )}
    </div>
  );
}

export function PetPreviewCard({
  src,
  animatedSrc,
  label,
  spriteLayout,
  previewFormat = "atlas",
  previewWidth,
  previewHeight,
  state = "idle",
  size = "detail",
  playing,
}: {
  src?: string;
  animatedSrc?: string;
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
    return (
      <StaticOrAnimatedPetImage
        safeSrc={safeSrc}
        safeAnimatedSrc={safePetImage(animatedSrc)}
        label={label}
        size={size}
        previewWidth={previewWidth}
        previewHeight={previewHeight}
        playing={playing === true}
      />
    );
  }
  return <SpriteFrame src={src} label={label} spriteLayout={spriteLayout} state={state} size={size} playing={playing} />;
}

export function PetImage({ src, alt = "", debugLabel }: { src?: string; alt?: string; debugLabel: string }) {
  const safeSrc = safePetImage(src) || defaultThumbUrl;
  return <img src={safeSrc} alt={alt} draggable="false" onError={() => logPetsError("image-failed", { label: debugLabel, src: imageDebug(safeSrc) })} />;
}
