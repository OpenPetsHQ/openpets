/**
 * Follows how high a pet's head is, for something that sits on it, like a
 * speech bubble. Breathing never moves the line; it only changes once the head
 * has stayed higher or lower for a while.
 */

export interface HeadLineOptions {
  /** Lets a jumping head push the line up at once instead of passing behind. */
  readonly pushedByJumps: boolean;
  /** How long the head must stay somewhere else before the line follows it. */
  readonly settleMs: number;
}

export interface HeadSample {
  /** Distance from the bottom of the window to the highest point of the pet. */
  readonly headHeight: number;
  /** Height of the visible pet. */
  readonly petHeight: number;
  readonly atMs: number;
}

export interface HeadLine {
  /** Returns the height to rest on now. */
  follow(sample: HeadSample): number;
}

/** Smaller moves disappear in the gap above the head. */
const riseTolerancePx = 2;
const minMovePx = 4;
const moveShareOfPet = 0.06;

export function createHeadLine({ pushedByJumps, settleMs }: HeadLineOptions): HeadLine {
  let line: number | null = null;
  let recent: HeadSample[] = [];

  return {
    follow(sample) {
      recent = [...recent.filter(({ atMs }) => sample.atMs - atMs < settleMs), sample];
      const heights = recent.map(({ headHeight }) => headHeight);
      const highest = Math.max(...heights);
      const lowest = Math.min(...heights);
      if (line === null) {
        line = highest;
        return line;
      }

      const noticeableMove = Math.max(minMovePx, sample.petHeight * moveShareOfPet);
      const pushedUp = pushedByJumps && sample.headHeight > line + riseTolerancePx;
      const settledHigher = lowest > line + noticeableMove;
      const settledLower = highest < line - noticeableMove;
      if (pushedUp || settledHigher || settledLower) line = highest;
      return line;
    },
  };
}
