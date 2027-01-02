import type {
  CatalogMotionCapabilities,
  CatalogMotionPreviewClip,
  CatalogPetRarity,
} from "@open-pets/pet-format/catalog-validation";
import type { MotionUnlockState } from "@open-pets/pet-format/motion-unlocks";
import type {
  ControlCenterApi,
  ControlCenterSettingsStateSnapshot,
} from "../../../ipc/control-center-ipc-contract.js";
import type { CatalogPetInsights } from "../../../pets/pet-insights-snapshot.js";
import type { PersistedPetRating } from "../../../pets/pet-rating-contract.js";
import type { CompanionRecord, CompanionSnapshot } from "../../../state/companion-state.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import type { PetMakeover } from "../studio/pet-makeover.js";

export type PetDetailTranslate = (key: string, vars?: Record<string, string | number>) => string;
export type PetTab = "animations" | "outfits" | "accessories" | "personality" | "behavior";

/** The pet facts this page shows; a subset of the Pets view's entry. */
export interface PetDetailPet {
  readonly id: string;
  readonly displayName: string;
  readonly description?: string;
  readonly preview?: string;
  readonly previewClip?: string;
  readonly previewClips?: readonly CatalogMotionPreviewClip[];
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly format?: "classic" | "motion";
  /** An installed pet drawn live from a 3D model. */
  readonly is3d?: boolean;
  readonly isPixel?: boolean;
  readonly changedAt?: number;
  readonly previewFormat?: "image" | "atlas";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly zipBytes?: number;
  readonly wardrobeZip?: string;
  readonly motionCapabilities?: CatalogMotionCapabilities;
  readonly rarity?: CatalogPetRarity;
  readonly edition?: string;
  readonly unlockState?: MotionUnlockState;
  readonly original?: boolean;
  readonly author?: string;
  readonly stats?: CatalogPetInsights | null;
  readonly favorited?: boolean;
  readonly featured?: boolean;
  readonly userRating?: PersistedPetRating | null;
  readonly zip?: string;
  readonly installedZip?: string;
  readonly sourceKind?: "installed" | "catalog" | "community";
  /** The Studio project of a pet made in Studio. */
  readonly communityId?: string;
  readonly capabilities?: { readonly outfits: boolean };
  readonly installed?: boolean;
  /** The outfit an installed pet is set to wear. */
  readonly outfitId?: string;
  readonly builtIn?: boolean;
  readonly protected?: boolean;
  readonly broken?: boolean;
  readonly brokenReason?: string;
  readonly requiresOpenPetsVersion?: string;
}

/** What the user can make from this pet in Studio. */
export interface PetStudioActions {
  readonly makeover: PetMakeover;
  /** Null when the pet cannot get outfits. */
  readonly onNewOutfit: (() => void) | null;
  /** Null when the pet cannot be remixed. */
  readonly onRemix: (() => void) | null;
  readonly onOpenOutfit: (outfitProjectId: string) => void;
}

/** The slice of Control Center settings read to match Motion preview speed. */
export type MotionSpeedSettings = Pick<
  ControlCenterSettingsStateSnapshot,
  "preferences" | "motionPlaybackSpeedOptions"
>;

export type PetDetailApi = Pick<
  ControlCenterApi,
  | "getPetAnimations"
  | "getPetAnimationClip"
  | "getSettingsState"
  | "getPetActivities"
  | "setPetActivityEnabled"
  | "playPetActivity"
  | "getPetModelFacts"
  | "getPetModel"
  | "updatePetAccessory"
  | "onPetAccessoriesChanged"
  | "getProviderProfiles"
  | "getUsageProgress"
> & {
  readonly updatePersonality: (
    companionId: string,
    personality: Omit<CompanionRecord["personality"], "petName">,
  ) => Promise<CompanionSnapshot>;
};
