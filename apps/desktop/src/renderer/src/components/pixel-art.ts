/** Pet pictures this small are drawn pixel by pixel, so smoothing them would blur every edge. */
const pixelArtMaxWidth = 128;

/** Keeps the hard edges of pixel art when it is shown larger than it was drawn. */
export function keepPixelsSharp(element: HTMLElement, sourceWidth: number): void {
  element.classList.toggle("is-pixel-art", sourceWidth > 0 && sourceWidth <= pixelArtMaxWidth);
}
