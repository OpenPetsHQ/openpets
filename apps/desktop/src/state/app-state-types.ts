import type {
  PetAssistantPersonality,
  PetAssistantPersonalityPatch,
} from "../assistant/pet-assistant-personality.js";
import type { LocalePreference } from "../i18n/catalog.js";
import type { OpenPetsReaction } from "../ipc/local-ipc-protocol.js";
import type { DefaultPetPosition } from "../pets/default-pet-position-state.js";
import type { PersistedPetRating } from "../pets/pet-rating-contract.js";
import type {
  AppUpdateChannel,
  AppearanceTheme,
  BubbleDurationScaleValue,
  BubbleScaleValue,
  BubbleTextScaleValue,
  BubbleTheme,
  HudScaleValue,
  MotionPlaybackSpeedValue,
  PetLiveliness,
  PetButtonsPosition,
  PetButtonsSize,
  WaitingAnimationDurationMs,
} from "./app-state-core.js";
import type { BubbleAccent, BubbleFont, BubbleStyle } from "./bubble-look-core.js";
import type { CompanionSnapshot } from "./companion-state.js";
import type {
  CatalogMotionOutfitMeta,
  CatalogPetRarity,
} from "@open-pets/pet-format/catalog-validation";
import type { MotionUnlockedRecord } from "@open-pets/pet-format/motion-unlocks";
import type { PetAccessoryPreferences } from "@open-pets/pet-format/accessories";
import type { PetWardrobePreferences } from "@open-pets/pet-format/wardrobe";

/** Made in OpenPets Studio, by the user or by another creator. */
export interface StudioPetSource {
  readonly kind: "studio";
  readonly projectId: string;
  /** Which version of the project's pictures is installed; unknown for pets added from elsewhere. */
  readonly atlasVersion?: number;
  /** The Studio outfits installed with it, as `listOutfitVersions` names them. */
  readonly outfitVersions?: readonly string[];
}

export interface InstalledPetState {
  readonly id: string;
  readonly displayName: string;
  readonly description?: string;
  readonly builtIn: boolean;
  readonly protected: boolean;
  readonly installed: boolean;
  readonly source?: {
    readonly kind?: "catalog";
    readonly catalogVersion: 2;
    readonly zip: string;
    readonly preview: string;
    readonly revision?: number;
    readonly zipSha256?: string;
  } | {
    readonly kind: "codex";
    readonly path: string;
  } | StudioPetSource | {
    readonly kind: "team";
    readonly organizationId: string;
    readonly itemId: string;
    readonly artifactVersionId: string;
    readonly releaseId: string;
  };
  readonly broken?: boolean;
  readonly brokenReason?: string;
}

export type TeamPetOwnership = Extract<
  NonNullable<InstalledPetState["source"]>,
  { readonly kind: "team" }
>;

export interface PersistedMotionUnlockedRecord extends MotionUnlockedRecord {
  /** Optional Studio account ID that earned/claimed a Studio-gated unlock. */
  readonly accountId?: string;
}

export interface PersistedMotionProgress {
  readonly fetchRounds: number;
  readonly unlockedRecords?: Readonly<Record<string, MotionUnlockedRecord>>;
  /** Per-Studio-account unlock records keyed by accountId -> targetKey so accounts never overwrite each other. */
  readonly accountUnlockedRecords?: Readonly<Record<string, Readonly<Record<string, MotionUnlockedRecord>>>>;
}

export interface CachedMotionCatalogMeta {
  readonly rarity?: CatalogPetRarity;
  readonly edition?: string;
  readonly outfits?: readonly CatalogMotionOutfitMeta[];
}

export interface OpenPetsStateV1 {
  readonly version: 5;
  readonly companions: CompanionSnapshot;
  readonly preferences: {
    readonly defaultPetId: string;
    readonly openDefaultPetOnLaunch: boolean;
    readonly locale: LocalePreference;
    readonly appearanceTheme: AppearanceTheme;
    readonly speechBubblesEnabled: boolean;
    readonly petScale: number;
    readonly hudScale: number;
    /** Scale of transient speech bubbles; capped at render time so the bubble stays inside the pet window. */
    readonly bubbleScale: BubbleScaleValue;
    /** Multiplier for how long transient speech bubbles stay visible. */
    readonly bubbleDurationScale: BubbleDurationScaleValue;
    readonly motionPlaybackSpeed: MotionPlaybackSpeedValue;
    /** How often idle pets change pose or do a trick by themselves. */
    readonly petLiveliness: PetLiveliness;
    /** Color scheme of transient speech bubbles; "system" follows the desktop's dark mode. */
    readonly bubbleTheme: BubbleTheme;
    /** Text size inside speech bubbles; the pinned HUD is sized by hudScale instead. */
    readonly bubbleTextScale: BubbleTextScaleValue;
    /** Default bubble look, used by every companion without a `bubbleLook` of its own. */
    readonly bubbleStyle: BubbleStyle;
    readonly bubbleAccent: BubbleAccent;
    readonly bubbleFont: BubbleFont;
    readonly waitingAnimationDurationMs: WaitingAnimationDurationMs;
    /** Whether idle V2 pets follow the global cursor. Defaults to true. */
    readonly idleCursorGazeEnabled: boolean;
    /** Whether pets doze off, answer petting, and show cartoon signs. Defaults to true. */
    readonly petFeelingsEnabled: boolean;
    readonly onboardingCompleted: boolean;
    readonly claudeCommandPath?: string;
    readonly nodeCommandPath?: string;
    readonly opencodeCommandPath?: string;
    readonly openclawCommandPath?: string;
    /** Ordered pool of pet IDs for sequential session assignment. Slot 0 is the primary pet.
     * When set (non-empty), no-pet sessions claim the next available slot before falling back to random.
     * Undefined / empty = legacy shared-default behaviour unchanged. */
    readonly petPoolOrder?: readonly string[];
    /** Master toggle for the ordered pet-pool assignment feature. When false,
     * the pool is ignored entirely and no-pet sessions use the legacy shared default pet,
     * even if petPoolOrder is configured. Defaults to true. Platform-independent
     * (works on macOS/Windows/Linux). */
    readonly petPoolEnabled: boolean;
    /** Global toggle for window-confinement. When true (default), session-bound pets are
     * confined to their terminal window. When false, all pets free-roam regardless of
     * whether a terminal window is tracked. Platform-independent. */
    readonly petConfinementEnabled: boolean;
    /** Global toggle for cross-display roaming. When true, pets may move
     * freely across all displays. When false, pets are confined to a single display.
     * Defaults to false.
     * Platform-independent kill-switch for the cross-display feature. */
    readonly petCrossDisplayEnabled: boolean;
    /** Host-level gravity toggle. When true, pets fall with physics on every registered
     * pet (default + agent). When false (default), no gravity is applied — the
     * Walkabout plugin's per-session physics path governs gravity instead. */
    readonly petGravityEnabled: boolean;
    /** 0–1: how much fall speed a pet keeps after landing (thrown or falling). */
    readonly petBounciness: number;
    /** 0–1: how much sideways speed a thrown pet sheds each time it lands. */
    readonly petFloorFriction: number;
    /** Owner-authored communication preferences for the host Pet Assistant. */
    readonly personality: PetAssistantPersonality;
    /** Canonical Electron accelerator used to start the bounded Talk session. */
    readonly voiceAssistantShortcut: string;
    /** Opaque browser-scoped microphone device id used by future voice operations. */
    readonly preferredVoiceInputDeviceId: string | null;
    /** Opaque browser-scoped output device id reserved for future controllable audio paths. */
    readonly preferredVoiceOutputDeviceId: string | null;
    /** Canonical Electron accelerator that toggles the compact pet chat composer; empty disables it. */
    readonly chatShortcut: string;
    /** Canonical Electron accelerator that hides/shows the default pet; empty disables it. */
    readonly petToggleShortcut: string;
    /** Show the chat launcher button on the default pet. */
    readonly showChatButton: boolean;
    /** Show the talk (voice) button on the default pet. */
    readonly showTalkButton: boolean;
    /** Which top corner of the pet the assistant buttons sit in. */
    readonly petButtonsPosition: PetButtonsPosition;
    /** Render size of the assistant buttons. */
    readonly petButtonsSize: PetButtonsSize;
    /** Per-pet horizontal flip (mirroring) state. Persisted per pet ID. */
    readonly petHorizontalFlip?: Readonly<Record<string, boolean>>;
    /** Ordered list of pet IDs the user pinned to the desktop. Pinned pets are owned by
     * the user, not by a session: they keep their window until unpinned, and they are
     * never bound to a lease. Undefined / empty keeps the legacy single-pet behaviour.
     * Eligibility follows the pet pool (installed, non-broken, not built-in, not the
     * current default pet), so the same pet is never rendered twice. */
    readonly pinnedPets?: readonly string[];
    /** Last known window position per pinned pet ID, restored when the app restarts. */
    readonly pinnedPetPositions?: Readonly<Record<string, DefaultPetPosition>>;
    /** Per-pet wardrobe choices ("always wear" outfit, user-edited schedule). Absent = the
     * pet's own schedule, so pets without a wardrobe and existing users are unaffected. */
    readonly petWardrobePreferences?: PetWardrobePreferences;
    readonly petAccessoryPreferences?: PetAccessoryPreferences;
    /** Explicitly enabled native idle activities per pet. Absent means none. */
    readonly enabledPetActivityIds?: Readonly<Record<string, readonly string[]>>;
    /** Pet IDs the user hearted / saved as favorites in Control Center. */
    readonly favoritePetIds?: readonly string[];
    /** Per-pet paw ratings (1-5) submitted from Control Center. */
    readonly petRatings?: Readonly<Record<string, PersistedPetRating>>;
    /** Local Motion unlock counters and provenance records (offline-safe). */
    readonly motionProgress?: PersistedMotionProgress;
    /** Cached catalog rarity/edition/outfit metadata per installed Motion pet for offline views. */
    readonly installedPetCatalogMeta?: Readonly<Record<string, CachedMotionCatalogMeta>>;
    /** Stable random device token hashed server-side when syncing anonymous desktop hearts. */
    readonly insightsDeviceId?: string;
    /** Optional display name remembered locally for Control Center Feedback submissions. */
    readonly feedbackDisplayName?: string;
    /** Newest app version whose Control Center "What's new" entries were dismissed.
     * Absent = an upgrade from a version that predates the dialog; fresh installs
     * record the running version on first launch so they never see it. */
    readonly lastSeenWhatsNewVersion?: string;
    /** Auto-download eligible desktop app updates in the background and install on quit. */
    readonly autoUpdateApp: boolean;
    /** Auto-apply marketplace plugin updates in the background when permissions do not expand. */
    readonly autoUpdatePlugins: boolean;
    /** Auto-apply verified catalog pet updates in the background. */
    readonly autoUpdatePets: boolean;
    /** Release channel for desktop app updates ("stable" or "beta"). */
    readonly appUpdateChannel: AppUpdateChannel;
  };
  readonly pets: {
    readonly installed: readonly InstalledPetState[];
  };
  readonly activity: OpenPetsActivityState;
}

/** Local dashboard activity counters (not remote telemetry). */
export interface OpenPetsActivityState {
  readonly messagesSent: number;
  readonly reactionsSent: number;
  readonly reactionCounts: Record<OpenPetsReaction, number>;
  readonly perPetActivityCounts: Record<string, number>;
  readonly lastActivityAt?: number;
}

export type OpenPetsActivityRecord =
  | { readonly kind: "say"; readonly reaction?: OpenPetsReaction; readonly petId?: string; readonly surface?: "default" | "agent" }
  | { readonly kind: "react"; readonly reaction: OpenPetsReaction; readonly petId?: string; readonly surface?: "default" | "agent" };

export type OpenPetsPreferencePatch = Omit<Partial<OpenPetsStateV1["preferences"]>, "personality"> & {
  readonly personality?: PetAssistantPersonalityPatch;
};
