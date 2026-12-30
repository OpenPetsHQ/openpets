import { isPostBackdropId, type PostBackdropId } from "../../../studio/post-picture.js";

/** Bundled art lives in renderer/public/backdrops, already cropped to a post's 16:9. */
export function postBackdropUrl(scene: string | null): string | null {
  return isPostBackdropId(scene) ? `backdrops/${scene}.webp` : null;
}

export function postBackdropThumbnailUrl(id: PostBackdropId): string {
  return `backdrops/${id}-thumb.webp`;
}
