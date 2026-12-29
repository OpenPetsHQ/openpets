/**
 * How cartoon signs move, as plain keyframes. The browser plays them off the
 * main thread, so signs stay smooth while a pet decodes its next clip.
 *
 * Soft signs (Motion pets) swell, tilt, and drift. Pixel signs (Classic pets)
 * step along their own pixel grid and never scale, turn, or half-fade, because
 * real pixel art cannot.
 */

export type PetSignKind = "heart" | "z" | "bang";

export type SignKeyframe = {
  readonly offset: number;
  readonly opacity: number;
  readonly transform: string;
  readonly easing: string;
};

export interface FloatingSign {
  readonly kind: "heart" | "z";
  readonly lifeMs: number;
  readonly risePx: number;
  readonly driftPx: number;
  readonly swayPx: number;
  readonly tiltDeg: number;
  /** Shifts the sway so signs released together do not move in step. */
  readonly phase: number;
}

/** A box in window coordinates. */
export interface SignArea {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

interface SignPlacement {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const samples = 30;
const entryShare = 0.22;
const softFadeShare = 0.32;
const pixelFadeShare = 0.12;
const snoreStartScale = 0.35;
const heartStartScale = 0.4;

const easeOut = (t: number): number => 1 - (1 - t) ** 2.2;

/** Grows past full size and settles back, like a cartoon pop. */
function popIn(t: number): number {
  const overshoot = 1.9;
  return 1 + (overshoot + 1) * (t - 1) ** 3 + overshoot * (t - 1) ** 2;
}

function snap(value: number, grid: number): number {
  return Math.round(value / grid) * grid;
}

function px(value: number): string {
  return `${Math.round(value * 100) / 100}px`;
}

/** Keyframes for a sign floating up from its start point. `pixelGrid` is the size of one drawn pixel, or null for soft signs. */
export function floatKeyframes(sign: FloatingSign, pixelGrid: number | null): SignKeyframe[] {
  const startScale = sign.kind === "z" ? snoreStartScale : heartStartScale;
  return Array.from({ length: samples + 1 }, (_, index) => {
    const t = index / samples;
    const risen = sign.kind === "z" ? t : easeOut(t);
    const sway = Math.sin(sign.phase + t * 5) * sign.swayPx * Math.min(1, t * 3);
    const x = sign.driftPx * t + sway;
    const y = -sign.risePx * risen;
    if (pixelGrid !== null) {
      return {
        offset: t,
        opacity: Math.min(1, (1 - t) / pixelFadeShare),
        transform: `translate(${px(snap(x, pixelGrid))}, ${px(snap(y, pixelGrid))}) translate(-50%, -50%)`,
        easing: "steps(1, end)",
      };
    }
    const grown = sign.kind === "z" ? Math.min(1, t * 1.35) : popIn(Math.min(1, t / entryShare));
    const scale = startScale + (1 - startScale) * grown;
    const tilt = sign.tiltDeg + Math.sin(sign.phase + t * 4) * 7;
    return {
      offset: t,
      opacity: Math.min(1, t / 0.1) * Math.min(1, (1 - t) / softFadeShare),
      transform: `translate(${px(x)}, ${px(y)}) translate(-50%, -50%) rotate(${tilt.toFixed(2)}deg) scale(${scale.toFixed(3)})`,
      easing: "linear",
    };
  });
}

/** Everything a floating sign touches on its way, including its swell and tilt. */
export function floatArea(from: SignPlacement, sign: FloatingSign): SignArea {
  const reach = Math.hypot(from.width, from.height) * 0.55;
  return {
    left: from.x + Math.min(0, sign.driftPx) - sign.swayPx - reach,
    top: from.y - sign.risePx - reach,
    right: from.x + Math.max(0, sign.driftPx) + sign.swayPx + reach,
    bottom: from.y + reach,
  };
}

/** Everything the waiting "!" touches; it stands on its point, overshoots as it pops in, and wiggles. */
export function bangArea(from: SignPlacement): SignArea {
  const reach = from.width / 2 + from.height * 0.3;
  return {
    left: from.x - reach,
    top: from.y - from.height * 1.2 - 6,
    right: from.x + reach,
    bottom: from.y + 6,
  };
}

/** One round of the waiting "!": a slow bob, with one short wiggle near the end. */
export const bangRoundMs = 5_200;

export function bangKeyframes(pixelGrid: number | null): SignKeyframe[] {
  const bangSamples = 78;
  const wiggleStartMs = 4_600;
  return Array.from({ length: bangSamples + 1 }, (_, index) => {
    const t = index / bangSamples;
    const elapsed = t * bangRoundMs;
    const bob = Math.sin(t * Math.PI * 4) * 3;
    const wiggle = elapsed > wiggleStartMs
      ? Math.sin(((elapsed - wiggleStartMs) / (bangRoundMs - wiggleStartMs)) * Math.PI * 4) * 9
      : 0;
    if (pixelGrid !== null) {
      return {
        offset: t,
        opacity: 1,
        transform: `translate(${px(snap(wiggle / 2, pixelGrid))}, ${px(snap(bob, pixelGrid))}) translate(-50%, -100%)`,
        easing: "steps(1, end)",
      };
    }
    return {
      offset: t,
      opacity: 1,
      transform: `translate(0px, ${px(bob)}) translate(-50%, -100%) rotate(${(8 + wiggle).toFixed(2)}deg)`,
      easing: "linear",
    };
  });
}
