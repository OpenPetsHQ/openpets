import {
  STUDIO_PROJECT_LIMITS,
  type StudioOutfitTarget,
  type StudioProjectOutfit,
  type StudioProjectSummary,
  type StudioRemixSource,
} from "../../../studio/studio-billing-contract.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import type { PetTone } from "../pets/pet-tone.js";

/** The facts about a pet that decide what Studio can make from it. */
export interface MakeoverPet {
  readonly id: string;
  readonly format?: "classic" | "motion";
  readonly sourceKind?: "installed" | "catalog" | "community";
  readonly communityId?: string;
  /** Set for a pet installed from the catalog, and only for those. */
  readonly installedZip?: string;
  /** Public numbers; a Studio pet has them once it is shared. */
  readonly stats?: unknown;
}

export interface PetMakeover {
  /** The user's own Studio project of this pet, or of their copy of it. */
  readonly project: StudioProjectSummary | null;
  /** Where a new outfit goes; null when this pet cannot get one. */
  readonly outfitTarget: StudioOutfitTarget | null;
  /** What a new pet based on this one starts from; null when it cannot be remixed. */
  readonly remixSource: StudioRemixSource | null;
}

export const nothingToMake: PetMakeover = { project: null, outfitTarget: null, remixSource: null };

/** An own pet can be dressed once it is finished, while there is room for another outfit. */
export function canAddOutfit(project: StudioProjectSummary): boolean {
  return project.status === "ready"
    && project.kind === "classic"
    && project.outfitOf === null
    && project.outfits.length < STUDIO_PROJECT_LIMITS.maxOutfits;
}

/**
 * What Studio can make from a pet, wherever it is shown. The user's own pets
 * get outfits. Official pets get them through the user's own free copy, and can
 * be remixed. Someone else's pet can only be remixed. Studio draws Classic pets,
 * so Motion pets get neither.
 */
export function describePetMakeover(pet: MakeoverPet, projects: readonly StudioProjectSummary[]): PetMakeover {
  if (pet.format === "motion") return nothingToMake;

  if (pet.communityId) {
    const own = projects.find((project) => project.id === pet.communityId);
    if (own) {
      return {
        project: own,
        outfitTarget: canAddOutfit(own) ? { kind: "project", id: own.id } : null,
        remixSource: null,
      };
    }
    // Nobody can start from a pet that is not shared; not even its maker, who is signed out here.
    return pet.stats
      ? { ...nothingToMake, remixSource: { kind: "community", id: pet.communityId } }
      : nothingToMake;
  }

  const isOfficial = pet.sourceKind === "catalog" || pet.installedZip !== undefined;
  if (!isOfficial) return nothingToMake;

  const copy = projects.find((project) => project.galleryPetId === pet.id && project.status === "ready") ?? null;
  let outfitTarget: StudioOutfitTarget | null = { kind: "gallery", id: pet.id };
  if (copy) {
    outfitTarget = canAddOutfit(copy) ? { kind: "project", id: copy.id } : null;
  }
  return { project: copy, outfitTarget, remixSource: { kind: "gallery", id: pet.id } };
}

/** The outfits Studio has for a pet that the installed pet cannot wear yet. */
export function listOutfitsToAdd(
  project: StudioProjectSummary | null,
  installedOutfitIds: ReadonlySet<string>,
): readonly StudioProjectOutfit[] {
  return project?.outfits.filter((outfit) => !installedOutfitIds.has(outfit.id)) ?? [];
}

/** After a request for an outfit got no answer: the outfit it started anyway, if it did. */
export function findCreatedOutfit(
  latest: readonly StudioProjectSummary[],
  known: readonly StudioProjectSummary[],
  name: string,
): { readonly pet: StudioProjectSummary; readonly outfitProjectId: string } | null {
  const knownIds = new Set(known.flatMap((pet) => pet.outfits.map((outfit) => outfit.projectId)));
  for (const pet of latest) {
    const created = pet.outfits.find((outfit) => outfit.name === name && !knownIds.has(outfit.projectId));
    if (created) return { pet, outfitProjectId: created.projectId };
  }
  return null;
}

/** Stands in for a description the maker did not write; Studio gets the pet's picture either way. */
const PICTURED_PET = "The same pet as in the reference picture";

/**
 * The description of a remixed pet. Studio draws from the whole description, so
 * the change alone would lose the pet it starts from.
 */
export function describeRemix(original: string, change: string): string {
  const base = original.trim().replace(/[\s.]+$/, "");
  const wanted = change.trim();
  if (!wanted) return base.slice(0, STUDIO_PROJECT_LIMITS.maxConcept);
  const ending = `. What is different: ${wanted}`;
  const room = Math.max(0, STUDIO_PROJECT_LIMITS.maxConcept - ending.length);
  return `${(base || PICTURED_PET).slice(0, room)}${ending}`.slice(0, STUDIO_PROJECT_LIMITS.maxConcept);
}

/** What `SpriteFrame` needs to draw the pet a dialog is about. */
export interface MakeoverPicture {
  readonly src: string | undefined;
  readonly spriteLayout?: PetSpriteLayout;
  readonly tone: PetTone;
}

export interface NewOutfitRequest {
  readonly kind: "outfit";
  readonly target: StudioOutfitTarget;
  readonly petName: string;
  readonly picture: MakeoverPicture;
}

export interface RemixRequest {
  readonly kind: "remix";
  readonly source: StudioRemixSource;
  readonly petName: string;
  readonly picture: MakeoverPicture;
  readonly description: string;
}

export type PetMakeoverRequest = NewOutfitRequest | RemixRequest;
