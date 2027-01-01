import type { CompanionActionId, CompanionCapabilities, CompanionState } from "@open-pets/plugin-sdk/companion";
import { resolvePetActivityAnimation, type PetActivityAnimation } from "./activities.js";
import { getMotionOutfitBindings, hasCompanionBindings, resolveMotionActivityAnimation, type MotionFetch, type MotionVariant } from "./motion.js";
import type { PetPackage } from "./package-types.js";
import { defaultOutfitId } from "./wardrobe.js";

export type CompanionRepresentation =
  | { readonly format: "motion"; readonly variants: readonly MotionVariant[] }
  | { readonly format: "classic"; readonly kind: "sprite"; readonly animation: "idle" | "running-left" | "running-right" }
  | { readonly format: "classic"; readonly kind: "activity"; readonly activity: PetActivityAnimation };

export interface ResolvedCompanionAppearance {
  readonly capabilities: Extract<CompanionCapabilities, { available: true }>;
  readonly states: Partial<Record<CompanionState, CompanionRepresentation>>;
  readonly actions: Partial<Record<CompanionActionId, CompanionRepresentation>>;
  readonly movement: { readonly left: CompanionRepresentation; readonly right: CompanionRepresentation };
  readonly fetch?: MotionFetch;
  /** Host-owned drag representation; never a plugin-visible capability. */
  readonly held?: CompanionRepresentation;
}

/** Resolve only validated metadata and the appearance already committed by its owner. */
export function resolveCompanionAppearance(input: {
  readonly package: PetPackage;
  readonly outfitId: string;
  readonly companionId: string;
  readonly appearanceRevision: string;
}): ResolvedCompanionAppearance {
  const states: Partial<Record<CompanionState, CompanionRepresentation>> = {};
  const actions: Partial<Record<CompanionActionId, CompanionRepresentation>> = {};
  let movement: ResolvedCompanionAppearance["movement"];
  let fetch: MotionFetch | undefined;
  let held: CompanionRepresentation | undefined;
  const pet = input.package;
  if (pet.format === "classic") {
    if (input.outfitId !== defaultOutfitId && !pet.metadata.wardrobe?.outfits.some((outfit) => outfit.id === input.outfitId)) {
      throw new Error(`Unknown Classic outfit: ${input.outfitId}`);
    }
    states.idle = { format: "classic", kind: "sprite", animation: "idle" };
    movement = {
      left: { format: "classic", kind: "sprite", animation: "running-left" },
      right: { format: "classic", kind: "sprite", animation: "running-right" },
    };
    for (const activity of pet.metadata.activities ?? []) {
      const representation = resolvePetActivityAnimation(activity, input.outfitId);
      if (representation) {
        const id: CompanionActionId = `pet:${pet.metadata.id}:${activity.id}`;
        actions[id] = { format: "classic", kind: "activity", activity: representation };
      }
    }
  } else {
    const bindings = getMotionOutfitBindings(pet.metadata, input.outfitId);
    fetch = hasCompanionBindings(pet.metadata.version) && bindings.fetch ? structuredClone(bindings.fetch) : undefined;
    const motion = (variants: readonly MotionVariant[]): CompanionRepresentation => ({ format: "motion", variants });
    held = hasCompanionBindings(pet.metadata.version) && bindings.held ? motion([{ animation: bindings.held }]) : undefined;
    states.idle = motion(bindings.idle);
    movement = {
      left: motion([{ animation: bindings.movement.left }]),
      right: motion([{ animation: bindings.movement.right }]),
    };
    for (const activity of pet.metadata.activities ?? []) {
      const representation = resolveMotionActivityAnimation(activity, input.outfitId);
      if (representation) {
        const id: CompanionActionId = `pet:${pet.metadata.id}:${activity.id}`;
        actions[id] = motion([{ animation: representation.animation }]);
      }
    }
    if (pet.metadata.version === 1) {
      const legacyEvents = {
        greet: bindings.events?.waving,
        acknowledge: bindings.events?.success,
        error: bindings.events?.error,
        celebrate: bindings.events?.celebrating,
      } as const;
      for (const [id, variants] of Object.entries(legacyEvents)) {
        if (variants) actions[id as CompanionActionId] = motion(variants);
      }
    } else {
      for (const [state, variants] of Object.entries(bindings.states ?? {})) {
        if (variants) states[state as CompanionState] = motion(variants);
      }
      for (const [id, variants] of Object.entries(bindings.actions ?? {})) {
        if (variants) actions[id as CompanionActionId] = motion(variants);
      }
    }
  }
  return {
    states,
    actions,
    movement,
    ...(fetch ? { fetch } : {}),
    ...(held ? { held } : {}),
    capabilities: {
      available: true,
      companionId: input.companionId,
      appearanceRevision: input.appearanceRevision,
      states: Object.keys(states) as CompanionState[],
      actions: Object.keys(actions) as CompanionActionId[],
      movement: { left: true, right: true },
    },
  };
}
