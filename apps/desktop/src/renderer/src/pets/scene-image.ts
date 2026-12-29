import { customSceneLimits } from "../../../pets/custom-scene-contract.js";

/**
 * Turns a picked photo or picture into a scene: upright, scaled down to the
 * bundled scenes' size, and WebP. Throws when the file is not a usable image.
 */
export async function prepareSceneImage(file: Blob): Promise<Uint8Array> {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, customSceneLimits.maxEdge / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is unavailable.");
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const encoded = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/webp", 0.9);
    });
    if (!encoded) throw new Error("Scene image could not be encoded.");
    return new Uint8Array(await encoded.arrayBuffer());
  } finally {
    image.close();
  }
}
