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
  type SkinnedMesh,
} from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";

import { createStudioReflections } from "./pet-model-studio.js";
import { createTinMaterials, prepareTexture, type EyeCover, type PetModelPictures, type TinMaterialName } from "./tin-materials.js";

export interface PetModel {
  readonly root: Group;
  readonly bones: ReadonlyMap<string, Bone>;
  readonly clips: ReadonlyMap<string, AnimationClip>;
  readonly mixer: AnimationMixer;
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
  render(): void;
  /** Draws the same picture small and without its shadow, and reads it back. */
  readPixels(width: number, height: number): Uint8ClampedArray;
  dispose(): void;
}

export function createPetModelStage(canvas: HTMLCanvasElement): PetModelStage {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "high-performance" });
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

/** A lid joint has no shape that turns. How far it was moved says how the eye is covered. */
const lidTravel = 0.1;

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
  const bones = new Map<string, Bone>();
  const skins: SkinnedMesh<BufferGeometry, Material>[] = [];
  gltf.scene.traverse((node) => {
    if ((node as Bone).isBone) bones.set(node.name, node as Bone);
    if ((node as SkinnedMesh).isSkinnedMesh) skins.push(node as SkinnedMesh<BufferGeometry, Material>);
  });
  gltf.scene.updateMatrixWorld(true);
  const lids = ["lidL", "lidR"].map((name) => {
    const bone = bones.get(name);
    if (!bone) throw new Error(`3D pet has no ${name} bone.`);
    return { bone, rest: bone.position.clone(), centre: bone.getWorldPosition(new Vector3()) };
  }) as [{ bone: Bone; rest: Vector3; centre: Vector3 }, { bone: Bone; rest: Vector3; centre: Vector3 }];
  const [left, right] = lids;
  const materials = createTinMaterials(pictures, [left.centre, right.centre]);
  const parts = new Map<string, SkinnedMesh<BufferGeometry, Material>[]>();
  for (const skin of skins) {
    const name = skin.name.replace(/^part-/, "");
    const wanted = materialNames.find((candidate) => candidate === skin.material.name) ?? "paint";
    skin.material.dispose();
    skin.material = materials.byName[wanted];
    skin.frustumCulled = false;
    const isSolid = wanted !== "glass" && wanted !== "glow";
    skin.castShadow = isSolid;
    skin.receiveShadow = isSolid;
    if (wanted === "lid") skin.customDepthMaterial = materials.lidShadow;
    if (wanted === "glass") skin.renderOrder = 1;
    parts.set(name, [...(parts.get(name) ?? []), skin]);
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
    setPartVisible(name, visible) {
      for (const part of parts.get(name) ?? []) part.visible = visible;
    },
    placeLids() {
      materials.setEyes(coverOf(left, 1), coverOf(right, -1));
    },
    dispose() {
      for (const skin of skins) {
        skin.geometry.dispose();
        skin.skeleton.dispose();
      }
      materials.dispose();
    },
  };
}
