import { motionMaxModelBytes, type MotionAccessory } from "@open-pets/pet-format/motion";
import { resolveWornAccessoryIds, type PetAccessoryChoices } from "@open-pets/pet-format/accessories";
import type { CompanionState } from "@open-pets/plugin-sdk/companion";

import type { PetModelView, PetModelWorld } from "../../pet-model/pet-model-view.js";
import type { PetClockworkCommand, PetClockworkState } from "../../pets/pet-clockwork-types.js";
import { clockworkAnimations, createPetClockwork, type ClockworkClip, type PetClockwork } from "./pet-clockwork.js";
import type { PetArtworkView } from "./pet-head-anchor.js";
import type { MotionAppearance, MotionPlayCallbacks, PetMotionPlayer } from "./pet-motion-player.js";

/** What the player needs to know about the world around the pet's window. */
export interface PetModelSenses {
  /** The cursor in window coordinates, or null when he should not care about it. */
  cursor(): { readonly x: number; readonly y: number } | null;
  /** Where the window is on the screen. */
  windowPosition(): { readonly x: number; readonly y: number };
  /** The user threw him and he has not come to rest yet. */
  isThrown(): boolean;
}

export interface PetModelPlayerOptions {
  readonly document: Document;
  readonly loadBytes: (url: string) => Promise<Uint8Array>;
  readonly createView: (options: {
    readonly canvas: HTMLCanvasElement;
    readonly bytes: ArrayBuffer;
    readonly appearance: MotionAppearance;
  }) => Promise<PetModelView>;
  readonly senses: PetModelSenses;
  readonly now: () => number;
  readonly setTimeout: (callback: () => void, delayMs: number) => number;
  readonly clearTimeout: (timer: number) => void;
  readonly requestFrame: (callback: () => void) => number;
  readonly cancelFrame: (frame: number) => void;
  readonly pixelRatio: () => number;
  readonly onError: (error: { readonly message: string; readonly clipId: string }) => void;
  readonly onWillPresent: (appearance: MotionAppearance) => boolean;
  readonly onPresented: (appearance: MotionAppearance) => void;
  readonly onClockworkChanged: (state: PetClockworkState) => void;
}

export interface PetModelPlayer extends Omit<PetMotionPlayer, "clipDurationMs"> {
  /** True when this pet has a 3D body that can be drawn here. */
  canPlay(appearance: MotionAppearance): boolean;
  setAccessories(choices: PetAccessoryChoices): void;
  setMood(mood: CompanionState): void;
  /** Turns the key of a pet that has one, or lets his spring run out. */
  commandClockwork(command: PetClockworkCommand): void;
  /** A click on him, which winds him when he has stopped. */
  clicked(): void;
}

interface Playback extends MotionPlayCallbacks {
  readonly appearance: MotionAppearance;
  readonly clipId: string;
  readonly animation: string;
  readonly yaw: number;
  readonly durationMs: number;
  /** Clip time at `anchoredAt`; the rest is counted from there. */
  positionMs: number;
  anchoredAt: number;
  timer: number | null;
  started: boolean;
}

interface Body {
  readonly appearance: MotionAppearance;
  readonly canvas: HTMLCanvasElement;
  readonly view: PetModelView;
  /** Only for a pet that runs on a spring. */
  readonly clockwork: PetClockwork | null;
  readonly onContextLost: (event: Event) => void;
}

const bodySelector = ".pet-shell .sprite[data-motion-body]";
/** Hanging around looks the same at half the frames. */
const calmFrameMs = 1000 / 31;
const livelyFrameMs = 1000 / 61;
/** After the cursor moved, his head is still on its way for about this long. */
const followingMs = 900;
/** Timers run late; waking this early still catches the right screen refresh. */
const napMarginMs = 10;
const shortestNapMs = 4;
/** A click or a bubble may use a picture of him this old. Each new one is drawn again and stalls the GPU. */
const pictureLastsMs = 120;
const sleepyFrameMs = 1000 / 16;
/** A throw slower than this is only a put-down. */
const flyingSpeed = 420;
/** A throw this fast sends him head over heels; a lighter toss only makes him glide. */
const tumblingSpeed = 1100;
/** The speed is smoothed, so a hard throw may take this long to show. */
const throwShowsMs = 150;
/** Slower than this he gets his feet on the ground and runs out of speed. */
const landingSpeed = 320;
const touchdownMs = 90;
const twistAnimation = "twist";
const fallAnimation = "fall";
const landAnimation = "land";
const flightAnimations = [twistAnimation, fallAnimation, landAnimation];

type Flight = { readonly kind: "falling"; readonly since: number; readonly tumbles: boolean } | { readonly kind: "landing"; readonly since: number };

/** Draws a 3D pet live, keeping the same clip contract as the 2D player. */
export function createPetModelPlayer(options: PetModelPlayerOptions): PetModelPlayer {
  const { document, senses, now } = options;
  let body: Body | null = null;
  let loading: { readonly snapshotId: string; readonly result: Promise<void> } | null = null;
  const unplayable = new Set<string>();
  let playback: Playback | null = null;
  let frame: number | null = null;
  /** Sleeps through the screen refreshes a resting pet does not need. */
  let nap: number | null = null;
  let lastDrawn: number | null = null;
  let paused = false;
  let disposed = false;
  let speed = 1;
  let mood: CompanionState = "idle";
  let choices: PetAccessoryChoices = {};
  let isDressed = false;
  let pixels: { readonly data: Uint8ClampedArray; readonly at: number } | null = null;
  let flight: Flight | null = null;
  let slowSince: number | null = null;
  let lastWindow: { readonly x: number; readonly y: number; readonly at: number } | null = null;
  let velocity = { x: 0, y: 0 };
  let lastCursor: { readonly x: number; readonly y: number } | null = null;
  let cursorMovedAt = -Infinity;

  function pace(item: Playback): number {
    const rate = item.appearance.assets.metadata.clips[item.clipId]?.playbackRate ?? 1;
    return rate * (item.pace ?? speed);
  }

  function position(item: Playback): number {
    if (paused || item.still || !item.started) return item.positionMs;
    return Math.min(item.durationMs, item.positionMs + (now() - item.anchoredAt) * pace(item));
  }

  function anchor(item: Playback): void {
    item.positionMs = position(item);
    item.anchoredAt = now();
  }

  function clearTimer(item: Playback): void {
    if (item.timer === null) return;
    options.clearTimeout(item.timer);
    item.timer = null;
  }

  function stopFrames(): void {
    if (frame !== null) options.cancelFrame(frame);
    frame = null;
    if (nap !== null) options.clearTimeout(nap);
    nap = null;
  }

  function stop(): void {
    if (playback) clearTimer(playback);
    playback = null;
    stopFrames();
  }

  function releaseBody(item: Body): void {
    item.canvas.removeEventListener("webglcontextlost", item.onContextLost);
    item.view.dispose();
    item.canvas.remove();
  }

  function discardBody(): void {
    if (!body) return;
    releaseBody(body);
    if (body.clockwork) options.onClockworkChanged("none");
    body = null;
    pixels = null;
    flight = null;
    isDressed = false;
    lastDrawn = null;
  }

  function fail(item: Playback, error: unknown): void {
    if (disposed || playback !== item) return;
    stop();
    options.onError({ message: error instanceof Error ? error.message : String(error), clipId: item.clipId });
    item.onFailed(error);
  }

  async function createBody(appearance: MotionAppearance): Promise<Body> {
    const url = appearance.assets.modelUrl;
    if (!url) throw new Error("3D pet model is unavailable.");
    const bytes = await options.loadBytes(url);
    if (!(bytes instanceof Uint8Array) || !bytes.byteLength || bytes.byteLength > motionMaxModelBytes) {
      throw new Error("3D pet model is unavailable or oversized.");
    }
    const canvas = document.createElement("canvas");
    canvas.className = "motion-pet-canvas";
    const view = await options.createView({ canvas, bytes: bytes.slice().buffer, appearance });
    // A graphics driver reset throws the whole scene away; a fresh one brings him back.
    const onContextLost = (event: Event): void => {
      event.preventDefault();
      if (body?.canvas !== canvas) return;
      const interrupted = playback;
      discardBody();
      if (interrupted) void play(interrupted.appearance, interrupted.clipId, interrupted);
    };
    canvas.addEventListener("webglcontextlost", onContextLost);
    const hasSpring = clockworkAnimations.every((name) => view.hasAnimation(name));
    const clockwork = hasSpring
      ? createPetClockwork({ durationMs: (name) => view.duration(name) * 1000, onStateChanged: options.onClockworkChanged })
      : null;
    return { appearance, canvas, view, clockwork, onContextLost };
  }

  function isWanted(snapshotId: string): boolean {
    return !disposed && playback?.appearance.assets.snapshotId === snapshotId;
  }

  /** Loads the pet's 3D body once and keeps it until another pet takes its place. */
  async function loadBody(appearance: MotionAppearance): Promise<void> {
    const { snapshotId } = appearance.assets;
    if (body?.appearance.assets.snapshotId === snapshotId) return;
    if (loading?.snapshotId !== snapshotId) {
      const result = createBody(appearance).then((next) => {
        if (!isWanted(snapshotId)) {
          releaseBody(next);
          return;
        }
        discardBody();
        body = next;
        if (next.clockwork) options.onClockworkChanged("running");
      }, (error: unknown) => {
        unplayable.add(snapshotId);
        throw error;
      }).finally(() => {
        if (loading?.result === result) loading = null;
      });
      loading = { snapshotId, result };
    }
    await loading.result;
  }

  function mount(): void {
    const base = document.querySelector<HTMLElement>(bodySelector);
    if (!base || !body) return;
    const { width, height, pixelsPerUnit } = body.appearance.assets.metadata.geometry;
    if (body.canvas.parentNode !== base) {
      body.canvas.style.cssText = `position:absolute;left:0;top:0;width:${width / pixelsPerUnit}px;height:${height / pixelsPerUnit}px;pointer-events:none;`;
      base.appendChild(body.canvas);
      base.style.backgroundImage = "none";
      base.style.animation = "none";
    }
  }

  function isFlipped(): boolean {
    return document.documentElement.dataset.flipX === "true";
  }

  /** How much larger the pet is drawn than his natural size. */
  function shownScale(rect: DOMRect): number {
    const { width, pixelsPerUnit } = body?.appearance.assets.metadata.geometry ?? { width: 1, pixelsPerUnit: 1 };
    return rect.width > 0 ? rect.width / (width / pixelsPerUnit) : 1;
  }

  function readWorld(rect: DOMRect, scale: number, at: number): PetModelWorld {
    const place = senses.windowPosition();
    if (lastWindow) {
      const seconds = Math.max(0.001, (at - lastWindow.at) / 1000);
      // Smoothed, because windows move in whole pixels and on their own timer.
      const share = Math.min(1, seconds * 22);
      velocity = {
        x: velocity.x + ((place.x - lastWindow.x) / seconds - velocity.x) * share,
        y: velocity.y + ((place.y - lastWindow.y) / seconds - velocity.y) * share,
      };
    }
    lastWindow = { ...place, at };
    const mirror = isFlipped() ? -1 : 1;
    const cursor = senses.cursor();
    if (cursor && (cursor.x !== lastCursor?.x || cursor.y !== lastCursor.y)) cursorMovedAt = at;
    lastCursor = cursor;
    const across = cursor ? (cursor.x - rect.left) / scale : 0;
    return {
      cursor: cursor && {
        x: mirror === 1 ? across : rect.width / scale - across,
        y: (cursor.y - rect.top) / scale,
      },
      velocity: { x: (velocity.x / scale) * mirror, y: velocity.y / scale },
      wound: body?.clockwork?.level() ?? 1,
    };
  }

  /** Thrown pets fly and land on their feet, whatever they were doing. */
  function updateFlight(item: Playback, view: PetModelView, at: number): void {
    const notes = view.notes(item.animation);
    const windowSpeed = Math.hypot(velocity.x, velocity.y);
    if (notes.hand === "held" || flightAnimations.some((name) => !view.hasAnimation(name))) {
      flight = null;
      slowSince = null;
      return;
    }
    const tumbles = windowSpeed > tumblingSpeed;
    if (flight?.kind === "falling") {
      if (tumbles && !flight.tumbles && at - flight.since < throwShowsMs) flight = { kind: "falling", since: at, tumbles };
      if (windowSpeed > landingSpeed) slowSince = null;
      else slowSince ??= at;
      if (slowSince !== null && at - slowSince > touchdownMs) {
        flight = { kind: "landing", since: at };
        slowSince = null;
        view.land(900);
      }
      return;
    }
    if (senses.isThrown() && windowSpeed > flyingSpeed) {
      flight = { kind: "falling", since: at, tumbles };
      slowSince = null;
    } else if (flight && at - flight.since >= view.duration(landAnimation) * 1000) {
      flight = null;
    }
  }

  function springClip(item: Playback, view: PetModelView): ClockworkClip {
    const { resting, winds, calm, hand } = view.notes(item.animation);
    return { resting, winds, calm, held: hand === "held" };
  }

  function poseOf(item: Playback, { view, clockwork }: Body, at: number): { animation: string; time: number; yaw: number } {
    if (!flight) {
      const instead = clockwork?.pose(springClip(item, view));
      return { ...(instead ?? { animation: item.animation, time: position(item) / 1000 }), yaw: item.yaw };
    }
    const seconds = (at - flight.since) / 1000;
    if (flight.kind === "landing") return { animation: landAnimation, time: seconds, yaw: item.yaw };
    const falling = flight.tumbles ? seconds - view.duration(twistAnimation) : seconds;
    if (falling < 0) return { animation: twistAnimation, time: seconds, yaw: item.yaw / 2 };
    return { animation: fallAnimation, time: falling % view.duration(fallAnimation), yaw: item.yaw / 2 };
  }

  function dress(item: Playback, view: PetModelView): void {
    const accessories: readonly MotionAccessory[] = item.appearance.assets.metadata.model?.accessories ?? [];
    // A picture that stands still has no time to put anything on.
    view.wear(new Set(resolveWornAccessoryIds(accessories, choices, mood)), !isDressed || item.still || paused);
    isDressed = true;
  }

  function draw(item: Playback): void {
    if (!body) return;
    const { view, canvas, clockwork } = body;
    const at = now();
    // Only a still picture may take no time at all: that draws the bare pose, and would show as a jolt between two clips.
    const seconds = item.still ? 0 : Math.min(0.1, Math.max(0.001, (at - (lastDrawn ?? at)) / 1000));
    lastDrawn = at;
    const rect = canvas.getBoundingClientRect();
    const scale = shownScale(rect);
    view.resize(options.pixelRatio() * scale);
    const world = readWorld(rect, scale, at);
    if (!item.still) updateFlight(item, view, at);
    dress(item, view);
    if (item.still || paused) clockwork?.settle(springClip(item, view));
    else if (!flight) clockwork?.advance(seconds * 1000, springClip(item, view));
    view.render(poseOf(item, body, at), seconds, world);
    if (item.still || paused || flight) pixels = null;
  }

  function frameIntervalMs(item: Playback): number {
    const isMoving = flight !== null || Math.hypot(velocity.x, velocity.y) > 40;
    if (isMoving || !body) return livelyFrameMs;
    const { calm, resting } = body.view.notes(poseOf(item, body, now()).animation);
    if (calm) return sleepyFrameMs;
    return resting && now() - cursorMovedAt > followingMs ? calmFrameMs : livelyFrameMs;
  }

  function scheduleFrame(item: Playback): void {
    if (paused || item.still || playback !== item) return;
    const idleMs = lastDrawn === null ? 0 : lastDrawn + frameIntervalMs(item) - now() - napMarginMs;
    if (idleMs > shortestNapMs) {
      nap = options.setTimeout(() => {
        nap = null;
        requestFrame(item);
      }, idleMs);
    } else {
      requestFrame(item);
    }
  }

  function requestFrame(item: Playback): void {
    frame = options.requestFrame(() => {
      frame = null;
      if (playback !== item) return;
      if (lastDrawn === null || now() - lastDrawn >= frameIntervalMs(item) - 2) {
        try {
          present(item);
        } catch (error) {
          fail(item, error);
          return;
        }
      }
      scheduleFrame(item);
    });
  }

  function present(item: Playback): void {
    if (!options.onWillPresent(item.appearance)) throw new Error("Motion presentation is no longer current.");
    if (!document.querySelector(bodySelector)) throw new Error("Motion body mount is unavailable.");
    mount();
    draw(item);
    options.onPresented(item.appearance);
  }

  /** The end is timed apart from drawing, so a covered window never stalls a walk or a trick. */
  function scheduleEnd(item: Playback): void {
    clearTimer(item);
    if (paused || item.still) return;
    item.timer = options.setTimeout(() => {
      item.timer = null;
      if (playback === item) item.onEnd();
    }, Math.max(0, (item.durationMs - item.positionMs) / pace(item)));
  }

  async function play(appearance: MotionAppearance, clipId: string, callbacks: MotionPlayCallbacks): Promise<void> {
    stop();
    if (disposed) return;
    const clip = appearance.assets.metadata.clips[clipId];
    const verified = appearance.assets.verifiedClips[clipId];
    const item: Playback = {
      still: callbacks.still,
      repeatLoop: callbacks.repeatLoop,
      pace: callbacks.pace,
      onStarted: () => callbacks.onStarted(),
      onEnd: () => callbacks.onEnd(),
      onFailed: (error) => callbacks.onFailed(error),
      appearance,
      clipId,
      animation: clip?.animation ?? "",
      yaw: clip?.yaw ?? 0,
      durationMs: verified?.durationMs ?? 0,
      positionMs: 0,
      anchoredAt: now(),
      timer: null,
      started: false,
    };
    playback = item;
    try {
      if (!clip?.animation || !verified) throw new Error("Motion clip is unavailable.");
      await loadBody(appearance);
      if (playback !== item || disposed) return;
      present(item);
      item.started = true;
      item.anchoredAt = now();
      item.onStarted();
      if (playback !== item) return;
      scheduleEnd(item);
      scheduleFrame(item);
    } catch (error) {
      fail(item, error);
    }
  }

  function setPaused(value: boolean): void {
    if (paused === value) return;
    if (playback) anchor(playback);
    paused = value;
    if (!playback?.started) return;
    playback.anchoredAt = now();
    if (paused) {
      clearTimer(playback);
      stopFrames();
    } else {
      scheduleEnd(playback);
      scheduleFrame(playback);
    }
  }

  function setSpeed(value: number): void {
    if (!Number.isFinite(value) || value <= 0 || value === speed) return;
    if (playback) anchor(playback);
    speed = value;
    if (playback?.started) scheduleEnd(playback);
  }

  function readSmallPicture(): { readonly data: Uint8ClampedArray; readonly width: number; readonly height: number; readonly rect: DOMRect } | null {
    if (!body?.canvas.isConnected || !playback?.started) return null;
    const { width, height, pixelsPerUnit } = body.appearance.assets.metadata.geometry;
    const size = { width: Math.round(width / pixelsPerUnit / 2), height: Math.round(height / pixelsPerUnit / 2) };
    if (!pixels || now() - pixels.at >= pictureLastsMs) pixels = { data: body.view.readPixels(size.width, size.height), at: now() };
    return { data: pixels.data, ...size, rect: body.canvas.getBoundingClientRect() };
  }

  function hitTest(x: number, y: number): boolean | null {
    const picture = readSmallPicture();
    if (!picture?.rect.width || !picture.rect.height) return null;
    const { data, width, height, rect } = picture;
    let across = (x - rect.left) / rect.width;
    const down = (y - rect.top) / rect.height;
    if (across < 0 || across >= 1 || down < 0 || down >= 1) return false;
    if (isFlipped()) across = 1 - across;
    const column = Math.min(width - 1, Math.floor(across * width));
    const row = Math.min(height - 1, Math.floor(down * height));
    return (data[(row * width + column) * 4 + 3] ?? 0) >= 64;
  }

  function readArtwork(): PetArtworkView | null {
    const picture = readSmallPicture();
    if (!picture) return null;
    const { data, width, height, rect } = picture;
    return { data, imageWidth: width, region: { x: 0, y: 0, width, height }, rect, flipped: isFlipped() };
  }

  function clear(): void {
    stop();
    discardBody();
  }

  return {
    canPlay: (appearance) => Boolean(appearance.assets.metadata.model && appearance.assets.modelUrl)
      && !unplayable.has(appearance.assets.snapshotId),
    play,
    stop,
    clear,
    setPaused,
    setSpeed,
    remaining: () => (playback ? (playback.durationMs - position(playback)) / pace(playback) : Infinity),
    mount,
    hitTest,
    readArtwork,
    setAccessories(value) {
      choices = value;
      redrawWhilePaused();
    },
    setMood(value) {
      mood = value;
    },
    commandClockwork(command) {
      if (command === "wind-up") body?.clockwork?.windUp();
      else body?.clockwork?.windDown();
      redrawWhilePaused();
    },
    clicked() {
      if (body?.clockwork?.level() !== 0) return;
      body.clockwork.windUp();
      redrawWhilePaused();
    },
    dispose() {
      disposed = true;
      clear();
    },
  };

  function redrawWhilePaused(): void {
    if (playback?.started && (paused || playback.still)) present(playback);
  }
}
