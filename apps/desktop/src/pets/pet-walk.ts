import type { MotionAppearance } from "./pet-body-contract.js";

/** How long each part of a walking animation takes at the current Motion speed. */
export interface PetWalkTiming {
  /** Turning from facing the user into the walk; 0 when the artwork has none. */
  readonly introMs: number;
  readonly loopMs: number;
  /** Slowing down and turning back; 0 when the artwork has none. */
  readonly outroMs: number;
}

export interface PetWalkPlan {
  /** Whole strides between the turn into the walk and the turn back. */
  readonly passes: number;
  /** The pet is still turning on the spot for this long. */
  readonly delayMs: number;
  /** How long the window glides: exactly while the feet are walking. */
  readonly moveMs: number;
}

/** A pet stands for about this much of its turn before the first step, and after the last one. */
const standingShare = 0.4;
/** The movement engine accepts glides within these limits. */
const minMoveMs = 100;
const maxMoveMs = 10_000;

/** Fits a glide to whole strides, so the pet never slides while standing or stops mid-step. */
export function planPetWalk(wantedMs: number, timing: PetWalkTiming): PetWalkPlan {
  const steppingMs = (timing.introMs + timing.outroMs) * (1 - standingShare);
  const mostPasses = Math.max(0, Math.floor((maxMoveMs - steppingMs) / timing.loopMs));
  const fewestPasses = steppingMs > 0 ? 0 : 1;
  const nearestPasses = Math.round((Math.min(wantedMs, maxMoveMs) - steppingMs) / timing.loopMs);
  const passes = Math.max(fewestPasses, Math.min(nearestPasses, mostPasses));
  const moveMs = steppingMs + passes * timing.loopMs;
  return {
    passes,
    delayMs: timing.introMs * standingShare,
    moveMs: Math.min(Math.max(moveMs, minMoveMs), maxMoveMs),
  };
}

/** Reads the real length of a walking animation from the verified artwork. */
export function readPetWalkTiming(appearance: MotionAppearance, animationId: string, motionSpeed: number): PetWalkTiming {
  const { metadata, verifiedClips } = appearance.assets;
  const animation = metadata.animations[animationId];
  if (animation?.play !== "loop") throw new Error(`${animationId} has no walking loop.`);
  const clipMs = (clipId: string | undefined): number => {
    if (!clipId) return 0;
    const clip = metadata.clips[clipId];
    const verified = verifiedClips[clipId];
    if (!clip || !verified) throw new Error(`Walking clip ${clipId} is unavailable.`);
    return verified.durationMs / ((clip.playbackRate ?? 1) * motionSpeed);
  };
  return {
    introMs: clipMs(animation.intro),
    loopMs: clipMs(animation.loop),
    outroMs: clipMs(animation.outro),
  };
}
