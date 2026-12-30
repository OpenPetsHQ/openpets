import type { PetSpriteLayout } from "../pet-preview-state.js";

/** A pet the user can put in a post or on their profile. */
export interface ComposerPetOption {
  readonly id: string;
  readonly displayName: string;
  readonly source: "catalog" | "community";
  readonly picture: ComposerPetPicture;
}

/** What `PetPreviewCard` needs to draw an installed pet. */
export interface ComposerPetPicture {
  readonly src: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly previewFormat?: "image" | "atlas";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
}
