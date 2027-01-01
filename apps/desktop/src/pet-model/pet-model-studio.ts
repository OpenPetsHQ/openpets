import {
  BackSide,
  CanvasTexture,
  Color,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";

interface LightCard {
  readonly size: readonly [width: number, height: number];
  readonly at: readonly [x: number, y: number, z: number];
  readonly strength: number;
  /** 0 is daylight, 1 is a warm lamp, 3 is lacquered wood. */
  readonly warmth: number;
}

/** One big window, and thin strips that draw the edges of the metal. */
const lightCards: readonly LightCard[] = [
  { size: [4.2, 3.2], at: [-6.5, 8.6, 5.5], strength: 22, warmth: 0 },
  { size: [1.6, 7.5], at: [9, 3.4, 1.5], strength: 11, warmth: 1 },
  { size: [2.4, 3.4], at: [8, 5.5, 6], strength: 3.2, warmth: 1 },
  { size: [8, 2.4], at: [1, 8.4, -5.5], strength: 9, warmth: 0 },
  { size: [1.1, 6], at: [-9.5, 2.6, -2], strength: 6, warmth: 0 },
  { size: [5, 9], at: [5.5, 2.5, -9], strength: 1.5, warmth: 3.2 },
];

const wallColours = [[0, "#d8d2ca"], [0.3, "#9a9188"], [0.5, "#756b64"], [0.62, "#6b5d53"], [0.8, "#93806f"], [1, "#c6ad94"]] as const;

/** What paint and brass reflect: a photo studio nobody ever sees. */
export function createStudioReflections(renderer: WebGLRenderer, createCanvas: () => HTMLCanvasElement): WebGLRenderTarget {
  const studio = new Scene();
  const canvas = createCanvas();
  canvas.width = 8;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The studio needs a 2D canvas.");
  const wall = context.createLinearGradient(0, 0, 0, canvas.height);
  for (const [at, colour] of wallColours) wall.addColorStop(at, colour);
  context.fillStyle = wall;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const picture = new CanvasTexture(canvas);
  picture.colorSpace = SRGBColorSpace;
  const meshes = [new Mesh(new SphereGeometry(20, 48, 32), new MeshBasicMaterial({ side: BackSide, map: picture }))];
  for (const { size, at, strength, warmth } of lightCards) {
    const color = new Color(strength, strength * (0.985 - 0.05 * warmth), strength * (0.96 - 0.14 * warmth));
    const card: Mesh<SphereGeometry | PlaneGeometry, MeshBasicMaterial> = new Mesh(new PlaneGeometry(...size), new MeshBasicMaterial({ color, side: DoubleSide }));
    card.position.set(...at);
    card.lookAt(0, 0.6, 0);
    meshes.push(card as (typeof meshes)[number]);
  }
  studio.add(...meshes);
  const generator = new PMREMGenerator(renderer);
  const reflections = generator.fromScene(studio, 0, 0.1, 100, { size: 512 });
  generator.dispose();
  picture.dispose();
  for (const mesh of meshes) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  return reflections;
}
