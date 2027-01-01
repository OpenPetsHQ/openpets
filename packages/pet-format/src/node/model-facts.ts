/** What a package needs to know about a 3D model without drawing it. */
export interface PetModelFacts {
  readonly animationDurationsMs: ReadonlyMap<string, number>;
  /** Bones and meshes. A mesh may be named `part-<name>` to tell it from a bone. */
  readonly nodeNames: ReadonlySet<string>;
  /** The encoded pictures inside the file. Their contents still have to be checked. */
  readonly pictures: readonly PetModelPicture[];
}

export interface PetModelPicture {
  readonly name: string;
  readonly mimeType: string;
  readonly bytes: Buffer;
}

const glbMagic = 0x46546c67;
const jsonChunk = 0x4e4f534a;
const binaryChunk = 0x004e4942;
const maxAnimationMs = 60_000;
const maxTriangles = 400_000;
const maxJoints = 256;
const maxPictures = 8;
const maxPictureEdge = 4096;
const pictureTypes = new Set(["image/webp", "image/png", "image/avif"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function list(document: Record<string, unknown>, key: string): readonly Record<string, unknown>[] {
  const value = document[key];
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every(isRecord)) throw new Error(`Motion model has an invalid ${key} list.`);
  return value;
}

/** A picture has to sit inside the file, where nothing can swap or fetch it. */
function readPicture(image: Record<string, unknown>, views: readonly Record<string, unknown>[], data: Buffer): PetModelPicture {
  const view = typeof image.bufferView === "number" ? views[image.bufferView] : undefined;
  const start = view?.byteOffset ?? 0;
  const length = view?.byteLength;
  if (image.uri !== undefined || typeof image.mimeType !== "string" || !pictureTypes.has(image.mimeType)
    || typeof start !== "number" || typeof length !== "number" || !Number.isInteger(start) || !Number.isInteger(length)
    || start < 0 || length <= 0 || start + length > data.length) {
    throw new Error("Motion model has a picture that is not inside the file or of an unsupported kind.");
  }
  return { name: typeof image.name === "string" ? image.name : "", mimeType: image.mimeType, bytes: data.subarray(start, start + length) };
}

/** What the live player cannot draw a pet without: his baked pictures and the joints that move his lids. */
const requiredPictures = ["colour", "normal", "data"];
const requiredJoints = ["lidL", "lidR"];

/** Says what is missing at install, instead of leaving a pet that only ever shows stills. */
export function assertPetModelCanPlay(facts: PetModelFacts): void {
  const picture = requiredPictures.find((name) => !facts.pictures.some((candidate) => candidate.name === name));
  if (picture) throw new Error(`Motion model has no picture named ${picture}.`);
  const joint = requiredJoints.find((name) => !facts.nodeNames.has(name));
  if (joint) throw new Error(`Motion model has no joint named ${joint}.`);
}

/** Small files can unpack into enormous pictures, so their real size is what counts. */
export function assertPetModelPictureSize(size: { readonly width?: number; readonly height?: number }): void {
  const { width = 0, height = 0 } = size;
  if (width < 1 || height < 1 || width > maxPictureEdge || height > maxPictureEdge) {
    throw new Error("Motion model has a picture that is too large.");
  }
}

/**
 * Reads a binary glTF. The file must carry everything itself: a model that
 * points at another file or needs an extension could not be shown safely.
 */
export function readPetModelFacts(bytes: Buffer): PetModelFacts {
  if (bytes.length < 28 || bytes.readUInt32LE(0) !== glbMagic || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) {
    throw new Error("Motion model is not a complete binary glTF 2 file.");
  }
  const jsonLength = bytes.readUInt32LE(12);
  const binaryStart = 20 + jsonLength;
  if (bytes.readUInt32LE(16) !== jsonChunk || binaryStart + 8 > bytes.length || bytes.readUInt32LE(binaryStart + 4) !== binaryChunk
    || binaryStart + 8 + bytes.readUInt32LE(binaryStart) !== bytes.length) {
    throw new Error("Motion model has an invalid layout.");
  }
  const document: unknown = JSON.parse(bytes.subarray(20, binaryStart).toString("utf8"));
  if (!isRecord(document)) throw new Error("Motion model description is invalid.");

  const buffers = list(document, "buffers");
  if (buffers.length !== 1 || buffers[0]?.uri !== undefined) throw new Error("Motion model must carry its own data.");
  const pictures = list(document, "images").map((image) => readPicture(image, list(document, "bufferViews"), bytes.subarray(binaryStart + 8)));
  if (pictures.length > maxPictures) throw new Error("Motion model has too many pictures.");
  if (Array.isArray(document.extensionsRequired) && document.extensionsRequired.length > 0) {
    throw new Error("Motion model needs an unsupported extension.");
  }
  if (list(document, "skins").some((skin) => !Array.isArray(skin.joints) || skin.joints.length > maxJoints)) {
    throw new Error("Motion model has too many bones.");
  }

  const accessors = list(document, "accessors");
  const triangles = list(document, "meshes")
    .flatMap((mesh) => list(mesh, "primitives"))
    .reduce((total, primitive) => {
      const count = typeof primitive.indices === "number" ? accessors[primitive.indices]?.count : undefined;
      if (typeof count !== "number") throw new Error("Motion model meshes need indices.");
      return total + count / 3;
    }, 0);
  if (triangles > maxTriangles) throw new Error("Motion model is too detailed.");

  const animationDurationsMs = new Map<string, number>();
  for (const animation of list(document, "animations")) {
    const ends = list(animation, "samplers").map((sampler) => {
      const max = typeof sampler.input === "number" ? accessors[sampler.input]?.max : undefined;
      return Array.isArray(max) ? Number(max[0]) : Number.NaN;
    });
    const durationMs = Math.max(...ends) * 1000;
    if (typeof animation.name !== "string" || !Number.isFinite(durationMs) || durationMs <= 0 || durationMs > maxAnimationMs) {
      throw new Error("Motion model has an unnamed, empty or overlong animation.");
    }
    if (animationDurationsMs.has(animation.name)) throw new Error(`Motion model repeats animation ${animation.name}.`);
    animationDurationsMs.set(animation.name, durationMs);
  }

  const nodeNames = new Set<string>();
  for (const node of list(document, "nodes")) {
    if (typeof node.name === "string") nodeNames.add(node.name.replace(/^part-/, ""));
  }
  return { animationDurationsMs, nodeNames, pictures };
}
