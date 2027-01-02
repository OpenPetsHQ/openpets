import { defaultOutfitId, type PetOutfitIdentity, type WardrobeDefinition } from "./wardrobe.js";
import type { PetActivityIdentity } from "./activities.js";
import type { CompanionActionId, CompanionState } from "@open-pets/plugin-sdk/companion";

/** A model and its animations travel as one file; this keeps loading it instant. */
export const motionMaxModelBytes = 32 * 1024 * 1024;

/** Accepted encoded clip ceiling; runtime caches have independent budgets. */
export const motionMaxClipBytes = 1024 * 1024 * 1024;

export type MotionContextReaction =
  | "thinking"
  | "working"
  | "editing"
  | "running"
  | "testing"
  | "waiting";

export type MotionEventReaction = "waving" | "success" | "error" | "celebrating";

export interface MotionVariant {
  readonly animation: string;
  readonly weight?: number;
}

export type MotionAnimation =
  | {
    readonly play: "loop";
    readonly intro?: string;
    readonly loop: string;
    readonly outro?: string;
  }
  | {
    readonly play: "once";
    readonly intro?: string;
    readonly clip: string;
    readonly outro?: string;
  };

export interface MotionFetch {
  readonly pickup: string;
  readonly carryLeft: string;
  readonly carryRight: string;
  readonly release: string;
  readonly ball: {
    readonly file: string;
    readonly width: number;
    readonly height: number;
    readonly pickup: { readonly x: number; readonly y: number };
    readonly release: { readonly x: number; readonly y: number };
  };
}

export interface MotionBindings {
  readonly idle: MotionVariant[];
  readonly movement: { readonly left: string; readonly right: string };
  readonly contexts?: Partial<Record<MotionContextReaction, MotionVariant[]>>;
  readonly events?: Partial<Record<MotionEventReaction, MotionVariant[]>>;
  /** Version 2 only: creator-authored companion representations. */
  readonly states?: Partial<Record<CompanionState, MotionVariant[]>>;
  readonly actions?: Partial<Record<CompanionActionId, MotionVariant[]>>;
  readonly fetch?: MotionFetch;
  /**
   * Version 2 only: loop shown while the user drags the pet. Host-owned like
   * fetch, so it is not a plugin-claimable companion state. Without it, dragging
   * shows directional movement.
   */
  readonly held?: string;
}

export interface MotionOutfit extends PetOutfitIdentity {
  readonly bindings: MotionBindings;
}

export interface MotionWardrobe extends WardrobeDefinition {
  readonly outfits: readonly MotionOutfit[];
}

export interface MotionActivityAnimation {
  readonly outfitId: string;
  readonly animation: string;
}

export interface MotionActivity extends PetActivityIdentity, MotionActivityAnimation {
  readonly outfitVariants?: readonly MotionActivityAnimation[];
}

/** Something the pet can wear together with anything else, unlike an outfit. */
export interface MotionAccessory {
  readonly id: string;
  readonly displayName: string;
  /** Meshes shown while it is worn. */
  readonly parts: readonly string[];
  /** Bones it grows from when it is put on. */
  readonly bones: readonly string[];
  /** Moods that put it on by themselves, such as glasses while focusing. */
  readonly during?: readonly CompanionState[];
}

/** Version 3 only: the 3D body every clip animates. */
export interface MotionModel {
  readonly file: string;
  /** Logical pixels covered by one model unit. */
  readonly scale: number;
  readonly accessories?: readonly MotionAccessory[];
}

export interface MotionClip {
  /** The animated artwork, or in version 3 one still picture of the clip. */
  readonly file: string;
  readonly frames: number;
  readonly playbackRate?: number;
  /** Version 3 only: the animation inside the model file. */
  readonly animation?: string;
  /** Version 3 only: degrees the pet turns to its left from facing the viewer. */
  readonly yaw?: number;
}

export type MotionVersion = 1 | 2 | 3;

/** Versions 2 and 3 share one set of bindings; version 1 has its own. */
export function hasCompanionBindings(version: MotionVersion): boolean {
  return version !== 1;
}

/**
 * Artwork drawn smaller than it is shown is pixel art: every drawn pixel covers
 * several on screen. It stays sharp-edged, and is drawn looking left.
 */
export function isPixelArt(pet: { readonly geometry: { readonly pixelsPerUnit: number }; readonly model?: MotionModel }): boolean {
  return !pet.model && pet.geometry.pixelsPerUnit < 1;
}

export interface MotionPetMetadata {
  readonly format: "motion";
  readonly version: MotionVersion;
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
  readonly geometry: {
    readonly width: number;
    readonly height: number;
    readonly pixelsPerUnit: number;
    readonly footAnchor: { readonly x: number; readonly y: number };
  };
  readonly clips: Record<string, MotionClip>;
  readonly model?: MotionModel;
  readonly animations: Record<string, MotionAnimation>;
  readonly bindings: MotionBindings;
  readonly wardrobe?: MotionWardrobe;
  readonly activities?: readonly MotionActivity[];
}

export function motionReactionContextVariants(
  version: MotionPetMetadata["version"],
  bindings: MotionBindings,
  reaction: MotionContextReaction | "idle",
): readonly MotionVariant[] {
  if (reaction === "idle") return bindings.idle;
  if (hasCompanionBindings(version)) {
    const state = reaction === "waiting" ? "listening" : "processing";
    return bindings.states?.[state] ?? bindings.idle;
  }
  return bindings.contexts?.[reaction] ?? bindings.idle;
}

const motionActionForReaction = {
  waving: "greet",
  success: "acknowledge",
  error: "error",
  celebrating: "celebrate",
} satisfies Record<MotionEventReaction, CompanionActionId>;

export function motionReactionEventVariants(
  version: MotionPetMetadata["version"],
  bindings: MotionBindings,
  reaction: MotionEventReaction,
): readonly MotionVariant[] | undefined {
  if (!hasCompanionBindings(version)) return bindings.events?.[reaction];
  return bindings.actions?.[motionActionForReaction[reaction]];
}

export function enumerateMotionActivityAnimations(activity: MotionActivity): readonly MotionActivityAnimation[] {
  return [activity, ...(activity.outfitVariants ?? [])];
}

export function resolveMotionActivityAnimation(activity: MotionActivity, outfitId: string): MotionActivityAnimation | null {
  return enumerateMotionActivityAnimations(activity).find((animation) => animation.outfitId === outfitId) ?? null;
}

export function getMotionAnimationFirstClip(animation: Extract<MotionAnimation, { play: "once" }>): string {
  return animation.intro ?? animation.clip;
}

/** Calculate complete one-shot playback time using verified native timing and per-clip pace. */
export function calculateMotionActivityDurationMs(
  animation: Extract<MotionAnimation, { play: "once" }>,
  clips: MotionPetMetadata["clips"],
  verifiedClips: Readonly<Record<string, VerifiedMotionClip>>,
): number {
  const names = [animation.intro, animation.clip, animation.outro];
  let durationMs = 0;
  for (const name of names) {
    if (name === undefined) continue;
    const clip = clips[name];
    const verified = verifiedClips[name];
    if (!clip || !verified || !Number.isFinite(verified.durationMs) || verified.durationMs <= 0
      || !Number.isFinite(clip.playbackRate ?? 1) || (clip.playbackRate ?? 1) <= 0) {
      throw new Error(`Motion activity clip ${name} has invalid verified timing.`);
    }
    durationMs += verified.durationMs / (clip.playbackRate ?? 1);
  }
  return durationMs;
}

export function getMotionOutfitBindings(metadata: MotionPetMetadata, outfitId: string): MotionBindings {
  if (outfitId === defaultOutfitId) return metadata.bindings;
  const outfit = metadata.wardrobe?.outfits.find((candidate) => candidate.id === outfitId);
  if (!outfit) throw new Error(`Unknown Motion outfit: ${outfitId}`);
  return outfit.bindings;
}

/** All static resources across independent outfit bindings, deduplicated by path. */
export function enumerateMotionBallAssets(metadata: MotionPetMetadata): readonly MotionFetch["ball"][] {
  const assets = new Map<string, MotionFetch["ball"]>();
  for (const bindings of [metadata.bindings, ...(metadata.wardrobe?.outfits.map((outfit) => outfit.bindings) ?? [])]) {
    if (bindings.fetch) assets.set(bindings.fetch.ball.file, bindings.fetch.ball);
  }
  return [...assets.values()];
}

/** Native encoded durations; the authored playback rate is applied at runtime. */
export interface VerifiedMotionClip {
  readonly frameDurationsMs: readonly number[];
  readonly durationMs: number;
}
