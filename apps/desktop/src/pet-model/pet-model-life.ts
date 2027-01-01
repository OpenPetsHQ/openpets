import { MathUtils, Quaternion, Vector3, type Object3D } from "three";

import type { PetModel } from "./pet-model-scene.js";

/**
 * The part of a 3D pet nobody animated: where he looks, blinking, the ticking
 * inside him, and everything loose that lags behind when he moves. It runs on
 * top of the playing clip and never changes the clip itself.
 */

export interface PetModelSurroundings {
  /** Where the cursor is from the head, in model units on the screen plane; null while unknown. */
  readonly cursor: { readonly x: number; readonly y: number } | null;
  /** How fast the pet's window travels, in model units per second; +x right, +y up. */
  readonly velocity: { readonly x: number; readonly y: number };
  /** Hanging from the user's hand. */
  readonly held: boolean;
  /** Being stroked right now. */
  readonly petted: boolean;
  /** How much of his spring is left, from 0 to 1. */
  readonly wound: number;
}

/** What the playing clip leaves room for. */
export interface PetModelClipHints {
  /** 0 keeps the animated head, 1 lets him look anywhere. */
  readonly look: number;
  readonly resting: boolean;
}

export interface PetModelLife {
  /** Call after the clip posed the bones. `seconds` is the time since the last call. */
  update(seconds: number, around: PetModelSurroundings, hints: PetModelClipHints): void;
  /** A landing at this speed, in model units per second. */
  land(speed: number): void;
  /** How far the ticking tips him to the side, in radians. */
  wobble(): number;
  /** How far the held body swings, in radians around the hand. */
  swing(): number;
}

interface Spring {
  value: number;
  speed: number;
}

const spring = (): Spring => ({ value: 0, speed: 0 });

/** `frequency` in wobbles per second; damping 1 settles without overshooting. */
function follow(item: Spring, target: number, frequency: number, damping: number, seconds: number): number {
  const omega = frequency * Math.PI * 2;
  // Small steps keep a stiff spring stable after a slow frame.
  const steps = Math.max(1, Math.ceil(seconds / 0.012));
  const step = seconds / steps;
  for (let index = 0; index < steps; index += 1) {
    item.speed += (omega * omega * (target - item.value) - 2 * damping * omega * item.speed) * step;
    item.value += item.speed * step;
  }
  return item.value;
}

const up = new Vector3(0, 1, 0);
const right = new Vector3(1, 0, 0);
const towardsViewer = new Vector3(0, 0, 1);
/** The key points out of his back, a little to his left so that it shows. */
const keyAxis = new Vector3(Math.sin(0.5), 0, -Math.cos(0.5));
/** How far in front of him the cursor seems to be; closer makes him turn more. */
const cursorDepth = 1.9;
/** How far a pupil can travel before it leaves the cream of its eye. */
const pupilReach = { x: 0.019, y: 0.017 };
/** What a fully shut lid moves its joint by. */
const lidTravel = 0.1;
/** A lid the clip has closed further than this stays closed: he is asleep or enjoying something. */
const drowsyLid = 0.6;
/** He loses interest in a cursor that stays still. */
const attentionSeconds = 5;
/** The furthest he leans when carried, in radians. Fast drags approach it gently instead of hitting a stop. */
const carriedLean = 0.24;
const tickSeconds = 0.5;
/** The key makes half a turn in this many ticks and then rests for as many. Half a turn later it looks the same. */
const keyTicks = 12;
/** Below this much spring he gets slow and heavy-eyed. */
const tiredBelow = 0.16;
/** Where the needle stands on an empty and on a full dial, in radians from how it was built. */
const needleEmpty = MathUtils.degToRad(88);
const needleFull = MathUtils.degToRad(-24);

export function createPetModelLife(model: PetModel, random: () => number = Math.random): PetModelLife {
  const bone = (name: string): Object3D | null => model.bones.get(name) ?? null;
  const head = bone("head");
  const body = bone("body");
  const antenna = bone("antenna");
  const needle = bone("needle");
  const key = bone("key");
  const eyes = ["eyeL", "eyeR"].map((name) => {
    const item = bone(name);
    return item && { item, rest: item.position.clone() };
  });
  const lids = ["lidL", "lidR"].map((name) => {
    const item = bone(name);
    return item && { item, rest: item.position.clone() };
  });
  const arms = [bone("armL"), bone("armR")];

  const headYaw = spring();
  const headPitch = spring();
  const headRoll = spring();
  const eyeAcross = spring();
  const eyeUp = spring();
  const interest = spring();
  const awake = spring();
  const dial = spring();
  dial.value = 1;
  const loose = spring();
  const heavy = spring();
  const float = spring();
  const nod = spring();
  const swinging = spring();
  const ticking = spring();
  const jolt = spring();

  let lastCursor: { readonly x: number; readonly y: number } | null = null;
  let stillFor = attentionSeconds;
  let blinkIn = 1.5 + random() * 3;
  let blinkTime = -1;
  let blinkAgain = false;
  let previousHeadYaw = 0;
  let clock = 0;
  let lastTick = 0;

  const parentTurn = new Quaternion();
  const turn = new Quaternion();

  /** Turns a bone around an axis of the room instead of one of its own. */
  function turnInRoom(item: Object3D | null, axis: Vector3, angle: number): void {
    if (!item?.parent || Math.abs(angle) < 1e-4) return;
    item.parent.getWorldQuaternion(parentTurn);
    turn.setFromAxisAngle(axis, angle);
    item.quaternion.premultiply(turn.premultiply(parentTurn.clone().invert()).multiply(parentTurn));
  }

  function watchCursor(seconds: number, cursor: PetModelSurroundings["cursor"]): void {
    if (!cursor) {
      stillFor = attentionSeconds;
      lastCursor = null;
      return;
    }
    const moved = lastCursor ? Math.hypot(cursor.x - lastCursor.x, cursor.y - lastCursor.y) : 0;
    lastCursor = cursor;
    stillFor = moved > 0.004 ? 0 : stillFor + seconds;
  }

  function blinkAmount(seconds: number): number {
    if (blinkTime < 0) {
      blinkIn -= seconds;
      if (blinkIn > 0) return 0;
      blinkTime = 0;
    }
    blinkTime += seconds;
    const length = 0.17;
    if (blinkTime >= length) {
      blinkTime = -1;
      blinkAgain = !blinkAgain && random() < 0.18;
      blinkIn = blinkAgain ? 0.10 : 2.4 + random() * 4.2;
      return 0;
    }
    return Math.sin((blinkTime / length) * Math.PI) ** 0.7;
  }

  /** Advances his clockwork and returns how far the key has turned, in radians. */
  function tick(seconds: number, wound: number, isResting: boolean): number {
    const pace = wound <= 0 ? 0 : 0.35 + 0.65 * MathUtils.smoothstep(wound, 0, tiredBelow);
    clock += (seconds / tickSeconds) * pace;
    const count = Math.floor(clock);
    if (count !== lastTick) {
      lastTick = count;
      if (isResting) ticking.speed += count % 2 ? 0.16 : -0.16;
    }
    const turned = count % (keyTicks * 2);
    if (turned >= keyTicks) return 0;
    return ((turned + Math.min(1, (clock - count) * 5) ** 0.5) / keyTicks) * Math.PI;
  }

  return {
    update(seconds, around, hints) {
      const dt = MathUtils.clamp(seconds, 0.001, 0.1);
      const { cursor, wound } = around;
      watchCursor(dt, cursor);
      const near = cursor ? 1 - MathUtils.smoothstep(Math.hypot(cursor.x, cursor.y), 2, 9) : 0;
      const isInteresting = cursor !== null && stillFor < attentionSeconds * (0.5 + near * 0.9);
      follow(interest, isInteresting ? 0.55 + near * 0.45 : 0, 0.9, 1, dt);
      const look = hints.look * interest.value;

      const facing = model.root.rotation.y;
      const wantedYaw = cursor ? MathUtils.clamp(Math.atan2(cursor.x, cursorDepth) - facing, -1.15, 1.15) : 0;
      const wantedPitch = cursor ? MathUtils.clamp(Math.atan2(cursor.y, cursorDepth), -0.34, 0.5) : 0;
      // He leans into the hand that strokes him.
      const lean = around.petted && cursor ? MathUtils.clamp(-cursor.x * 0.9, -0.24, 0.24) : 0;

      const turnedKey = tick(dt, wound, hints.resting);
      const wobble = follow(ticking, 0, 2.5, 0.28, dt);
      const dy = follow(headYaw, wantedYaw * look * 0.78, 1.5, 0.8, dt);
      const dp = follow(headPitch, wantedPitch * look * 0.7, 1.6, 0.8, dt);
      const dr = follow(headRoll, lean - wantedYaw * look * 0.08, 1.4, 0.7, dt);
      turnInRoom(body, up, dy * 0.16);
      body?.updateWorldMatrix(true, true);
      turnInRoom(head, up, dy * 0.84);
      turnInRoom(head, right, -dp);
      turnInRoom(head, towardsViewer, dr + wobble);

      // Eyes get there first and keep whatever the head has not covered yet.
      const ex = follow(eyeAcross, MathUtils.clamp((wantedYaw - dy) * look * 2, -1, 1), 5, 0.9, dt);
      const ey = follow(eyeUp, MathUtils.clamp((wantedPitch - dp) * look * 2.6, -1, 1), 5, 0.9, dt);
      for (const eye of eyes) {
        if (!eye) continue;
        let x = (eye.item.position.x - eye.rest.x) / pupilReach.x + ex;
        let y = (eye.item.position.y - eye.rest.y) / pupilReach.y + ey;
        const reach = Math.max(1, Math.hypot(x, y));
        x /= reach;
        y /= reach;
        eye.item.position.set(eye.rest.x + x * pupilReach.x, eye.rest.y + y * pupilReach.y, eye.rest.z);
      }

      // Wide awake the moment something comes close, heavy-eyed when his spring runs out, and peeking even then.
      const alert = MathUtils.clamp(follow(awake, around.petted ? 0 : near * interest.value, 2.4, 1, dt), 0, 1);
      const tired = hints.resting ? 0.4 * (1 - MathUtils.smoothstep(wound, 0, tiredBelow)) : 0;
      const blink = wound > 0 || !hints.resting ? blinkAmount(dt) : 0;
      for (const lid of lids) {
        if (!lid) continue;
        let shut = (lid.rest.y - lid.item.position.y) / lidTravel;
        if (shut < drowsyLid) shut = Math.max(shut * (1 - alert * hints.look), tired);
        else if (wound <= 0 && shut < 0.95) shut -= alert * 0.34;
        lid.item.position.y = lid.rest.y - MathUtils.lerp(shut, 1, blink) * lidTravel;
      }

      follow(dial, wound, 1.1, 0.42, dt);
      if (needle) needle.rotation.z = MathUtils.lerp(needleEmpty, needleFull, MathUtils.clamp(dial.value, -0.06, 1.08)) + wobble * 1.4;
      if (key && hints.resting) key.quaternion.multiply(turn.setFromAxisAngle(keyAxis, turnedKey));

      // Loose parts trail behind the window and behind a turning head.
      const headTurn = (dy - previousHeadYaw) / dt;
      previousHeadYaw = dy;
      const lag = MathUtils.clamp(around.velocity.x * 0.10, -0.75, 0.75);
      const light = follow(loose, lag + MathUtils.clamp(headTurn * 0.06, -0.25, 0.25), 3.4, 0.2, dt);
      const slow = follow(heavy, lag, 1.9, 0.26, dt);
      const lift = follow(float, MathUtils.clamp(-around.velocity.y * 0.07, -0.5, 0.6), 2.6, 0.35, dt);
      const bump = follow(jolt, 0, 4.2, 0.22, dt);
      turnInRoom(antenna, towardsViewer, light * 0.8 - wobble * 2 + bump * 1.5);
      turnInRoom(antenna, right, lift * 0.5);
      arms.forEach((arm, index) => {
        const side = index ? -1 : 1;
        turnInRoom(arm, towardsViewer, -slow * 0.3 + side * (lift * 0.35 + Math.abs(bump) * 0.5));
        turnInRoom(arm, right, side * wobble * 0.8);
      });

      if (head) head.position.y += MathUtils.clamp(follow(nod, 0, 5, 0.25, dt), -0.012, 0.03);
      follow(swinging, around.held ? -carriedLean * Math.tanh(around.velocity.x * 0.11) : 0, around.held ? 1.1 : 2.4, around.held ? 0.5 : 0.8, dt);
    },
    land(speed) {
      nod.speed += MathUtils.clamp(speed * 0.12, 0, 1);
      jolt.speed += MathUtils.clamp(speed * 0.6, 0, 5);
    },
    wobble: () => ticking.value * 0.5,
    swing: () => swinging.value,
  };
}
