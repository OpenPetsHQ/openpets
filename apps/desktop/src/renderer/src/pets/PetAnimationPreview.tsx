import React, { createContext, useContext, useEffect, useRef, useState } from "react";

import { SpriteFrame, imageDebug, logPetsEvent, safePetImage } from "../components/PetSprite.js";
import { keepPixelsSharp } from "../components/pixel-art.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import type { PetAnimationPreview as Preview } from "../../../pets/pet-animation-catalog-types.js";

const classicFrame = { width: 192, height: 208 };

type MotionPreview = Extract<Preview, { readonly format: "motion" }>;

/** Reads one declared Motion clip's encoded bytes from the host. */
export type LoadMotionClip = (petId: string, clipId: string) => Promise<Uint8Array>;

/**
 * How playing Motion previews read clips and how fast they run. Without a
 * loader, Motion previews stay on their poster frame.
 */
export interface MotionPreviewPlayback {
  readonly speed: number;
  readonly loadClip: LoadMotionClip | null;
}

export const MotionPreviewPlaybackContext = createContext<MotionPreviewPlayback>({ speed: 1, loadClip: null });

/**
 * One pet animation. Playing Motion clips are decoded onto a canvas so their
 * timing follows the authored clip rate and, where the desktop pet uses it,
 * the user's Motion speed. A paused Motion preview shows the clip's
 * first-frame poster so a grid of tiles does not decode every clip at once.
 */
export function PetAnimationPreview({
  preview,
  label,
  spritesheet,
  spriteLayout,
  size,
  playing,
}: {
  readonly preview: Preview;
  readonly label: string;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly size: "tile" | "stage";
  readonly playing: boolean;
}) {
  const motionPlayback = useContext(MotionPreviewPlaybackContext);
  const [failed, setFailed] = useState(false);
  const [firstFrameReady, setFirstFrameReady] = useState(false);
  const previewKey = preview.format === "motion"
    ? `${preview.petId}/${preview.clipId}`
    : preview.format === "classic-activity" ? preview.url : preview.state;

  useEffect(() => {
    setFailed(false);
    setFirstFrameReady(false);
  }, [previewKey]);

  useEffect(() => {
    if (!playing) {
      setFirstFrameReady(false);
    }
  }, [playing]);

  if (failed) {
    return <div className={`pet-anim-preview pet-anim-${size} pet-anim-missing`} role="img" aria-label={label} />;
  }

  if (preview.format === "motion") {
    const posterSrc = safePetImage(preview.posterUrl);
    const shouldPlayCanvas = Boolean(playing && motionPlayback.loadClip);
    if (!shouldPlayCanvas && !posterSrc) {
      return <div className={`pet-anim-preview pet-anim-${size} pet-anim-missing`} role="img" aria-label={label} />;
    }
    return (
      <div className={`pet-anim-preview pet-anim-${size}`}>
        {posterSrc && (!shouldPlayCanvas || !firstFrameReady) && (
          <img
            src={posterSrc}
            alt={label}
            draggable={false}
            onLoad={(event) => keepPixelsSharp(event.currentTarget, event.currentTarget.naturalWidth)}
            onError={() => {
              if (!shouldPlayCanvas) {
                setFailed(true);
                logPetsEvent("animation-preview-failed", { label, src: imageDebug(posterSrc) });
              }
            }}
          />
        )}
        {shouldPlayCanvas && motionPlayback.loadClip && (
          <MotionClipCanvas
            preview={preview}
            label={label}
            speed={preview.followsMotionSpeed ? motionPlayback.speed : 1}
            loadClip={motionPlayback.loadClip}
            onFirstFrame={() => setFirstFrameReady(true)}
            onFailed={(message) => {
              setFailed(true);
              logPetsEvent("animation-preview-failed", { label, petId: preview.petId, clipId: preview.clipId, message });
            }}
          />
        )}
      </div>
    );
  }

  if (preview.format === "classic-sprite") {
    return (
      <div className={`pet-anim-preview pet-anim-${size}`}>
        <SpriteFrame
          src={spritesheet}
          label={label}
          spriteLayout={spriteLayout}
          state={preview.state}
          size={size === "stage" ? "detail" : "mini"}
          playing={playing}
        />
      </div>
    );
  }

  const src = safePetImage(preview.url);
  if (!src) {
    return <div className={`pet-anim-preview pet-anim-${size} pet-anim-missing`} role="img" aria-label={label} />;
  }
  const durationSec = Math.max(0.5, preview.frameCount / Math.max(1, preview.fps));
  const xValues = Array.from({ length: preview.frameCount }, (_, index) => String(-index * classicFrame.width)).join(";");
  return (
    <div className={`pet-anim-preview pet-anim-${size}`}>
      <svg viewBox={`0 0 ${classicFrame.width} ${classicFrame.height}`} role="img" aria-label={label}>
        <image
          href={src}
          x={0}
          y={0}
          width={classicFrame.width * preview.frameCount}
          height={classicFrame.height}
          preserveAspectRatio="none"
          onError={() => setFailed(true)}
        >
          {playing && (
            <animate
              attributeName="x"
              values={xValues}
              dur={`${durationSec}s`}
              repeatCount="indefinite"
              calcMode="discrete"
            />
          )}
        </image>
      </svg>
    </div>
  );
}

/** Frame duration used when a decoded WebP frame does not report one. */
const fallbackFrameDurationMs = 100;

/**
 * Loops one Motion clip on a canvas. Speed changes apply from the next frame
 * without restarting the clip; the decoder and timer are released on unmount
 * or when the clip changes.
 */
function MotionClipCanvas({
  preview,
  label,
  speed,
  loadClip,
  onFirstFrame,
  onFailed,
}: {
  readonly preview: MotionPreview;
  readonly label: string;
  readonly speed: number;
  readonly loadClip: LoadMotionClip;
  readonly onFirstFrame: () => void;
  readonly onFailed: (message: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rateRef = useRef(1);
  rateRef.current = Math.max(0.1, preview.playbackRate * speed);
  const onFirstFrameRef = useRef(onFirstFrame);
  onFirstFrameRef.current = onFirstFrame;
  const onFailedRef = useRef(onFailed);
  onFailedRef.current = onFailed;


  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let decoder: ImageDecoder | null = null;

    const wait = (ms: number) => new Promise<void>((resolve) => {
      timer = setTimeout(resolve, Math.max(0, ms));
    });

    const run = async () => {
      const bytes = await readMotionClipBytes(loadClip, preview.petId, preview.clipId);
      if (cancelled) return;
      decoder = new ImageDecoder({ data: bytes, type: "image/webp", preferAnimation: true });
      await decoder.tracks.ready;
      const frameCount = Math.max(1, decoder.tracks.selectedTrack?.frameCount ?? 1);
      let index = 0;
      let paintedFirstFrame = false;
      let due = performance.now();
      while (!cancelled && decoder) {
        const { image } = await decoder.decode({ frameIndex: index, completeFramesOnly: true });
        if (cancelled) {
          image.close();
          return;
        }
        await wait(due - performance.now());
        if (cancelled) {
          image.close();
          return;
        }
        drawFrame(canvasRef.current, image);
        if (!paintedFirstFrame) {
          paintedFirstFrame = true;
          onFirstFrameRef.current();
        }
        const frameMs = image.duration ? image.duration / 1000 : fallbackFrameDurationMs;
        image.close();
        due = Math.max(due, performance.now()) + frameMs / rateRef.current;
        if (frameCount === 1) return;
        index = (index + 1) % frameCount;

      }
    };

    run().catch((error: unknown) => {
      if (!cancelled) onFailedRef.current(String(error instanceof Error ? error.message : error));
    });

    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
      decoder?.close();
      decoder = null;
    };
  }, [loadClip, preview.petId, preview.clipId]);

  return <canvas ref={canvasRef} role="img" aria-label={label} />;
}

function drawFrame(canvas: HTMLCanvasElement | null, image: VideoFrame): void {
  if (!canvas) return;
  if (canvas.width !== image.displayWidth || canvas.height !== image.displayHeight) {
    canvas.width = image.displayWidth;
    canvas.height = image.displayHeight;
    keepPixelsSharp(canvas, image.displayWidth);
  }
  const context = canvas.getContext("2d");
  if (!context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);
}

async function readMotionClipBytes(loadClip: LoadMotionClip, petId: string, clipId: string): Promise<Uint8Array> {
  const bytes = await loadClip(petId, clipId);
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
    throw new Error("Motion clip bytes are unavailable.");
  }
  return bytes;
}
