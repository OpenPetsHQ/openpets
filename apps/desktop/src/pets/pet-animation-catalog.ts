import type { CompanionCoreActionId, CompanionState } from "@open-pets/plugin-sdk/companion";
import { resolveCompanionAppearance, type CompanionRepresentation } from "@open-pets/pet-format/companion";
import type { MotionPetMetadata } from "@open-pets/pet-format/motion";
import type { PetPackage } from "@open-pets/pet-format/package-types";

import type {
  ClassicReactionState,
  PetAnimationCatalog,
  PetAnimationEntry,
  PetAnimationGroup,
  PetAnimationPreview,
  PetAnimationSubject,
} from "./pet-animation-catalog-types.js";

/** Busy states people can see on a pet; `idle` is listed separately. */
const busyStates: readonly Exclude<CompanionState, "idle">[] = ["listening", "processing", "speaking", "focusing", "resting"];
const reactionActions: readonly CompanionCoreActionId[] = ["acknowledge", "celebrate", "error"];
/** Care actions are optional extras, so they are listed only when declared. */
const careActions: readonly CompanionCoreActionId[] = ["eat", "petted"];

/** Every Classic sheet has these rows; agent reactions play them on the desktop. */
const classicReactions: ReadonlyArray<{ readonly state: ClassicReactionState; readonly group: PetAnimationGroup }> = [
  { state: "running", group: "movement" },
  { state: "wave", group: "reactions" },
  { state: "happy", group: "reactions" },
  { state: "failed", group: "reactions" },
  { state: "waiting", group: "busy" },
  { state: "thinking", group: "busy" },
];

/** First-frame PNG poster for one declared Motion clip of an installed pet. */
export function petAnimationPosterUrl(petId: string, clipId: string): string {
  return `openpets-installed://clip/${encodeURIComponent(petId)}/${encodeURIComponent(clipId)}?poster=1`;
}

/**
 * Describe everything a pet can show in one outfit, including the states and
 * reactions it has no artwork for, so the Control Center can say so honestly.
 * Semantic mapping stays with `resolveCompanionAppearance`.
 */
export function describePetAnimations(pet: PetPackage, outfitId: string): PetAnimationCatalog {
  const petId = pet.metadata.id;
  const appearance = resolveCompanionAppearance({
    package: pet,
    outfitId,
    companionId: "control-center",
    appearanceRevision: "control-center",
  });
  const entries: PetAnimationEntry[] = [];

  const previews = (
    representation: CompanionRepresentation | undefined,
    followsMotionSpeed = true,
  ): readonly PetAnimationPreview[] => {
    if (!representation) return [];
    if (representation.format === "motion") {
      if (pet.format !== "motion") return [];
      return representation.variants.flatMap((variant) => {
        const clipId = representativeClip(pet.metadata, variant.animation);
        if (!clipId) return [];
        return [{
          format: "motion" as const,
          petId,
          clipId,
          playbackRate: pet.metadata.clips[clipId]?.playbackRate ?? 1,
          followsMotionSpeed,
          posterUrl: petAnimationPosterUrl(petId, clipId),
        }];
      });
    }
    if (representation.kind === "activity") {
      return [];
    }
    if (representation.animation === "idle") return [{ format: "classic-sprite", state: "idle" }];
    if (representation.animation === "running-right") return [{ format: "classic-sprite", state: "walk-right" }];
    return [{ format: "classic-sprite", state: "walk-left" }];
  };

  const add = (
    group: PetAnimationGroup,
    id: string,
    subject: PetAnimationSubject,
    variants: readonly PetAnimationPreview[],
  ): void => {
    if (variants.length === 0) {
      entries.push({ id, group, subject, variant: 1, variantCount: 1, preview: null });
      return;
    }
    variants.forEach((preview, index) => {
      entries.push({
        id: variants.length === 1 ? id : `${id}:${index + 1}`,
        group,
        subject,
        variant: index + 1,
        variantCount: variants.length,
        preview,
      });
    });
  };

  add("idle", "state:idle", { kind: "state", state: "idle" }, previews(appearance.states.idle, false));
  add("movement", "movement:right", { kind: "movement", direction: "right" }, previews(appearance.movement.right));
  add("movement", "movement:left", { kind: "movement", direction: "left" }, previews(appearance.movement.left));
  add("click", "action:greet", { kind: "action", action: "greet" }, previews(appearance.actions.greet));
  for (const action of reactionActions) {
    add("reactions", `action:${action}`, { kind: "action", action }, previews(appearance.actions[action]));
  }
  for (const action of careActions) {
    const representation = appearance.actions[action];
    if (representation) {
      add("reactions", `action:${action}`, { kind: "action", action }, previews(representation));
    }
  }
  if (appearance.held) {
    add("movement", "held", { kind: "held" }, previews(appearance.held));
  }
  for (const state of busyStates) {
    const followsMotionSpeed = state === "speaking";
    add("busy", `state:${state}`, { kind: "state", state }, previews(appearance.states[state], followsMotionSpeed));
  }

  if (pet.format === "classic") {
    for (const { state, group } of classicReactions) {
      add(group, `classic:${state}`, { kind: "classic-reaction", state }, [{ format: "classic-sprite", state }]);
    }
  }

  for (const activity of pet.metadata.activities ?? []) {
    const representation = appearance.actions[`pet:${petId}:${activity.id}`];
    const subject: PetAnimationSubject = { kind: "trick", activityId: activity.id, displayName: activity.displayName };
    if (representation?.format === "classic" && representation.kind === "activity") {
      const url = `openpets-installed://activity/${encodeURIComponent(petId)}/${encodeURIComponent(activity.id)}/${encodeURIComponent(outfitId)}`;
      add("tricks", `trick:${activity.id}`, subject, [{
        format: "classic-activity",
        url,
        frameCount: representation.activity.frameCount,
        fps: representation.activity.fps,
      }]);
    } else {
      add("tricks", `trick:${activity.id}`, subject, previews(representation));
    }
  }

  if (appearance.fetch) {
    add("games", "fetch", { kind: "fetch" }, previews({ format: "motion", variants: [{ animation: appearance.fetch.carryRight }] }));
  }

  return { petId, format: pet.format, outfitId, entries };
}

/** The clip that best represents an animation: its loop or its main one-shot clip. */
function representativeClip(metadata: MotionPetMetadata, animationId: string): string | null {
  const animation = metadata.animations[animationId];
  if (!animation) return null;
  const clipId = animation.play === "loop" ? animation.loop : animation.clip;
  return metadata.clips[clipId] ? clipId : null;
}
