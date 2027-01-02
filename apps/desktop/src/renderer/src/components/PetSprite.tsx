import { useCallback, useEffect, useState } from "react";
import { keepPixelsSharp } from "./pixel-art.js";
import defaultThumbUrl from "../../../../assets/built-in-pet/thumbnail.webp";
import {
  buildPetSpritePreviewModel,
  isSafePetImageUrl,
  isSafeStudioMediaUrl,
  type PetSpriteLayout,
} from "../pet-preview-state.js";
import { PawMark } from "./ui/Loading.js";

// Pet images and animated sprite frames shared by Control Center views. Main
// process parsers and protocol handlers validate origins and paths; this layer
// performs only a lightweight scheme guard before falling back to the default thumbnail.

/** The bundled Hoodie Cat artwork, independent of which pet is the user's primary. */
export const builtInPetThumbnailUrl = defaultThumbUrl;

export function safeStudioMediaUrl(value: string | undefined): string | undefined {
  return isSafeStudioMediaUrl(value, import.meta.env.DEV) ? value : undefined;
}

/** A Classic pet's thumbnail, when it is a picture of its own and not the sheet or the bundled fallback. */
export function classicPetStill(pet: { readonly preview?: string; readonly spritesheet?: string }): string | undefined {
  if (!pet.spritesheet || pet.preview === pet.spritesheet || pet.preview === defaultThumbUrl) return undefined;
  return pet.preview;
}

export function safePetImage(value: string | undefined): string | undefined {
  return isSafePetImageUrl(value, import.meta.env.DEV) ? value : undefined;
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

type PictureState = "loading" | "ready" | "failed";

/**
 * Follows one pet picture so a paw can hold its place until it arrives, and
 * keep it when the file is missing. A picture that has shown once stays on
 * screen while a replacement loads.
 */
function usePictureState(): {
  readonly className: string;
  readonly ready: boolean;
  readonly failed: boolean;
  readonly showPaw: boolean;
  /** For SVG pictures, next to `markReady`. React already covers this for `<img>`. */
  readonly watch: (node: SVGImageElement | null) => void;
  readonly markReady: () => void;
  readonly markFailed: () => void;
} {
  const [state, setState] = useState<PictureState>("loading");

  // A picture can finish, or fail, before React mounts it, and that event is then lost.
  const watch = useCallback((node: SVGImageElement | null) => {
    if (!node) return;
    node.decode().then(
      () => setState("ready"),
      () => {
        // Also rejects for an element that was replaced meanwhile, which says nothing about the picture.
        if (node.isConnected) setState("failed");
      },
    );
  }, []);

  return {
    className: `is-${state}`,
    ready: state === "ready",
    failed: state === "failed",
    showPaw: state !== "ready",
    watch,
    markReady: () => setState("ready"),
    markFailed: () => setState("failed"),
  };
}

const sheetFetchDelayMs = 150;

/**
 * Whether to fetch an animation sheet, which can weigh several megabytes. A
 * deferred one waits until the pet has to move, or, without a still to show
 * meanwhile, until the pet is on screen. Both wait briefly longer, so that a
 * pointer passing over a gallery or a quick scroll through it fetches nothing.
 */
function useSheetWanted({
  deferred,
  hasStill,
  moving,
}: {
  readonly deferred: boolean;
  readonly hasStill: boolean;
  readonly moving: boolean;
}): { readonly wanted: boolean; readonly watchFrame: (node: SVGSVGElement | null) => (() => void) | undefined } {
  const [wanted, setWanted] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const needed = deferred && (hasStill ? moving : onScreen);
  const watchesScreen = deferred && !hasStill && !wanted;

  const watchFrame = useCallback((node: SVGSVGElement | null) => {
    if (!node || !watchesScreen) return undefined;
    const observer = new IntersectionObserver((entries) => {
      setOnScreen(entries.some((entry) => entry.isIntersecting));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [watchesScreen]);

  useEffect(() => {
    if (!needed || wanted) return;
    const timer = window.setTimeout(() => setWanted(true), sheetFetchDelayMs);
    return () => window.clearTimeout(timer);
  }, [needed, wanted]);

  return { wanted: !deferred || wanted, watchFrame };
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
  /** Only on 11-row sheets: the eyes sweep from up, round the right side, to down. */
  looking: { row: 9, frames: 8, duration: "2.40s" },
} as const;

export type SpriteFrameState = keyof typeof spriteStates;

export function SpriteFrame({
  src,
  stillSrc,
  deferSheet = false,
  label,
  spriteLayout,
  state = "idle",
  size = "detail",
  playing,
}: {
  src?: string;
  /** A small picture of the pet standing, shown until the sheet has loaded. */
  stillSrc?: string;
  /** Fetch the sheet late, for galleries with many pets: when the pet plays, or is on screen without a still. */
  deferSheet?: boolean;
  label: string;
  spriteLayout?: PetSpriteLayout;
  state?: SpriteFrameState;
  size?: "thumb" | "detail" | "mini";
  /** Leave out for a plain picture: a pet with a standing pose then holds it instead of playing its idle loop. */
  playing?: boolean;
}) {
  const sheet = usePictureState();
  const still = usePictureState();
  const safeStillSrc = safePetImage(stillSrc);
  const hasStill = Boolean(safeStillSrc) && !still.failed;
  const { wanted: sheetWanted, watchFrame } = useSheetWanted({
    deferred: deferSheet,
    hasStill,
    moving: playing === true,
  });
  const safeSrc = safePetImage(src);
  if (!safeSrc) return <img src={defaultThumbUrl} alt="" />;
  const showStill = hasStill && !sheet.ready;
  const picture = showStill ? still : sheet;
  const frame = spriteFrameSizes[size];
  const pawSize = Math.round(frame.width * (size === "detail" ? 0.3 : 0.5));
  const sprite = spriteStates[state];
  const preview = buildPetSpritePreviewModel(spriteLayout, sprite, state === "idle" && playing !== true);
  const xValues = preview.frameColumns.map((column) => String(-column * frame.width)).join(";");
  const x = -(preview.frameColumns[0] ?? 0) * frame.width;
  const y = -preview.row * frame.height;
  const animating = playing !== false && preview.animated;
  return (
    <svg
      key={animating ? `playing-${state}` : `static-${state}`}
      ref={watchFrame}
      className={`sprite-frame sprite-${state} sprite-${size} ${picture.className}`}
      width={frame.width}
      height={frame.height}
      viewBox={`0 0 ${frame.width} ${frame.height}`}
      role="img"
      aria-label={label}
    >
      {picture.showPaw && (
        <svg
          className="pet-picture-paw"
          x={(frame.width - pawSize) / 2}
          y={(frame.height - pawSize) / 2}
          width={pawSize}
          height={pawSize}
          viewBox="0 0 24 24"
        >
          <PawMark />
        </svg>
      )}
      {showStill && (
        <image
          ref={still.watch}
          className="pet-picture-image"
          href={safeStillSrc}
          width={frame.width}
          height={frame.height}
          // Studio's stills are the same cell on a square canvas; filling the frame keeps the pet's size.
          preserveAspectRatio="xMidYMid slice"
          onLoad={still.markReady}
          onError={() => {
            still.markFailed();
            logPetsError("still-failed", { label, size, src: imageDebug(safeStillSrc) });
          }}
        />
      )}
      {sheetWanted && (
        <image
          ref={sheet.watch}
          className="pet-picture-image"
          href={safeSrc}
          x={x}
          y={y}
          width={frame.width * preview.atlasColumns}
          height={frame.height * preview.atlasRows}
          preserveAspectRatio="none"
          visibility={sheet.ready ? undefined : "hidden"}
          onLoad={sheet.markReady}
          onError={() => {
            sheet.markFailed();
            logPetsError("sprite-failed", { label, state, size, src: imageDebug(safeSrc) });
          }}
        >
          {animating && <animate attributeName="x" values={xValues} dur={sprite.duration} repeatCount="indefinite" calcMode="discrete" />}
        </image>
      )}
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
  const picture = usePictureState();
  const [animatedReady, setAnimatedReady] = useState(false);
  const shouldPlayAnimated = Boolean(playing && safeAnimatedSrc && safeAnimatedSrc !== safeSrc);

  useEffect(() => {
    setAnimatedReady(false);
  }, [shouldPlayAnimated, safeAnimatedSrc]);

  const frame = spriteFrameSizes[size];
  const aspect = previewWidth && previewHeight ? `${previewWidth} / ${previewHeight}` : "1 / 1";
  return (
    <div
      className={`pet-preview-image-shell sprite-${size} ${picture.className}`}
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
      {picture.showPaw && <span className="pet-picture-paw"><PawMark /></span>}
      <img
        className="pet-picture-image"
        src={safeSrc}
        alt={label}
        style={{
          gridArea: "1 / 1",
          width: "100%",
          height: "100%",
          minWidth: 0,
          minHeight: 0,
          objectFit: "contain",
          opacity: shouldPlayAnimated && animatedReady ? 0 : undefined,
        }}
        onLoad={(event) => {
          keepPixelsSharp(event.currentTarget, event.currentTarget.naturalWidth);
          picture.markReady();
        }}
        onError={() => {
          picture.markFailed();
          logPetsError("preview-image-failed", { label, size, src: imageDebug(safeSrc) });
        }}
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
            opacity: animatedReady ? 1 : 0,
          }}
          onLoad={(event) => {
            keepPixelsSharp(event.currentTarget, event.currentTarget.naturalWidth);
            setAnimatedReady(true);
          }}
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
  stillSrc,
  deferSheet,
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
  /** For an animation sheet: see `SpriteFrame`. */
  stillSrc?: string;
  deferSheet?: boolean;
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
  return (
    <SpriteFrame
      src={src}
      stillSrc={stillSrc}
      deferSheet={deferSheet}
      label={label}
      spriteLayout={spriteLayout}
      state={state}
      size={size}
      playing={playing}
    />
  );
}

export function PetImage({ src, alt = "", debugLabel }: { src?: string; alt?: string; debugLabel: string }) {
  const safeSrc = safePetImage(src) || defaultThumbUrl;
  return <img src={safeSrc} alt={alt} draggable="false" onError={() => logPetsError("image-failed", { label: debugLabel, src: imageDebug(safeSrc) })} />;
}
