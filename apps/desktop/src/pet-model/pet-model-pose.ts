import { LoopOnce, MathUtils, type AnimationAction, type AnimationClip, type AnimationMixer, type Object3D, type Quaternion, type Vector3 } from "three";

/**
 * Puts the bones in the pose a clip asks for, and eases over when the clip
 * changes. Whatever moves the bones afterwards is forgotten on the next call.
 */
export interface PetModelPoser {
  /** `seconds` is the time since the last call; zero skips any easing. */
  pose(animation: string, time: number, seconds: number): void;
}

/** Easing over to a clip that starts in a very different pose takes this long. */
const longestFade = 0.34;

interface BonePose {
  readonly position: Vector3;
  readonly quaternion: Quaternion;
  readonly scale: Vector3;
}

interface PosedBone {
  readonly bone: Object3D;
  /** Where the model file has it. */
  readonly rest: BonePose;
  /** The clip's own pose. */
  readonly clip: BonePose;
  /** The pose last shown, before the live layer moved it. */
  readonly shown: BonePose;
  /** Where an easing over from another clip began. */
  readonly from: BonePose;
}

const readPose = (bone: Object3D): BonePose => ({
  position: bone.position.clone(),
  quaternion: bone.quaternion.clone(),
  scale: bone.scale.clone(),
});

function copyPose(target: BonePose, source: BonePose): void {
  target.position.copy(source.position);
  target.quaternion.copy(source.quaternion);
  target.scale.copy(source.scale);
}

export function createPetModelPoser(model: {
  readonly bones: ReadonlyMap<string, Object3D>;
  readonly clips: ReadonlyMap<string, AnimationClip>;
  readonly mixer: AnimationMixer;
}): PetModelPoser {
  const posed: PosedBone[] = [...model.bones.values()].map((bone) => ({
    bone, rest: readPose(bone), clip: readPose(bone), shown: readPose(bone), from: readPose(bone),
  }));
  let current: AnimationAction | null = null;
  let currentName = "";
  let fadeLeft = 0;
  let fadeLength = 0;

  function actionFor(name: string): AnimationAction {
    const clip = model.clips.get(name);
    if (!clip) throw new Error(`3D pet has no animation named ${name}.`);
    const action = model.mixer.clipAction(clip);
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    return action;
  }

  function start(name: string): void {
    const next = actionFor(name);
    fadeLength = current ? longestFade : 0;
    fadeLeft = fadeLength;
    current?.stop();
    // A clip only moves the bones it needs. The others start at rest, or they would keep the live layer's last turn.
    for (const item of posed) {
      copyPose(item.bone, item.rest);
      copyPose(item.clip, item.rest);
      copyPose(item.from, item.shown);
    }
    current = next;
    currentName = name;
    next.reset().play();
  }

  /** Clips that continue each other need no easing; a fade would only make the paws drag. */
  function shortenFade(): void {
    let apart = 0;
    for (const { from, clip } of posed) {
      apart = Math.max(apart, from.quaternion.angleTo(clip.quaternion) / 0.5, from.position.distanceTo(clip.position) / 0.12);
    }
    fadeLength *= MathUtils.clamp(apart, 0, 1) ** 0.5;
    if (fadeLength < 0.05) fadeLength = 0;
    fadeLeft = fadeLength;
  }

  return {
    pose(animation, time, seconds) {
      const isNewClip = animation !== currentName;
      if (isNewClip) start(animation);
      if (!current) return;
      // The mixer skips values that did not change, so it must find its own last pose, not the live one.
      for (const item of posed) copyPose(item.bone, item.clip);
      current.time = MathUtils.clamp(time, 0, current.getClip().duration - 1e-4);
      model.mixer.update(0);
      for (const item of posed) copyPose(item.clip, item.bone);
      if (isNewClip) shortenFade();
      fadeLeft = seconds <= 0 ? 0 : Math.max(0, fadeLeft - seconds);
      const arrived = fadeLeft > 0 ? 1 - MathUtils.smootherstep(fadeLeft / fadeLength, 0, 1) : 1;
      for (const item of posed) {
        if (arrived < 1) {
          item.bone.position.lerpVectors(item.from.position, item.clip.position, arrived);
          item.bone.quaternion.slerpQuaternions(item.from.quaternion, item.clip.quaternion, arrived);
          item.bone.scale.lerpVectors(item.from.scale, item.clip.scale, arrived);
        }
        copyPose(item.shown, item.bone);
      }
    },
  };
}
