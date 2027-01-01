import {
  AdditiveBlending,
  Color,
  MeshDepthMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RGBADepthPacking,
  SRGBColorSpace,
  Texture,
  Vector2,
  Vector3,
  type IUniform,
  type Material,
  type WebGLProgramParametersWithUniforms,
} from "three";

/** The baked pictures a model carries: colour, fine relief, and shade, roughness and metal in one. */
export interface PetModelPictures {
  readonly colour: Texture;
  readonly normal: Texture;
  readonly data: Texture;
}

/** How one eye is covered: `shut` from 0 to 1, a `smile` that rises from below, and a worried or stern `tilt`. */
export interface EyeCover {
  shut: number;
  smile: number;
  tilt: number;
}

/** The name a part's material has in the model file. */
export type TinMaterialName = "paint" | "metal" | "lid" | "glass" | "glow";

export interface TinMaterials {
  readonly byName: Readonly<Record<TinMaterialName, Material>>;
  /** Cuts the same opening into the lids' shadows. */
  readonly lidShadow: Material;
  /** Left eye first. */
  setEyes(left: EyeCover, right: EyeCover): void;
  dispose(): void;
}

/** Size of an eye in model units. */
const eyeRadius = 0.0583;

export function prepareTexture(picture: ImageBitmap, isColour: boolean): Texture {
  const texture = new Texture(picture);
  texture.flipY = false;
  texture.anisotropy = 8;
  if (isColour) texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * The model has a whole dome of tin over each eye. Only the closed part of it
 * is drawn, so a lid can stop anywhere and tilt or smile without more shapes.
 */
function cutLids(shader: WebGLProgramParametersWithUniforms, uniforms: Readonly<Record<string, IUniform>>, hasColour: boolean): void {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nuniform vec3 eyeCentres[2];\nvarying vec2 vOnEye;\nvarying float vIsRight;")
    .replace("#include <begin_vertex>", `#include <begin_vertex>
      vIsRight = position.x < 0.0 ? 1.0 : 0.0;
      vec3 centre = position.x < 0.0 ? eyeCentres[1] : eyeCentres[0];
      vOnEye = (position.xy - centre.xy) * vec2(position.x < 0.0 ? -1.0 : 1.0, 1.0);`);
  const fragmentStart = `
      vec3 cover = vIsRight > 0.5 ? covers[1] : covers[0];
      float across = vOnEye.x / ${eyeRadius};
      float upperEdge = ${eyeRadius} * (1.03 - 2.06 * cover.x) - cover.z * vOnEye.x * (1.0 - cover.x);
      float lowerEdge = ${eyeRadius} * (-1.03 + cover.y * (0.98 + 0.36 * (1.0 - across * across)));
      float inside = max(vOnEye.y - upperEdge, lowerEdge - vOnEye.y);
      if (inside < 0.0) discard;
      float trim = 1.0 - smoothstep(0.0036, 0.0044, inside);`;
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nuniform vec3 covers[2];\nvarying vec2 vOnEye;\nvarying float vIsRight;")
    .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n${fragmentStart}`);
  if (!hasColour) return;
  // Each lid ends in a rolled brass edge.
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.70, 0.43, 0.15), trim);")
    .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 1.0, trim);")
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.24, trim);")
    .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      float roll = trim * (inside / 0.0040 * 2.0 - 1.0) * 0.75;
      normal = normalize(normal + vec3(0.0, vOnEye.y > upperEdge ? roll : -roll, 0.0));`);
}

/** Enamelled tin, brass, glass and lamplight. */
export function createTinMaterials(pictures: PetModelPictures, eyeCentres: readonly [Vector3, Vector3]): TinMaterials {
  const { colour, normal, data } = pictures;
  const baked = { map: colour, normalMap: normal, aoMap: data, roughnessMap: data, metalnessMap: data, roughness: 1, metalness: 1, normalScale: new Vector2(1, -1) };
  // The lacquer follows every dent and scratch below it, or the paint looks like plastic foil.
  const enamel = { ...baked, clearcoat: 1, clearcoatRoughness: 0.04, clearcoatNormalMap: normal, clearcoatNormalScale: new Vector2(1, -1) };
  const covers = [new Vector3(), new Vector3()];
  const lidUniforms = { eyeCentres: { value: eyeCentres }, covers: { value: covers } };
  const lid = new MeshPhysicalMaterial(enamel);
  lid.onBeforeCompile = (shader) => cutLids(shader, lidUniforms, true);
  const lidShadow = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  lidShadow.onBeforeCompile = (shader) => cutLids(shader, lidUniforms, false);
  const byName = {
    paint: new MeshPhysicalMaterial(enamel),
    metal: new MeshStandardMaterial(baked),
    lid,
    glass: new MeshPhysicalMaterial({ color: 0x000000, roughness: 0.04, transparent: true, blending: AdditiveBlending, depthWrite: false }),
    glow: new MeshStandardMaterial({ color: 0x1a0d04, roughness: 0.3, emissive: new Color(1, 0.55, 0.15), emissiveIntensity: 1.25 }),
  };
  return {
    byName,
    lidShadow,
    setEyes(left, right) {
      covers[0]?.set(left.shut, left.smile, left.tilt);
      covers[1]?.set(right.shut, right.smile, right.tilt);
    },
    dispose() {
      for (const material of [...Object.values(byName), lidShadow]) material.dispose();
      for (const picture of Object.values(pictures) as Texture[]) {
        picture.dispose();
        (picture.image as ImageBitmap).close();
      }
    },
  };
}
