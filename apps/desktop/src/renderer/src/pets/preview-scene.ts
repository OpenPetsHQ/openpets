import { customSceneUrl } from "../../../pets/custom-scene-contract.js";

/** A background world shown behind a pet in the Control Center. */
export interface PreviewScene {
  readonly id: string;
  readonly labelKey: string;
  /** Null keeps the plain stage. */
  readonly imageUrl: string | null;
  readonly thumbnailUrl: string | null;
}

/** Bundled art lives in renderer/public/scenes, with its soft focus already baked in. */
function illustratedScene(id: string, labelKey: string): PreviewScene {
  return {
    id,
    labelKey,
    imageUrl: `scenes/${id}.webp`,
    thumbnailUrl: `scenes/${id}-thumb.webp`,
  };
}

const illustratedScenes: readonly PreviewScene[] = [
  illustratedScene("desk", "cc.pet.scene.desk"),
  illustratedScene("ramen", "cc.pet.scene.ramen"),
  illustratedScene("sky", "cc.pet.scene.sky"),
  illustratedScene("arcade", "cc.pet.scene.arcade"),
  illustratedScene("moon", "cc.pet.scene.moon"),
  illustratedScene("beach", "cc.pet.scene.beach"),
];

export const plainScene: PreviewScene = {
  id: "plain",
  labelKey: "cc.pet.scene.plain",
  imageUrl: null,
  thumbnailUrl: null,
};

export const previewScenes: readonly PreviewScene[] = [...illustratedScenes, plainScene];

/** An image the user added. Every pet can use it. */
export function customScene(id: string): PreviewScene {
  const url = customSceneUrl(id);
  return { id, labelKey: "cc.pet.scene.custom", imageUrl: url, thumbnailUrl: url };
}

/** Starting offset that puts the built-in Hoodie Cat at the desk. */
const defaultSceneOffset = 2;

/** Spreads Motion pets over the scenes, always giving the same pet the same one. */
function defaultSceneFor(petId: string): PreviewScene {
  let sum = defaultSceneOffset;
  for (const character of petId) {
    sum += character.codePointAt(0) ?? 0;
  }
  return illustratedScenes[sum % illustratedScenes.length] ?? plainScene;
}

/** The scene saved for a pet, or its default when none (or one that no longer exists) is saved. */
export function resolvePreviewScene({ savedSceneId, customSceneIds, petId, isMotion }: {
  readonly savedSceneId: string | undefined;
  readonly customSceneIds: readonly string[];
  readonly petId: string;
  readonly isMotion: boolean;
}): PreviewScene {
  const saved = previewScenes.find((scene) => scene.id === savedSceneId);
  if (saved) return saved;
  if (savedSceneId && customSceneIds.includes(savedSceneId)) return customScene(savedSceneId);
  return isMotion ? defaultSceneFor(petId) : plainScene;
}
