export type NativePetActivityOutcome = "started" | "completed" | "cancelled" | "failed";

export interface NativePetActivityPayload {
  readonly generation: number;
  readonly imageUrl: string;
  readonly frameCount: number;
  readonly fps: number;
  readonly scale: number;
}

export interface ActivityImageProbe {
  src: string;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  onload: (() => void) | null;
  onerror: (() => void) | null;
}

export interface ActivitySpriteElement {
  className: string;
  readonly style: {
    cssText: string;
    backgroundImage?: string;
    backgroundPosition?: string;
  };
  remove(): void;
}

export interface ActivityShellContainer {
  appendChild(element: ActivitySpriteElement): unknown;
}

export interface ActivityDocumentLike {
  querySelector(selector: string): ActivityShellContainer | null;
  createElement(tagName: "div"): ActivitySpriteElement;
}

export interface NativePetActivityPlayerOptions<TTimer = unknown> {
  readonly document: ActivityDocumentLike;
  readonly createImage: () => ActivityImageProbe;
  readonly setTimeout: (callback: () => void, delayMs: number) => TTimer;
  readonly clearTimeout: (timer: TTimer) => void;
  readonly now: () => number;
}

export interface NativePetActivityPlayer {
  play(payload: Partial<NativePetActivityPayload>, onOutcome: (outcome: NativePetActivityOutcome) => void): void;
  cancel(generation: number): void;
  refreshStage(): void;
  dispose(): void;
}

interface ActiveActivityPlayback<TTimer> {
  readonly generation: number;
  readonly image: ActivityImageProbe;
  element: ActivitySpriteElement | null;
  timer: TTimer | null;
  readonly onOutcome: (outcome: NativePetActivityOutcome) => void;
}

/** Renders an admitted Classic activity; the body coordinator owns arbitration. */
export function createNativePetActivityPlayer<TTimer = unknown>(
  options: NativePetActivityPlayerOptions<TTimer>,
): NativePetActivityPlayer {
  const { document, createImage, setTimeout, clearTimeout, now } = options;
  let current: ActiveActivityPlayback<TTimer> | null = null;

  const clear = (playback: ActiveActivityPlayback<TTimer>) => {
    if (playback.timer !== null) {
      clearTimeout(playback.timer);
      playback.timer = null;
    }
    playback.image.onload = null;
    playback.image.onerror = null;
    playback.image.src = "";
    playback.element?.remove();
  };

  const finish = (playback: ActiveActivityPlayback<TTimer>, outcome: NativePetActivityOutcome) => {
    if (current !== playback) return;
    current = null;
    clear(playback);
    playback.onOutcome(outcome);
  };

  const cancel = (generation: number) => {
    if (!current || current.generation !== generation) return;
    finish(current, "cancelled");
  };

  const refreshStage = () => {
    if (!current?.element) return;
    const shell = document.querySelector(".pet-shell");
    if (!shell) {
      finish(current, "failed");
      return;
    }
    shell.appendChild(current.element);
  };

  const play = (
    payload: Partial<NativePetActivityPayload>,
    onOutcome: (outcome: NativePetActivityOutcome) => void,
  ) => {
    if (current) finish(current, "cancelled");
    if (
      typeof payload.generation !== "number"
      || typeof payload.imageUrl !== "string"
      || !payload.imageUrl.startsWith("data:image/webp;base64,")
      || typeof payload.frameCount !== "number"
      || !Number.isInteger(payload.frameCount)
      || payload.frameCount < 4
      || payload.frameCount > 32
      || typeof payload.fps !== "number"
      || !Number.isInteger(payload.fps)
      || payload.fps < 1
      || payload.fps > 12
      || typeof payload.scale !== "number"
      || !Number.isFinite(payload.scale)
      || payload.scale <= 0
    ) {
      onOutcome("failed");
      return;
    }
    const generation = payload.generation;
    const imageUrl = payload.imageUrl;
    const frameCount = payload.frameCount;
    const fps = payload.fps;
    const scale = payload.scale;

    const image = createImage();
    const playback: ActiveActivityPlayback<TTimer> = {
      generation,
      image,
      element: null,
      timer: null,
      onOutcome,
    };
    current = playback;
    playback.timer = setTimeout(() => finish(playback, "failed"), 3_000);
    image.onerror = () => finish(playback, "failed");
    image.onload = () => {
      if (current !== playback) return;
      image.onload = null;
      image.onerror = null;
      if (playback.timer !== null) {
        clearTimeout(playback.timer);
        playback.timer = null;
      }
      const shell = document.querySelector(".pet-shell");
      if (!shell || image.naturalWidth !== frameCount * 192 || image.naturalHeight !== 208) {
        finish(playback, "failed");
        return;
      }
      const element = document.createElement("div");
      playback.element = element;
      element.className = "native-activity-sprite";
      // Match the base sprite's local box/transform; the shell owns baseline and flip.
      element.style.cssText = `position:absolute;left:0;top:0;width:192px;height:208px;transform:scale(${scale});transform-origin:top left;background-repeat:no-repeat;background-size:${frameCount * 192}px 208px;pointer-events:none;`;
      element.style.backgroundImage = `url("${imageUrl}")`;
      element.style.backgroundPosition = "0px 0px";
      shell.appendChild(element);
      const startedAt = now();
      const duration = (frameCount * 1_000) / fps;
      onOutcome("started");
      const step = () => {
        if (current !== playback) return;
        const elapsed = now() - startedAt;
        if (elapsed >= duration) {
          finish(playback, "completed");
          return;
        }
        const frame = Math.min(frameCount - 1, Math.floor((elapsed * fps) / 1_000));
        element.style.backgroundPosition = `${-frame * 192}px 0px`;
        playback.timer = setTimeout(
          step,
          Math.max(1, Math.min(duration - elapsed, ((frame + 1) * 1_000) / fps - elapsed)),
        );
      };
      step();
    };
    image.src = imageUrl;
  };

  const dispose = () => {
    if (current) finish(current, "cancelled");
  };

  return { play, cancel, refreshStage, dispose };
}
