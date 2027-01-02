import type { ClassicSpriteState } from "../../../pets/pet-animation-catalog-types.js";
import type {
  StudioProjectStatus,
  StudioStyleId,
} from "../../../studio/studio-billing-contract.js";
import type { SpriteFrameState } from "../components/PetSprite.js";
import {
  catalogClassicExploreAnimations,
  type ExploreAnimationGroup,
} from "../pets/pet-browser-helpers.js";
import type { AnimationVersion } from "./animation-versions.js";
import type { StudioAddableClip, StudioPetKind, StudioProjectClip } from "../../../studio/studio-clips-contract.js";
import { eyesJobId } from "./studio-project-state.js";

export const studioStatusLabelKeys: Readonly<Record<StudioProjectStatus, string>> = {
  creating: "cc.studio.status.creating",
  awaiting_approval: "cc.studio.status.awaiting_approval",
  generating: "cc.studio.status.generating",
  finishing: "cc.studio.status.finishing",
  ready: "cc.studio.status.ready",
  needs_attention: "cc.studio.status.needs_attention",
  failed: "cc.studio.status.failed",
};

export const studioStyleLabelKeys: Readonly<Record<StudioStyleId, string>> = {
  auto: "cc.studio.style.auto",
  pixel: "cc.studio.style.pixel",
  plush: "cc.studio.style.plush",
  clay: "cc.studio.style.clay",
  sticker: "cc.studio.style.sticker",
  "flat-vector": "cc.studio.style.flat-vector",
  "3d-toy": "cc.studio.style.3d-toy",
  painterly: "cc.studio.style.painterly",
  "big-pixels": "cc.studio.style.big-pixels",
  "more-detail": "cc.studio.style.more-detail",
};

export const studioVersionLabelKeys: Readonly<Record<AnimationVersion["kind"], string>> = {
  original: "cc.studio.versions.original",
  redrawn: "cc.studio.versions.redrawn",
  edited: "cc.studio.versions.edited",
};

export interface StudioAnimationInfo {
  readonly state: SpriteFrameState;
  readonly group: ExploreAnimationGroup;
  readonly labelKey: string;
  readonly whenKey: string;
}

const stateByJob: Readonly<Record<string, ClassicSpriteState>> = {
  idle: "idle",
  "running-right": "walk-right",
  "running-left": "walk-left",
  waving: "wave",
  jumping: "happy",
  failed: "failed",
  waiting: "waiting",
  running: "running",
  review: "thinking",
};

const looking: StudioAnimationInfo = {
  state: "looking",
  group: "idle",
  labelKey: "cc.studio.anim.eyes",
  whenKey: "cc.pet.about.cursorGaze",
};

/** Studio's own row names in the words every other pet page uses. */
export function studioAnimationInfo(jobId: string): StudioAnimationInfo | null {
  if (jobId === eyesJobId) return looking;
  return catalogClassicExploreAnimations.find((animation) => animation.state === stateByJob[jobId]) ?? null;
}

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** What `PetFormatBadge` needs to show a Studio pet's kind. */
export const studioKindFormats: Readonly<Record<StudioPetKind, { readonly isMotion: boolean; readonly isPixel: boolean }>> = {
  classic: { isMotion: false, isPixel: false },
  motion: { isMotion: true, isPixel: false },
  pixel: { isMotion: true, isPixel: true },
};

/** Studio's clips in the words every other pet page uses. */
const clipLabelKeys: Readonly<Record<string, { readonly name: string; readonly when: string }>> = {
  idle: { name: "pets.anim.name.state.idle", when: "pets.anim.when.state.idle" },
  walk: { name: "cc.studio.clip.walk", when: "pets.anim.when.movement.right" },
  sleep: { name: "cc.studio.clip.sleep", when: "pets.anim.when.state.resting" },
  work: { name: "cc.studio.clip.work", when: "cc.studio.clip.workWhen" },
  greet: { name: "pets.anim.name.action.greet", when: "pets.anim.when.action.greet" },
  celebrate: { name: "pets.anim.name.action.celebrate", when: "pets.anim.when.action.celebrate" },
  petted: { name: "pets.anim.name.action.petted", when: "pets.anim.when.action.petted" },
  held: { name: "pets.anim.name.held", when: "pets.anim.when.held" },
  eat: { name: "pets.anim.name.action.eat", when: "pets.anim.when.action.eat" },
  oops: { name: "pets.anim.name.action.error", when: "pets.anim.when.action.error" },
};

function clipLabels(clip: StudioProjectClip | StudioAddableClip) {
  return clipLabelKeys[clip.id.replace(/^clip-/, "")];
}

/** A clip newer than this app goes by Studio's own name for it. */
export function clipName(clip: StudioProjectClip | StudioAddableClip, t: Translate): string {
  if ("trick" in clip && clip.trick) return clip.trick.name;
  const labels = clipLabels(clip);
  return labels ? t(labels.name) : clip.label;
}

/** When the pet shows this animation, in plain words. */
export function clipWhen(clip: StudioProjectClip | StudioAddableClip, t: Translate): string {
  const labels = clipLabels(clip);
  return t(labels ? labels.when : "pets.anim.when.trick");
}
