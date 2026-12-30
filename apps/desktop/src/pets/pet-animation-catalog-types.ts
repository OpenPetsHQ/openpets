import type { CompanionCoreActionId, CompanionState } from "@open-pets/plugin-sdk/companion";

/** How the Control Center groups a pet's animations for people, not for the runtime. */
export type PetAnimationGroup = "idle" | "movement" | "click" | "reactions" | "busy" | "tricks" | "games";

/** The animations every Classic sheet has, one per row. */
export type ClassicSpriteState =
  | "idle"
  | "walk-right"
  | "walk-left"
  | "running"
  | "wave"
  | "happy"
  | "failed"
  | "waiting"
  | "thinking";

/** What a Classic pet plays while a coding agent works, rather than for a companion state or action. */
export type ClassicReactionState = Exclude<ClassicSpriteState, "idle" | "walk-right" | "walk-left">;

export type PetAnimationPreview =
  | {
      readonly format: "motion";
      readonly petId: string;
      /** Declared clip id; its bytes are read through the Control Center clip IPC. */
      readonly clipId: string;
      /** Authored clip rate; previews multiply it by the user's Motion speed when `followsMotionSpeed`. */
      readonly playbackRate: number;
      /** False for breathing, sleeping and held poses, which keep their own pace on the desktop too. */
      readonly followsMotionSpeed: boolean;
      /** Static first frame for tiles that only animate on hover. */
      readonly posterUrl: string;
    }
  | { readonly format: "classic-sprite"; readonly state: ClassicSpriteState }
  | { readonly format: "classic-activity"; readonly url: string; readonly frameCount: number; readonly fps: number };

export type PetAnimationSubject =
  | { readonly kind: "state"; readonly state: CompanionState }
  | { readonly kind: "action"; readonly action: CompanionCoreActionId }
  | { readonly kind: "movement"; readonly direction: "left" | "right" }
  | { readonly kind: "classic-reaction"; readonly state: ClassicReactionState }
  | { readonly kind: "trick"; readonly activityId: string; readonly displayName: string }
  | { readonly kind: "fetch" }
  | { readonly kind: "held" };

export interface PetAnimationEntry {
  /** Stable within one catalog; used as a React key and selection id. */
  readonly id: string;
  readonly group: PetAnimationGroup;
  readonly subject: PetAnimationSubject;
  /** 1-based variant number when a subject has several authored animations. */
  readonly variant: number;
  readonly variantCount: number;
  /** Null when the pet has no artwork for this subject in the shown outfit. */
  readonly preview: PetAnimationPreview | null;
}

/** Clone-safe Control Center projection of one installed pet's animations in one outfit. */
export interface PetAnimationCatalog {
  readonly petId: string;
  readonly format: "classic" | "motion";
  readonly outfitId: string;
  readonly entries: readonly PetAnimationEntry[];
}
