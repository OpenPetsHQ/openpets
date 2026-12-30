/** Every frame of a Classic pet is one cell of this size. */
export const frameCell = { width: 192, height: 208 } as const;

/** Fainter pixels are a soft edge, not the pet. Studio's own check uses the same limit. */
const visibleAlpha = 16;
const smallestPercent = 25;
const largestPercent = 200;

export interface FrameShape {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** How many pixels the pet covers. */
  readonly area: number;
}

export interface FrameRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Where the pet is in a frame, or null when the frame is empty. */
export function measureFrame(rgba: Uint8ClampedArray, width: number, height: number): FrameShape | null {
  let left = width;
  let top = height;
  let right = 0;
  let bottom = 0;
  let area = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = rgba[(y * width + x) * 4 + 3] ?? 0;
      if (alpha === 0) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
      if (alpha > visibleAlpha) area += 1;
    }
  }
  if (right <= left) return null;
  return { left, top, width: right - left, height: bottom - top, area };
}

/** How far a frame can shrink or grow before it vanishes or leaves its cell. */
export function sizeLimits(shape: FrameShape): { readonly min: number; readonly max: number } {
  const center = shape.left + shape.width / 2;
  const halfWidth = shape.width / 2;
  const maxScale = Math.min(
    center / halfWidth,
    (frameCell.width - center) / halfWidth,
    (shape.top + shape.height) / shape.height,
  );
  return {
    min: smallestPercent,
    max: Math.max(100, Math.min(largestPercent, Math.floor(maxScale * 100))),
  };
}

export function clampPercent(shape: FrameShape, percent: number): number {
  const { min, max } = sizeLimits(shape);
  return Math.max(min, Math.min(max, Math.round(percent)));
}

/** The pet's new place in the cell. Its feet stay where they were, also in the middle of a jump. */
export function resizedRect(shape: FrameShape, percent: number): FrameRect {
  const scale = percent / 100;
  const width = shape.width * scale;
  const height = shape.height * scale;
  return {
    left: shape.left + (shape.width - width) / 2,
    top: shape.top + shape.height - height,
    width,
    height,
  };
}

/** The size that lets one frame cover as much as the typical frame of its animation. */
export function matchingPercent(shapes: readonly (FrameShape | null)[], index: number): number {
  const shape = shapes[index];
  const areas = shapes.flatMap((candidate) => (candidate && candidate.area > 0 ? [candidate.area] : []));
  if (!shape || shape.area === 0) return 100;
  areas.sort((first, second) => first - second);
  const typical = areas[Math.floor(areas.length / 2)] ?? shape.area;
  return clampPercent(shape, Math.sqrt(typical / shape.area) * 100);
}
