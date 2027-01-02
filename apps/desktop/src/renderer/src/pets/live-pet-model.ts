import type { PetModelView } from "../../../pet-model/pet-model-view.js";
import { createPetModelPool, type PooledView, type PooledViewLease } from "./pet-model-pool.js";
import type { LoadedPetModel } from "./use-pet-model.js";

/** A 3D pet drawn on a canvas of its own, which moves along with it from page to page. */
export interface LivePetModel extends PooledView {
  readonly canvas: HTMLCanvasElement;
  readonly view: PetModelView;
}

/** Long enough to look at another page and come back, short enough not to hold on to graphics memory for nothing. */
const keepMs = 60_000;

const pool = createPetModelPool<LivePetModel>(keepMs);

/** Building one is the slow part of showing a 3D pet, so a page first gets the one the last page let go of. */
export function leaseLivePetModel(model: LoadedPetModel): PooledViewLease<LivePetModel> {
  return pool.lease(model.bytes, () => buildLivePetModel(model));
}

/** Three.js is only loaded for people who look at a 3D pet. */
async function buildLivePetModel({ facts, bytes }: LoadedPetModel): Promise<LivePetModel> {
  const { createPetModelView, readPetModelFraming } = await import("../../../pet-model/pet-model-view.js");
  const canvas = document.createElement("canvas");
  const view = await createPetModelView({
    drawing: "live",
    canvas,
    bytes: bytes.slice().buffer,
    framing: readPetModelFraming(facts.geometry, facts.scale),
    accessories: facts.accessories,
  });
  return { canvas, view, dispose: () => view.dispose() };
}
