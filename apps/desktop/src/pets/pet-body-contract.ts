import type {
  MotionContextReaction,
  MotionEventReaction,
  MotionPetMetadata,
  VerifiedMotionClip,
} from "@open-pets/pet-format/motion";
import type { CompanionActionId, CompanionState } from "@open-pets/plugin-sdk/companion";

/** Why a pet shows a few hearts at once. Rubbing draws its own, one stroke at a time. */
export type PetHeartsReason = "fed" | "petted" | "welcome";

/** What the pet shows above its head beyond sleeping, which `semanticState` already says. */
export interface PetFeelings {
  /** An agent is stuck until the user looks. */
  readonly needsYou: boolean;
  readonly hearts?: {
    readonly id: string;
    readonly reason: PetHeartsReason;
  };
}

/** Semantic intent is independent of bubble lifetime and artwork timing. */
export interface PetBodyInput {
  readonly epoch: string;
  readonly revision: number;
  readonly context: MotionContextReaction | "idle";
  readonly semanticState?: CompanionState | null;
  readonly classicRevision?: string;
  readonly fetchAction?: {
    readonly id: string;
    readonly stage: "chaseLeft" | "chaseRight" | "pickup" | "carryLeft" | "carryRight" | "release";
    /** Whole loops a walk plays between its intro and outro. */
    readonly passes?: number;
    readonly snapshotId: string;
    readonly presentationId: string;
    readonly outfitId: string;
  };
  readonly semanticAction?: {
    readonly id: string;
    readonly actionId: CompanionActionId;
    readonly snapshotId: string;
    readonly presentationId: string;
    readonly outfitId: string;
  } & ({ readonly format: "motion" } | {
    readonly format: "classic";
    readonly imageUrl: string;
    readonly frameCount: number;
    readonly fps: number;
    readonly scale: number;
  });
  readonly event?: {
    readonly id: string;
    readonly reaction: MotionEventReaction;
  };
  /** Absent while the user has cartoon effects turned off. */
  readonly feelings?: PetFeelings;
  readonly paused: boolean;
  readonly suspended: boolean;
}

/** Immutable, validated artwork retained until renderer commitment or teardown. */
export interface MotionBodyDescriptor {
  readonly snapshotId: string;
  readonly metadata: MotionPetMetadata;
  readonly urls: Readonly<Record<string, string>>;
  readonly ballUrls?: Readonly<Record<string, string>>;
  /** Present for 3D pets. */
  readonly modelUrl?: string;
  readonly verifiedClips: Readonly<Record<string, VerifiedMotionClip>>;
}

export interface MotionAppearance {
  readonly assets: MotionBodyDescriptor;
  readonly outfitId: string;
  readonly presentationId: string;
  readonly reason: "initial" | "manual" | "scheduled" | "replacement";
}

export interface PetBodySnapshot {
  readonly input: PetBodyInput;
  readonly motion: MotionAppearance | null;
}

/** Current semantic input and first-frame-committed Motion activity target. */
export interface MotionActivityBodyState {
  readonly input: PetBodyInput;
  readonly committed: MotionAppearance | null;
  readonly appearancePending: boolean;
}

export interface PetBodyResult {
  readonly epoch: string;
  readonly snapshotId: string;
  readonly presentationId: string;
  readonly outfitId: string;
  readonly playbackId: number;
  readonly intentId?: string;
  readonly outcome: "started" | "completed" | "cancelled" | "failed" | "deferred";
}

export const petBodyChannels = {
  ready: "openpets:pet-body-ready",
  state: "openpets:pet-body-state",
  result: "openpets:pet-body-result",
  preference: "openpets:pet-motion-preference",
} as const;
