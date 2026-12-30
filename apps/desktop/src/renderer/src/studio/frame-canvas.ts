import { frameCell, measureFrame, resizedRect, type FrameShape } from "./frame-size.js";

/** The pixels of single frames, on canvases. The sizes are worked out in `frame-size.ts`. */

function contextOf(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable.");
  return context;
}

function createCanvas(frames = 1): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = frameCell.width * frames;
  canvas.height = frameCell.height;
  return canvas;
}

/** Splits a strip into one canvas per frame. */
export async function readStripFrames(png: Uint8Array): Promise<readonly HTMLCanvasElement[]> {
  const bytes = new Uint8Array(png.byteLength);
  bytes.set(png);
  const picture = await createImageBitmap(new Blob([bytes], { type: "image/png" }), { colorSpaceConversion: "none" });
  try {
    const frames = Math.floor(picture.width / frameCell.width);
    return Array.from({ length: frames }, (_, column) => {
      const canvas = createCanvas();
      contextOf(canvas).drawImage(picture, -column * frameCell.width, 0);
      return canvas;
    });
  } finally {
    picture.close();
  }
}

export function measureCanvas(canvas: HTMLCanvasElement): FrameShape | null {
  const { data, width, height } = contextOf(canvas).getImageData(0, 0, canvas.width, canvas.height);
  return measureFrame(data, width, height);
}

/** Always from the original pixels, so moving the slider back and forth loses nothing. */
export function resizeFrame(
  original: HTMLCanvasElement,
  shape: FrameShape | null,
  percent: number,
  isPixelArt: boolean,
): HTMLCanvasElement {
  if (!shape || percent === 100) return original;
  const canvas = createCanvas();
  const context = contextOf(canvas);
  const rect = resizedRect(shape, percent);
  context.imageSmoothingEnabled = !isPixelArt;
  context.imageSmoothingQuality = "high";
  context.drawImage(
    original,
    shape.left,
    shape.top,
    shape.width,
    shape.height,
    rect.left,
    rect.top,
    rect.width,
    rect.height,
  );
  return canvas;
}

export function showFrame(target: HTMLCanvasElement, frame: HTMLCanvasElement, ghost?: HTMLCanvasElement): void {
  const context = contextOf(target);
  context.clearRect(0, 0, target.width, target.height);
  if (ghost) {
    context.globalAlpha = 0.25;
    context.drawImage(ghost, 0, 0);
    context.globalAlpha = 1;
  }
  context.drawImage(frame, 0, 0);
}

export async function encodeStrip(frames: readonly HTMLCanvasElement[]): Promise<Uint8Array> {
  const strip = createCanvas(frames.length);
  const context = contextOf(strip);
  frames.forEach((frame, column) => context.drawImage(frame, column * frameCell.width, 0));
  const encoded = await new Promise<Blob | null>((resolve) => {
    strip.toBlob(resolve, "image/png");
  });
  if (!encoded) throw new Error("The frames could not be encoded.");
  return new Uint8Array(await encoded.arrayBuffer());
}
