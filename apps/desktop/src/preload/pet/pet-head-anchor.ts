/**
 * Finds where a pet's head is from the pixels it is currently showing. Signs
 * must sit on any pet, pose, and outfit, and packages carry no head position.
 */

/** The artwork a pet is showing right now: a region of decoded pixels and where it is drawn. */
export interface PetArtworkView {
  /** RGBA, row-major. */
  readonly data: Uint8ClampedArray | readonly number[];
  /** Width of the whole decoded image `data` belongs to. */
  readonly imageWidth: number;
  readonly region: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  /** Where that region is drawn in the window. */
  readonly rect: { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
  readonly flipped: boolean;
}

export interface PetHeadAnchor {
  /** Middle of the head, in window coordinates. */
  readonly x: number;
  /** Highest visible point of the pet, in window coordinates. */
  readonly top: number;
  /** Height of the visible pet, in window coordinates. */
  readonly height: number;
}

const opaqueAlpha = 64;
/** Share of the visible height, from the top, that decides where the head is. */
const headShare = 0.15;
const maxSamplesPerSide = 160;
/** A stray pixel or a single hair is not the top of the pet. */
const minRowSamples = 2;

export function locatePetHead(view: PetArtworkView): PetHeadAnchor | null {
  const { region, rect } = view;
  if (region.width <= 0 || region.height <= 0 || rect.width <= 0 || rect.height <= 0) return null;
  const step = Math.max(1, Math.ceil(Math.max(region.width, region.height) / maxSamplesPerSide));

  const rows: Array<{ readonly y: number; readonly count: number; readonly sumX: number }> = [];
  for (let y = 0; y < region.height; y += step) {
    let count = 0;
    let sumX = 0;
    for (let x = 0; x < region.width; x += step) {
      const alpha = view.data[((region.y + y) * view.imageWidth + region.x + x) * 4 + 3] ?? 0;
      if (alpha < opaqueAlpha) continue;
      count += 1;
      sumX += x;
    }
    if (count >= minRowSamples) rows.push({ y, count, sumX });
  }

  const first = rows[0];
  const last = rows.at(-1);
  if (!first || !last) return null;
  const headBottom = first.y + (last.y - first.y) * headShare;
  let count = 0;
  let sumX = 0;
  for (const row of rows) {
    if (row.y > headBottom) break;
    count += row.count;
    sumX += row.sumX;
  }
  const middle = (sumX / count) / region.width;
  const scaleY = rect.height / region.height;
  return {
    x: rect.left + (view.flipped ? 1 - middle : middle) * rect.width,
    top: rect.top + first.y * scaleY,
    height: (last.y - first.y) * scaleY,
  };
}
