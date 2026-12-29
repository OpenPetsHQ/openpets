import type { SpriteSheetPixels } from "../../pets/pet-alpha-hit-test.js";

/**
 * Finds the blink in a Classic pet's idle row so a sleeping or petted pet can
 * keep its eyes closed. Classic packages have no sleeping artwork and never say
 * which idle frame blinks, so the frame is recognised from its pixels.
 *
 * Idle frames are redrawn, not just moved, so whole frames cannot be compared.
 * Instead, small patches of one frame's face are searched for in the other
 * frame. Everything that merely moved is found again; open eyes are not, and
 * the flat lid in their place has far less side-to-side contrast.
 */

export interface SpriteRow {
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly row: number;
  readonly frames: number;
}

interface SampledFrame {
  /** Brightness per sampled pixel, or `transparent`. */
  readonly luma: Float32Array;
  readonly top: number;
  readonly bottom: number;
}

interface LostPatch {
  readonly x: number;
  readonly y: number;
  readonly strength: number;
}

/** Every second pixel is enough to see an eye and keeps the search cheap. */
const sampleStep = 2;
const transparent = -1;
const opaqueAlpha = 64;
const patchSize = 9;
const patchStride = 4;
const searchRadius = 5;
const outlineMismatch = 120;
/** Eyes sit in the upper part of the body; feet and tails must not decide. */
const faceShare = 0.62;
const minPatchDetail = 700;
const minOpaquePixels = 80;
/** Tuned on real community pets: below these, the pick is as often a pose as a blink. */
const minBlinkStrength = 80;
const minBlinkLead = 1.9;

function sampleFrame(pixels: SpriteSheetPixels, layout: SpriteRow, column: number, width: number, height: number): SampledFrame {
  const luma = new Float32Array(width * height).fill(transparent);
  const originX = column * layout.frameWidth;
  const originY = layout.row * layout.frameHeight;
  let top = height;
  let bottom = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const source = ((originY + y * sampleStep) * pixels.width + originX + x * sampleStep) * 4;
      if (pixels.data[source + 3] < opaqueAlpha) continue;
      luma[y * width + x] = 0.3 * pixels.data[source] + 0.59 * pixels.data[source + 1] + 0.11 * pixels.data[source + 2];
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return { luma, top, bottom };
}

/** Side-to-side contrast in a patch: high for round or upright eyes, low for a closed lid. */
function patchDetail(frame: SampledFrame, width: number, left: number, top: number): number {
  let detail = 0;
  for (let y = top; y < top + patchSize; y += 1) {
    for (let x = left; x < left + patchSize - 1; x += 1) {
      const here = frame.luma[y * width + x];
      const next = frame.luma[y * width + x + 1];
      if (here !== transparent && next !== transparent) detail += Math.abs(here - next);
    }
  }
  return detail;
}

function opaquePixels(frame: SampledFrame, width: number, left: number, top: number): number {
  let count = 0;
  for (let y = top; y < top + patchSize; y += 1) {
    for (let x = left; x < left + patchSize; x += 1) {
      if (frame.luma[y * width + x] !== transparent) count += 1;
    }
  }
  return count;
}

/** How different two patches are; gives up once worse than `limit`. */
function patchDifference(
  open: SampledFrame,
  closed: SampledFrame,
  width: number,
  from: { readonly x: number; readonly y: number },
  to: { readonly x: number; readonly y: number },
  limit: number,
): number {
  let difference = 0;
  for (let y = 0; y < patchSize && difference < limit; y += 1) {
    for (let x = 0; x < patchSize; x += 1) {
      const a = open.luma[(from.y + y) * width + from.x + x];
      const b = closed.luma[(to.y + y) * width + to.x + x];
      if (a === transparent && b === transparent) continue;
      difference += a === transparent || b === transparent ? outlineMismatch : Math.abs(a - b);
    }
  }
  return difference;
}

/** Strength of one patch of `open` having gone flat in `closed`. */
function lostDetail(open: SampledFrame, closed: SampledFrame, width: number, height: number, x: number, y: number): number {
  const detail = patchDetail(open, width, x, y);
  if (detail < minPatchDetail) return 0;
  let difference = Infinity;
  let match = { x, y };
  for (let top = Math.max(0, y - searchRadius); top <= Math.min(height - patchSize - 1, y + searchRadius); top += 1) {
    for (let left = Math.max(0, x - searchRadius); left <= Math.min(width - patchSize - 1, x + searchRadius); left += 1) {
      const candidate = patchDifference(open, closed, width, { x, y }, { x: left, y: top }, difference);
      if (candidate < difference) {
        difference = candidate;
        match = { x: left, y: top };
      }
    }
  }
  const flattened = Math.max(0, 1 - patchDetail(closed, width, match.x, match.y) / detail);
  return (difference / (patchSize * patchSize)) * flattened;
}

/** The strongest lost patch plus a second one beside it: eyes come in pairs. */
function closingStrength(open: SampledFrame, closed: SampledFrame, width: number, height: number): number {
  const lost: LostPatch[] = [];
  const faceBottom = open.top + (open.bottom - open.top) * faceShare;
  for (let y = open.top; y + patchSize < faceBottom; y += patchStride) {
    for (let x = 0; x + patchSize < width; x += patchStride) {
      if (opaquePixels(open, width, x, y) < minOpaquePixels) continue;
      const strength = lostDetail(open, closed, width, height, x, y);
      if (strength > 0) lost.push({ x, y, strength });
    }
  }
  lost.sort((a, b) => b.strength - a.strength);
  const strongest = lost[0];
  if (!strongest) return 0;
  const otherEye = lost.find((patch) => (
    Math.abs(patch.y - strongest.y) <= patchSize / 2 && Math.abs(patch.x - strongest.x) >= patchSize
  ));
  return strongest.strength + (otherEye?.strength ?? 0);
}

/** Column of the frame with its eyes closed, or null when no idle frame clearly blinks. */
export function findBlinkFrame(pixels: SpriteSheetPixels, layout: SpriteRow): number | null {
  if (pixels.width < layout.frameWidth * layout.frames || pixels.height < layout.frameHeight * (layout.row + 1)) return null;
  const width = Math.floor(layout.frameWidth / sampleStep);
  const height = Math.floor(layout.frameHeight / sampleStep);
  const frames = Array.from({ length: layout.frames }, (_, column) => sampleFrame(pixels, layout, column, width, height));

  // Judge each frame by its three best comparisons: a blink often spans two
  // frames, and those two look alike.
  const strengths = frames.map((closed) => frames
    .filter((open) => open !== closed)
    .map((open) => closingStrength(open, closed, width, height))
    .sort((a, b) => b - a)
    .slice(0, 3)
    .reduce((total, strength) => total + strength, 0));
  const strongest = Math.max(...strengths);
  const usual = [...strengths].sort((a, b) => a - b)[Math.floor((strengths.length - 1) / 2)] ?? 0;
  if (strongest < minBlinkStrength || strongest < usual * minBlinkLead) return null;
  return strengths.indexOf(strongest);
}
