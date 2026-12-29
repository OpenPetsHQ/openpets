/** Turns pets shared in the Studio Community into Get pets entries. */

import type { CatalogPetInsights } from "../../../pets/pet-insights-snapshot.js";
import type { FeedCommunityPet } from "../../../studio/studio-contract.js";
import { safePetImage } from "../components/PetSprite.js";
import { getCatalogPetSpriteLayout, type PetSpriteLayout } from "../pet-preview-state.js";

/** What Studio says about a shared pet; the same whether or not it is installed. */
export interface CommunityPetDetails {
  readonly communityId: string;
  readonly createdAt?: string;
  readonly featured?: boolean;
  readonly stats: CatalogPetInsights;
}

export interface CommunityPetArtwork {
  readonly preview?: string;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly capabilities: { readonly outfits: boolean; readonly activities: boolean; readonly gaze: boolean };
}

export function communityPetDetails(pet: FeedCommunityPet): CommunityPetDetails {
  const creator = pet.creator
    ? {
        id: pet.creator.username,
        name: pet.creator.name || pet.creator.username,
        url: `/studio/u/${encodeURIComponent(pet.creator.username)}`,
        avatarUrl: pet.creator.avatarUrl,
      }
    : null;
  return {
    communityId: pet.id,
    createdAt: pet.publishedAt > 0 ? new Date(pet.publishedAt * 1000).toISOString() : undefined,
    featured: pet.featured || undefined,
    stats: {
      downloads: pet.downloads,
      views: pet.views,
      hearts: pet.hearts,
      creator,
    },
  };
}

export function communityPetArtwork(pet: FeedCommunityPet): CommunityPetArtwork {
  const spritesheet = safePetImage(pet.atlasUrl ?? undefined);
  return {
    preview: safePetImage(pet.poseUrl ?? undefined) ?? spritesheet,
    spritesheet,
    // Studio always packages the sheet with the cursor-gaze rows.
    spriteLayout: getCatalogPetSpriteLayout(2),
    capabilities: { outfits: pet.outfits.length > 0, activities: false, gaze: true },
  };
}
