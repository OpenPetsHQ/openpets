import type { StudioStyleId } from "../../../studio/studio-billing-contract.js";

export type StudioArtFile =
  | "coin.webp"
  | "coins-small.webp"
  | "coins-medium.webp"
  | "coins-large.webp"
  | "cat-coin.webp"
  | "cat-wave.webp"
  | "egg-bed.webp"
  | "egg-hatching.webp"
  | "studio-hero.webp"
  | "step-describe.webp"
  | "step-home.webp"
  | "look-1.webp"
  | "look-2.webp"
  | "look-3.webp"
  | "source-photo.webp";

/**
 * Bundled Studio artwork lives in `renderer/public/studio` so it loads
 * immediately offline in both dev and packaged builds under `img-src 'self'`.
 */
export function studioArtUrl(file: StudioArtFile): string {
  return `studio/${file}`;
}

export type StudioPetKind = "classic" | "motion" | "pixel" | "3d";

/** A pet of each kind. */
export function studioKindArtUrl(kind: StudioPetKind): string {
  return `studio/kind-${kind}.webp`;
}

/**
 * The bundled orange-cat sample of a style. Auto has none: Studio picks the style.
 */
export function studioStyleArtUrl(styleId: Exclude<StudioStyleId, "auto">): string {
  return `studio/style-${styleId}.webp`;
}
