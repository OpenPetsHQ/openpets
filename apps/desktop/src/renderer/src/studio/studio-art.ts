import type { StudioStyleId } from "../../../studio/studio-billing-contract.js";

export type StudioArtFile =
  | "coin.webp"
  | "coins-small.webp"
  | "coins-medium.webp"
  | "coins-large.webp"
  | "cat-coin.webp"
  | "cat-wave.webp"
  | "earn-hero.webp"
  | "egg-bed.webp"
  | "egg-hatching.webp"
  | "mypets-parade.webp"
  | "studio-hero.webp"
  | "step-describe.webp"
  | "step-home.webp"
  | "look-1.webp"
  | "look-2.webp"
  | "look-3.webp"
  | "source-photo.webp"
  | "source-idea.webp"
  | "source-both.webp"
  | "details-photo.webp"
  | "details-idea.webp";

/**
 * Bundled Studio artwork lives in `renderer/public/studio` so it loads
 * immediately offline in both dev and packaged builds under `img-src 'self'`.
 */
export function studioArtUrl(file: StudioArtFile): string {
  return `studio/${file}`;
}

/**
 * Picks small, medium, or large coin pile artwork by a pack's position in the
 * sorted pack grid.
 */
export function creditPackCoinArt(index: number, total: number): string {
  if (index === 0) {
    return studioArtUrl("coins-small.webp");
  }
  if (total >= 2 && index === total - 1) {
    return studioArtUrl("coins-large.webp");
  }
  return studioArtUrl("coins-medium.webp");
}

/**
 * Returns the bundled orange-cat style sample artwork for a Studio style id.
 */
export function studioStyleArtUrl(styleId: StudioStyleId): string {
  return `studio/style-${styleId}.webp`;
}
