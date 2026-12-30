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
