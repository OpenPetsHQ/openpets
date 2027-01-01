import { PerspectiveCamera, Vector3 } from "three";

import { createPetModelView, framePetModelCamera, type PetModelFraming, type PetModelView } from "../../../apps/desktop/src/pet-model/pet-model-view.ts";

/** Draws the package's pictures with the same code that draws the pet on the desktop. */

interface Shot {
  readonly animation: string;
  readonly time: number;
  readonly yaw: number;
  readonly wear: readonly string[];
}

let view: PetModelView | null = null;
let framing: PetModelFraming | null = null;
const canvas = document.createElement("canvas");

function ready(): { readonly view: PetModelView; readonly framing: PetModelFraming } {
  if (!view || !framing) throw new Error("The model is not loaded.");
  return { view, framing };
}

const tools = {
  async load(model: string, chosen: PetModelFraming, accessories: Parameters<typeof createPetModelView>[0]["accessories"]) {
    const bytes = Uint8Array.from(atob(model), (character) => character.charCodeAt(0));
    framing = chosen;
    view = await createPetModelView({ drawing: "picture", canvas, bytes: bytes.buffer, framing, accessories });
  },
  draw(shot: Shot, pixelRatio: number): string {
    const { view: drawn } = ready();
    drawn.resize(pixelRatio);
    drawn.wear(new Set(shot.wear), true);
    drawn.render(shot, 0, { cursor: null, velocity: { x: 0, y: 0 } });
    return canvas.toDataURL("image/png");
  },
  /** The space the pet needs in logical pixels: left, top, right and bottom of everything visible. */
  extent(shot: Shot): readonly number[] {
    const { view: drawn, framing: frame } = ready();
    tools.draw(shot, 1);
    const pixels = drawn.readPixels(frame.width, frame.height);
    let [left, top, right, bottom] = [frame.width, frame.height, 0, 0];
    for (let index = 3; index < pixels.length; index += 4) {
      if ((pixels[index] ?? 0) < 40) continue;
      const x = ((index - 3) / 4) % frame.width;
      const y = Math.floor((index - 3) / 4 / frame.width);
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
    return [left, top, right, bottom];
  },
  duration: (animation: string): number => ready().view.duration(animation),
  /** Where a point of the model, seen at `yaw`, lands in the picture. */
  project(point: readonly [number, number, number], yaw: number): { readonly x: number; readonly y: number } {
    const { framing: frame } = ready();
    const camera = new PerspectiveCamera(20, frame.width / frame.height, 0.1, 30);
    framePetModelCamera(camera, frame);
    camera.updateMatrixWorld();
    const spot = new Vector3(...point).applyAxisAngle(new Vector3(0, 1, 0), (yaw * Math.PI) / 180).project(camera);
    return { x: (spot.x * 0.5 + 0.5) * frame.width, y: (0.5 - spot.y * 0.5) * frame.height };
  },
};

export type PackageTools = typeof tools;
Object.assign(window, { tools });
