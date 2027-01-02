import type { PetArtworkView } from "./pet-head-anchor.js";
import { motionMaxClipBytes, type MotionAnimation, type MotionBindings, type MotionActivity, type MotionModel, type MotionVersion } from "@open-pets/pet-format/motion";

const encodedCacheBudget = 48 * 1024 * 1024;

export interface MotionClipDescriptor {
  readonly file: string;
  readonly frames: number;
  readonly playbackRate?: number;
  /** 3D pets only: the animation inside the model and the direction he faces. */
  readonly animation?: string;
  readonly yaw?: number;
}

export interface MotionVerifiedClipDescriptor {
  readonly frameDurationsMs: readonly number[];
  readonly durationMs: number;
}

export interface MotionGeometryDescriptor {
  readonly width: number;
  readonly height: number;
  readonly pixelsPerUnit: number;
  readonly footAnchor?: { readonly x: number; readonly y: number };
}

export interface MotionPetBodyMetadata {
  readonly version?: MotionVersion;
  readonly geometry: MotionGeometryDescriptor;
  readonly clips: Readonly<Record<string, MotionClipDescriptor>>;
  readonly animations: Readonly<Record<string, MotionAnimation>>;
  readonly bindings: MotionBindings;
  readonly activities?: readonly MotionActivity[];
  readonly model?: MotionModel;
}

export interface MotionAppearanceDescriptor {
  readonly snapshotId: string;
  readonly metadata: MotionPetBodyMetadata;
  readonly urls: Readonly<Record<string, string>>;
  readonly modelUrl?: string;
  readonly verifiedClips: Readonly<Record<string, MotionVerifiedClipDescriptor>>;
}

export interface MotionAppearance {
  readonly presentationId: string;
  readonly outfitId: string;
  readonly reason?: string;
  readonly assets: MotionAppearanceDescriptor;
}

export interface MotionDecodedFrame {
  readonly displayWidth: number;
  readonly displayHeight: number;
  close(): void;
}

export interface MotionImageDecoder {
  readonly tracks: {
    readonly ready: Promise<unknown>;
    readonly selectedTrack?: { readonly frameCount: number } | null;
  };
  decode(options: { readonly frameIndex: number; readonly completeFramesOnly?: boolean }): Promise<{ readonly image: MotionDecodedFrame }>;
  close(): void;
}

export interface MotionCanvasContext {
  clearRect(x: number, y: number, w: number, h: number): void;
  drawImage(image: MotionDecodedFrame, dx: number, dy: number): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  getImageData(sx: number, sy: number, sw: number, sh: number): { readonly data: Uint8ClampedArray | readonly number[] };
}

export interface MotionCanvasElement {
  className: string;
  width: number;
  height: number;
  readonly isConnected?: boolean;
  readonly parentNode: unknown;
  readonly style: { cssText: string };
  remove(): void;
  getBoundingClientRect(): { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
  getContext(contextId: "2d", options?: { readonly willReadFrequently?: boolean }): MotionCanvasContext | null;
}

export interface MotionMountElement {
  readonly style?: {
    backgroundImage: string;
    animation: string;
  };
  appendChild(node: MotionCanvasElement): unknown;
}

export interface MotionPlayerDocument {
  readonly documentElement: {
    readonly dataset: Readonly<Record<string, string | undefined>>;
  };
  querySelector(selector: string): MotionMountElement | null;
  createElement(tagName: "canvas"): MotionCanvasElement;
}

export interface MotionPlayCallbacks {
  readonly still?: boolean;
  readonly repeatLoop?: boolean;
  /** Replaces the user's Motion speed for this pass; the authored clip rate still applies. */
  readonly pace?: number;
  onStarted(): void;
  onEnd(): void;
  onFailed(error: unknown): void;
}

export interface PetMotionPlayerOptions<TTimer = unknown> {
  readonly document: MotionPlayerDocument;
  readonly loadBytes: (url: string) => Promise<Uint8Array>;
  readonly createDecoder: (init: { readonly data: Uint8Array; readonly type: string; readonly preferAnimation?: boolean }) => MotionImageDecoder;
  readonly now: () => number;
  readonly setTimeout: (callback: () => void, delayMs: number) => TTimer;
  readonly clearTimeout: (timer: TTimer) => void;
  readonly onError?: (error: { readonly message: string; readonly clipId: string }) => void;
  readonly onWillPresent?: (appearance: MotionAppearance) => boolean;
  readonly onPresented?: (appearance: MotionAppearance) => void;
  /** Asked at the start of every pass, so a looping pet can turn around between two. */
  readonly shouldMirror?: (appearance: MotionAppearance, clipId: string) => boolean;
}

export interface PetMotionPlayer {
  play(appearance: MotionAppearance, clipId: string, callbacks: MotionPlayCallbacks): Promise<void>;
  stop(): void;
  clear(): void;
  setPaused(value: boolean): void;
  setSpeed(value: number): void;
  clipDurationMs(appearance: MotionAppearance, clipId: string): number;
  remaining(): number;
  mount(): void;
  hitTest(x: number, y: number): boolean | null;
  /** The frame on screen right now, or null before the first one. */
  readArtwork(): PetArtworkView | null;
  dispose(): void;
}

interface ActiveMotionPlayback<TTimer> extends MotionPlayCallbacks {
  readonly appearance: MotionAppearance;
  readonly clipId: string;
  readonly clip: MotionClipDescriptor | undefined;
  readonly verified: MotionVerifiedClipDescriptor | undefined;
  readonly url: string | undefined;
  readonly mirrored: boolean;
  index: number;
  due: number;
  remaining?: number;
  timer: TTimer | null;
  decoder: MotionImageDecoder | null;
  frame: MotionDecodedFrame | null;
  started: boolean;
  ended?: boolean;
  callback?: () => void;
}

/** Draws the pixels themselves the other way round, so touching the pet still matches what is seen. */
function drawFrame(context: MotionCanvasContext, frame: MotionDecodedFrame, width: number, mirrored: boolean): void {
  if (!mirrored) {
    context.drawImage(frame, 0, 0);
    return;
  }
  context.setTransform(-1, 0, 0, 1, width, 0);
  context.drawImage(frame, 0, 0);
  context.setTransform(1, 0, 0, 1, 0, 0);
}

/** Decodes one clip at a time, keeping the last presented canvas across replacements. */
export function createPetMotionPlayer<TTimer = unknown>({
  document,
  loadBytes,
  createDecoder,
  now,
  setTimeout,
  clearTimeout,
  onError,
  onWillPresent,
  onPresented,
  shouldMirror,
}: PetMotionPlayerOptions<TTimer>): PetMotionPlayer {
  let current: ActiveMotionPlayback<TTimer> | null = null;
  let canvas: MotionCanvasElement | null = null;
  let context: MotionCanvasContext | null = null;
  let canvasGeometry: MotionGeometryDescriptor | null = null;
  let canvasPresentationId: string | null = null;
  let paused = false;
  let disposed = false;
  // User preference applied on top of each clip's authored playbackRate.
  let speed = 1;
  const encoded = new Map<string, Uint8Array>();
  let encodedBytes = 0;

  function clearTimer(playback: ActiveMotionPlayback<TTimer>): void {
    if (playback.timer !== null) {
      clearTimeout(playback.timer);
      playback.timer = null;
    }
  }

  function stop(): void {
    if (!current) return;
    clearTimer(current);
    current.frame?.close();
    current.decoder?.close();
    current = null;
  }

  async function bytesFor(url: string): Promise<Uint8Array> {
    const cached = encoded.get(url);
    if (cached) {
      encoded.delete(url);
      encoded.set(url, cached);
      return cached;
    }
    const bytes = await loadBytes(url);
    if (!(bytes instanceof Uint8Array) || !bytes.byteLength || bytes.byteLength > motionMaxClipBytes) {
      throw new Error("Motion clip bytes are unavailable or oversized.");
    }
    if (disposed || bytes.byteLength > encodedCacheBudget) return bytes;
    while (encodedBytes + bytes.byteLength > encodedCacheBudget && encoded.size) {
      const oldest = encoded.keys().next().value;
      if (oldest === undefined) break;
      const oldestBytes = encoded.get(oldest);
      if (oldestBytes) encodedBytes -= oldestBytes.byteLength;
      encoded.delete(oldest);
    }
    encoded.set(url, bytes);
    encodedBytes += bytes.byteLength;
    return bytes;
  }

  function rateFor(clip: MotionClipDescriptor, pace: number = speed): number {
    return (clip.playbackRate ?? 1) * pace;
  }

  /** Wall-clock length of one full clip pass at the current speed. */
  function clipDurationMs(appearance: MotionAppearance, clipId: string): number {
    const clip = appearance.assets.metadata.clips[clipId];
    const verified = appearance.assets.verifiedClips[clipId];
    if (!clip || !verified) return Infinity;
    return verified.durationMs / rateFor(clip);
  }

  /** Changes take effect from the next scheduled frame; the current frame keeps its due time. */
  function setSpeed(value: number): void {
    if (!Number.isFinite(value) || value <= 0) return;
    speed = value;
  }

  function mount(): void {
    const base = document.querySelector(".pet-shell .sprite[data-motion-body]");
    if (!base || !canvas || !canvasGeometry) return;
    const { width, height, pixelsPerUnit } = canvasGeometry;
    canvas.style.cssText = `position:absolute;left:0;top:0;width:${width / pixelsPerUnit}px;height:${height / pixelsPerUnit}px;pointer-events:none;`;
    if (canvas.parentNode !== base) base.appendChild(canvas);
    if (base.style) {
      base.style.backgroundImage = "none";
      base.style.animation = "none";
    }
  }

  function schedule(playback: ActiveMotionPlayback<TTimer>, callback: () => void): void {
    clearTimer(playback);
    playback.callback = callback;
    if (!paused && current === playback) {
      playback.timer = setTimeout(callback, Math.max(0, playback.due - now()));
    }
  }

  function fail(playback: ActiveMotionPlayback<TTimer>, error: unknown): void {
    if (disposed || current !== playback) return;
    stop();
    const message = error instanceof Error ? error.message : String(error);
    onError?.({ message, clipId: playback.clipId });
    playback.onFailed(error);
  }

  async function prepare(playback: ActiveMotionPlayback<TTimer>): Promise<void> {
    if (!playback.decoder) return;
    try {
      const result = await playback.decoder.decode({ frameIndex: playback.index, completeFramesOnly: true });
      if (disposed || current !== playback) {
        result.image.close();
        return;
      }
      const geometry = playback.appearance.assets.metadata.geometry;
      if (result.image.displayWidth !== geometry.width || result.image.displayHeight !== geometry.height) {
        result.image.close();
        throw new Error("Motion frame dimensions changed.");
      }
      playback.frame = result.image;
      if (playback.still || (paused && !playback.started)) present(playback);
      else schedule(playback, () => present(playback));
    } catch (error) {
      fail(playback, error);
    }
  }

  function present(playback: ActiveMotionPlayback<TTimer>): void {
    if ((paused && playback.started) || current !== playback || !playback.frame) return;
    const geometry = playback.appearance.assets.metadata.geometry;
    const frame = playback.frame;
    playback.frame = null;
    try {
      const appearance = playback.appearance;
      // Replacement pixels must exist before the stage and its geometry are committed.
      if (!canvas || canvasPresentationId !== appearance.presentationId || canvasGeometry !== geometry) {
        const replacement = document.createElement("canvas");
        replacement.className = "motion-pet-canvas";
        replacement.width = geometry.width;
        replacement.height = geometry.height;
        const replacementContext = replacement.getContext("2d", { willReadFrequently: true });
        if (!replacementContext) throw new Error("Motion canvas is unavailable.");
        drawFrame(replacementContext, frame, geometry.width, playback.mirrored);
        if (onWillPresent && !onWillPresent(appearance)) {
          frame.close();
          fail(playback, new Error("Motion presentation is no longer current."));
          return;
        }
        if (!document.querySelector(".pet-shell .sprite[data-motion-body]")) {
          throw new Error("Motion body mount is unavailable.");
        }
        canvas?.remove();
        canvas = replacement;
        context = replacementContext;
        canvasGeometry = geometry;
        canvasPresentationId = appearance.presentationId;
      } else {
        if (onWillPresent && !onWillPresent(appearance)) {
          frame.close();
          fail(playback, new Error("Motion presentation is no longer current."));
          return;
        }
        if (!context) throw new Error("Motion canvas context is unavailable.");
        context.clearRect(0, 0, canvas.width, canvas.height);
        drawFrame(context, frame, geometry.width, playback.mirrored);
      }
      frame.close();
      mount();
      onPresented?.(appearance);
      if (!playback.started) {
        playback.started = true;
        playback.onStarted();
        if (current !== playback) return;
      }
      if (playback.still) {
        playback.decoder?.close();
        playback.decoder = null;
        return;
      }
      if (!playback.clip || !playback.verified) {
        throw new Error("Motion clip metadata is unavailable.");
      }
      const frameDuration = playback.verified.frameDurationsMs[playback.index] ?? 0;
      const duration = frameDuration / rateFor(playback.clip, playback.pace);
      playback.due = Math.max(playback.due, now()) + duration;
      if (paused) playback.remaining = duration;
      playback.index += 1;
      if (playback.index === playback.clip.frames) {
        schedule(playback, () => {
          if (current !== playback) return;
          playback.ended = true;
          playback.onEnd();
        });
      } else {
        void prepare(playback);
      }
    } catch (error) {
      frame.close();
      fail(playback, error);
    }
  }

  async function play(
    appearance: MotionAppearance,
    clipId: string,
    callbacks: MotionPlayCallbacks,
  ): Promise<void> {
    const previous = current;
    const repeatDecoder = callbacks.repeatLoop && !callbacks.still && !paused
      && previous?.ended && previous.decoder && !previous.still
      && previous.appearance === appearance && previous.clipId === clipId
      && previous.clip === appearance.assets.metadata.clips[clipId]
      && previous.verified === appearance.assets.verifiedClips[clipId]
      && previous.url === appearance.assets.urls[clipId]
      ? previous.decoder
      : null;
    if (repeatDecoder && previous) previous.decoder = null;
    stop();
    if (disposed) return;
    const descriptor = appearance.assets;
    const clip = descriptor.metadata.clips[clipId];
    const verified = descriptor.verifiedClips[clipId];
    const clipUrl = descriptor.urls[clipId];
    const playback: ActiveMotionPlayback<TTimer> = {
      appearance,
      clipId,
      clip,
      verified,
      ...callbacks,
      url: clipUrl,
      mirrored: shouldMirror?.(appearance, clipId) ?? false,
      index: 0,
      due: now(),
      timer: null,
      decoder: repeatDecoder,
      frame: null,
      started: false,
    };
    current = playback;
    try {
      if (!clip || !verified || !clipUrl) throw new Error("Motion clip is unavailable.");
      if (repeatDecoder) {
        await prepare(playback);
        return;
      }
      const bytes = await bytesFor(clipUrl);
      if (current !== playback || disposed) return;
      playback.decoder = createDecoder({ data: bytes, type: "image/webp", preferAnimation: true });
      await playback.decoder.tracks.ready;
      if (current !== playback || disposed) return;
      if (playback.decoder.tracks.selectedTrack?.frameCount !== clip.frames) {
        throw new Error("Motion clip frame count changed.");
      }
      playback.due = now();
      await prepare(playback);
    } catch (error) {
      fail(playback, error);
    }
  }

  function setPaused(value: boolean): void {
    if (paused === value) return;
    paused = value;
    if (!current) return;
    if (paused) {
      current.remaining = Math.max(0, current.due - now());
      clearTimer(current);
    } else if (current.callback) {
      current.due = now() + (current.remaining ?? 0);
      schedule(current, current.callback);
    }
  }

  function remaining(): number {
    if (!current?.verified || !current.clip) return Infinity;
    const rate = rateFor(current.clip, current.pace);
    const pendingDuration = current.verified.frameDurationsMs
      .slice(current.index)
      .reduce((total, ms) => total + ms, 0);
    return Math.max(0, current.due - now()) + pendingDuration / rate;
  }

  function hitTest(x: number, y: number): boolean | null {
    if (!canvas || !context || canvas.isConnected === false) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    let nx = (x - rect.left) / rect.width;
    const ny = (y - rect.top) / rect.height;
    if (nx < 0 || nx >= 1 || ny < 0 || ny >= 1) return false;
    if (document.documentElement.dataset.flipX === "true") nx = 1 - nx;
    const px = Math.min(canvas.width - 1, Math.floor(nx * canvas.width));
    const py = Math.min(canvas.height - 1, Math.floor(ny * canvas.height));
    const sx = Math.max(0, px - 1);
    const sy = Math.max(0, py - 1);
    const data = context.getImageData(
      sx,
      sy,
      Math.min(3, canvas.width - sx),
      Math.min(3, canvas.height - sy),
    ).data;
    for (let i = 3; i < data.length; i += 4) {
      if ((data[i] ?? 0) >= 64) return true;
    }
    return false;
  }

  function readArtwork(): PetArtworkView | null {
    if (!canvas || !context || canvas.isConnected === false || canvas.width <= 0 || canvas.height <= 0) return null;
    return {
      data: context.getImageData(0, 0, canvas.width, canvas.height).data,
      imageWidth: canvas.width,
      region: { x: 0, y: 0, width: canvas.width, height: canvas.height },
      rect: canvas.getBoundingClientRect(),
      flipped: document.documentElement.dataset.flipX === "true",
    };
  }

  function dispose(): void {
    disposed = true;
    stop();
    canvas?.remove();
    canvas = null;
    context = null;
    canvasGeometry = null;
    canvasPresentationId = null;
    encoded.clear();
    encodedBytes = 0;
  }

  function clear(): void {
    stop();
    canvas?.remove();
    canvas = null;
    context = null;
    canvasGeometry = null;
    canvasPresentationId = null;
  }

  return { play, stop, clear, setPaused, setSpeed, clipDurationMs, remaining, mount, hitTest, readArtwork, dispose };
}
