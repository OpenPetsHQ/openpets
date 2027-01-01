import type { LoadedPetModel } from "./use-pet-model.js";

const size = { width: 260, height: 208 };
/** Close enough to see what he is wearing. */
const closeUp = 1.34;
/** A little to the side shows the shape of a hat or a pair of glasses best. */
const yaw = -24;

/** Photographs the pet in each of his accessories, by accessory id. */
export async function takeAccessoryPictures(model: LoadedPetModel): Promise<ReadonlyMap<string, string>> {
  const { createPetModelView } = await import("../../../pet-model/pet-model-view.js");
  const { facts, bytes } = model;
  const { animation } = facts.clips.idle;
  if (!animation) throw new Error("This pet has no resting animation.");
  const canvas = document.createElement("canvas");
  const pixelsPerModelUnit = facts.scale * closeUp;
  const view = await createPetModelView({
    drawing: "picture",
    canvas,
    bytes: bytes.slice().buffer,
    // His feet stand below the picture, which leaves his head and chest in it.
    framing: {
      ...size,
      foot: { x: size.width / 2 + pixelsPerModelUnit * 0.02, y: size.height + pixelsPerModelUnit * 0.32 },
      pixelsPerModelUnit,
    },
    accessories: facts.accessories,
  });
  const pose = { animation, time: 0, yaw };
  try {
    view.resize(2);
    const pictures = new Map<string, string>();
    for (const { id } of facts.accessories) {
      view.wear(new Set([id]), true);
      view.render(pose, 0, { cursor: null, velocity: { x: 0, y: 0 } });
      pictures.set(id, canvas.toDataURL("image/webp", 0.92));
    }
    return pictures;
  } finally {
    view.dispose();
  }
}
