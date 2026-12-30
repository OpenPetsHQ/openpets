/** Pictures narrower than this look blurry when stretched across a post. */
const MIN_FULL_WIDTH_PX = 560;

export type PostPictureFit = "fill" | "contain";

/**
 * Landscape and square pictures span the post at their own shape. Tall or small
 * ones sit whole on a blurred copy of themselves, so a phone photo is never cropped to a strip.
 */
export function postPictureFit(picture: { readonly width: number; readonly height: number }): PostPictureFit {
  const isTall = picture.height > picture.width;
  const isSmall = picture.width < MIN_FULL_WIDTH_PX;
  return isTall || isSmall ? "contain" : "fill";
}
