import assert from "node:assert/strict";
import { test } from "node:test";
import { AnimationClip, AnimationMixer, Bone, Group, MathUtils, Quaternion, QuaternionKeyframeTrack, Vector3 } from "three";

import { lidTravel, pupilReach } from "../../src/pet-model/pet-model-face.js";
import { createPetModelLife, type PetModelSurroundings } from "../../src/pet-model/pet-model-life.js";
import { createPetModelPoser } from "../../src/pet-model/pet-model-pose.js";
import type { PetModel } from "../../src/pet-model/pet-model-scene.js";

const sideways = new Vector3(1, 0, 0);
const upright = new Quaternion();
const tilt = (degrees: number): Quaternion => new Quaternion().setFromAxisAngle(sideways, MathUtils.degToRad(degrees));
const nowhere: PetModelSurroundings = { cursor: null, velocity: { x: 0, y: 0 }, held: false, petted: false, wound: 1 };
const curious = { look: 1, resting: true };

function createRobot() {
  const root = new Group();
  const bones = new Map<string, Bone>();
  const addBone = (name: string, parent: Group | Bone): Bone => {
    const bone = new Bone();
    bone.name = name;
    parent.add(bone);
    bones.set(name, bone);
    return bone;
  };
  const body = addBone("body", root);
  addBone("needle", body);
  addBone("key", body);
  const head = addBone("head", body);
  for (const name of ["eyeL", "eyeR", "lidL", "lidR", "antenna"]) addBone(name, head);
  const nod = (name: string, degrees: number): AnimationClip =>
    new AnimationClip(name, 1, [new QuaternionKeyframeTrack("head.quaternion", [0, 1], [...upright.toArray(), ...tilt(degrees).toArray()])]);
  const clips = new Map([nod("sit", 0), nod("nod", 20)].map((clip) => [clip.name, clip]));
  const model: PetModel = {
    root, bones, clips,
    mixer: new AnimationMixer(root),
    pictures: [],
    setPartVisible() {},
    placeLids() {},
    dispose() {},
  };
  const bone = (name: string): Bone => {
    const found = bones.get(name);
    assert.ok(found);
    return found;
  };
  return { model, bone };
}

/** How far a bone is turned from where the model file has it, in degrees. */
const turned = (bone: Bone): number => MathUtils.radToDeg(bone.quaternion.angleTo(upright));

test("a bone the clips leave alone does not keep the live layer's turns", () => {
  const { model, bone } = createRobot();
  const poser = createPetModelPoser(model);
  const eye = bone("eyeL");
  for (let index = 0; index < 40; index += 1) {
    poser.pose(index % 2 ? "nod" : "sit", 0.5, 0.5);
    assert.ok(turned(eye) < 0.001, `eye kept ${turned(eye)} degrees after ${index} clips`);
    eye.quaternion.multiply(tilt(12));
  }
});

test("a new clip eases over from the last pose and arrives at its own", () => {
  const { model, bone } = createRobot();
  const poser = createPetModelPoser(model);
  poser.pose("nod", 1, 0.03);
  const before = turned(bone("head"));
  assert.ok(before > 19);
  poser.pose("sit", 0, 0.03);
  assert.ok(turned(bone("head")) > before * 0.8, "jumped instead of easing");
  for (let index = 0; index < 20; index += 1) poser.pose("sit", 0, 0.03);
  assert.ok(turned(bone("head")) < 0.001);
});

function watch(around: PetModelSurroundings, hints = curious, shut = 0) {
  const { model, bone } = createRobot();
  const poser = createPetModelPoser(model);
  // Never blinks during the test.
  const life = createPetModelLife(model, () => 1);
  let step = 0;
  const live = (): void => {
    poser.pose("sit", 0, 1 / 30);
    for (const name of ["lidL", "lidR"]) bone(name).position.y = -shut * lidTravel;
    model.root.updateMatrixWorld(true);
    step += 1;
    // A hand never holds the mouse perfectly still.
    const cursor = around.cursor && { x: around.cursor.x + (step % 2) * 0.02, y: around.cursor.y };
    life.update(1 / 30, { ...around, cursor }, hints);
  };
  for (let index = 0; index < 90; index += 1) live();
  return bone;
}

const shutness = (bone: Bone): number => -bone.position.y / lidTravel;
const nearby = { x: 0.8, y: 0.2 };

test("half-closed lids open when the cursor comes near", () => {
  assert.ok(Math.abs(shutness(watch(nowhere, curious, 0.4)("lidL")) - 0.4) < 0.02);
  assert.ok(shutness(watch({ ...nowhere, cursor: nearby }, curious, 0.4)("lidL")) < 0.1);
});

test("closed eyes stay closed near the cursor", () => {
  const bone = watch({ ...nowhere, cursor: nearby }, curious, 1);
  assert.ok(shutness(bone("lidL")) > 0.98);
});

test("his lids get heavy before his spring runs out, and a stopped robot peeks at whoever comes near", () => {
  assert.ok(shutness(watch({ ...nowhere, wound: 0.02 })("lidL")) > 0.3);
  const alone = shutness(watch({ ...nowhere, wound: 0 }, { look: 0, resting: true }, 0.84)("lidL"));
  const visited = shutness(watch({ ...nowhere, wound: 0, cursor: nearby }, { look: 0, resting: true }, 0.84)("lidL"));
  assert.ok(Math.abs(alone - 0.84) < 0.02);
  assert.ok(visited < alone - 0.2);
});

test("his pupils stay inside his eyes wherever the cursor is", () => {
  for (const cursor of [{ x: 0, y: 6 }, { x: 0, y: -6 }, { x: 6, y: 6 }, { x: -6, y: 0 }]) {
    const { x, y } = watch({ ...nowhere, cursor })("eyeL").position;
    assert.ok(Math.hypot(x / pupilReach.x, y / pupilReach.y) < 1.001, `moved ${x}, ${y}`);
  }
});

test("a clip that needs his head keeps it", () => {
  const bone = watch({ ...nowhere, cursor: { x: 3, y: 1 } }, { look: 0, resting: false });
  assert.ok(turned(bone("head")) < 0.5);
  assert.ok(bone("eyeL").position.length() < 0.001);
});

test("however fast he is dragged back and forth, he only leans and soon hangs still", () => {
  const { model } = createRobot();
  const life = createPetModelLife(model, () => 0.5);
  let furthest = 0;
  const carry = (seconds: number, speed: number): void => {
    for (let time = 0; time < seconds; time += 1 / 60) {
      life.update(1 / 60, { ...nowhere, held: true, velocity: { x: speed, y: 0 } }, { look: 0, resting: false });
      furthest = Math.max(furthest, Math.abs(MathUtils.radToDeg(life.swing())));
    }
  };
  for (let index = 0; index < 4; index += 1) carry(0.45, index % 2 ? -14 : 14);
  assert.ok(furthest > 8 && furthest < 22, `he swung ${furthest} degrees`);
  carry(1, 0);
  assert.ok(Math.abs(MathUtils.radToDeg(life.swing())) < 1);
});

test("the needle falls as his spring runs down", () => {
  const angle = (wound: number): number => watch({ ...nowhere, wound })("needle").rotation.z;
  assert.ok(angle(0) > angle(0.5) + 0.5);
  assert.ok(angle(0.5) > angle(1) + 0.5);
});
