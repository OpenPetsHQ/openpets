import type {
  CatalogMotionOutfitMeta,
  CatalogMotionCapabilities,
  CatalogPetRarity,
  CatalogPetV2,
  CatalogV3SearchPet,
} from "@open-pets/pet-format/catalog-validation";
import type {
  MotionLocalProgress,
  MotionStudioProgress,
  MotionUnlockState,
} from "@open-pets/pet-format/motion-unlocks";
import type { CodexPetSpriteLayout } from "@open-pets/pet-format/sprite-layout";

import type { AppLauncherSnapshotEntry } from "../app-launcher/app-launcher-types.js";
import type {
  PetAssistantPersonalityPatch,
} from "../assistant/pet-assistant-personality.js";
import type { ControlCenterRouteTarget } from "../control-center/control-center-route.js";
import type {
  Locale,
  LocalePreference,
  Messages,
} from "../i18n/catalog.js";
import type {
  AgentProvisioningActivityItem,
  AiSetupCliInfo,
} from "../integrations/agent-provisioning-core.js";
import type { RemoteControlScope } from "../ipc/remote-control-protocol.js";
import type { LanMode, LanTopologyIssue } from "../lan/lan-contract.js";
import type { PetActivitiesSnapshot } from "../pets/pet-activities-types.js";
import type {
  PersistedPetRating,
  PetRatingDistribution,
  PetRatingSummary,
} from "../pets/pet-rating-contract.js";
import type { CatalogInsightsSnapshot, PetInsightsTarget } from "../pets/pet-insights-snapshot.js";
import type { PetAnimationCatalog } from "../pets/pet-animation-catalog-types.js";
import type {
  PetWardrobeSnapshot,
  PetWardrobeUpdate,
} from "../pets/pet-wardrobe-types.js";
import type { PetAccessoryChoice } from "@open-pets/pet-format/accessories";
import type { PetModelSnapshot } from "../pets/pet-accessories-types.js";
import type { OpenPetsSocialId } from "../shared/social-links.js";
import type {
  MarketplaceDetail,
  MarketplacePage,
  MarketplaceQuery,
} from "../plugins/plugin-marketplace-types.js";
import type { PluginOverview } from "../plugins/plugin-sdk-overview.js";
import type {
  PluginCommand,
  PluginMenuItem,
  PluginStatus,
} from "../plugins/plugin-sdk-types.js";
import type {
  PluginConfigField,
  PluginIcon,
  PluginPermission,
} from "../plugins/plugin-manifest-types.js";
import type {
  ProviderAdapter,
  ProviderAuth,
  ProviderHeader,
  ProviderHeaderPatch,
  ProviderPreset,
  ProviderProfile,
  ProviderRole,
} from "../providers/provider-contract.js";
import type {
  AppUpdateChannel,
  AppearanceTheme,
  BubbleDurationScaleValue,
  BubbleScaleValue,
  BubbleTheme,
  HudScaleValue,
  MotionPlaybackSpeedValue,
  PetLiveliness,
  PetButtonsPosition,
  PetButtonsSize,
  WaitingAnimationDurationMs,
} from "../state/app-state-core.js";
import type { BubbleAccent, BubbleFont, BubbleStyle } from "../state/bubble-look-core.js";
import type { InstalledPetState, OpenPetsStateV1 } from "../state/app-state-types.js";
import type {
  CompanionPatch,
  CompanionSnapshot,
} from "../state/companion-state.js";
import type {
  FeaturedPetTarget,
  FeedCommunityPet,
  FeedMoment,
  FeedPage,
  PetChoiceRound,
  PetChoiceSnapshot,
  ShareLinkTarget,
  StudioChallengeDetail,
  StudioChallengeEntry,
  StudioChallengeSort,
  StudioChallengesSnapshot,
  StudioComment,
  StudioCommentTargetKind,
  StudioCommentThread,
  StudioCreatorMomentsPage,
  StudioCreatorProfile,
  StudioEmailStartResult,
  StudioHeartResult,
  StudioHeartTargetKind,
  StudioLeaderboard,
  StudioLeaderboardId,
  StudioLeaderboardPeriod,
  StudioNotificationsPage,
  StudioProfilePreferencesInput,
  StudioReportTargetKind,
  StudioResult,
  StudioSessionSnapshot,
} from "../studio/studio-contract.js";
import type { SupportSnapshot } from "../support/support-contract.js";
import type { PostBackdropId, PostPoseId } from "../studio/post-picture.js";
import type { ProfileCoverTemplateId } from "../studio/profile-cover-templates.js";
import type {
  StagedStudioPhotoSummary,
  StudioActionCosts,
  StudioBillingConfirmResult,
  StudioBillingLinkEvent,
  StudioBillingPacksResult,
  StudioCreditPurchase,
  StudioCreditsSnapshot,
  StudioCreditsSummary,
  StudioEditedFrames,
  StudioFramePicks,
  StudioNewOutfit,
  StudioOutfitTarget,
  StudioProjectSummary,
  StudioRemixSource,
  StudioStyleId,
  StudioTakeRef,
} from "../studio/studio-billing-contract.js";
import type { StudioNewClip, StudioPetKind } from "../studio/studio-clips-contract.js";
import type { EarnSnapshot } from "../studio/earn-contract.js";
import type {
  ManagerCheckInSchedule,
  ManagerCheckInSubmission,
} from "../teams/manager-check-in-contract.js";
import type {
  AnnouncementActionSlot,
  AnnouncementDismissTarget,
  AnnouncementSnapshot,
} from "../updates/announcements-contract.js";
import type {
  FeedbackCategoryFilter,
  FeedbackComment,
  FeedbackCommentInput,
  FeedbackCreateInput,
  FeedbackDetailResult,
  FeedbackEditInput,
  FeedbackLanguageMode,
  FeedbackListQuery,
  FeedbackListResult,
  FeedbackPost,
  FeedbackProfileSnapshot,
  FeedbackReportInput,
  FeedbackResult,
  FeedbackSimilarItem,
  FeedbackVoteResult,
} from "../updates/feedback-contract.js";
import type { CreatorRequest } from "../creators/creator-request-contract.js";
import type { SiteRequestResult } from "../shared/site-request.js";
import type { TeamAccessRequest } from "../teams/team-access-request-contract.js";
import type { UpdateStatus } from "../updates/update-contract.js";
import type { UnifiedUpdateSnapshot } from "../updates/update-coordinator-core.js";
import type {
  VoiceDeviceAvailability,
  VoiceDeviceDescription,
  VoiceInputResolution,
  VoiceOutputResolution,
} from "../voice/voice-device-resolver.js";
import type { UsageProgress } from "../usage/usage-badges-core.js";

// ---------------------------------------------------------------------------
// Shared Control Center IPC wire types (zero Node or Electron imports)
// ---------------------------------------------------------------------------

export type ControlCenterFullscreenStatus =
  | "clear"
  | "fullscreen"
  | "unknown"
  | "unsupported";

export type ControlCenterGlobalShortcutSnapshot = {
  readonly accelerator: string;
  readonly status: "registered" | "conflict" | "unavailable" | "invalid";
  readonly reason?: string;
};

export type ControlCenterOptionItem = {
  readonly label: string;
  readonly value: number;
};

export type ControlCenterInstalledPet = InstalledPetState & {
  readonly format?: "classic" | "motion";
  readonly previewFormat?: "image" | "atlas";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly capabilities?: {
    readonly outfits: boolean;
    readonly activities: boolean;
    readonly gaze: boolean;
  };
  readonly motionCapabilities?: CatalogMotionCapabilities;
  /** Drawn live from a 3D model; such a pet's page can turn it around and dress it. */
  readonly is3d?: boolean;
  /** Drawn as pixel art. */
  readonly isPixel?: boolean;
  /** When a Motion or 3D pet's files were put in place; changes when it is installed again. */
  readonly changedAt?: number;
  readonly spriteLayout?: CodexPetSpriteLayout;
  /** The outfit the pet is set to wear now; absent for pets without a wardrobe. */
  readonly outfitId?: string;
  readonly rarity?: CatalogPetRarity;
  readonly edition?: string;
};

export type ControlCenterPetsStateSnapshot = {
  readonly preferences: {
    readonly defaultPetId: string;
    readonly favoritePetIds: readonly string[];
    readonly petRatings?: Readonly<Record<string, PersistedPetRating>>;
  };
  readonly pets: {
    readonly installed: readonly ControlCenterInstalledPet[];
    /** The pet that comes with the app, while the user has removed it; Get pets offers it again. */
    readonly removedBuiltIn?: ControlCenterInstalledPet;
  };
};

export type ControlCenterCatalogUiPet = CatalogPetV2 & {
  readonly requiresOpenPetsVersion?: string;
  readonly outfits?: readonly CatalogMotionOutfitMeta[];
};

export type ControlCenterCatalogState = {
  readonly source: "remote" | "fixture" | "error";
  readonly pets: readonly ControlCenterCatalogUiPet[];
  readonly motionPets?: readonly ControlCenterCatalogUiPet[];
  readonly generatedAt?: string;
  readonly error?: string;
  readonly fallbackReason?: string;
  readonly version?: 2 | 3;
  readonly total?: number;
  readonly categories?: readonly {
    readonly id: "western" | "asian";
    readonly label: string;
    readonly count: number;
  }[];
  readonly page?: number;
  readonly pageCount?: number;
  readonly supportsCategories?: boolean;
  readonly originalsCount?: number;
};

export type ControlCenterCatalogSearchState = {
  readonly source: "remote" | "error";
  readonly pets: readonly CatalogV3SearchPet[];
  readonly total?: number;
  readonly error?: string;
};

export type ControlCenterCatalogInsightsSnapshot = CatalogInsightsSnapshot;

export type ControlCenterMotionUnlockNotification = {
  readonly targetKey: string;
  readonly kind: "pet" | "outfit";
  readonly petId: string;
  readonly outfitId?: string;
  readonly displayName: string;
  readonly rarity?: CatalogPetRarity;
  readonly edition?: string;
};

export type ControlCenterMotionUnlocksSnapshot = {
  readonly localProgress: MotionLocalProgress;
  readonly studioProgress: MotionStudioProgress;
  readonly targets: Readonly<Record<string, MotionUnlockState>>;
  readonly newlyUnlocked: readonly ControlCenterMotionUnlockNotification[];
};

export type ControlCenterMotionUnlocksChangeEvent = {
  readonly newlyUnlocked: readonly ControlCenterMotionUnlockNotification[];
  readonly affectedInstalledPetIds: readonly string[];
};

export type ControlCenterPetInstallProgress = {
  readonly petId: string;
  readonly phase: "downloading" | "verifying" | "extracting";
  readonly receivedBytes?: number;
  readonly totalBytes?: number;
};

export type ControlCenterPrimaryFetchResult = {
  readonly started: boolean;
  readonly petId?: string;
  readonly reason?: string;
};

export type ControlCenterFavoriteResult = {
  readonly favoritePetIds: readonly string[];
  readonly synced?: boolean;
  readonly hearts?: number;
};

export type ControlCenterPetRatingResult = {
  readonly petRatings: Readonly<Record<string, PersistedPetRating>>;
  readonly synced?: boolean;
  readonly summary?: PetRatingSummary;
};

export type ControlCenterSettingsPreferences = Pick<
  OpenPetsStateV1["preferences"],
  | "openDefaultPetOnLaunch"
  | "speechBubblesEnabled"
  | "appearanceTheme"
  | "petScale"
  | "hudScale"
  | "bubbleScale"
  | "bubbleDurationScale"
  | "motionPlaybackSpeed"
  | "petLiveliness"
  | "bubbleTheme"
  | "bubbleTextScale"
  | "bubbleStyle"
  | "bubbleAccent"
  | "bubbleFont"
  | "waitingAnimationDurationMs"
  | "idleCursorGazeEnabled"
  | "petFeelingsEnabled"
  | "petPoolOrder"
  | "petPoolEnabled"
  | "petConfinementEnabled"
  | "petCrossDisplayEnabled"
  | "petGravityEnabled"
  | "petBounciness"
  | "petFloorFriction"
  | "personality"
  | "voiceAssistantShortcut"
  | "chatShortcut"
  | "petToggleShortcut"
  | "showChatButton"
  | "showTalkButton"
  | "petButtonsPosition"
  | "petButtonsSize"
  | "autoUpdateApp"
  | "autoUpdatePlugins"
  | "autoUpdatePets"
  | "appUpdateChannel"
> & {
  readonly locale?: LocalePreference;
};

export type ControlCenterPreferencePatch = {
  readonly openDefaultPetOnLaunch?: boolean;
  readonly speechBubblesEnabled?: boolean;
  readonly locale?: LocalePreference | string;
  readonly appearanceTheme?: AppearanceTheme;
  readonly petScale?: number;
  readonly hudScale?: number;
  readonly bubbleScale?: number;
  readonly bubbleDurationScale?: number;
  readonly motionPlaybackSpeed?: number;
  readonly petLiveliness?: PetLiveliness;
  readonly bubbleTheme?: BubbleTheme;
  readonly bubbleTextScale?: number;
  readonly bubbleStyle?: BubbleStyle;
  readonly bubbleAccent?: BubbleAccent;
  readonly bubbleFont?: BubbleFont;
  readonly waitingAnimationDurationMs?: WaitingAnimationDurationMs;
  readonly idleCursorGazeEnabled?: boolean;
  readonly petFeelingsEnabled?: boolean;
  readonly petPoolEnabled?: boolean;
  readonly petConfinementEnabled?: boolean;
  readonly petCrossDisplayEnabled?: boolean;
  readonly petGravityEnabled?: boolean;
  readonly petBounciness?: number;
  readonly petFloorFriction?: number;
  readonly personality?: PetAssistantPersonalityPatch;
  readonly voiceAssistantShortcut?: string;
  readonly chatShortcut?: string;
  readonly petToggleShortcut?: string;
  readonly showChatButton?: boolean;
  readonly showTalkButton?: boolean;
  readonly petButtonsPosition?: PetButtonsPosition;
  readonly petButtonsSize?: PetButtonsSize;
  readonly autoUpdateApp?: boolean;
  readonly autoUpdatePlugins?: boolean;
  readonly autoUpdatePets?: boolean;
  readonly appUpdateChannel?: AppUpdateChannel;
};

export type ControlCenterSettingsStateSnapshot = {
  readonly preferences: ControlCenterSettingsPreferences;
  readonly petScaleOptions: readonly ControlCenterOptionItem[];
  readonly hudScaleOptions: readonly ControlCenterOptionItem[];
  readonly bubbleScaleOptions: readonly ControlCenterOptionItem[];
  readonly bubbleTextScaleOptions: readonly ControlCenterOptionItem[];
  readonly bubbleDurationScaleOptions: readonly ControlCenterOptionItem[];
  readonly motionPlaybackSpeedOptions: readonly ControlCenterOptionItem[];
  readonly petPoolCandidates: ReadonlyArray<{ readonly id: string; readonly displayName: string }>;
  readonly voiceAssistantShortcutStatus: ControlCenterGlobalShortcutSnapshot;
  readonly chatShortcutStatus: ControlCenterGlobalShortcutSnapshot;
  readonly petToggleShortcutStatus: ControlCenterGlobalShortcutSnapshot;
};

export type ControlCenterI18nSnapshot = {
  readonly locale: Locale;
  readonly localePreference: LocalePreference;
  readonly availableLocales: ReadonlyArray<{ readonly value: Locale; readonly label: string }>;
  readonly messages: Messages;
};

export type ControlCenterLaunchAtLoginState = {
  readonly supported: boolean;
  readonly enabled: boolean;
};

export type ControlCenterTestSpeechBubbleResult = {
  readonly shown: boolean;
  readonly reason?: string;
};

export type ControlCenterPendingWhatsNew = {
  readonly currentVersion: string;
  readonly entries: readonly {
    readonly version: string;
    readonly headlineKey: string;
    readonly summaryKey: string;
    readonly items: readonly {
      readonly titleKey: string;
      readonly bodyKey: string;
      readonly picture?: { readonly still: string; readonly film?: string };
      readonly isWide?: boolean;
    }[];
    readonly cover?: { readonly still: string; readonly film?: string };
    readonly get3dPetsLabelKey?: string;
    readonly showcase?: "built-in-pet";
    readonly art?: string;
    readonly artAltKey?: string;
    readonly links: readonly {
      readonly id: string;
      readonly labelKey: string;
      readonly url: string;
    }[];
  }[];
};

export type ControlCenterTeamPetEntry = {
  readonly id: string;
  readonly displayName: string;
  readonly source: "team";
};

export type ControlCenterTeamPluginEntry = {
  readonly id: string;
  readonly version: string;
  readonly enabled: boolean;
  readonly policy: "required" | "optional";
  readonly source: "team";
  readonly permissionBlocked: boolean;
  readonly requestedPermissions: readonly string[];
  readonly requestedNetworkHosts: readonly string[];
  readonly requestedAuthScopes?: readonly string[];
  readonly approvalToken?: string;
};

export type ControlCenterTeamsSnapshot = {
  readonly enrolled: boolean;
  readonly organizationId: string | null;
  readonly organizationName: string | null;
  readonly pendingEnrollment: boolean;
  readonly pendingOrganizationId: string | null;
  readonly pendingOrganizationName: string | null;
  readonly pendingEnrollmentStatus: "started" | "accepted" | "completed" | null;
  readonly pendingEnrollmentExpiresAt: string | null;
  readonly installationId: string | null;
  readonly pendingRevision: number;
  readonly appliedRevision: number;
  readonly lastSyncAt?: string;
  readonly lastError?: string;
  readonly teamPets: readonly ControlCenterTeamPetEntry[];
  readonly teamPlugins: readonly ControlCenterTeamPluginEntry[];
};

export type ControlCenterManagerCheckInSnapshot = {
  readonly availability: "unavailable" | "unenrolled" | "available";
  readonly unavailableReason?: "secure_storage_unavailable" | "employee_identity_required";
  readonly organization: { readonly id: string; readonly name: string } | null;
  readonly visibilityNotice: { readonly version: 1; readonly text: string } | null;
  readonly schedules: readonly ManagerCheckInSchedule[];
  readonly submissions: readonly ManagerCheckInSubmission[];
  readonly devicePaused: boolean;
  readonly lastSyncAt?: string;
  readonly lastError?: string;
};

export type ControlCenterManagerCheckInHistoryPage = {
  readonly submissions: readonly ManagerCheckInSubmission[];
  readonly nextCursor: string | null;
};

export type ControlCenterVoiceDevicePreferencesPatch = {
  readonly preferredInputDeviceId?: string | null;
  readonly preferredOutputDeviceId?: string | null;
};

export type ControlCenterVoiceDevicesSnapshot = {
  readonly input: {
    readonly status: VoiceDeviceAvailability;
    readonly devices: readonly VoiceDeviceDescription[];
  };
  readonly output: {
    readonly status: VoiceDeviceAvailability;
    readonly devices: readonly VoiceDeviceDescription[];
  };
  readonly preferredInputDeviceId: string | null;
  readonly preferredOutputDeviceId: string | null;
  readonly resolvedInputDeviceId: string | null;
  readonly inputResolution: VoiceInputResolution["outcome"];
  readonly resolvedOutputDeviceId: string | null;
  readonly outputResolution: VoiceOutputResolution["outcome"];
  readonly outputSelectionSupported: boolean;
  readonly outputSelectionStatus: "supported" | "unsupported" | "unavailable";
  readonly controlsSystemTts: false;
  readonly appliesTo: "future-operations";
};

export type ControlCenterArchivedMessage = {
  readonly id: string;
  readonly conversationId: string;
  readonly turnId: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly createdAt: number;
};

export type ControlCenterLanStatusSnapshot = {
  readonly mode: LanMode;
  readonly localHost: string;
  readonly serverUrl: string;
  readonly port: number;
  readonly auth: "token" | "none";
  readonly authSource: "env" | "stored" | "generated" | "none";
  readonly authInsecure: boolean;
  readonly tokenHint: string | null;
  readonly topologyHosts: number;
  readonly topologyLinks: number;
  readonly topologyIssues: readonly LanTopologyIssue[];
  readonly currentHost: string | null;
  readonly clients: readonly {
    readonly host: string;
    readonly lastSeen: number;
    readonly position?: { readonly x: number; readonly y: number };
  }[];
  readonly updatedAt: number;
  readonly persistedCurrentHost: string | null;
  readonly persistedUpdatedAt: number | null;
};

export type ControlCenterRemoteControlSnapshot = {
  readonly config: {
    readonly enabled: boolean;
    readonly address: string | null;
    readonly port: number | null;
    readonly listening: boolean;
  };
  readonly clients: readonly {
    readonly id: string;
    readonly name: string;
    readonly scopes: readonly RemoteControlScope[];
    readonly createdAt: number;
    readonly updatedAt: number;
    readonly lastActivityAt?: number;
    readonly revoked: boolean;
    readonly revokedAt?: number;
  }[];
};

export type ControlCenterRemotePairingResult = {
  readonly clientId: string;
  readonly token: string;
};

export type ControlCenterStagedFeedImageSummary = {
  readonly handle: string;
  readonly name: string;
  readonly mimeType: string;
  readonly bytes: number;
  readonly previewDataUrl: string;
};

export type ControlCenterPluginConfig = Record<string, unknown>;

export type ControlCenterSafePluginRecord = {
  readonly id: string;
  readonly name?: string;
  readonly description?: string;
  readonly version: string;
  readonly icon?: PluginIcon;
  readonly iconDataUrl?: string;
  readonly source: "catalog" | "local" | "team";
  readonly teamOwnership?: {
    readonly organizationId: string;
    readonly itemId: string;
    readonly artifactVersionId: string;
    readonly releaseId: string;
  };
  readonly teamPolicy?: "required" | "optional";
  readonly sourcePath?: string;
  readonly localOverride?: true;
  readonly lastReloadError?: string;
  readonly bundled?: boolean;
  readonly enabled: boolean;
  readonly brokenReason?: string;
  readonly approvedPermissions: readonly PluginPermission[];
  readonly approvedAuthScopes?: readonly string[];
  readonly runtime?: "declarative" | "javascript";
  readonly sdkVersion?: string;
  readonly catalogDisabled?: boolean;
  readonly catalogDeprecated?: boolean;
  readonly catalogStatusReason?: string;
  readonly update?: {
    readonly availableVersion?: string;
    readonly checkedAt?: string;
    readonly catalogUrl?: string;
    readonly pendingApproval?: {
      readonly version: string;
      readonly addedPermissions: readonly PluginPermission[];
      readonly addedNetworkHosts: readonly string[];
      readonly addedAuthScopes?: readonly string[];
      readonly detectedAt?: string;
    };
  };
  readonly configSchema?: Record<string, PluginConfigField>;
  readonly effectiveConfig?: ControlCenterPluginConfig;
  readonly configErrors?: readonly {
    readonly path?: string;
    readonly code?: string;
    readonly message?: string;
  }[];
  readonly spritePreviews?: Readonly<
    Record<
      string,
      {
        readonly url: string;
        readonly frameWidth: number;
        readonly frameHeight: number;
        readonly frames: number;
        readonly durationMs: number;
      }
    >
  >;
  readonly commands?: readonly PluginCommand[];
  readonly status?: PluginStatus;
  readonly readme?: string;
};

export type ControlCenterPluginSnapshot = {
  readonly plugins: readonly ControlCenterSafePluginRecord[];
};

export type ControlCenterPluginServiceResult =
  | {
      readonly ok: true;
      readonly cancelled?: true;
      readonly pluginId?: string;
      readonly snapshot: ControlCenterPluginSnapshot;
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly snapshot: ControlCenterPluginSnapshot;
    };

export type ControlCenterPluginOverviewActionResult =
  | {
      readonly ok: true;
      readonly overview: PluginOverview | null;
      readonly snapshot: ControlCenterPluginSnapshot;
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly overview: PluginOverview | null;
      readonly snapshot: ControlCenterPluginSnapshot;
    };

export type ControlCenterPluginSoundPickResult =
  | {
      readonly ok: true;
      readonly sound: { readonly kind: "user-sound"; readonly id: string; readonly name?: string };
      readonly snapshot: ControlCenterPluginSnapshot;
    }
  | {
      readonly ok: true;
      readonly canceled: true;
      readonly snapshot: ControlCenterPluginSnapshot;
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly snapshot: ControlCenterPluginSnapshot;
    };

export type ControlCenterPluginLogEntry = {
  readonly seq: number;
  readonly timestamp: number;
  readonly level: "debug" | "info" | "warn" | "error";
  readonly source: "sdk" | "console" | "runtime";
  readonly message: string;
};

export type ControlCenterPluginInspectorState = {
  readonly schedules: readonly { readonly id: string; readonly type: string; readonly nextRunMs: number }[];
  readonly commands: readonly PluginCommand[];
  readonly assistantCapabilities?: readonly {
    readonly id: string;
    readonly label?: string;
    readonly description: string;
  }[];
  readonly menuItems?: readonly PluginMenuItem[];
  readonly status?: PluginStatus;
  readonly activeBubbles: number;
  readonly activePanels?: number;
  readonly eventSubscriptions: number;
  readonly lastError?: string;
  readonly quotaCounters: Readonly<Record<string, number>>;
  readonly logs: readonly ControlCenterPluginLogEntry[];
};

export type ControlCenterProviderProfileSummary = Omit<ProviderProfile, "headers" | "secretRef"> & {
  readonly realtimeModel?: string;
  readonly voice?: string;
  readonly baseUrl?: string;
  readonly headerNames: readonly string[];
  readonly hasCredential: boolean;
};

export type ControlCenterProviderSelections = {
  readonly text: string | null;
  readonly stt: string | null;
  readonly tts: string | null;
};

export type ControlCenterProviderStatusState =
  | "ready"
  | "disabled"
  | "invalid"
  | "missing-secret"
  | "unsupported";

export type ControlCenterProviderStatus = {
  readonly role: ProviderRole | "realtime";
  readonly state: ControlCenterProviderStatusState;
  readonly code: string;
  readonly message: string;
  readonly profileId?: string;
};

export type ControlCenterProviderGates = {
  readonly allowPluginAudio: boolean;
  readonly allowPluginVoice: boolean;
  readonly allowMicrophone: boolean;
  readonly quietHours: {
    readonly enabled: boolean;
    readonly start: string;
    readonly end: string;
  };
};

export type ControlCenterProviderGatesPatch = Partial<Omit<ControlCenterProviderGates, "quietHours">> & {
  readonly quietHours?: Partial<ControlCenterProviderGates["quietHours"]>;
};

export type ControlCenterProviderControlCenterSnapshot = {
  readonly gates: ControlCenterProviderGates;
  readonly profiles: readonly ControlCenterProviderProfileSummary[];
  readonly selections: ControlCenterProviderSelections;
  readonly statuses: Readonly<Record<ProviderRole | "realtime", ControlCenterProviderStatus>>;
  readonly presets: readonly ProviderPreset[];
};

export type ControlCenterProviderProfileInput = ProviderProfile;

export type ControlCenterProviderProfilePatch = {
  readonly id?: string;
  readonly label?: string;
  readonly adapter?: ProviderAdapter;
  readonly model?: string;
  readonly realtimeModel?: string | null;
  readonly voice?: string | null;
  readonly headers?: readonly ProviderHeader[];
  readonly baseUrl?: string | null;
  readonly secretRef?: string | null;
  readonly auth?: ProviderAuth | null;
  readonly headerPatch?: readonly ProviderHeaderPatch[];
};

export type ControlCenterProviderConfigurationSaveInput = {
  readonly isEditing: boolean;
  readonly profileId: string;
  readonly payload: ControlCenterProviderProfileInput | ControlCenterProviderProfilePatch;
  readonly credentialValue?: string;
  readonly activatedRoles: readonly ProviderRole[];
  readonly deactivatedRoles: readonly ProviderRole[];
};

export type ControlCenterProviderConfigurationTestResult =
  | { readonly kind: "text"; readonly detail: string }
  | { readonly kind: "stt"; readonly detail: string }
  | { readonly kind: "tts"; readonly bytes: Uint8Array; readonly mimeType: "audio/mpeg" }
  | { readonly kind: "realtime"; readonly detail: string }
  | { readonly kind: "system-tts" };

export type ControlCenterProviderPreviewResult = {
  readonly output: "selected" | "system-default";
  readonly reason?: string;
};

export type ControlCenterAiSetupSnapshot = {
  readonly cli: AiSetupCliInfo;
  readonly prompt: string;
  readonly activity: readonly AgentProvisioningActivityItem[];
};

export type ControlCenterAgentCommandMode = "published" | "local" | "bundled";

export type ControlCenterAgentSetupAction =
  | "configure"
  | "replace"
  | "remove"
  | "install-memory"
  | "doctor-hooks"
  | "install-hooks"
  | "uninstall-hooks"
  | "enable-interactive-permissions"
  | "disable-interactive-permissions"
  | "opencode-install"
  | "opencode-remove"
  | "openclaw-install"
  | "openclaw-update"
  | "openclaw-remove"
  | "zed-install"
  | "zed-replace"
  | "zed-remove"
  | "devin-install"
  | "devin-replace"
  | "devin-remove"
  | "devin-install-hooks"
  | "devin-remove-hooks"
  | "test-reaction";

export type ControlCenterAgentSetupCommandPaths = {
  readonly claude: string;
  readonly node: string;
  readonly opencode: string;
  readonly openclaw: string;
};

export type ControlCenterAgentSetupSnapshot = {
  readonly selectedPetId?: string;
  readonly commandMode: ControlCenterAgentCommandMode;
  readonly bundledAvailable: boolean;
  readonly localDevAvailable: boolean;
  readonly petOptions: readonly {
    readonly id: string;
    readonly displayName: string;
    readonly default: boolean;
  }[];
  readonly preview: {
    readonly displayCommand: string;
    readonly mcpJson: Record<string, unknown>;
  };
  readonly status: {
    readonly state: "detected" | "not_detected" | "configured" | "needs_setup" | "error";
    readonly label: string;
    readonly details: string;
    readonly claudeCommand?: string;
    readonly version?: string;
    readonly mcpListWorks: boolean;
    readonly openPetsEntry: {
      readonly present: boolean;
      readonly verified: boolean;
      readonly matchesExpected: boolean;
    };
    readonly canConfigure: boolean;
    readonly canReplace: boolean;
    readonly canRemove: boolean;
  };
  readonly hookStatus: {
    readonly status: "not_installed" | "installed" | "needs_update" | "error";
    readonly settingsPath: string;
    readonly exists: boolean;
    readonly valid: boolean;
    readonly message: string;
    readonly preview: Record<string, unknown>;
    readonly asyncSupported: boolean;
    readonly interactivePermissionRequestsEnabled: boolean;
    readonly backupPath?: string;
  };
  readonly memoryStatus: {
    readonly status: "installed" | "not_installed" | "error";
    readonly message: string;
    readonly claudeMdPath: string;
    readonly openPetsMemoryPath: string;
  };
  readonly opencodeStatus: {
    readonly state: "configured" | "needs_setup" | "not_detected" | "error";
    readonly label: string;
    readonly details: string;
    readonly configDir: string;
    readonly canInstall: boolean;
    readonly canRemove: boolean;
  };
  readonly opencodePreview: {
    readonly global: true;
    readonly configDir: string;
    readonly configPath: string;
    readonly cleanupConfigPaths: readonly string[];
    readonly mcpCommand: readonly string[];
    readonly plugin: readonly unknown[] | string;
    readonly instructionPath: string;
    readonly configPreview: Record<string, unknown>;
  };
  readonly openclawStatus: {
    readonly state:
      | "unavailable"
      | "unsupported-host"
      | "management-disabled"
      | "not-installed"
      | "installed-disabled"
      | "installed-enabled"
      | "invalid"
      | "conflict"
      | "indeterminate";
    readonly label: string;
    readonly details: string;
    readonly version?: string;
    readonly installedVersion?: string;
    readonly trackedSource?: "official-package" | "custom-source" | "untracked";
    readonly canInstall: boolean;
    readonly canUpdate: boolean;
    readonly canEnable: boolean;
    readonly canRemove: boolean;
  };
  readonly openclawPreview: {
    readonly command: string;
    readonly install: readonly string[];
    readonly enable: readonly string[];
    readonly update: readonly string[];
    readonly remove: readonly string[];
    readonly targetVersion: string;
  };
  readonly zedStatus: {
    readonly state: "configured" | "needs_setup" | "disabled" | "needs_update" | "conflict" | "error";
    readonly label: string;
    readonly details: string;
    readonly settingsPath: string;
    readonly canInstall: boolean;
    readonly canReplace: boolean;
    readonly canRemove: boolean;
  };
  readonly zedPreview: {
    readonly global: true;
    readonly settingsPath: string;
    readonly mcpEntry: {
      readonly command: string;
      readonly args: readonly string[];
      readonly enabled?: boolean;
      readonly remote?: boolean;
      readonly env?: Readonly<Record<string, string>>;
      readonly timeout?: number;
    };
    readonly commandMode: ControlCenterAgentCommandMode;
  };
  readonly devinStatus: {
    readonly state: "configured" | "needs_setup" | "disabled" | "needs_update" | "conflict" | "error";
    readonly label: string;
    readonly details: string;
    readonly configPath: string;
    readonly canInstall: boolean;
    readonly canReplace: boolean;
    readonly canRemove: boolean;
    readonly hooks: {
      readonly cli: {
        readonly state: "configured" | "needs_setup" | "needs_update" | "error";
        readonly label: string;
        readonly details: string;
        readonly path: string;
      };
      readonly desktop: {
        readonly state: "configured" | "needs_setup" | "needs_update" | "error";
        readonly label: string;
        readonly details: string;
        readonly path: string;
      };
      readonly canInstall: boolean;
      readonly canRemove: boolean;
    };
  };
  readonly devinPreview: {
    readonly global: true;
    readonly configPath: string;
    readonly mcpEntry: {
      readonly command: string;
      readonly args: readonly string[];
    };
    readonly hookCommand: string;
    readonly commandMode: ControlCenterAgentCommandMode;
  };
  readonly commandPaths: ControlCenterAgentSetupCommandPaths;
  readonly busy: boolean;
  readonly lastAction?: {
    readonly ok: boolean;
    readonly action: ControlCenterAgentSetupAction;
    readonly message: string;
    readonly changed: boolean;
  };
};

// ---------------------------------------------------------------------------
// Invoke & Event maps
// ---------------------------------------------------------------------------

export interface ControlCenterInvokeMap {
  "openpets:get-pets-state": {
    readonly args: readonly [];
    readonly result: ControlCenterPetsStateSnapshot;
  };
  "openpets:get-companions": {
    readonly args: readonly [];
    readonly result: CompanionSnapshot;
  };
  "openpets:get-fullscreen-status": {
    readonly args: readonly [];
    readonly result: ControlCenterFullscreenStatus;
  };
  "openpets:set-primary-companion": {
    readonly args: readonly [id: string];
    readonly result: CompanionSnapshot;
  };
  "openpets:update-companion": {
    readonly args: readonly [id: string, patch: CompanionPatch];
    readonly result: CompanionSnapshot;
  };
  "openpets:list-custom-scenes": {
    readonly args: readonly [];
    readonly result: readonly string[];
  };
  /** Takes WebP bytes and returns the new scene id. */
  "openpets:add-custom-scene": {
    readonly args: readonly [bytes: Uint8Array];
    readonly result: string;
  };
  "openpets:remove-custom-scene": {
    readonly args: readonly [id: string];
    readonly result: void;
  };
  "openpets:set-plugin-presenter": {
    readonly args: readonly [pluginId: string, id: string | null];
    readonly result: CompanionSnapshot;
  };
  "openpets:teams-snapshot": {
    readonly args: readonly [];
    readonly result: ControlCenterTeamsSnapshot;
  };
  "openpets:teams-enroll": {
    readonly args: readonly [displayName: string];
    readonly result: ControlCenterTeamsSnapshot;
  };
  "openpets:teams-sync": {
    readonly args: readonly [];
    readonly result: ControlCenterTeamsSnapshot;
  };
  "openpets:teams-approve-plugin-permissions": {
    readonly args: readonly [id: string, approvalToken: string];
    readonly result: ControlCenterTeamsSnapshot;
  };
  "openpets:teams-set-plugin-enabled": {
    readonly args: readonly [id: string, enabled: boolean];
    readonly result: ControlCenterTeamsSnapshot;
  };
  "openpets:teams-leave": {
    readonly args: readonly [];
    readonly result: ControlCenterTeamsSnapshot;
  };
  "openpets:manager-check-ins-snapshot": {
    readonly args: readonly [];
    readonly result: ControlCenterManagerCheckInSnapshot;
  };
  "openpets:manager-check-ins-sync": {
    readonly args: readonly [];
    readonly result: ControlCenterManagerCheckInSnapshot;
  };
  "openpets:manager-check-ins-history": {
    readonly args: readonly [cursor?: string];
    readonly result: ControlCenterManagerCheckInHistoryPage;
  };
  "openpets:manager-check-ins-set-device-paused": {
    readonly args: readonly [paused: boolean];
    readonly result: ControlCenterManagerCheckInSnapshot;
  };
  "openpets:get-settings-state": {
    readonly args: readonly [];
    readonly result: ControlCenterSettingsStateSnapshot;
  };
  "openpets:app-launchers-get": {
    readonly args: readonly [];
    readonly result: readonly AppLauncherSnapshotEntry[];
  };
  "openpets:app-launcher-add": {
    readonly args: readonly [name: string];
    readonly result: readonly AppLauncherSnapshotEntry[];
  };
  "openpets:app-launcher-rename": {
    readonly args: readonly [id: string, name: string];
    readonly result: readonly AppLauncherSnapshotEntry[];
  };
  "openpets:app-launcher-change-target": {
    readonly args: readonly [id: string];
    readonly result: readonly AppLauncherSnapshotEntry[];
  };
  "openpets:app-launcher-move": {
    readonly args: readonly [id: string, direction: -1 | 1];
    readonly result: readonly AppLauncherSnapshotEntry[];
  };
  "openpets:app-launcher-remove": {
    readonly args: readonly [id: string];
    readonly result: readonly AppLauncherSnapshotEntry[];
  };
  "openpets:voice-devices-get": {
    readonly args: readonly [];
    readonly result: ControlCenterVoiceDevicesSnapshot;
  };
  "openpets:voice-devices-refresh": {
    readonly args: readonly [];
    readonly result: ControlCenterVoiceDevicesSnapshot;
  };
  "openpets:voice-devices-save-preferences": {
    readonly args: readonly [preferences: ControlCenterVoiceDevicePreferencesPatch];
    readonly result: ControlCenterVoiceDevicesSnapshot;
  };
  "openpets:get-conversation-history": {
    readonly args: readonly [];
    readonly result: readonly ControlCenterArchivedMessage[];
  };
  "openpets:delete-conversation-history-message": {
    readonly args: readonly [id: string];
    readonly result: { readonly deleted: boolean };
  };
  "openpets:clear-conversation-history": {
    readonly args: readonly [];
    readonly result: { readonly cleared: true };
  };
  "openpets:get-lan-status": {
    readonly args: readonly [];
    readonly result: ControlCenterLanStatusSnapshot;
  };
  "openpets:get-i18n": {
    readonly args: readonly [];
    readonly result: ControlCenterI18nSnapshot;
  };
  "openpets:update-preferences": {
    readonly args: readonly [patch: ControlCenterPreferencePatch];
    readonly result: ControlCenterSettingsStateSnapshot;
  };
  "openpets:get-launch-at-login": {
    readonly args: readonly [];
    readonly result: ControlCenterLaunchAtLoginState;
  };
  "openpets:set-launch-at-login": {
    readonly args: readonly [enabled: boolean];
    readonly result: ControlCenterLaunchAtLoginState;
  };
  "openpets:show-test-speech-bubble": {
    readonly args: readonly [];
    readonly result: ControlCenterTestSpeechBubbleResult;
  };
  "openpets:get-update-status": {
    readonly args: readonly [];
    readonly result: UpdateStatus;
  };
  "openpets:check-for-updates": {
    readonly args: readonly [];
    readonly result: UpdateStatus;
  };
  "openpets:open-update-release-page": {
    readonly args: readonly [version?: string];
    readonly result: void;
  };
  "openpets:open-update-release-notes": {
    readonly args: readonly [version: string];
    readonly result: void;
  };
  "openpets:snooze-update": {
    readonly args: readonly [version: string];
    readonly result: UpdateStatus;
  };
  "openpets:skip-update-version": {
    readonly args: readonly [version: string];
    readonly result: UpdateStatus;
  };
  "openpets:get-unified-update-snapshot": {
    readonly args: readonly [];
    readonly result: UnifiedUpdateSnapshot;
  };
  "openpets:check-all-updates": {
    readonly args: readonly [];
    readonly result: UnifiedUpdateSnapshot;
  };
  "openpets:download-app-update": {
    readonly args: readonly [version: string];
    readonly result: UpdateStatus;
  };
  "openpets:restart-to-install-update": {
    readonly args: readonly [];
    readonly result: void;
  };
  "openpets:apply-pet-updates": {
    readonly args: readonly [];
    readonly result: UnifiedUpdateSnapshot;
  };
  "openpets:whats-new-get": {
    readonly args: readonly [];
    readonly result: ControlCenterPendingWhatsNew | null;
  };
  "openpets:announcements-get": {
    readonly args: readonly [openDialogId?: string];
    readonly result: AnnouncementSnapshot;
  };
  "openpets:announcements-refresh": {
    readonly args: readonly [openDialogId?: string];
    readonly result: AnnouncementSnapshot;
  };
  "openpets:announcements-dismiss": {
    readonly args: readonly [id: string, target?: AnnouncementDismissTarget];
    readonly result: AnnouncementSnapshot;
  };
  "openpets:announcements-mark-feed-seen": {
    readonly args: readonly [ids: readonly string[]];
    readonly result: AnnouncementSnapshot;
  };
  "openpets:announcements-open-link": {
    readonly args: readonly [id: string, slot?: AnnouncementActionSlot];
    readonly result: void;
  };
  "openpets:whats-new-mark-seen": {
    readonly args: readonly [];
    readonly result: void;
  };
  "openpets:whats-new-open-link": {
    readonly args: readonly [version: string, linkId: string];
    readonly result: void;
  };
  "openpets:feedback-profile-get": {
    readonly args: readonly [];
    readonly result: FeedbackProfileSnapshot;
  };
  "openpets:feedback-list": {
    readonly args: readonly [query?: FeedbackListQuery];
    readonly result: FeedbackResult<FeedbackListResult>;
  };
  "openpets:feedback-similar": {
    readonly args: readonly [query: string, category?: FeedbackCategoryFilter, locale?: FeedbackLanguageMode];
    readonly result: FeedbackResult<readonly FeedbackSimilarItem[]>;
  };
  "openpets:feedback-detail": {
    readonly args: readonly [postId: string, locale?: FeedbackLanguageMode];
    readonly result: FeedbackResult<FeedbackDetailResult>;
  };
  "openpets:feedback-create": {
    readonly args: readonly [input: FeedbackCreateInput];
    readonly result: FeedbackResult<FeedbackPost>;
  };
  "openpets:feedback-edit": {
    readonly args: readonly [postId: string, patch: FeedbackEditInput];
    readonly result: FeedbackResult<FeedbackPost>;
  };
  "openpets:feedback-delete": {
    readonly args: readonly [postId: string];
    readonly result: FeedbackResult<{ readonly ok: true }>;
  };
  "openpets:feedback-vote": {
    readonly args: readonly [postId: string, on: boolean];
    readonly result: FeedbackResult<FeedbackVoteResult>;
  };
  "openpets:feedback-comment-add": {
    readonly args: readonly [postId: string, input: FeedbackCommentInput];
    readonly result: FeedbackResult<FeedbackComment>;
  };
  "openpets:feedback-comment-delete": {
    readonly args: readonly [commentId: string];
    readonly result: FeedbackResult<{ readonly ok: true }>;
  };
  "openpets:feedback-report": {
    readonly args: readonly [input: FeedbackReportInput];
    readonly result: FeedbackResult<{ readonly reported: true }>;
  };
  "openpets:studio-session-get": {
    readonly args: readonly [refresh?: boolean];
    readonly result: StudioSessionSnapshot;
  };
  "openpets:studio-auth-email-start": {
    readonly args: readonly [email: string];
    readonly result: StudioResult<StudioEmailStartResult>;
  };
  "openpets:studio-auth-email-verify": {
    readonly args: readonly [challengeId: string, code: string];
    readonly result: StudioResult<StudioSessionSnapshot>;
  };
  "openpets:studio-auth-google-start": {
    readonly args: readonly [];
    readonly result: StudioResult<{ readonly started: true }>;
  };
  "openpets:studio-auth-logout": {
    readonly args: readonly [];
    readonly result: StudioSessionSnapshot;
  };
  "openpets:feed-list": {
    readonly args: readonly [query?: { readonly before?: number }];
    readonly result: StudioResult<FeedPage>;
  };
  "openpets:feed-pet-choice-get": {
    readonly args: readonly [];
    readonly result: StudioResult<PetChoiceSnapshot>;
  };
  "openpets:feed-pet-choice-vote": {
    readonly args: readonly [roundId: string, candidate: number];
    readonly result: StudioResult<PetChoiceRound>;
  };
  "openpets:feed-challenges-get": {
    readonly args: readonly [options?: { readonly surface?: "community" | "plugins" }];
    readonly result: StudioResult<StudioChallengesSnapshot>;
  };
  "openpets:feed-challenge-get": {
    readonly args: readonly [
      slug: string,
      options?: { readonly sort?: StudioChallengeSort; readonly offset?: number },
    ];
    readonly result: StudioResult<StudioChallengeDetail>;
  };
  "openpets:feed-challenge-enter": {
    readonly args: readonly [slug: string, kind: "pet" | "moment", id: string];
    readonly result: StudioResult<StudioChallengeEntry>;
  };
  "openpets:feed-challenge-photo": {
    readonly args: readonly [slug: string, attachmentHandle: string, caption: string];
    readonly result: StudioResult<FeedMoment>;
  };
  "openpets:feed-creator-profile-get": {
    readonly args: readonly [username: string];
    readonly result: StudioResult<StudioCreatorProfile>;
  };
  "openpets:feed-creator-moments-get": {
    readonly args: readonly [username: string, options?: { readonly before?: number }];
    readonly result: StudioResult<StudioCreatorMomentsPage>;
  };
  "openpets:feed-leaderboard-get": {
    readonly args: readonly [board: StudioLeaderboardId, period: StudioLeaderboardPeriod];
    readonly result: StudioResult<StudioLeaderboard>;
  };
  "openpets:studio-profile-update": {
    readonly args: readonly [input: StudioProfilePreferencesInput];
    readonly result: StudioResult<StudioSessionSnapshot>;
  };
  "openpets:studio-cover-upload": {
    readonly args: readonly [attachmentHandle: string];
    readonly result: StudioResult<StudioSessionSnapshot>;
  };
  "openpets:studio-cover-template": {
    readonly args: readonly [templateId: ProfileCoverTemplateId];
    readonly result: StudioResult<StudioSessionSnapshot>;
  };
  "openpets:studio-avatar-upload": {
    readonly args: readonly [attachmentHandle: string];
    readonly result: StudioResult<StudioSessionSnapshot>;
  };
  "openpets:studio-avatar-delete": {
    readonly args: readonly [];
    readonly result: StudioResult<StudioSessionSnapshot>;
  };
  "openpets:feed-notifications-list": {
    readonly args: readonly [options?: { readonly before?: number }];
    readonly result: StudioResult<StudioNotificationsPage>;
  };
  "openpets:feed-notifications-unread": {
    readonly args: readonly [];
    readonly result: StudioResult<number>;
  };
  "openpets:feed-notifications-read": {
    readonly args: readonly [upTo?: number];
    readonly result: StudioResult<number>;
  };
  "openpets:support-get": {
    readonly args: readonly [];
    readonly result: StudioResult<SupportSnapshot>;
  };
  "openpets:support-send": {
    readonly args: readonly [body: string];
    readonly result: StudioResult<SupportSnapshot>;
  };
  "openpets:support-read": {
    readonly args: readonly [];
    readonly result: StudioResult<number>;
  };
  "openpets:usage-get": {
    readonly args: readonly [];
    readonly result: UsageProgress | null;
  };
  "openpets:usage-badge-show": {
    readonly args: readonly [badgeId: string, shown: boolean];
    readonly result: StudioResult<{ readonly shown: boolean }>;
  };
  "openpets:feed-heart": {
    readonly args: readonly [
      input: {
        readonly kind: StudioHeartTargetKind;
        readonly id: string;
        readonly on: boolean;
      },
    ];
    readonly result: StudioResult<StudioHeartResult>;
  };
  "openpets:feed-comments-list": {
    readonly args: readonly [
      input: {
        readonly kind: StudioCommentTargetKind;
        readonly id: string;
      },
    ];
    readonly result: StudioResult<StudioCommentThread>;
  };
  "openpets:feed-comment-add": {
    readonly args: readonly [
      input: {
        readonly kind: StudioCommentTargetKind;
        readonly id: string;
        readonly body: string;
        readonly parentId?: string;
      },
    ];
    readonly result: StudioResult<StudioComment>;
  };
  "openpets:feed-comment-delete": {
    readonly args: readonly [commentId: string];
    readonly result: StudioResult<{ readonly ok: true }>;
  };
  "openpets:feed-report": {
    readonly args: readonly [
      input: {
        readonly kind: StudioReportTargetKind;
        readonly id: string;
        readonly reason: string;
      },
    ];
    readonly result: StudioResult<{ readonly ok: true }>;
  };
  "openpets:feed-pick-images": {
    readonly args: readonly [remaining?: number];
    readonly result: StudioResult<readonly ControlCenterStagedFeedImageSummary[]>;
  };
  "openpets:feed-stage-image-bytes": {
    readonly args: readonly [input: { readonly bytes: Uint8Array; readonly name: string }];
    readonly result: StudioResult<ControlCenterStagedFeedImageSummary>;
  };
  "openpets:feed-unstage-image": {
    readonly args: readonly [handle: string];
    readonly result: { readonly ok: true };
  };
  "openpets:feed-moment-create": {
    readonly args: readonly [
      input: {
        readonly caption: string;
        readonly attachmentHandles: readonly string[];
        readonly petRef?: { readonly source: "catalog" | "community"; readonly id: string };
        /** Where the pet stands; only for a post without photos. */
        readonly backdrop?: PostBackdropId;
        readonly pose?: PostPoseId;
      },
    ];
    readonly result: StudioResult<{ readonly moment: FeedMoment; readonly shareUrl: string }>;
  };
  "openpets:feed-moment-delete": {
    readonly args: readonly [momentId: string];
    readonly result: StudioResult<{ readonly ok: true }>;
  };
  "openpets:feed-list-community-pets": {
    readonly args: readonly [options?: { readonly fresh?: boolean }];
    readonly result: StudioResult<readonly FeedCommunityPet[]>;
  };
  "openpets:feed-list-featured-pets": {
    readonly args: readonly [];
    readonly result: StudioResult<readonly string[]>;
  };
  "openpets:feed-set-pet-featured": {
    readonly args: readonly [target: FeaturedPetTarget, featured: boolean];
    readonly result: StudioResult<{ readonly ok: true }>;
  };
  "openpets:feed-install-community-pet": {
    readonly args: readonly [projectId: string];
    readonly result: StudioResult<{ readonly petId: string; readonly displayName: string }>;
  };
  "openpets:feed-copy-share-link": {
    readonly args: readonly [target: ShareLinkTarget];
    readonly result: StudioResult<{ readonly url: string }>;
  };
  "openpets:feed-open-studio-path": {
    readonly args: readonly [path: string];
    readonly result: { readonly ok: true };
  };
  "openpets:reset-default-pet-position": {
    readonly args: readonly [];
    readonly result: ControlCenterSettingsStateSnapshot;
  };
  "openpets:plugins-snapshot": {
    readonly args: readonly [];
    readonly result: ControlCenterPluginSnapshot;
  };
  "openpets:plugins-inspected-id": {
    readonly args: readonly [id: string | null];
    readonly result: void;
  };
  "openpets:plugins-marketplace-list": {
    readonly args: readonly [query?: MarketplaceQuery];
    readonly result: MarketplacePage;
  };
  "openpets:plugins-marketplace-detail": {
    readonly args: readonly [id: string];
    readonly result: MarketplaceDetail;
  };
  "openpets:plugins-set-enabled": {
    readonly args: readonly [id: string, enabled: boolean];
    readonly result: ControlCenterPluginServiceResult;
  };
  "openpets:plugins-save-config": {
    readonly args: readonly [id: string, config: ControlCenterPluginConfig];
    readonly result: ControlCenterPluginServiceResult;
  };
  "openpets:plugins-pick-config-sound": {
    readonly args: readonly [id: string];
    readonly result: ControlCenterPluginSoundPickResult;
  };
  "openpets:plugins-reload": {
    readonly args: readonly [id: string];
    readonly result: ControlCenterPluginServiceResult;
  };
  "openpets:plugins-refresh-local": {
    readonly args: readonly [id: string];
    readonly result: ControlCenterPluginServiceResult;
  };
  "openpets:plugins-execute-command": {
    readonly args: readonly [id: string, commandId: string, args?: Record<string, unknown>];
    readonly result: ControlCenterPluginServiceResult;
  };
  "openpets:plugins-load-local": {
    readonly args: readonly [];
    readonly result: ControlCenterPluginServiceResult;
  };
  "openpets:plugins-install-catalog": {
    readonly args: readonly [id: string];
    readonly result: ControlCenterPluginServiceResult;
  };
  "openpets:plugins-update-catalog": {
    readonly args: readonly [id: string];
    readonly result: ControlCenterPluginServiceResult;
  };
  "openpets:plugins-uninstall": {
    readonly args: readonly [id: string];
    readonly result: ControlCenterPluginServiceResult;
  };
  "openpets:plugins-stop-local-override": {
    readonly args: readonly [id: string];
    readonly result: ControlCenterPluginServiceResult;
  };
  "openpets:plugins-reset-data": {
    readonly args: readonly [id: string];
    readonly result: ControlCenterPluginServiceResult;
  };
  "openpets:plugins-reveal-folder": {
    readonly args: readonly [id: string];
    readonly result: void;
  };
  "openpets:plugins-inspector": {
    readonly args: readonly [id: string];
    readonly result: ControlCenterPluginInspectorState;
  };
  "openpets:plugins-overview": {
    readonly args: readonly [id: string];
    readonly result: PluginOverview | null;
  };
  "openpets:plugins-overview-action": {
    readonly args: readonly [id: string, actionId: string];
    readonly result: ControlCenterPluginOverviewActionResult;
  };
  "openpets:provider-profiles-get": {
    readonly args: readonly [];
    readonly result: ControlCenterProviderControlCenterSnapshot;
  };
  "openpets:provider-profile-save": {
    readonly args: readonly [input: ControlCenterProviderConfigurationSaveInput];
    readonly result: ControlCenterProviderControlCenterSnapshot;
  };
  "openpets:provider-profile-test": {
    readonly args: readonly [input: ControlCenterProviderConfigurationSaveInput];
    readonly result: ControlCenterProviderConfigurationTestResult;
  };
  "openpets:provider-profile-test-begin": {
    readonly args: readonly [input: ControlCenterProviderConfigurationSaveInput];
    readonly result: { readonly sessionId: string };
  };
  "openpets:provider-profile-test-finish": {
    readonly args: readonly [sessionId: string];
    readonly result: { readonly kind: "stt"; readonly detail: string };
  };
  "openpets:provider-profile-test-cancel": {
    readonly args: readonly [sessionId?: string];
    readonly result: { readonly cancelled: boolean };
  };
  "openpets:provider-preview-play": {
    readonly args: readonly [bytes: Uint8Array, mimeType: string];
    readonly result: ControlCenterProviderPreviewResult;
  };
  "openpets:provider-preview-stop": {
    readonly args: readonly [];
    readonly result: void;
  };
  /** Opens the page where a person makes a key for a bundled provider preset. */
  "openpets:provider-key-page-open": {
    readonly args: readonly [presetId: string];
    readonly result: void;
  };
  "openpets:provider-profile-create": {
    readonly args: readonly [profile: ControlCenterProviderProfileInput];
    readonly result: ControlCenterProviderControlCenterSnapshot;
  };
  "openpets:provider-profile-update": {
    readonly args: readonly [id: string, patch: ControlCenterProviderProfilePatch];
    readonly result: ControlCenterProviderControlCenterSnapshot;
  };
  "openpets:provider-profile-delete": {
    readonly args: readonly [id: string];
    readonly result: ControlCenterProviderControlCenterSnapshot;
  };
  "openpets:provider-profile-select": {
    readonly args: readonly [role: ProviderRole, id: string | null];
    readonly result: ControlCenterProviderControlCenterSnapshot;
  };
  "openpets:provider-gates-update": {
    readonly args: readonly [patch: ControlCenterProviderGatesPatch];
    readonly result: ControlCenterProviderControlCenterSnapshot;
  };
  "openpets:provider-profile-credential-set": {
    readonly args: readonly [id: string, value: string];
    readonly result: ControlCenterProviderControlCenterSnapshot;
  };
  "openpets:provider-profile-credential-status": {
    readonly args: readonly [id: string];
    readonly result: { readonly hasCredential: boolean };
  };
  "openpets:provider-profile-credential-delete": {
    readonly args: readonly [id: string];
    readonly result: ControlCenterProviderControlCenterSnapshot;
  };
  "openpets:get-catalog": {
    readonly args: readonly [];
    readonly result: ControlCenterCatalogState;
  };
  "openpets:get-motion-catalog": {
    readonly args: readonly [];
    readonly result: readonly ControlCenterCatalogUiPet[];
  };
  "openpets:get-motion-unlocks": {
    readonly args: readonly [options?: { readonly refreshStudio?: boolean }];
    readonly result: ControlCenterMotionUnlocksSnapshot;
  };
  "openpets:claim-motion-unlock": {
    readonly args: readonly [targetKey: string];
    readonly result: StudioResult<ControlCenterMotionUnlocksSnapshot>;
  };
  "openpets:purchase-motion-unlock": {
    readonly args: readonly [targetKey: string];
    readonly result: StudioResult<{
      readonly snapshot: ControlCenterMotionUnlocksSnapshot;
      readonly credits: StudioCreditsSummary;
      readonly alreadyOwned: boolean;
    }>;
  };
  "openpets:studio-credits-get": {
    readonly args: readonly [];
    readonly result: StudioResult<StudioCreditsSnapshot>;
  };
  "openpets:studio-billing-packs": {
    readonly args: readonly [];
    readonly result: StudioResult<StudioBillingPacksResult>;
  };
  "openpets:studio-billing-checkout": {
    readonly args: readonly [priceId: string];
    readonly result: StudioResult<{ readonly opened: true }>;
  };
  "openpets:studio-billing-confirm": {
    readonly args: readonly [sessionId: string];
    readonly result: StudioResult<StudioBillingConfirmResult>;
  };
  "openpets:studio-billing-purchases": {
    readonly args: readonly [];
    readonly result: StudioResult<readonly StudioCreditPurchase[]>;
  };
  "openpets:studio-earn-get": {
    readonly args: readonly [];
    readonly result: StudioResult<EarnSnapshot>;
  };
  "openpets:studio-invite-join": {
    readonly args: readonly [linkOrCode: string];
    readonly result: StudioResult<EarnSnapshot>;
  };
  "openpets:studio-billing-result-consume": {
    readonly args: readonly [];
    readonly result: StudioBillingLinkEvent | null;
  };
  "openpets:studio-project-pick-photos": {
    readonly args: readonly [];
    readonly result: StudioResult<readonly StagedStudioPhotoSummary[]>;
  };
  "openpets:studio-project-stage-photo": {
    readonly args: readonly [bytes: Uint8Array, name: string];
    readonly result: StudioResult<StagedStudioPhotoSummary>;
  };
  "openpets:studio-project-clear-photos": {
    readonly args: readonly [handles?: readonly string[]];
    readonly result: StudioResult<{ readonly ok: true }>;
  };
  "openpets:studio-projects-list": {
    readonly args: readonly [];
    readonly result: StudioResult<readonly StudioProjectSummary[]>;
  };
  "openpets:studio-project-get": {
    readonly args: readonly [projectId: string];
    readonly result: StudioResult<StudioProjectSummary>;
  };
  "openpets:studio-project-create": {
    readonly args: readonly [input: {
      readonly kind: StudioPetKind;
      readonly name: string;
      readonly concept: string;
      readonly style: StudioStyleId;
      readonly looks: number;
      readonly photoHandles?: readonly string[];
      /** The published pet to start from, instead of photos. */
      readonly remix?: StudioRemixSource;
    }];
    readonly result: StudioResult<StudioProjectSummary>;
  };
  "openpets:studio-outfit-create": {
    readonly args: readonly [
      target: StudioOutfitTarget,
      outfit: { readonly name: string; readonly description: string; readonly looks: number },
    ];
    readonly result: StudioResult<StudioNewOutfit>;
  };
  "openpets:studio-outfit-delete": {
    readonly args: readonly [projectId: string, outfitId: string];
    readonly result: StudioResult<StudioProjectSummary>;
  };
  "openpets:studio-project-more-looks": {
    readonly args: readonly [
      projectId: string,
      input: { readonly looks: number; readonly concept?: string; readonly style?: StudioStyleId },
    ];
    readonly result: StudioResult<StudioProjectSummary>;
  };
  "openpets:studio-project-retry-look": {
    readonly args: readonly [projectId: string, candidateIndex: number];
    readonly result: StudioResult<StudioProjectSummary>;
  };
  "openpets:studio-project-approve": {
    readonly args: readonly [projectId: string, candidateIndex: number];
    readonly result: StudioResult<StudioProjectSummary>;
  };
  "openpets:studio-project-set-sharing": {
    readonly args: readonly [projectId: string, isPublic: boolean];
    readonly result: StudioResult<StudioProjectSummary>;
  };
  "openpets:studio-project-delete": {
    readonly args: readonly [projectId: string];
    readonly result: StudioResult<{ readonly ok: true }>;
  };
  "openpets:studio-project-install": {
    readonly args: readonly [projectId: string];
    readonly result: StudioResult<{ readonly petId: string; readonly displayName: string }>;
  };
  "openpets:studio-project-redo": {
    readonly args: readonly [projectId: string, jobId: string, note: string];
    readonly result: StudioResult<StudioProjectSummary>;
  };
  "openpets:studio-clip-add": {
    readonly args: readonly [projectId: string, clip: StudioNewClip];
    readonly result: StudioResult<StudioProjectSummary>;
  };
  "openpets:studio-clip-redo": {
    readonly args: readonly [projectId: string, clipId: string, note: string];
    readonly result: StudioResult<StudioProjectSummary>;
  };
  "openpets:studio-clip-use-take": {
    readonly args: readonly [projectId: string, clipId: string, takeId: number];
    readonly result: StudioResult<StudioProjectSummary>;
  };
  "openpets:studio-clip-remove": {
    readonly args: readonly [projectId: string, clipId: string];
    readonly result: StudioResult<StudioProjectSummary>;
  };
  "openpets:studio-animation-frames": {
    readonly args: readonly [projectId: string, takes: readonly StudioTakeRef[]];
    /** One PNG per take, in the order asked for. */
    readonly result: StudioResult<readonly Uint8Array[]>;
  };
  "openpets:studio-animation-pick": {
    readonly args: readonly [projectId: string, rows: readonly StudioFramePicks[]];
    readonly result: StudioResult<StudioProjectSummary>;
  };
  "openpets:studio-animation-save-frames": {
    readonly args: readonly [projectId: string, rows: readonly StudioEditedFrames[]];
    readonly result: StudioResult<StudioProjectSummary>;
  };
  "openpets:studio-project-update-details": {
    readonly args: readonly [
      projectId: string,
      details: { readonly name?: string; readonly description?: string },
    ];
    readonly result: StudioResult<StudioProjectSummary>;
  };
  "openpets:start-primary-fetch": {
    readonly args: readonly [];
    readonly result: ControlCenterPrimaryFetchResult;
  };
  "openpets:get-catalog-page": {
    readonly args: readonly [page: number];
    readonly result: ControlCenterCatalogState;
  };
  "openpets:get-catalog-search": {
    readonly args: readonly [];
    readonly result: ControlCenterCatalogSearchState;
  };
  "openpets:get-catalog-insights": {
    readonly args: readonly [];
    readonly result: ControlCenterCatalogInsightsSnapshot;
  };
  "openpets:record-catalog-pet-view": {
    readonly args: readonly [slug: string];
    readonly result: { readonly counted: boolean };
  };
  "openpets:set-pet-favorite": {
    readonly args: readonly [
      payload: {
        readonly petId: string;
        readonly favorited: boolean;
        readonly insightsSlug?: string;
      },
    ];
    readonly result: ControlCenterFavoriteResult;
  };
  "openpets:set-pet-rating": {
    readonly args: readonly [
      payload: {
        readonly petId: string;
        readonly paws: number | null;
        readonly insightsTarget?: PetInsightsTarget;
      },
    ];
    readonly result: ControlCenterPetRatingResult;
  };
  "openpets:set-default-pet": {
    readonly args: readonly [petId: string];
    readonly result: ControlCenterPetsStateSnapshot;
  };
  "openpets:set-pet-pool-order": {
    readonly args: readonly [ids: readonly string[]];
    readonly result: ControlCenterSettingsStateSnapshot;
  };
  "openpets:get-pet-wardrobe": {
    readonly args: readonly [petId: string];
    readonly result: PetWardrobeSnapshot | null;
  };
  "openpets:get-pet-model-facts": {
    readonly args: readonly [petId: string];
    readonly result: PetModelSnapshot | null;
  };
  "openpets:get-pet-model": {
    readonly args: readonly [petId: string];
    readonly result: Uint8Array;
  };
  "openpets:update-pet-accessory": {
    readonly args: readonly [
      payload: { readonly petId: string; readonly accessoryId: string; readonly choice: PetAccessoryChoice },
    ];
    readonly result: PetModelSnapshot | null;
  };
  "openpets:get-pet-animations": {
    readonly args: readonly [payload: { readonly petId: string; readonly outfitId: string }];
    readonly result: PetAnimationCatalog;
  };
  "openpets:get-pet-animation-clip": {
    readonly args: readonly [payload: { readonly petId: string; readonly clipId: string }];
    readonly result: Uint8Array;
  };
  "openpets:get-pet-activities": {
    readonly args: readonly [petId: string];
    readonly result: PetActivitiesSnapshot | null;
  };
  "openpets:set-pet-activity-enabled": {
    readonly args: readonly [
      payload: { readonly petId: string; readonly activityId: string; readonly enabled: boolean },
    ];
    readonly result: PetActivitiesSnapshot | null;
  };
  "openpets:play-pet-activity": {
    readonly args: readonly [payload: { readonly petId: string; readonly activityId: string }];
    readonly result: PetActivitiesSnapshot | null;
  };
  "openpets:update-pet-wardrobe": {
    readonly args: readonly [payload: { readonly petId: string; readonly patch: PetWardrobeUpdate }];
    readonly result: PetWardrobeSnapshot | null;
  };
  "openpets:retry-pet-outfit": {
    readonly args: readonly [payload: { readonly petId: string; readonly outfitId: string }];
    readonly result: PetWardrobeSnapshot | null;
  };
  "openpets:install-pet-wardrobe": {
    readonly args: readonly [petId: string];
    readonly result: ControlCenterPetsStateSnapshot;
  };
  "openpets:install-pet": {
    readonly args: readonly [petId: string];
    readonly result: ControlCenterPetsStateSnapshot;
  };
  "openpets:install-local-pet": {
    readonly args: readonly [];
    readonly result: ControlCenterPetsStateSnapshot;
  };
  "openpets:open-gallery": {
    readonly args: readonly [];
    readonly result: void;
  };
  "openpets:open-marketplace-page": {
    readonly args: readonly [pluginId?: string];
    readonly result: void;
  };
  "openpets:teams-request-access": {
    readonly args: readonly [request: TeamAccessRequest];
    readonly result: SiteRequestResult;
  };
  "openpets:creators-send-request": {
    readonly args: readonly [request: CreatorRequest];
    readonly result: SiteRequestResult;
  };
  "openpets:open-organizations-page": {
    readonly args: readonly [];
    readonly result: void;
  };
  "openpets:open-social-link": {
    readonly args: readonly [id: OpenPetsSocialId];
    readonly result: void;
  };
  "openpets:remove-pet": {
    readonly args: readonly [petId: string];
    readonly result: ControlCenterPetsStateSnapshot;
  };
  "openpets:ai-setup-snapshot": {
    readonly args: readonly [];
    readonly result: ControlCenterAiSetupSnapshot;
  };
  "openpets:ai-setup-prompt": {
    readonly args: readonly [];
    readonly result: { readonly prompt: string; readonly cli: AiSetupCliInfo };
  };
  "openpets:ai-setup-skill": {
    readonly args: readonly [];
    readonly result: { readonly skillMarkdown: string; readonly cli: AiSetupCliInfo };
  };
  "openpets:ai-setup-clear-activity": {
    readonly args: readonly [];
    readonly result: ControlCenterAiSetupSnapshot;
  };
  "openpets:agent-setup-snapshot": {
    readonly args: readonly [selectedPetId?: string, commandMode?: ControlCenterAgentCommandMode];
    readonly result: ControlCenterAgentSetupSnapshot;
  };
  "openpets:agent-setup-action": {
    readonly args: readonly [
      action: ControlCenterAgentSetupAction,
      selectedPetId?: string,
      commandMode?: ControlCenterAgentCommandMode,
    ];
    readonly result: ControlCenterAgentSetupSnapshot;
  };
  "openpets:agent-setup-command-paths": {
    readonly args: readonly [patch: Partial<ControlCenterAgentSetupCommandPaths>];
    readonly result: ControlCenterAgentSetupCommandPaths;
  };
  "openpets:remote-get-snapshot": {
    readonly args: readonly [];
    readonly result: ControlCenterRemoteControlSnapshot;
  };
  "openpets:remote-configure": {
    readonly args: readonly [
      input: { readonly enabled: boolean; readonly address?: string; readonly port?: number },
    ];
    readonly result: ControlCenterRemoteControlSnapshot;
  };
  "openpets:remote-pair-client": {
    readonly args: readonly [
      input: { readonly name: string; readonly scopes: readonly RemoteControlScope[] },
    ];
    readonly result: ControlCenterRemotePairingResult;
  };
  "openpets:remote-rotate-client": {
    readonly args: readonly [clientId: string];
    readonly result: ControlCenterRemotePairingResult;
  };
  "openpets:remote-revoke-client": {
    readonly args: readonly [clientId: string];
    readonly result: { readonly revoked: boolean };
  };
}

export type ControlCenterInvokeChannel = keyof ControlCenterInvokeMap;
export type ControlCenterInvokeArgs<C extends ControlCenterInvokeChannel> = ControlCenterInvokeMap[C]["args"];
export type ControlCenterInvokeResult<C extends ControlCenterInvokeChannel> = ControlCenterInvokeMap[C]["result"];

export interface ControlCenterEventMap {
  "openpets:update-snapshot-changed": readonly [snapshot: UnifiedUpdateSnapshot];
  "openpets:studio-session-changed": readonly [];
  "openpets:studio-credits-changed": readonly [];
  "openpets:studio-billing-result": readonly [event: StudioBillingLinkEvent];
  "openpets:studio-auth-error": readonly [message: string];
  "openpets:motion-unlocks-changed": readonly [event: ControlCenterMotionUnlocksChangeEvent];
  "openpets:pet-wardrobe-changed": readonly [petId: string];
  "openpets:pet-accessories-changed": readonly [petId: string];
  "openpets:pet-install-progress": readonly [progress: ControlCenterPetInstallProgress | null];
  "openpets:control-center-route": readonly [target: ControlCenterRouteTarget];
  "openpets:manager-check-ins-refresh": readonly [];
  "openpets:plugins-refresh": readonly [];
  "openpets:plugin-overview-changed": readonly [pluginId: string];
  "openpets:dashboard-refresh": readonly [];
  "openpets:settings-refresh": readonly [];
  "openpets:companions-refresh": readonly [];
  "openpets:pets-refresh": readonly [];
  "openpets:providers-refresh": readonly [];
  "openpets:ai-setup-activity": readonly [items: readonly AgentProvisioningActivityItem[]];
  "openpets:update-status-changed": readonly [status: UpdateStatus];
}

export type ControlCenterEventChannel = keyof ControlCenterEventMap;

export type ControlCenterIpcSenderEvent = {
  readonly sender: { readonly id: number };
};

export type ControlCenterIpcHandler<
  C extends ControlCenterInvokeChannel,
  TEvent extends ControlCenterIpcSenderEvent = ControlCenterIpcSenderEvent,
> = (
  event: TEvent,
  ...args: ControlCenterInvokeArgs<C>
) => ControlCenterInvokeResult<C> | Promise<ControlCenterInvokeResult<C>>;

export type TypedControlCenterRegisterHandle<
  TEvent extends ControlCenterIpcSenderEvent = ControlCenterIpcSenderEvent,
> = <C extends ControlCenterInvokeChannel>(
  channel: C,
  handler: ControlCenterIpcHandler<C, TEvent>,
) => void;

type InvokeMethod<C extends ControlCenterInvokeChannel> = (
  ...args: ControlCenterInvokeArgs<C>
) => Promise<ControlCenterInvokeResult<C>>;

type EventSubscriber<C extends ControlCenterEventChannel> = (
  callback: (...args: ControlCenterEventMap[C]) => void,
) => () => void;

/**
 * Full typed bridge exposed by `control-center-preload.ts` at
 * `window.openPetsControlCenter`. Every method and event signature is derived
 * directly from `ControlCenterInvokeMap` / `ControlCenterEventMap`.
 */
export interface ControlCenterApi {
  readonly getPetsState: InvokeMethod<"openpets:get-pets-state">;
  readonly getCompanions: InvokeMethod<"openpets:get-companions">;
  readonly getFullscreenStatus: InvokeMethod<"openpets:get-fullscreen-status">;
  readonly setPrimaryCompanion: InvokeMethod<"openpets:set-primary-companion">;
  readonly updateCompanion: InvokeMethod<"openpets:update-companion">;
  readonly listCustomScenes: InvokeMethod<"openpets:list-custom-scenes">;
  readonly addCustomScene: InvokeMethod<"openpets:add-custom-scene">;
  readonly removeCustomScene: InvokeMethod<"openpets:remove-custom-scene">;
  readonly setPluginPresenter: InvokeMethod<"openpets:set-plugin-presenter">;
  readonly getTeamsSnapshot: InvokeMethod<"openpets:teams-snapshot">;
  readonly submitTeamsEnrollment: InvokeMethod<"openpets:teams-enroll">;
  readonly syncTeamsNow: InvokeMethod<"openpets:teams-sync">;
  readonly approveTeamPluginPermissions: InvokeMethod<"openpets:teams-approve-plugin-permissions">;
  readonly setTeamPluginEnabled: InvokeMethod<"openpets:teams-set-plugin-enabled">;
  readonly leaveTeams: InvokeMethod<"openpets:teams-leave">;
  readonly getManagerCheckInsSnapshot: InvokeMethod<"openpets:manager-check-ins-snapshot">;
  readonly syncManagerCheckIns: InvokeMethod<"openpets:manager-check-ins-sync">;
  readonly getManagerCheckInsHistory: InvokeMethod<"openpets:manager-check-ins-history">;
  readonly setManagerCheckInDevicePaused: InvokeMethod<"openpets:manager-check-ins-set-device-paused">;
  readonly getSettingsState: InvokeMethod<"openpets:get-settings-state">;
  readonly getAppLaunchers: InvokeMethod<"openpets:app-launchers-get">;
  readonly addAppLauncher: InvokeMethod<"openpets:app-launcher-add">;
  readonly renameAppLauncher: InvokeMethod<"openpets:app-launcher-rename">;
  readonly changeAppLauncherTarget: InvokeMethod<"openpets:app-launcher-change-target">;
  readonly moveAppLauncher: InvokeMethod<"openpets:app-launcher-move">;
  readonly removeAppLauncher: InvokeMethod<"openpets:app-launcher-remove">;
  readonly getVoiceDevices: InvokeMethod<"openpets:voice-devices-get">;
  readonly refreshVoiceDevices: InvokeMethod<"openpets:voice-devices-refresh">;
  readonly saveVoiceDevicePreferences: InvokeMethod<"openpets:voice-devices-save-preferences">;
  readonly getConversationHistory: InvokeMethod<"openpets:get-conversation-history">;
  readonly deleteConversationHistoryMessage: InvokeMethod<"openpets:delete-conversation-history-message">;
  readonly clearConversationHistory: InvokeMethod<"openpets:clear-conversation-history">;
  readonly getLanStatus: InvokeMethod<"openpets:get-lan-status">;
  readonly getI18n: InvokeMethod<"openpets:get-i18n">;
  readonly updatePreferences: InvokeMethod<"openpets:update-preferences">;
  readonly getLaunchAtLogin: InvokeMethod<"openpets:get-launch-at-login">;
  readonly setLaunchAtLogin: InvokeMethod<"openpets:set-launch-at-login">;
  readonly showTestSpeechBubble: InvokeMethod<"openpets:show-test-speech-bubble">;
  readonly getUpdateStatus: InvokeMethod<"openpets:get-update-status">;
  readonly checkForUpdates: InvokeMethod<"openpets:check-for-updates">;
  readonly openUpdateReleasePage: InvokeMethod<"openpets:open-update-release-page">;
  readonly openUpdateReleaseNotes: InvokeMethod<"openpets:open-update-release-notes">;
  readonly snoozeUpdate: InvokeMethod<"openpets:snooze-update">;
  readonly skipUpdateVersion: InvokeMethod<"openpets:skip-update-version">;
  readonly getUnifiedUpdateSnapshot: InvokeMethod<"openpets:get-unified-update-snapshot">;
  readonly checkAllUpdates: InvokeMethod<"openpets:check-all-updates">;
  readonly downloadAppUpdate: InvokeMethod<"openpets:download-app-update">;
  readonly restartToInstallUpdate: InvokeMethod<"openpets:restart-to-install-update">;
  readonly applyPetUpdates: InvokeMethod<"openpets:apply-pet-updates">;
  readonly onUpdateSnapshotChanged: EventSubscriber<"openpets:update-snapshot-changed">;
  readonly getWhatsNew: InvokeMethod<"openpets:whats-new-get">;
  readonly getAnnouncements: InvokeMethod<"openpets:announcements-get">;
  readonly refreshAnnouncements: InvokeMethod<"openpets:announcements-refresh">;
  readonly dismissAnnouncement: InvokeMethod<"openpets:announcements-dismiss">;
  readonly markAnnouncementsFeedSeen: InvokeMethod<"openpets:announcements-mark-feed-seen">;
  readonly openAnnouncementLink: InvokeMethod<"openpets:announcements-open-link">;
  readonly markWhatsNewSeen: InvokeMethod<"openpets:whats-new-mark-seen">;
  readonly openWhatsNewLink: InvokeMethod<"openpets:whats-new-open-link">;
  readonly getFeedbackProfile: InvokeMethod<"openpets:feedback-profile-get">;
  readonly listFeedback: InvokeMethod<"openpets:feedback-list">;
  readonly findSimilarFeedback: InvokeMethod<"openpets:feedback-similar">;
  readonly getFeedbackDetail: InvokeMethod<"openpets:feedback-detail">;
  readonly createFeedbackPost: InvokeMethod<"openpets:feedback-create">;
  readonly editFeedbackPost: InvokeMethod<"openpets:feedback-edit">;
  readonly deleteFeedbackPost: InvokeMethod<"openpets:feedback-delete">;
  readonly voteFeedbackPost: InvokeMethod<"openpets:feedback-vote">;
  readonly addFeedbackComment: InvokeMethod<"openpets:feedback-comment-add">;
  readonly deleteFeedbackComment: InvokeMethod<"openpets:feedback-comment-delete">;
  readonly reportFeedback: InvokeMethod<"openpets:feedback-report">;
  readonly getStudioSession: InvokeMethod<"openpets:studio-session-get">;
  readonly startStudioEmailAuth: InvokeMethod<"openpets:studio-auth-email-start">;
  readonly verifyStudioEmailAuth: InvokeMethod<"openpets:studio-auth-email-verify">;
  readonly startStudioGoogleAuth: InvokeMethod<"openpets:studio-auth-google-start">;
  readonly logoutStudio: InvokeMethod<"openpets:studio-auth-logout">;
  readonly listFeed: InvokeMethod<"openpets:feed-list">;
  readonly getPetChoice: InvokeMethod<"openpets:feed-pet-choice-get">;
  readonly votePetChoice: InvokeMethod<"openpets:feed-pet-choice-vote">;
  readonly getFeedChallenges: InvokeMethod<"openpets:feed-challenges-get">;
  readonly getFeedChallenge: InvokeMethod<"openpets:feed-challenge-get">;
  readonly enterFeedChallenge: InvokeMethod<"openpets:feed-challenge-enter">;
  readonly postFeedChallengePhoto: InvokeMethod<"openpets:feed-challenge-photo">;
  readonly getCreatorProfile: InvokeMethod<"openpets:feed-creator-profile-get">;
  readonly getCreatorMoments: InvokeMethod<"openpets:feed-creator-moments-get">;
  readonly getLeaderboard: InvokeMethod<"openpets:feed-leaderboard-get">;
  readonly updateStudioProfile: InvokeMethod<"openpets:studio-profile-update">;
  readonly uploadStudioCover: InvokeMethod<"openpets:studio-cover-upload">;
  readonly applyStudioCoverTemplate: InvokeMethod<"openpets:studio-cover-template">;
  readonly uploadStudioAvatar: InvokeMethod<"openpets:studio-avatar-upload">;
  readonly deleteStudioAvatar: InvokeMethod<"openpets:studio-avatar-delete">;
  readonly listFeedNotifications: InvokeMethod<"openpets:feed-notifications-list">;
  readonly getUnreadFeedNotificationCount: InvokeMethod<"openpets:feed-notifications-unread">;
  readonly markFeedNotificationsRead: InvokeMethod<"openpets:feed-notifications-read">;
  readonly getSupportConversation: InvokeMethod<"openpets:support-get">;
  readonly sendSupportMessage: InvokeMethod<"openpets:support-send">;
  readonly markSupportRead: InvokeMethod<"openpets:support-read">;
  readonly getUsageProgress: InvokeMethod<"openpets:usage-get">;
  readonly showUsageBadge: InvokeMethod<"openpets:usage-badge-show">;
  readonly heartFeedItem: InvokeMethod<"openpets:feed-heart">;
  readonly listFeedComments: InvokeMethod<"openpets:feed-comments-list">;
  readonly addFeedComment: InvokeMethod<"openpets:feed-comment-add">;
  readonly deleteFeedComment: InvokeMethod<"openpets:feed-comment-delete">;
  readonly reportFeedItem: InvokeMethod<"openpets:feed-report">;
  readonly pickFeedImages: InvokeMethod<"openpets:feed-pick-images">;
  readonly stageFeedImageBytes: InvokeMethod<"openpets:feed-stage-image-bytes">;
  readonly unstageFeedImage: InvokeMethod<"openpets:feed-unstage-image">;
  readonly createFeedMoment: InvokeMethod<"openpets:feed-moment-create">;
  readonly deleteFeedMoment: InvokeMethod<"openpets:feed-moment-delete">;
  readonly listCommunityPets: InvokeMethod<"openpets:feed-list-community-pets">;
  readonly listFeaturedGalleryPets: InvokeMethod<"openpets:feed-list-featured-pets">;
  readonly setPetFeatured: InvokeMethod<"openpets:feed-set-pet-featured">;
  readonly installFeedCommunityPet: InvokeMethod<"openpets:feed-install-community-pet">;
  readonly copyFeedShareLink: InvokeMethod<"openpets:feed-copy-share-link">;
  readonly openStudioWebPath: InvokeMethod<"openpets:feed-open-studio-path">;
  readonly onStudioSessionChanged: EventSubscriber<"openpets:studio-session-changed">;
  readonly onStudioAuthError: EventSubscriber<"openpets:studio-auth-error">;
  readonly resetDefaultPetPosition: InvokeMethod<"openpets:reset-default-pet-position">;
  readonly getPluginsSnapshot: InvokeMethod<"openpets:plugins-snapshot">;
  readonly setInspectedPluginId: InvokeMethod<"openpets:plugins-inspected-id">;
  readonly getMarketplacePlugins: InvokeMethod<"openpets:plugins-marketplace-list">;
  readonly getMarketplacePlugin: InvokeMethod<"openpets:plugins-marketplace-detail">;
  readonly setPluginEnabled: InvokeMethod<"openpets:plugins-set-enabled">;
  readonly savePluginConfig: InvokeMethod<"openpets:plugins-save-config">;
  readonly pickPluginConfigSound: InvokeMethod<"openpets:plugins-pick-config-sound">;
  readonly reloadPlugin: InvokeMethod<"openpets:plugins-reload">;
  readonly refreshLocalPlugin: InvokeMethod<"openpets:plugins-refresh-local">;
  readonly executePluginCommand: InvokeMethod<"openpets:plugins-execute-command">;
  readonly loadLocalPlugin: InvokeMethod<"openpets:plugins-load-local">;
  readonly installCatalogPlugin: InvokeMethod<"openpets:plugins-install-catalog">;
  readonly updateCatalogPlugin: InvokeMethod<"openpets:plugins-update-catalog">;
  readonly uninstallPlugin: InvokeMethod<"openpets:plugins-uninstall">;
  readonly stopLocalOverride: InvokeMethod<"openpets:plugins-stop-local-override">;
  readonly resetPluginData: InvokeMethod<"openpets:plugins-reset-data">;
  readonly revealPluginFolder: InvokeMethod<"openpets:plugins-reveal-folder">;
  readonly getPluginInspector: InvokeMethod<"openpets:plugins-inspector">;
  readonly getPluginOverview: InvokeMethod<"openpets:plugins-overview">;
  readonly executePluginOverviewAction: InvokeMethod<"openpets:plugins-overview-action">;
  readonly getProviderProfiles: InvokeMethod<"openpets:provider-profiles-get">;
  readonly saveProviderConfiguration: InvokeMethod<"openpets:provider-profile-save">;
  readonly testProviderConfiguration: InvokeMethod<"openpets:provider-profile-test">;
  readonly beginProviderTranscriptionTest: InvokeMethod<"openpets:provider-profile-test-begin">;
  readonly finishProviderTranscriptionTest: InvokeMethod<"openpets:provider-profile-test-finish">;
  readonly cancelProviderTranscriptionTest: InvokeMethod<"openpets:provider-profile-test-cancel">;
  readonly playProviderPreview: InvokeMethod<"openpets:provider-preview-play">;
  readonly stopProviderPreview: InvokeMethod<"openpets:provider-preview-stop">;
  readonly openProviderKeyPage: InvokeMethod<"openpets:provider-key-page-open">;
  readonly createProviderProfile: InvokeMethod<"openpets:provider-profile-create">;
  readonly updateProviderProfile: InvokeMethod<"openpets:provider-profile-update">;
  readonly deleteProviderProfile: InvokeMethod<"openpets:provider-profile-delete">;
  readonly selectProviderProfile: InvokeMethod<"openpets:provider-profile-select">;
  readonly updateProviderGates: InvokeMethod<"openpets:provider-gates-update">;
  readonly setProviderProfileCredential: InvokeMethod<"openpets:provider-profile-credential-set">;
  readonly getProviderProfileCredentialStatus: InvokeMethod<"openpets:provider-profile-credential-status">;
  readonly deleteProviderProfileCredential: InvokeMethod<"openpets:provider-profile-credential-delete">;
  readonly getCatalog: InvokeMethod<"openpets:get-catalog">;
  readonly getMotionCatalog: InvokeMethod<"openpets:get-motion-catalog">;
  readonly getMotionUnlocks: InvokeMethod<"openpets:get-motion-unlocks">;
  readonly claimMotionUnlock: InvokeMethod<"openpets:claim-motion-unlock">;
  readonly purchaseMotionUnlock: InvokeMethod<"openpets:purchase-motion-unlock">;
  readonly getStudioCredits: InvokeMethod<"openpets:studio-credits-get">;
  readonly getStudioBillingPacks: InvokeMethod<"openpets:studio-billing-packs">;
  readonly startStudioBillingCheckout: InvokeMethod<"openpets:studio-billing-checkout">;
  readonly confirmStudioBillingCheckout: InvokeMethod<"openpets:studio-billing-confirm">;
  readonly getStudioBillingPurchases: InvokeMethod<"openpets:studio-billing-purchases">;
  readonly getStudioEarn: InvokeMethod<"openpets:studio-earn-get">;
  readonly joinStudioInvite: InvokeMethod<"openpets:studio-invite-join">;
  readonly consumeStudioBillingResult: InvokeMethod<"openpets:studio-billing-result-consume">;
  readonly pickStudioProjectPhotos: InvokeMethod<"openpets:studio-project-pick-photos">;
  readonly stageStudioProjectPhoto: InvokeMethod<"openpets:studio-project-stage-photo">;
  readonly clearStudioProjectPhotos: InvokeMethod<"openpets:studio-project-clear-photos">;
  readonly listStudioProjects: InvokeMethod<"openpets:studio-projects-list">;
  readonly getStudioProject: InvokeMethod<"openpets:studio-project-get">;
  readonly createStudioProject: InvokeMethod<"openpets:studio-project-create">;
  readonly createStudioOutfit: InvokeMethod<"openpets:studio-outfit-create">;
  readonly deleteStudioOutfit: InvokeMethod<"openpets:studio-outfit-delete">;
  readonly moreStudioProjectLooks: InvokeMethod<"openpets:studio-project-more-looks">;
  readonly retryStudioProjectLook: InvokeMethod<"openpets:studio-project-retry-look">;
  readonly approveStudioProjectLook: InvokeMethod<"openpets:studio-project-approve">;
  readonly setStudioProjectSharing: InvokeMethod<"openpets:studio-project-set-sharing">;
  readonly deleteStudioProject: InvokeMethod<"openpets:studio-project-delete">;
  readonly installStudioProject: InvokeMethod<"openpets:studio-project-install">;
  readonly redoStudioProjectAnimation: InvokeMethod<"openpets:studio-project-redo">;
  readonly addStudioClip: InvokeMethod<"openpets:studio-clip-add">;
  readonly redoStudioClip: InvokeMethod<"openpets:studio-clip-redo">;
  readonly useStudioClipTake: InvokeMethod<"openpets:studio-clip-use-take">;
  readonly removeStudioClip: InvokeMethod<"openpets:studio-clip-remove">;
  readonly getStudioAnimationFrames: InvokeMethod<"openpets:studio-animation-frames">;
  readonly pickStudioAnimationFrames: InvokeMethod<"openpets:studio-animation-pick">;
  readonly saveStudioAnimationFrames: InvokeMethod<"openpets:studio-animation-save-frames">;
  readonly updateStudioProjectDetails: InvokeMethod<"openpets:studio-project-update-details">;
  readonly onStudioCreditsChanged: EventSubscriber<"openpets:studio-credits-changed">;
  readonly onStudioBillingResult: EventSubscriber<"openpets:studio-billing-result">;
  readonly startPrimaryFetch: InvokeMethod<"openpets:start-primary-fetch">;
  readonly onMotionUnlocksChanged: EventSubscriber<"openpets:motion-unlocks-changed">;
  readonly getCatalogPage: InvokeMethod<"openpets:get-catalog-page">;
  readonly getCatalogSearch: InvokeMethod<"openpets:get-catalog-search">;
  readonly getCatalogInsights: InvokeMethod<"openpets:get-catalog-insights">;
  readonly recordCatalogPetView: InvokeMethod<"openpets:record-catalog-pet-view">;
  readonly setPetFavorite: (
    petId: string,
    favorited: boolean,
    insightsSlug?: string,
  ) => Promise<ControlCenterInvokeResult<"openpets:set-pet-favorite">>;
  readonly setPetRating: (
    petId: string,
    paws: number | null,
    insightsTarget?: PetInsightsTarget,
  ) => Promise<ControlCenterInvokeResult<"openpets:set-pet-rating">>;
  readonly setDefaultPet: InvokeMethod<"openpets:set-default-pet">;
  readonly setPetPoolOrder: InvokeMethod<"openpets:set-pet-pool-order">;
  readonly getPetWardrobe: InvokeMethod<"openpets:get-pet-wardrobe">;
  readonly getPetModelFacts: InvokeMethod<"openpets:get-pet-model-facts">;
  readonly getPetModel: InvokeMethod<"openpets:get-pet-model">;
  readonly updatePetAccessory: (
    petId: string,
    accessoryId: string,
    choice: PetAccessoryChoice,
  ) => Promise<ControlCenterInvokeResult<"openpets:update-pet-accessory">>;
  readonly onPetAccessoriesChanged: EventSubscriber<"openpets:pet-accessories-changed">;
  readonly getPetAnimations: (
    petId: string,
    outfitId: string,
  ) => Promise<ControlCenterInvokeResult<"openpets:get-pet-animations">>;
  readonly getPetAnimationClip: (
    petId: string,
    clipId: string,
  ) => Promise<ControlCenterInvokeResult<"openpets:get-pet-animation-clip">>;
  readonly getPetActivities: InvokeMethod<"openpets:get-pet-activities">;
  readonly setPetActivityEnabled: (
    petId: string,
    activityId: string,
    enabled: boolean,
  ) => Promise<ControlCenterInvokeResult<"openpets:set-pet-activity-enabled">>;
  readonly playPetActivity: (
    petId: string,
    activityId: string,
  ) => Promise<ControlCenterInvokeResult<"openpets:play-pet-activity">>;
  readonly updatePetWardrobe: (
    petId: string,
    patch: PetWardrobeUpdate,
  ) => Promise<ControlCenterInvokeResult<"openpets:update-pet-wardrobe">>;
  readonly retryPetOutfit: (
    petId: string,
    outfitId: string,
  ) => Promise<ControlCenterInvokeResult<"openpets:retry-pet-outfit">>;
  readonly onPetWardrobeChanged: EventSubscriber<"openpets:pet-wardrobe-changed">;
  readonly installPetWardrobe: InvokeMethod<"openpets:install-pet-wardrobe">;
  readonly installPet: InvokeMethod<"openpets:install-pet">;
  readonly onPetInstallProgress: EventSubscriber<"openpets:pet-install-progress">;
  readonly installLocalPet: InvokeMethod<"openpets:install-local-pet">;
  readonly openGallery: InvokeMethod<"openpets:open-gallery">;
  readonly openMarketplacePage: InvokeMethod<"openpets:open-marketplace-page">;
  readonly requestTeamAccess: InvokeMethod<"openpets:teams-request-access">;
  readonly sendCreatorRequest: InvokeMethod<"openpets:creators-send-request">;
  readonly openOrganizationsPage: InvokeMethod<"openpets:open-organizations-page">;
  readonly openSocialLink: InvokeMethod<"openpets:open-social-link">;
  readonly removePet: InvokeMethod<"openpets:remove-pet">;
  readonly onRouteChange: EventSubscriber<"openpets:control-center-route">;
  readonly onManagerCheckInsRefresh: EventSubscriber<"openpets:manager-check-ins-refresh">;
  readonly onPluginsRefresh: EventSubscriber<"openpets:plugins-refresh">;
  readonly onPluginOverviewChanged: EventSubscriber<"openpets:plugin-overview-changed">;
  readonly onDashboardRefresh: EventSubscriber<"openpets:dashboard-refresh">;
  readonly onSettingsRefresh: EventSubscriber<"openpets:settings-refresh">;
  readonly onCompanionsRefresh: EventSubscriber<"openpets:companions-refresh">;
  readonly onPetsRefresh: EventSubscriber<"openpets:pets-refresh">;
  readonly onProvidersRefresh: EventSubscriber<"openpets:providers-refresh">;
  readonly getAiSetupSnapshot: InvokeMethod<"openpets:ai-setup-snapshot">;
  readonly getAiSetupPrompt: InvokeMethod<"openpets:ai-setup-prompt">;
  readonly getAiSetupSkill: InvokeMethod<"openpets:ai-setup-skill">;
  readonly clearAiSetupActivity: InvokeMethod<"openpets:ai-setup-clear-activity">;
  readonly onAiSetupActivity: EventSubscriber<"openpets:ai-setup-activity">;
  readonly onUpdateStatusChanged: EventSubscriber<"openpets:update-status-changed">;
  readonly getIntegrationsState: InvokeMethod<"openpets:agent-setup-snapshot">;
  readonly runIntegrationAction: InvokeMethod<"openpets:agent-setup-action">;
  readonly updateIntegrationCommandPaths: InvokeMethod<"openpets:agent-setup-command-paths">;
  readonly getRemoteSnapshot: InvokeMethod<"openpets:remote-get-snapshot">;
  readonly configureRemote: InvokeMethod<"openpets:remote-configure">;
  readonly pairRemoteClient: InvokeMethod<"openpets:remote-pair-client">;
  readonly rotateRemoteClient: InvokeMethod<"openpets:remote-rotate-client">;
  readonly revokeRemoteClient: InvokeMethod<"openpets:remote-revoke-client">;
}
