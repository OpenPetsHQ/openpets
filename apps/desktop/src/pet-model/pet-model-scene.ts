import {
  AnimationMixer,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  type AnimationClip,
  type Bone,
  type BufferGeometry,
  type Material,
  type Object3D,
  type SkinnedMesh,
  type Texture,
} from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";

import { lidTravel } from "./pet-model-face.js";
import { createStudioReflections } from "./pet-model-studio.js";
import { createTinMaterials, prepareTexture, type EyeCover, type PetModelPictures, type TinMaterialName } from "./tin-materials.js";

export interface PetModel {
  readonly root: Group;
  /** His joints, and any empty node someone hung on one to carry something new. */
  readonly bones: ReadonlyMap<string, Object3D>;
  readonly clips: ReadonlyMap<string, AnimationClip>;
  readonly mixer: AnimationMixer;
  readonly pictures: readonly Texture[];
  setPartVisible(name: string, visible: boolean): void;
  /** Draws the lids where their two joints say. Call it once the pose is final. */
  placeLids(): void;
  dispose(): void;
}

function createContactShadow(createCanvas: () => HTMLCanvasElement): Mesh<PlaneGeometry, MeshBasicMaterial> {
  const canvas = createCanvas();
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(128, 128, 20, 128, 128, 128);
    gradient.addColorStop(0, "rgba(35,18,12,1)");
    gradient.addColorStop(0.5, "rgba(35,18,12,.44)");
    gradient.addColorStop(1, "rgba(35,18,12,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 256);
  }
  const material = new MeshBasicMaterial({ map: new CanvasTexture(canvas), transparent: true, depthWrite: false, opacity: 0.55 });
  const shadow = new Mesh(new PlaneGeometry(1, 1), material);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.001;
  shadow.renderOrder = -1;
  return shadow;
}

export interface PetModelStage {
  readonly renderer: WebGLRenderer;
  readonly camera: PerspectiveCamera;
  readonly scene: Scene;
  readonly shadow: Mesh<PlaneGeometry, MeshBasicMaterial>;
  resize(width: number, height: number, pixelRatio: number): void;
  /** Gets the graphics card ready for everything in the scene, in small steps, so the window never stands still. */
  prepare(pictures: readonly Texture[]): Promise<void>;
  render(): void;
  /** Draws the same picture small and without its shadow, and reads it back. */
  readPixels(width: number, height: number): Uint8ClampedArray;
  dispose(): void;
}

/** "live" draws all day and needs a graphics card. "picture" draws once, so the processor may do it. */
export type PetModelDrawing = "live" | "picture";

/** Lets the window draw and answer before the next heavy step. */
const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export function createPetModelStage(canvas: HTMLCanvasElement, drawing: PetModelDrawing): PetModelStage {
  const context = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    stencil: false,
    powerPreference: "high-performance",
    // Without a graphics card, drawing him live would keep several processor cores busy.
    failIfMajorPerformanceCaveat: drawing === "live",
  });
  if (!context) throw new Error(drawing === "live" ? "No graphics card to draw a 3D pet live." : "This computer cannot draw 3D.");
  const renderer = new WebGLRenderer({ canvas, context, premultipliedAlpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const createCanvas = (): HTMLCanvasElement => canvas.ownerDocument.createElement("canvas");
  const environment = createStudioReflections(renderer, createCanvas);
  scene.environment = environment.texture;
  scene.environmentIntensity = 1.05;
  const key = new DirectionalLight(new Color(1, 0.96, 0.9), 2.05);
  key.position.set(-2.1, 3.2, 2.6);
  key.target.position.set(0, 0.55, 0);
  key.castShadow = true;
  // Finer than his pixels on a desktop; more would only cost time.
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -1.1, right: 1.1, top: 1.1, bottom: -1.1, near: 1, far: 8 });
  key.shadow.radius = 4;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.012;
  key.shadow.intensity = 0.8;
  const shadow = createContactShadow(createCanvas);
  // Light from the table keeps his face readable when he looks down. It has no shape, so the enamel does not mirror it.
  const table = new HemisphereLight(new Color(0.12, 0.12, 0.12), new Color(1, 0.84, 0.7), 0.7);
  scene.add(key, key.target, table, shadow);

  const camera = new PerspectiveCamera(20, 1, 0.1, 30);
  let small: WebGLRenderTarget | null = null;

  return {
    renderer,
    camera,
    scene,
    shadow,
    resize(width, height, pixelRatio) {
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    async prepare(pictures) {
      for (const picture of pictures) {
        await pause();
        renderer.initTexture(picture);
      }
      await pause();
      await renderer.compileAsync(scene, camera);
      await pause();
    },
    render() {
      renderer.render(scene, camera);
    },
    readPixels(width, height) {
      if (small?.width !== width || small.height !== height) {
        small?.dispose();
        small = new WebGLRenderTarget(width, height);
      }
      const hadShadow = shadow.visible;
      shadow.visible = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(small);
      renderer.clear();
      renderer.render(scene, camera);
      const upsideDown = new Uint8Array(width * height * 4);
      renderer.readRenderTargetPixels(small, 0, 0, width, height, upsideDown);
      renderer.setRenderTarget(null);
      renderer.shadowMap.autoUpdate = true;
      shadow.visible = hadShadow;
      const pixels = new Uint8ClampedArray(upsideDown.length);
      const row = width * 4;
      for (let y = 0; y < height; y += 1) {
        pixels.set(upsideDown.subarray((height - 1 - y) * row, (height - y) * row), y * row);
      }
      return pixels;
    },
    dispose() {
      shadow.geometry.dispose();
      shadow.material.map?.dispose();
      shadow.material.dispose();
      environment.dispose();
      small?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

const materialNames: readonly TinMaterialName[] = ["paint", "metal", "lid", "glass", "glow"];

/** Three.js only reads pictures a standard material points at, and through an address our page rules do not allow. */
async function readPictures(gltf: GLTF): Promise<PetModelPictures> {
  const images = (gltf.parser.json as { readonly images?: readonly { readonly name?: string; readonly mimeType?: string; readonly bufferView?: number }[] }).images ?? [];
  const read = async (name: keyof PetModelPictures) => {
    const image = images.find((candidate) => candidate.name === name);
    if (image?.bufferView === undefined || !image.mimeType) throw new Error(`3D pet has no ${name} picture.`);
    const bytes = await gltf.parser.getDependency("bufferView", image.bufferView) as ArrayBuffer;
    const bitmap = await createImageBitmap(new Blob([bytes], { type: image.mimeType }), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    return prepareTexture(bitmap, name === "colour");
  };
  const [colour, normal, data] = await Promise.all([read("colour"), read("normal"), read("data")]);
  return { colour, normal, data };
}

export async function loadPetModel(bytes: ArrayBuffer): Promise<PetModel> {
  const gltf = await new GLTFLoader().parseAsync(bytes, "");
  const pictures = await readPictures(gltf);
  const root = new Group();
  root.add(gltf.scene);
  const bones = new Map<string, Object3D>();
  const meshes: Mesh<BufferGeometry, Material>[] = [];
  const parts = new Map<string, Object3D[]>();
  gltf.scene.traverse((node) => {
    const isMesh = (node as Mesh).isMesh === true;
    if (isMesh) meshes.push(node as Mesh<BufferGeometry, Material>);
    if ((node as Bone).isBone || (!isMesh && node.parent && bones.has(node.parent.name))) bones.set(node.name, node);
    const name = node.name.replace(/^part-/, "");
    if (isMesh || name !== node.name) parts.set(name, [...(parts.get(name) ?? []), node]);
  });
  gltf.scene.updateMatrixWorld(true);
  const lids = ["lidL", "lidR"].map((name) => {
    const bone = bones.get(name);
    if (!bone) throw new Error(`3D pet has no ${name} bone.`);
    return { bone, rest: bone.position.clone(), centre: bone.getWorldPosition(new Vector3()) };
  }) as [{ bone: Object3D; rest: Vector3; centre: Vector3 }, { bone: Object3D; rest: Vector3; centre: Vector3 }];
  const [left, right] = lids;
  const materials = createTinMaterials(pictures, [left.centre, right.centre]);
  const ownMaterials = new Set<Material>();
  for (const mesh of meshes) {
    const wanted = materialNames.find((candidate) => candidate === mesh.material.name);
    if (wanted) {
      mesh.material.dispose();
      mesh.material = materials.byName[wanted];
    } else {
      // Something added to him keeps its own colour: his baked pictures have no place for it.
      ownMaterials.add(mesh.material);
    }
    mesh.frustumCulled = false;
    const isSolid = wanted ? wanted !== "glass" && wanted !== "glow" : !mesh.material.transparent;
    mesh.castShadow = isSolid;
    mesh.receiveShadow = isSolid;
    if (wanted === "lid") mesh.customDepthMaterial = materials.lidShadow;
    if (wanted === "glass") mesh.renderOrder = 1;
  }
  const coverOf = ({ bone, rest }: (typeof lids)[number], outward: number): EyeCover => {
    const cover = {
      tilt: ((bone.position.x - rest.x) * outward) / lidTravel,
      shut: (rest.y - bone.position.y) / lidTravel,
      smile: (bone.position.z - rest.z) / lidTravel,
    };
    // The dome itself stays over the eye.
    bone.position.copy(rest);
    return cover;
  };
  return {
    root,
    bones,
    clips: new Map(gltf.animations.map((clip) => [clip.name, clip])),
    mixer: new AnimationMixer(gltf.scene),
    pictures: Object.values(pictures) as Texture[],
    setPartVisible(name, visible) {
      for (const part of parts.get(name) ?? []) part.visible = visible;
    },
    placeLids() {
      materials.setEyes(coverOf(left, 1), coverOf(right, -1));
    },
    dispose() {
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        if ((mesh as Partial<SkinnedMesh>).isSkinnedMesh) (mesh as unknown as SkinnedMesh).skeleton.dispose();
      }
      for (const material of ownMaterials) material.dispose();
      materials.dispose();
    },
  };
}
