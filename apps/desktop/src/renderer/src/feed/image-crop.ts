/** Where a crop frame sits on a picture. Its centre is in picture pixels; zoom 1 is the largest frame that fits. */
export interface CropView {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
}

export interface CropRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface PictureSize {
  readonly width: number;
  readonly height: number;
}

/** A place in the frame, from 0 to 1 in both directions. */
interface FramePoint {
  readonly x: number;
  readonly y: number;
}

export const maxCropZoom = 4;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function frameSize(picture: PictureSize, aspect: number, zoom: number): PictureSize {
  const width = Math.min(picture.width, picture.height * aspect) / zoom;
  return { width, height: width / aspect };
}

/** Keeps the frame inside the picture, so a crop never has empty edges. */
function keepInside(picture: PictureSize, aspect: number, view: CropView): CropView {
  const zoom = clamp(view.zoom, 1, maxCropZoom);
  const frame = frameSize(picture, aspect, zoom);
  return {
    zoom,
    x: clamp(view.x, frame.width / 2, picture.width - frame.width / 2),
    y: clamp(view.y, frame.height / 2, picture.height - frame.height / 2),
  };
}

export function centeredCrop(picture: PictureSize): CropView {
  return { zoom: 1, x: picture.width / 2, y: picture.height / 2 };
}

export function cropRect(picture: PictureSize, aspect: number, view: CropView): CropRect {
  const { width, height } = frameSize(picture, aspect, view.zoom);
  return { left: view.x - width / 2, top: view.y - height / 2, width, height };
}

/** Drags the picture under the frame; the distance is in frame widths and heights. */
export function panCrop(picture: PictureSize, aspect: number, view: CropView, distance: FramePoint): CropView {
  const frame = frameSize(picture, aspect, view.zoom);
  return keepInside(picture, aspect, {
    zoom: view.zoom,
    x: view.x - distance.x * frame.width,
    y: view.y - distance.y * frame.height,
  });
}

/** Zooms while the part of the picture under `anchor` stays where it is. */
export function zoomCrop(
  picture: PictureSize,
  aspect: number,
  view: CropView,
  zoom: number,
  anchor: FramePoint = { x: 0.5, y: 0.5 },
): CropView {
  const nextZoom = clamp(zoom, 1, maxCropZoom);
  const before = frameSize(picture, aspect, view.zoom);
  const after = frameSize(picture, aspect, nextZoom);
  return keepInside(picture, aspect, {
    zoom: nextZoom,
    x: view.x + (anchor.x - 0.5) * (before.width - after.width),
    y: view.y + (anchor.y - 0.5) * (before.height - after.height),
  });
}
