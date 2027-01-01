import { validateCodexPetMetadata } from "./metadata.js";
import { maxPetActivities, validatePetActivityIdentity } from "./activities.js";
import type { MotionAccessory, MotionActivity, MotionActivityAnimation, MotionAnimation, MotionBindings, MotionModel, MotionVersion, MotionContextReaction, MotionEventReaction, MotionFetch, MotionOutfit, MotionPetMetadata, MotionVariant, MotionWardrobe } from "./motion.js";
import type { PetPackage } from "./package-types.js";
import { defaultOutfitId, isSafeOutfitId, maxPetOutfits, validateCreatorOutfitSchedule, validateOutfitIdentity } from "./wardrobe.js";
import { isCompanionActionId, type CompanionActionId, type CompanionState } from "@open-pets/plugin-sdk/companion";

export type { PetPackage, ValidatedPetPackage } from "./package-types.js";

const namePattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const clipPathPattern = /^clips\/[a-z0-9][a-z0-9_-]{0,79}\.webp$/;
const contexts = ["thinking", "working", "editing", "running", "testing", "waiting"] as const;
const events = ["waving", "success", "error", "celebrating"] as const;
const states: readonly CompanionState[] = ["idle", "listening", "processing", "speaking", "resting", "focusing"];

/** A wardrobe shelf, not a shop. */
export const maxMotionAccessories = 12;

export const motionMaxDecodedPixels = 40_000_000;

export function validatePetPackageMetadata(value: unknown, expectedId: string): PetPackage {
  if (isRecord(value) && value.format === "motion") {
    return { format: "motion", metadata: validateMotionMetadata(value, expectedId) };
  }
  return { format: "classic", metadata: validateCodexPetMetadata(value, expectedId) };
}

function validateMotionMetadata(value: Record<string, unknown>, expectedId: string): MotionPetMetadata {
  keys(value, ["format", "version", "id", "displayName", "description", "geometry", "clips", "animations", "bindings", "wardrobe", "activities", ...(value.version === 3 ? ["model"] : [])], "Motion metadata");
  if (value.version !== 1 && value.version !== 2 && value.version !== 3) throw new Error("Unsupported Motion package version.");
  const version = value.version;
  if (typeof value.id !== "string" || value.id !== expectedId || !namePattern.test(value.id) || value.id === "builtin") {
    throw new Error("Motion pet id must be valid and match its folder name.");
  }
  const displayName = text(value.displayName, 80, "displayName");
  const description = text(value.description, 500, "description");
  const geometryValue = object(value.geometry, "geometry");
  keys(geometryValue, ["width", "height", "pixelsPerUnit", "footAnchor"], "geometry");
  const width = integer(geometryValue.width, 1, 1280, "width");
  const height = integer(geometryValue.height, 1, 1280, "height");
  const pixelsPerUnit = number(geometryValue.pixelsPerUnit, 0.01, 8, "pixelsPerUnit");
  const anchor = object(geometryValue.footAnchor, "footAnchor");
  keys(anchor, ["x", "y"], "footAnchor");
  const footAnchor = { x: number(anchor.x, 0, width, "footAnchor.x"), y: number(anchor.y, 0, height, "footAnchor.y") };

  const clipsValue = object(value.clips, "clips");
  const clipEntries = entries(clipsValue, "clips", 128);
  const clips: MotionPetMetadata["clips"] = Object.create(null);
  const files = new Set<string>();
  for (const [name, raw] of clipEntries) {
    const clip = object(raw, `clip ${name}`);
    keys(clip, ["file", "frames", "playbackRate", ...(version === 3 ? ["animation", "yaw"] : [])], `clip ${name}`);
    if (typeof clip.file !== "string" || !clipPathPattern.test(clip.file) || files.has(clip.file)) throw new Error(`Invalid or duplicate Motion clip file: ${name}.`);
    files.add(clip.file);
    const frames = version === 3 ? integer(clip.frames, 1, 1, `clip ${name} frames`) : integer(clip.frames, 2, 240, `clip ${name} frames`);
    if (width * height * frames > motionMaxDecodedPixels) throw new Error(`Motion clip ${name} exceeds decoded pixel limit.`);
    const playbackRate = clip.playbackRate === undefined ? undefined : number(clip.playbackRate, 0.1, 4, `clip ${name} playbackRate`);
    clips[name] = {
      file: clip.file,
      frames,
      ...(playbackRate === undefined ? {} : { playbackRate }),
      ...(version === 3 ? { animation: modelName(clip.animation, `clip ${name} animation`) } : {}),
      ...(version === 3 && clip.yaw !== undefined ? { yaw: number(clip.yaw, -180, 180, `clip ${name} yaw`) } : {}),
    };
  }
  const model = version === 3 ? validateMotionModel(value.model) : undefined;

  const animationsValue = object(value.animations, "animations");
  const animations: Record<string, MotionAnimation> = Object.create(null);
  for (const [name, raw] of entries(animationsValue, "animations", 128)) {
    const animation = object(raw, `animation ${name}`);
    if (animation.play !== "loop" && animation.play !== "once") throw new Error(`Invalid playback for animation ${name}.`);
    keys(animation, animation.play === "loop" ? ["play", "intro", "loop", "outro"] : ["play", "intro", "clip", "outro"], `animation ${name}`);
    const intro = optionalReference(animation.intro, clips, `animation ${name} intro`);
    const outro = optionalReference(animation.outro, clips, `animation ${name} outro`);
    const common = { ...(intro ? { intro } : {}), ...(outro ? { outro } : {}) };
    animations[name] = animation.play === "loop"
      ? { play: "loop", loop: reference(animation.loop, clips, `animation ${name} loop`), ...common }
      : { play: "once", clip: reference(animation.clip, clips, `animation ${name} clip`), ...common };
  }

  const bindings = validateMotionBindings(value.bindings, animations, "bindings", version, value.id, width, height);
  const wardrobe = value.wardrobe === undefined ? undefined : validateMotionWardrobe(value.wardrobe, animations, version, value.id, width, height);
  const ballDimensions = new Map<string, string>();
  for (const candidate of [bindings, ...(wardrobe?.outfits.map((outfit) => outfit.bindings) ?? [])]) {
    const ball = candidate.fetch?.ball;
    if (!ball) continue;
    const dimensions = `${ball.width}x${ball.height}`;
    if (ballDimensions.has(ball.file) && ballDimensions.get(ball.file) !== dimensions) throw new Error("Shared Motion ball dimensions must agree.");
    ballDimensions.set(ball.file, dimensions);
  }
  const activities = value.activities === undefined ? undefined : validateMotionActivities(value.activities, animations, wardrobe);
  return {
    format: "motion", version, id: value.id, displayName, description,
    geometry: { width, height, pixelsPerUnit, footAnchor }, clips, animations, ...(model ? { model } : {}),
    bindings, ...(wardrobe ? { wardrobe } : {}), ...(activities ? { activities } : {}),
  };
}

/** Names inside a model file are the artist's; they only have to be short and plain. */
function modelName(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value)) throw new Error(`${label} is invalid.`);
  return value;
}

function validateMotionModel(value: unknown): MotionModel {
  const model = object(value, "Motion model");
  keys(model, ["file", "scale", "accessories"], "Motion model");
  if (model.file !== "model.glb") throw new Error("Motion model file must be model.glb.");
  const scale = number(model.scale, 1, 1000, "Motion model scale");
  if (model.accessories === undefined) return { file: model.file, scale };
  if (!Array.isArray(model.accessories) || model.accessories.length > maxMotionAccessories) {
    throw new Error(`Motion accessories must be an array of at most ${maxMotionAccessories} entries.`);
  }
  const ids = new Set<string>();
  const accessories = model.accessories.map((raw: unknown): MotionAccessory => {
    const entry = object(raw, "Motion accessory");
    keys(entry, ["id", "displayName", "parts", "bones", "during"], "Motion accessory");
    const identity = validateOutfitIdentity(entry);
    if (ids.has(identity.id)) throw new Error(`Motion accessory id is duplicated: ${identity.id}`);
    ids.add(identity.id);
    const names = (list: unknown, label: string): string[] => {
      if (!Array.isArray(list) || list.length < 1 || list.length > 16) throw new Error(`${label} must list 1 to 16 names.`);
      return list.map((name: unknown) => modelName(name, label));
    };
    const during = entry.during === undefined
      ? undefined
      : names(entry.during, `accessory ${identity.id} during`).map((name) => {
        const state = states.find((candidate) => candidate === name);
        if (!state) throw new Error(`Motion accessory ${identity.id} names an unknown state: ${name}.`);
        return state;
      });
    return {
      ...identity,
      parts: names(entry.parts, `accessory ${identity.id} parts`),
      bones: names(entry.bones, `accessory ${identity.id} bones`),
      ...(during ? { during } : {}),
    };
  });
  return { file: model.file, scale, accessories };
}

function validateMotionActivities(value: unknown, animations: Record<string, MotionAnimation>, wardrobe: MotionWardrobe | undefined): readonly MotionActivity[] {
  if (!Array.isArray(value) || value.length > maxPetActivities) {
    throw new Error(`Pet activities must be an array of at most ${maxPetActivities} entries.`);
  }
  const availableOutfits = new Set([defaultOutfitId, ...(wardrobe?.outfits.map((outfit) => outfit.id) ?? [])]);
  const activityIds = new Set<string>();
  return value.map((raw: unknown) => {
    const activity = object(raw, "Motion activity");
    keys(activity, ["id", "displayName", "outfitId", "animation", "outfitVariants"], "Motion activity");
    const identity = validatePetActivityIdentity(activity);
    if (activityIds.has(identity.id)) throw new Error("Pet activity ids must be unique.");
    activityIds.add(identity.id);
    const outfitIds = new Set<string>();
    const representation = (entry: Record<string, unknown>): MotionActivityAnimation => {
      if (!isSafeOutfitId(entry.outfitId) || !availableOutfits.has(entry.outfitId)) {
        throw new Error("Pet activity references an unknown outfit.");
      }
      if (outfitIds.has(entry.outfitId)) throw new Error("Pet activity outfits must be unique.");
      outfitIds.add(entry.outfitId);
      return { outfitId: entry.outfitId, animation: animationReference(entry.animation, animations, "once", `activity ${identity.id}`) };
    };
    const primary = representation(activity);
    if (activity.outfitVariants !== undefined && (!Array.isArray(activity.outfitVariants) || activity.outfitVariants.length > maxPetOutfits)) {
      throw new Error(`Pet activity outfitVariants must be an array of at most ${maxPetOutfits} entries.`);
    }
    const outfitVariants = Array.isArray(activity.outfitVariants) ? activity.outfitVariants.map((rawVariant: unknown) => {
      const variant = object(rawVariant, "Motion activity outfit variant");
      keys(variant, ["outfitId", "animation"], "Motion activity outfit variant");
      return representation(variant);
    }) : [];
    return { ...identity, ...primary, ...(outfitVariants.length > 0 ? { outfitVariants } : {}) };
  });
}

function validateMotionBindings(value: unknown, animations: Record<string, MotionAnimation>, label: string, version: MotionVersion, packageId: string, width: number, height: number): MotionBindings {
  const binding = object(value, label);
  keys(binding, version === 1 ? ["idle", "movement", "contexts", "events"] : ["idle", "movement", "states", "actions", "fetch", "held"], label);
  const movement = object(binding.movement, `${label}.movement`);
  keys(movement, ["left", "right"], `${label}.movement`);
  const left = animationReference(movement.left, animations, "loop", `${label}.movement.left`);
  const right = animationReference(movement.right, animations, "loop", `${label}.movement.right`);
  const idle = variants(binding.idle, animations, "loop", `${label}.idle`);
  const contextBindings = roleBindings(binding.contexts, contexts, animations, "loop", `${label}.contexts`);
  const eventBindings = roleBindings(binding.events, events, animations, "once", `${label}.events`);
  const stateBindings = roleBindings(binding.states, states, animations, "loop", `${label}.states`);
  let actionBindings: Partial<Record<CompanionActionId, MotionVariant[]>> | undefined;
  if (binding.actions !== undefined) {
    const rawActions = object(binding.actions, `${label}.actions`);
    if (Object.keys(rawActions).length > 32) throw new Error(`${label}.actions has too many actions.`);
    actionBindings = Object.create(null);
    for (const [actionId, value] of Object.entries(rawActions)) {
      if (!isCompanionActionId(actionId) || (actionId.startsWith("pet:") && !actionId.startsWith(`pet:${packageId}:`))) {
        throw new Error(`${label}.actions contains an invalid action id.`);
      }
      actionBindings![actionId] = variants(value, animations, "once", `${label}.actions.${actionId}`);
    }
  }
  const fetch = binding.fetch === undefined ? undefined : validateMotionFetch(binding.fetch, animations, label, width, height);
  const held = binding.held === undefined ? undefined : animationReference(binding.held, animations, "loop", `${label}.held`);
  return { idle, movement: { left, right }, ...(contextBindings ? { contexts: contextBindings } : {}), ...(eventBindings ? { events: eventBindings } : {}), ...(stateBindings ? { states: stateBindings } : {}), ...(actionBindings ? { actions: actionBindings } : {}), ...(fetch ? { fetch } : {}), ...(held ? { held } : {}) };
}

function validateMotionFetch(value: unknown, animations: Record<string, MotionAnimation>, label: string, width: number, height: number): MotionFetch {
  const fetch = object(value, `${label}.fetch`);
  keys(fetch, ["pickup", "carryLeft", "carryRight", "release", "ball"], `${label}.fetch`);
  const ball = object(fetch.ball, `${label}.fetch.ball`);
  keys(ball, ["file", "width", "height", "pickup", "release"], `${label}.fetch.ball`);
  if (typeof ball.file !== "string" || !/^[a-z0-9][a-z0-9_-]{0,79}\.webp$/.test(ball.file) || ball.file === "thumbnail.webp") {
    throw new Error(`${label}.fetch.ball.file is invalid.`);
  }
  const point = (value: unknown, name: string): { x: number; y: number } => {
    const input = object(value, name);
    keys(input, ["x", "y"], name);
    return { x: number(input.x, 0, width, `${name}.x`), y: number(input.y, 0, height, `${name}.y`) };
  };
  return {
    pickup: animationReference(fetch.pickup, animations, "once", `${label}.fetch.pickup`),
    carryLeft: animationReference(fetch.carryLeft, animations, "loop", `${label}.fetch.carryLeft`),
    carryRight: animationReference(fetch.carryRight, animations, "loop", `${label}.fetch.carryRight`),
    release: animationReference(fetch.release, animations, "once", `${label}.fetch.release`),
    ball: {
      file: ball.file,
      width: integer(ball.width, 1, width, `${label}.fetch.ball.width`),
      height: integer(ball.height, 1, height, `${label}.fetch.ball.height`),
      pickup: point(ball.pickup, `${label}.fetch.ball.pickup`),
      release: point(ball.release, `${label}.fetch.ball.release`),
    },
  };
}

function validateMotionWardrobe(value: unknown, animations: Record<string, MotionAnimation>, version: MotionVersion, packageId: string, width: number, height: number): MotionWardrobe {
  const wardrobe = object(value, "Motion wardrobe");
  keys(wardrobe, ["outfits", "schedule"], "Motion wardrobe");
  if (!Array.isArray(wardrobe.outfits) || wardrobe.outfits.length === 0 || wardrobe.outfits.length > maxPetOutfits) {
    throw new Error(`Pet wardrobe must list between 1 and ${maxPetOutfits} outfits.`);
  }
  const ids = new Set<string>();
  const outfits: MotionOutfit[] = wardrobe.outfits.map((raw: unknown) => {
    const entry = object(raw, "Motion outfit");
    keys(entry, ["id", "displayName", "bindings"], "Motion outfit");
    const identity = validateOutfitIdentity(entry);
    if (ids.has(identity.id)) throw new Error(`Pet wardrobe outfit id is duplicated: ${identity.id}`);
    ids.add(identity.id);
    return { ...identity, bindings: validateMotionBindings(entry.bindings, animations, `outfit ${identity.id} bindings`, version, packageId, width, height) };
  });
  if (Array.isArray(wardrobe.schedule)) {
    for (const raw of wardrobe.schedule) {
      const rule = object(raw, "Motion schedule rule");
      keys(rule, ["outfit", "when", "enabled"], "Motion schedule rule");
      const when = object(rule.when, "Motion schedule when");
      keys(when, ["time", "days", "dates"], "Motion schedule when");
      if (when.time !== undefined) keys(object(when.time, "Motion schedule time"), ["from", "to"], "Motion schedule time");
      if (when.dates !== undefined) keys(object(when.dates, "Motion schedule dates"), ["from", "to"], "Motion schedule dates");
    }
  }
  return { outfits, schedule: validateCreatorOutfitSchedule(wardrobe.schedule, ids) };
}

function roleBindings<K extends MotionContextReaction | MotionEventReaction | CompanionState>(value: unknown, allowed: readonly K[], animations: Record<string, MotionAnimation>, play: "loop" | "once", label: string): Partial<Record<K, MotionVariant[]>> | undefined {
  if (value === undefined) return undefined;
  const roles = object(value, label);
  keys(roles, allowed, label);
  const result: Partial<Record<K, MotionVariant[]>> = {};
  for (const key of allowed) {
    if (roles[key] !== undefined) result[key] = variants(roles[key], animations, play, `${label}.${key}`);
  }
  return result;
}

function variants(value: unknown, animations: Record<string, MotionAnimation>, play: "loop" | "once", label: string): MotionVariant[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 32) throw new Error(`${label} must contain 1 to 32 variants.`);
  const seenAnimations = new Set<string>();
  return value.map((raw: unknown) => {
    const variant = object(raw, label);
    keys(variant, ["animation", "weight"], label);
    const animation = animationReference(variant.animation, animations, play, label);
    if (seenAnimations.has(animation)) throw new Error(`${label} contains a duplicate animation.`);
    seenAnimations.add(animation);
    const weight = variant.weight === undefined ? undefined : number(variant.weight, 0.001, 1000, `${label} weight`);
    return { animation, ...(weight === undefined ? {} : { weight }) };
  });
}

function animationReference(value: unknown, animations: Record<string, MotionAnimation>, play: "loop" | "once", label: string): string {
  const name = reference(value, animations, label);
  if (animations[name]?.play !== play) throw new Error(`${label} requires a ${play} animation.`);
  return name;
}

function reference(value: unknown, items: Record<string, unknown>, label: string): string {
  if (typeof value !== "string" || !Object.hasOwn(items, value)) throw new Error(`${label} references an unknown item.`);
  return value;
}
function optionalReference(value: unknown, items: Record<string, unknown>, label: string): string | undefined {
  return value === undefined ? undefined : reference(value, items, label);
}
function entries(value: Record<string, unknown>, label: string, max: number): [string, unknown][] {
  const result = Object.entries(value);
  if (result.length < 1 || result.length > max || result.some(([name]) => !namePattern.test(name))) throw new Error(`Invalid ${label} names or count.`);
  return result;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function object(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${label} must be an object.`);
  return value;
}
function keys(value: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const unsupported = Object.keys(value).find((key) => !allowed.includes(key));
  if (unsupported !== undefined) throw new Error(`${label} contains an unsupported field: ${unsupported}.`);
}
function number(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new Error(`${label} is invalid.`);
  return value;
}
function integer(value: unknown, min: number, max: number, label: string): number {
  const result = number(value, min, max, label);
  if (!Number.isSafeInteger(result)) throw new Error(`${label} must be an integer.`);
  return result;
}
function text(value: unknown, max: number, label: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error(`${label} is invalid.`);
  return value.trim();
}
