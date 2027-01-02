import { isPixelArt, type MotionBindings } from "@open-pets/pet-format/motion";

import type { MotionPetBodyMetadata } from "./pet-motion-player.js";

/**
 * Pixel pets are drawn looking left, into the screen from its right side, where
 * pets start out. On the left half they turn around, so they never stare off the
 * edge. Clips that come in a left and a right version already know where they go.
 */
export function shouldMirrorClip(options: {
  readonly metadata: MotionPetBodyMetadata;
  readonly bindings: MotionBindings;
  readonly clipId: string;
  readonly petCenterX: number;
  readonly screenCenterX: number;
}): boolean {
  const { metadata, bindings, clipId } = options;
  if (!isPixelArt(metadata) || options.petCenterX >= options.screenCenterX) return false;
  const { movement, fetch } = bindings;
  const directional = [movement.left, movement.right, ...(fetch ? [fetch.pickup, fetch.carryLeft, fetch.carryRight, fetch.release] : [])];
  return !directional.some((name) => {
    const animation = metadata.animations[name];
    if (!animation) return false;
    const body = animation.play === "loop" ? animation.loop : animation.clip;
    return [animation.intro, body, animation.outro].includes(clipId);
  });
}
