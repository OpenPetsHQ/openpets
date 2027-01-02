import { MathUtils, Vector3, type PerspectiveCamera } from "three";

import { createPetModelLife, type PetModelSurroundings } from "./pet-model-life.js";
import { createPetModelPoser } from "./pet-model-pose.js";
import { createPetModelStage, loadPetModel, type PetModelDrawing } from "./pet-model-scene.js";

/** Where and how large the model stands, taken from the pet's own manifest. */
export interface PetModelFraming {
  /** Logical size of the picture, in CSS pixels at scale 1. */
  readonly width: number;
  readonly height: number;
  /** Where his feet stand in that picture. */
  readonly foot: { readonly x: number; readonly y: number };
  /** Logical pixels covered by one model unit. */
  readonly pixelsPerModelUnit: number;
}

export interface PetModelAccessory {
  readonly id: string;
  readonly parts: readonly string[];
  readonly bones: readonly string[];
}

export interface PetModelPose {
  readonly animation: string;
  /** Seconds into the animation. */
  readonly time: number;
  /** Degrees he turns to his left from facing the viewer. */
  readonly yaw: number;
}

/** What a clip's author wrote down for the live layer. */
export interface PetModelClipNotes {
  readonly look: number;
  /** He just hangs around, so this is where he may run down. */
  readonly resting: boolean;
  /** Winds his spring. */
  readonly winds: boolean;
  /** So slow that fewer frames look the same. */
  readonly calm: boolean;
  /** Nowhere near the ground, so no shadow under his feet. */
  readonly airborne: boolean;
  /** What the user's hand does to him during this clip. */
  readonly hand: "held" | "petted" | null;
  readonly parts: readonly string[];
}

export interface PetModelWorld {
  /** In logical pixels of the picture; null while the cursor is unknown. */
  readonly cursor: { readonly x: number; readonly y: number } | null;
  /** In logical pixels per second; +y is down, like the screen. */
  readonly velocity: { readonly x: number; readonly y: number };
  /** How much of his spring is left, from 0 to 1. Left out means fully wound. */
  readonly wound?: number;
}

export interface PetModelView {
  /** `pixelRatio` is the screen's own, times how much larger he is shown. */
  resize(pixelRatio: number): void;
  hasAnimation(name: string): boolean;
  duration(name: string): number;
  notes(name: string): PetModelClipNotes;
  wear(ids: ReadonlySet<string>, immediately?: boolean): void;
  land(pixelsPerSecond: number): void;
  /** Advances by `seconds` and draws. Zero draws exactly the authored pose. */
  render(pose: PetModelPose, seconds: number, world: PetModelWorld): void;
  /** Turns him by hand, in degrees, on top of every clip. */
  spin(degrees: number): void;
  /** The picture on screen as small RGBA rows, for telling the pet from the empty space around him. */
  readPixels(width: number, height: number): Uint8ClampedArray;
  dispose(): void;
}

/** The part of a manifest's geometry that places a model. */
export interface PetModelGeometry {
  readonly width: number;
  readonly height: number;
  readonly pixelsPerUnit: number;
  readonly footAnchor?: { readonly x: number; readonly y: number };
}

/** The framing a pet's manifest asks for, at its natural size. */
export function readPetModelFraming(geometry: PetModelGeometry, scale: number): PetModelFraming {
  const { pixelsPerUnit, footAnchor } = geometry;
  if (!footAnchor) throw new Error("3D pet has no foot point.");
  return {
    width: geometry.width / pixelsPerUnit,
    height: geometry.height / pixelsPerUnit,
    foot: { x: footAnchor.x / pixelsPerUnit, y: footAnchor.y / pixelsPerUnit },
    pixelsPerModelUnit: scale,
  };
}

/** Fine scratches and bright edges shimmer at screen size, so he is drawn larger and scaled down. */
const oversampling = 2;
const maxPixelRatio = 8;
const cameraPitch = 0.16;
/** Where a hand holds him, from above. */
const grip = new Vector3(0, 1.0, 0);
const turnSeconds = 0.13;
const up = new Vector3(0, 1, 0);

/** Where he can touch the ground: both soles, the bottom of his box, and either ring of the key he falls back on. */
const groundSpots: ReadonlyArray<readonly [joint: string, at: Vector3]> = [
  ["footL", new Vector3(0, -0.165, 0.03)], ["footR", new Vector3(0, -0.165, 0.03)], ["body", new Vector3(0, 0, 0)],
  ["key", new Vector3(0.137, -0.16, -0.25)], ["key", new Vector3(0.137, 0.16, -0.25)],
];
/** Anything higher than this above his lowest spot carries no weight. */
const restingHeight = 0.1;

function readNotes(userData: Readonly<Record<string, unknown>>): PetModelClipNotes {
  return {
    look: typeof userData.look === "number" ? MathUtils.clamp(userData.look, 0, 1) : 0,
    resting: userData.resting === true,
    winds: userData.winds === true,
    calm: userData.calm === true,
    airborne: userData.airborne === true,
    hand: userData.hand === "held" || userData.hand === "petted" ? userData.hand : null,
    parts: Array.isArray(userData.parts) ? userData.parts.filter((part): part is string => typeof part === "string") : [],
  };
}

/** Places the camera so that the model's feet stand on the manifest's foot point, at the manifest's size. */
export function framePetModelCamera(camera: PerspectiveCamera, framing: PetModelFraming): void {
  const worldHeight = framing.height / framing.pixelsPerModelUnit;
  const distance = worldHeight / 2 / Math.tan(MathUtils.degToRad(camera.fov / 2));
  const centre = {
    x: (framing.width / 2 - framing.foot.x) / framing.pixelsPerModelUnit,
    y: (framing.foot.y - framing.height / 2) / framing.pixelsPerModelUnit / Math.cos(cameraPitch),
  };
  camera.position.set(centre.x, centre.y + Math.sin(cameraPitch) * distance, Math.cos(cameraPitch) * distance);
  camera.lookAt(centre.x, centre.y, 0);
}

/** One 3D pet on one canvas. The desktop pet and the pet page both draw through this. */
export async function createPetModelView(options: {
  readonly drawing: PetModelDrawing;
  readonly canvas: HTMLCanvasElement;
  readonly bytes: ArrayBuffer;
  readonly framing: PetModelFraming;
  readonly accessories: readonly PetModelAccessory[];
}): Promise<PetModelView> {
  const { drawing, canvas, framing, accessories } = options;
  const stage = createPetModelStage(canvas, drawing);
  const model = await loadPetModel(options.bytes).catch((error: unknown) => {
    stage.dispose();
    throw error;
  });
  stage.scene.add(model.root);
  await stage.prepare(model.pictures).catch((error: unknown) => {
    model.dispose();
    stage.dispose();
    throw error;
  });
  const life = createPetModelLife(model);
  const poser = createPetModelPoser(model);

  framePetModelCamera(stage.camera, framing);

  const notes = new Map([...model.clips].map(([name, clip]) => [name, readNotes(clip.userData)]));
  const noNotes = readNotes({});
  const clipParts = new Set([...notes.values()].flatMap((note) => note.parts));
  const worn = new Map(accessories.map((accessory) => [accessory.id, { target: 0, amount: 0, speed: 0 }]));
  for (const accessory of accessories) for (const part of accessory.parts) model.setPartVisible(part, false);

  let currentName = "";
  let yaw: number | null = null;
  let spun = 0;

  function growAccessories(seconds: number): void {
    for (const accessory of accessories) {
      const state = worn.get(accessory.id);
      if (!state) continue;
      if (seconds > 0) {
        const omega = 15;
        state.speed += (omega * omega * (state.target - state.amount) - 2 * 0.62 * omega * state.speed) * seconds;
        state.amount = Math.max(0, state.amount + state.speed * seconds);
      }
      const visible = state.amount > 0.03;
      for (const part of accessory.parts) model.setPartVisible(part, visible);
      for (const name of accessory.bones) model.bones.get(name)?.scale.setScalar(Math.max(0.001, state.amount));
    }
  }

  function placeShadow(isAirborne: boolean): void {
    const spots = groundSpots.flatMap(([name, at]) => {
      const bone = model.bones.get(name);
      return bone ? [bone.localToWorld(at.clone())] : [];
    });
    const lowest = Math.min(...spots.map((spot) => spot.y));
    stage.shadow.visible = spots.length > 0 && !isAirborne;
    if (!stage.shadow.visible) return;
    const facing = model.root.rotation.y;
    const turned = spots.filter((spot) => spot.y - lowest < restingHeight).map((spot) => spot.applyAxisAngle(up, -facing));
    const range = (axis: "x" | "z"): { readonly middle: number; readonly length: number } => {
      const values = turned.map((spot) => spot[axis]);
      const [low, high] = [Math.min(...values), Math.max(...values)];
      return { middle: (low + high) / 2, length: high - low };
    };
    const [across, along] = [range("x"), range("z")];
    const height = Math.max(0, lowest);
    const spread = 1 + height * 0.8;
    stage.shadow.position.set(across.middle, 0.0005, along.middle).applyAxisAngle(up, facing);
    stage.shadow.rotation.z = facing;
    stage.shadow.scale.set(Math.max(0.62, across.length * 0.6 + 0.69) * spread, (along.length * 0.5 + 0.56) * spread, 1);
    stage.shadow.material.opacity = 0.55 / (1 + height * 9);
  }

  const headSpot = new Vector3();
  function surroundings(world: PetModelWorld, hand: PetModelClipNotes["hand"]): PetModelSurroundings {
    const unit = framing.pixelsPerModelUnit;
    let cursor: PetModelSurroundings["cursor"] = null;
    const head = model.bones.get("head");
    if (world.cursor && head) {
      head.getWorldPosition(headSpot);
      headSpot.y += 0.19;
      headSpot.project(stage.camera);
      const x = (headSpot.x * 0.5 + 0.5) * framing.width;
      const y = (0.5 - headSpot.y * 0.5) * framing.height;
      cursor = { x: (world.cursor.x - x) / unit, y: (y - world.cursor.y) / unit };
    }
    return { cursor, velocity: { x: world.velocity.x / unit, y: -world.velocity.y / unit }, held: hand === "held", petted: hand === "petted", wound: world.wound ?? 1 };
  }

  return {
    resize(pixelRatio) {
      const drawn = Math.min(maxPixelRatio, pixelRatio * oversampling);
      stage.resize(framing.width, framing.height, drawn);
    },
    hasAnimation: (name) => model.clips.has(name),
    duration: (name) => model.clips.get(name)?.duration ?? 0,
    notes: (name) => notes.get(name) ?? noNotes,
    wear(ids, immediately = false) {
      for (const [id, state] of worn) {
        state.target = ids.has(id) ? 1 : 0;
        if (immediately) {
          state.amount = state.target;
          state.speed = 0;
        }
      }
    },
    land: (pixelsPerSecond) => life.land(pixelsPerSecond / framing.pixelsPerModelUnit),
    spin(degrees) {
      spun = degrees;
    },
    render(wanted, seconds, world) {
      if (currentName !== wanted.animation) {
        currentName = wanted.animation;
        const shown = new Set(notes.get(currentName)?.parts ?? []);
        for (const part of clipParts) model.setPartVisible(part, shown.has(part));
      }
      poser.pose(wanted.animation, wanted.time, seconds);
      growAccessories(Math.min(seconds, 0.05));
      const note = notes.get(currentName) ?? noNotes;
      model.root.position.set(0, 0, 0);
      model.root.scale.set(1, 1, 1);
      model.root.updateMatrixWorld(true);
      const around = surroundings(world, note.hand);
      const wantedYaw = MathUtils.degToRad(wanted.yaw);
      yaw = yaw === null || seconds <= 0 ? wantedYaw : yaw + (wantedYaw - yaw) * (1 - Math.exp(-seconds / turnSeconds));
      model.root.rotation.set(0, yaw + MathUtils.degToRad(spun), 0);
      model.root.updateMatrixWorld(true);
      if (seconds > 0) {
        life.update(seconds, around, note);
        const swing = life.swing();
        model.root.rotation.z = swing + life.wobble();
        model.root.position.set(grip.y * Math.sin(swing), grip.y * (1 - Math.cos(swing)), 0);
      }
      model.placeLids();
      model.root.updateMatrixWorld(true);
      placeShadow(note.airborne);
      stage.render();
    },
    readPixels: (width, height) => stage.readPixels(width, height),
    dispose() {
      model.mixer.stopAllAction();
      model.dispose();
      stage.dispose();
    },
  };
}
