import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { writeAtomicBytes } from "../shared/atomic-json-store.js";
import { dirname, isAbsolute, join, normalize } from "node:path";
import { randomUUID } from "node:crypto";

import { app } from "electron";
import { isValidZedNodeCommand } from "@open-pets/zed";
import { validatePetSpritesheetPath } from "install-pet/spritesheet";
import { maxCodexPetJsonBytes } from "@open-pets/pet-format/metadata";
import { validatePetPackageMetadata } from "@open-pets/pet-format/package";
import { motionMaxClipBytes } from "@open-pets/pet-format/motion";
import { motionMaxTotalBytes } from "@open-pets/pet-format/node/package-validation";

import { appUpdateChannelOptions, type AppUpdateChannel, defaultAppUpdateChannel, defaultAutoUpdateApp, defaultAutoUpdatePets, defaultAutoUpdatePlugins, normalizeAppUpdateChannel, bubbleDurationScaleOptions, bubbleScaleOptions, defaultMotionPlaybackSpeed, motionPlaybackSpeedOptions, normalizeMotionPlaybackSpeed, type MotionPlaybackSpeedValue, defaultBubbleDurationScale, defaultBubbleScale, defaultBubbleTheme, normalizeBubbleDurationScale, normalizeBubbleScale, normalizeBubbleTheme, type BubbleDurationScaleValue, type BubbleScaleValue, type BubbleTheme, defaultAppearanceTheme, defaultHudScale, defaultIdleCursorGazeEnabled, defaultPetButtonsPosition, defaultPetButtonsSize, defaultPetScale, defaultWaitingAnimationDurationMs, getHudScaleForPetScale, markOnboardingCompleted, normalizeAppearanceTheme, normalizeHudScale, normalizeIdleCursorGazeEnabled, normalizeOnboardingCompleted, normalizePetButtonsPosition, normalizePetButtonsSize, normalizePetConfinementEnabled, normalizePetCrossDisplayEnabled, normalizePetGravityEnabled, normalizePetHorizontalFlip, normalizePetPhysicsFraction, defaultPetBounciness, defaultPetFloorFriction, normalizePetScale, normalizeWaitingAnimationDurationMs, hudScaleOptions, petScaleOptions, togglePetHorizontalFlipMap, waitingAnimationDurationOptions, type AppearanceTheme, type HudScaleValue, type PetButtonsPosition, type PetButtonsSize, type PetScaleValue, type WaitingAnimationDurationMs } from "./app-state-core.js";
import { builtInPet, legacyBuiltInPetId } from "../pets/built-in-pet.js";
import { normalizeDefaultPetPositionState, normalizePosition, recordDefaultPetPositionState, resetDefaultPetPositionState, type DefaultPetPosition } from "../pets/default-pet-position-state.js";
import { isSupportedLocale, type LocalePreference } from "../i18n/catalog.js";
import { allowedReactions, type OpenPetsReaction } from "../ipc/local-ipc-protocol.js";
import { warn } from "../shared/logger.js";
import {
  assertSafePetId,
  getInstalledPetDir,
  getTeamPetDir,
} from "../pets/pet-paths.js";
import { normalizePetPoolOrder } from "../pets/pet-pool.js";
import { normalizePinnedPetIds, normalizePinnedPetPositions, prunePinnedPetPositions } from "../pets/pinned-pets.js";
import {
  automaticOutfitChoice,
  defaultOutfitId,
  isSafeOutfitId,
  maxPetOutfits,
  normalizePetWardrobePreference,
  normalizePetWardrobePreferences,
  type PetWardrobePreference,
  type PetWardrobePreferences,
} from "@open-pets/pet-format/wardrobe";
import type {
  CatalogMotionOutfitMeta,
  CatalogPetRarity,
  CatalogUnlockRule,
} from "@open-pets/pet-format/catalog-validation";
import {
  emptyMotionLocalProgress,
  parseMotionUnlockTargetKey,
  type MotionLocalProgress,
  type MotionUnlockReason,
  type MotionUnlockedRecord,
} from "@open-pets/pet-format/motion-unlocks";
import { normalizePetActivityPreferences } from "../pets/pet-activity-policy.js";
import { normalizeVoiceDeviceId } from "../voice/voice-device-resolver.js";
import { publishPluginAgentActivity } from "../plugins/plugin-events-source.js";
import { defaultPetAssistantPersonality, mergePetAssistantPersonality, normalizePetAssistantPersonality, petAssistantPersonalityLimits, validatePetAssistantPersonalityPatch, type PetAssistantPersonality, type PetAssistantPersonalityPatch } from "../assistant/pet-assistant-personality.js";
import { isCanonicalGlobalShortcut } from "../app/global-shortcut-service.js";
import { normalizeLastSeenWhatsNewVersion, resolveMarkedSeenWhatsNewVersion, resolveStartupLastSeenWhatsNewVersion } from "../updates/whats-new.js";
import { normalizeCompanions, patchCompanion, type CompanionPatch, type CompanionRecord, type CompanionSnapshot } from "./companion-state.js";
import { encodeV5State, isFileAccessError, pendingPetRediscoveryMarkerName, prepareV5Domain, type V5DomainOrigin } from "./v5-domain.js";
import { transactionPattern, transactionRootName } from "../pets/pet-install-transaction-protocol.js";

export { normalizePetPoolOrder } from "../pets/pet-pool.js";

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
  } | {
    readonly kind: "team";
    readonly organizationId: string;
    readonly itemId: string;
    readonly artifactVersionId: string;
    readonly releaseId: string;
  };
  readonly broken?: boolean;
  readonly brokenReason?: string;
}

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
    /** Color scheme of transient speech bubbles; "system" follows the desktop's dark mode. */
    readonly bubbleTheme: BubbleTheme;
    readonly waitingAnimationDurationMs: WaitingAnimationDurationMs;
    /** Whether idle V2 pets follow the global cursor. Defaults to true. */
    readonly idleCursorGazeEnabled: boolean;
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
    /** Explicitly enabled native idle activities per pet. Absent means none. */
    readonly enabledPetActivityIds?: Readonly<Record<string, readonly string[]>>;
    /** Pet IDs the user hearted / saved as favorites in Control Center. */
    readonly favoritePetIds?: readonly string[];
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

export { appUpdateChannelOptions, type AppUpdateChannel, defaultAppUpdateChannel, defaultAutoUpdateApp, defaultAutoUpdatePets, defaultAutoUpdatePlugins, normalizeAppUpdateChannel, bubbleDurationScaleOptions, bubbleScaleOptions, defaultMotionPlaybackSpeed, motionPlaybackSpeedOptions, normalizeMotionPlaybackSpeed, type MotionPlaybackSpeedValue, defaultBubbleDurationScale, defaultBubbleScale, normalizeBubbleDurationScale, normalizeBubbleScale, type BubbleDurationScaleValue, type BubbleScaleValue, type BubbleTheme, defaultAppearanceTheme, defaultHudScale, defaultIdleCursorGazeEnabled, defaultPetButtonsPosition, defaultPetButtonsSize, defaultPetScale, defaultWaitingAnimationDurationMs, getHudScaleForPetScale, normalizeAppearanceTheme, normalizeHudScale, normalizeIdleCursorGazeEnabled, normalizePetButtonsPosition, normalizePetButtonsSize, normalizePetHorizontalFlip, normalizePetScale, normalizeWaitingAnimationDurationMs, hudScaleOptions, petScaleOptions, waitingAnimationDurationOptions, type AppearanceTheme, type HudScaleValue, type PetButtonsPosition, type PetButtonsSize, type PetScaleValue, type WaitingAnimationDurationMs };
export { defaultPetAssistantPersonality, normalizePetAssistantPersonality, resolveCompanionDisplayName, type PetAssistantPersonality, type PetAssistantPersonalityPatch } from "../assistant/pet-assistant-personality.js";

export type OpenPetsPreferencePatch = Omit<Partial<OpenPetsStateV1["preferences"]>, "personality"> & {
  readonly personality?: PetAssistantPersonalityPatch;
};

const directInstallLockName = ".install-pet.lock";
const directInstallLockStaleMs = 10 * 60 * 1000;
let statePath: string | null = null;
let currentState: OpenPetsStateV1 | null = null;
let startupInstallLockPath: string | null = null;
let domainRootPath: string | null = null;
let domainOrigin: V5DomainOrigin | null = null;
let installedAvailabilityChecked = false;
let needsDiskPetRediscovery = false;
let droppedInvalidPetsDuringStartup = false;
const companionListeners = new Set<(snapshot: CompanionSnapshot) => void>();

export function getCompanionSnapshot(): CompanionSnapshot {
  return structuredClone(getInitializedState().companions);
}

export function subscribeCompanions(listener: (snapshot: CompanionSnapshot) => void): () => void {
  companionListeners.add(listener);
  return () => companionListeners.delete(listener);
}

export function ensureCompanion(petId: string): CompanionRecord {
  const companion = getInitializedState().companions.companions.find((item) => item.petId === petId);
  if (!companion) throw new Error(`Pet is not installed: ${petId}`);
  return structuredClone(companion);
}

export function setPrimaryCompanion(id: string): CompanionSnapshot {
  const state = getInitializedState();
  const companion = state.companions.companions.find((item) => item.id === id);
  if (!companion || !state.pets.installed.some((pet) => pet.id === companion.petId && !pet.broken)) {
    throw new Error(`Companion is not available: ${id}`);
  }
  if (id === state.companions.primaryCompanionId) return getCompanionSnapshot();
  commitState(normalizeState({ ...state, companions: { ...state.companions, primaryCompanionId: id } }));
  return getCompanionSnapshot();
}

export function updateCompanion(id: string, patch: CompanionPatch): CompanionSnapshot {
  const state = getInitializedState();
  commitState(normalizeState({ ...state, companions: patchCompanion(state.companions, id, patch) }));
  return getCompanionSnapshot();
}

export function setPluginPresenter(pluginId: string, id: string | null): CompanionSnapshot {
  if (typeof pluginId !== "string" || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(pluginId)) throw new Error("Invalid plugin id.");
  const state = getInitializedState();
  if (id !== null && !state.companions.companions.some((companion) => companion.id === id)) throw new Error("Unknown companion.");
  const presenters = { ...state.companions.pluginPresenters };
  if (id === null) delete presenters[pluginId];
  else presenters[pluginId] = id;
  commitState(normalizeState({ ...state, companions: { ...state.companions, pluginPresenters: presenters } }));
  return getCompanionSnapshot();
}

const activityFlushDelayMs = 500;
let activityFlushTimer: NodeJS.Timeout | null = null;
let activityDirty = false;

function clearActivityFlushTimer(): void {
  if (!activityFlushTimer) return;
  clearTimeout(activityFlushTimer);
  activityFlushTimer = null;
}

/** Flush any coalesced `recordOpenPetsActivity()` writes synchronously before shutdown. */
export function flushPendingAppStateSync(): void {
  clearActivityFlushTimer();
  if (!activityDirty || !currentState || !statePath) {
    activityDirty = false;
    return;
  }
  activityDirty = false;
  writeStateToDisk(currentState);
}

export function initializeAppState(): void {
  clearActivityFlushTimer();
  activityDirty = false;
  const userDataPath = app.getPath("userData");
  installedAvailabilityChecked = false;
  needsDiskPetRediscovery = false;
  droppedInvalidPetsDuringStartup = false;
  startupInstallLockPath = acquireStartupInstallLock(userDataPath);
  try {
    const domain = prepareV5Domain({
      userDataPath,
      normalizeState: (source, origin) => {
        const normalized = normalizeState(source, false, userDataPath);
        return serializeState(withStartupWhatsNewSeenVersion(normalized, origin === "fresh"));
      },
      validateState: validatePersistedState,
      onLegacyArchiveUnavailable: () => {
        warn("state", "v4 conversation history could not be imported; the original archive was left in place");
      },
      onRecovery: (event) => {
        warn("state", "recovered OpenPets state during startup", {
          kind: event.kind,
          reason: event.reason,
          ...("backupPath" in event && event.backupPath ? { backupPath: event.backupPath } : {}),
          ...("quarantinePath" in event ? { quarantinePath: event.quarantinePath } : {}),
        });
      },
      shouldMarkPendingRediscovery: () => droppedInvalidPetsDuringStartup,
    });
    const persisted = readStateFile(domain.statePath);
    validatePersistedState(persisted);
    statePath = domain.statePath;
    domainRootPath = domain.rootPath;
    domainOrigin = domain.origin;
    needsDiskPetRediscovery = domain.recovered
      || droppedInvalidPetsDuringStartup
      || existsSync(join(domain.rootPath, pendingPetRediscoveryMarkerName));
    currentState = normalizeState(persisted, false);
    console.log(`OpenPets state initialized at ${statePath}.`);
  } catch (error) {
    statePath = null;
    domainRootPath = null;
    domainOrigin = null;
    needsDiskPetRediscovery = false;
    droppedInvalidPetsDuringStartup = false;
    currentState = null;
    releaseStartupInstallLock();
    throw error;
  }
}

export function getV5DomainRootPath(): string {
  if (!domainRootPath) throw new Error("OpenPets v5 domain has not been initialized.");
  return domainRootPath;
}

export function getV5DomainOrigin(): V5DomainOrigin {
  if (!domainOrigin) throw new Error("OpenPets v5 domain has not been initialized.");
  return domainOrigin;
}

export function releaseStartupInstallLock(): void {
  const lockPath = startupInstallLockPath;
  startupInstallLockPath = null;
  if (lockPath) rmSync(lockPath, { recursive: true, force: true });
}

export function getAppStateSnapshot(): OpenPetsStateV1 {
  return cloneState(getInitializedState());
}

export function updatePreferences(patch: OpenPetsPreferencePatch): OpenPetsStateV1 {
  const state = getInitializedState();
  for (const [key, requireSafeNodeCommand] of [
    ["claudeCommandPath", false],
    ["nodeCommandPath", true],
    ["opencodeCommandPath", false],
    ["openclawCommandPath", false],
  ] as const) {
    const value = patch[key];
    if (value !== undefined && !validateAvailableCommandPath(value, requireSafeNodeCommand)) {
      throw new Error(`Invalid or unavailable ${key}.`);
    }
  }
  let companions = state.companions;
  if (patch.defaultPetId !== undefined && patch.defaultPetId !== state.preferences.defaultPetId) {
    const target = companions.companions.find((item) => item.petId === patch.defaultPetId);
    if (!target || state.pets.installed.find((pet) => pet.id === target.petId)?.broken) throw new Error("Default pet is unavailable.");
    companions = { ...companions, primaryCompanionId: target.id };
  }
  if (patch.personality !== undefined || patch.openDefaultPetOnLaunch !== undefined) {
    companions = patchCompanion(companions, companions.primaryCompanionId, {
      ...(patch.personality === undefined ? {} : { personality: patch.personality }),
      ...(patch.openDefaultPetOnLaunch === undefined ? {} : { visible: patch.openDefaultPetOnLaunch }),
    });
  }
  if (patch.pinnedPets !== undefined) {
    const pins = normalizePinnedPetIds(patch.pinnedPets) ?? [];
    for (const item of companions.companions) {
      if (item.id !== companions.primaryCompanionId) companions = patchCompanion(companions, item.id, { visible: pins.includes(item.petId) });
    }
  }
  const preferences = normalizePreferences({
    ...state.preferences,
    ...patch,
    personality: patch.personality === undefined
      ? state.preferences.personality
      : mergePetAssistantPersonality(state.preferences.personality, patch.personality),
  });

  const nextState = normalizeState({
    ...state,
    preferences,
    companions,
  });

  commitState(nextState);
  return getAppStateSnapshot();
}

export function getLastSeenWhatsNewVersion(): string | undefined {
  return getInitializedState().preferences.lastSeenWhatsNewVersion;
}

/** Records the running app version as seen; never moves the recorded version backwards. */
export function markWhatsNewSeen(currentVersion: string): OpenPetsStateV1 {
  const state = getInitializedState();
  const lastSeenWhatsNewVersion = resolveMarkedSeenWhatsNewVersion(state.preferences.lastSeenWhatsNewVersion, currentVersion);
  if (lastSeenWhatsNewVersion === state.preferences.lastSeenWhatsNewVersion) {
    return getAppStateSnapshot();
  }

  const nextState = normalizeState({
    ...state,
    preferences: {
      ...state.preferences,
      lastSeenWhatsNewVersion,
    },
  });
  commitState(nextState);
  return getAppStateSnapshot();
}

export function isOnboardingCompleted(): boolean {
  return getInitializedState().preferences.onboardingCompleted;
}

export function completeOnboarding(): OpenPetsStateV1 {
  const state = getInitializedState();
  const nextState = normalizeState(markOnboardingCompleted(state));
  commitState(nextState);
  return getAppStateSnapshot();
}

export function setDefaultPet(defaultPetId: string): OpenPetsStateV1 {
  const state = getInitializedState();
  const targetPet = state.pets.installed.find((pet) => pet.id === defaultPetId);

  if (!targetPet) {
    throw new Error(`Cannot set unknown pet as default: ${defaultPetId}`);
  }

  if (targetPet.broken) {
    throw new Error(`Cannot set broken pet as default: ${defaultPetId}`);
  }

  setPrimaryCompanion(ensureCompanion(defaultPetId).id);
  return getAppStateSnapshot();
}

export function isPetFlippedHorizontally(petId: string): boolean {
  return Boolean(getInitializedState().preferences.petHorizontalFlip?.[petId]);
}

export function getPetWardrobePreference(petId: string): PetWardrobePreference | undefined {
  return getInitializedState().preferences.petWardrobePreferences?.[petId];
}

export function getEnabledPetActivityIds(petId: string): readonly string[] {
  return getInitializedState().preferences.enabledPetActivityIds?.[petId] ?? [];
}

export function setEnabledPetActivityIds(petId: string, ids: readonly string[]): void {
  assertSafePetId(petId);
  updatePreferences({
    enabledPetActivityIds: {
      ...getInitializedState().preferences.enabledPetActivityIds,
      [petId]: ids,
    },
  });
}

export function getFavoritePetIds(): readonly string[] {
  return getInitializedState().preferences.favoritePetIds ?? [];
}

/** Toggle a pet in the user's persisted favorites list and return the updated list. */
export function setPetFavorite(petId: string, favorited: boolean): readonly string[] {
  assertSafePetId(petId);
  const current = getFavoritePetIds();
  const next = favorited
    ? (current.includes(petId) ? current : [petId, ...current].slice(0, 500))
    : current.filter((candidate) => candidate !== petId);
  updatePreferences({ favoritePetIds: next });
  return getFavoritePetIds();
}

/** Return the raw persisted Motion unlock progress (including account-scoped records). */
export function getPersistedMotionProgress(): PersistedMotionProgress {
  return getInitializedState().preferences.motionProgress ?? { fetchRounds: 0 };
}

/**
 * Return local Motion unlock progress scoped to the optional signed-in Studio
 * account ID so Studio-earned records never leak across accounts on a shared machine.
 */
export function getMotionLocalProgress(activeAccountId?: string | null): MotionLocalProgress {
  const persisted = getPersistedMotionProgress();
  const filtered: Record<string, MotionUnlockedRecord> = {};
  for (const [key, record] of Object.entries(persisted.unlockedRecords ?? {})) {
    if (record.reason === "fetch_count") {
      filtered[key] = {
        targetKey: record.targetKey,
        unlockedAt: record.unlockedAt,
        reason: record.reason,
      };
    }
  }
  if (activeAccountId) {
    for (const [key, record] of Object.entries(persisted.accountUnlockedRecords?.[activeAccountId] ?? {})) {
      filtered[key] = {
        targetKey: record.targetKey,
        unlockedAt: record.unlockedAt,
        reason: record.reason,
      };
    }
  }
  return {
    fetchRounds: persisted.fetchRounds,
    unlockedRecords: Object.keys(filtered).length > 0 ? filtered : emptyMotionLocalProgress.unlockedRecords,
  };
}

/** Increment the persisted local Fetch round counter and return the updated progress. */
export function incrementMotionFetchRounds(): PersistedMotionProgress {
  const current = getPersistedMotionProgress();
  const nextRounds = Math.min(1_000_000, Math.max(0, current.fetchRounds) + 1);
  updatePreferences({
    motionProgress: {
      fetchRounds: nextRounds,
      ...(current.unlockedRecords ? { unlockedRecords: current.unlockedRecords } : {}),
      ...(current.accountUnlockedRecords ? { accountUnlockedRecords: current.accountUnlockedRecords } : {}),
    },
  });
  return getPersistedMotionProgress();
}

/** Persist newly unlocked target provenance records (preserving earliest unlock timestamp per scope). */
export function recordUnlockedMotionRecords(
  records: readonly PersistedMotionUnlockedRecord[],
): PersistedMotionProgress {
  if (records.length === 0) {
    return getPersistedMotionProgress();
  }
  const current = getPersistedMotionProgress();
  const nextLocal: Record<string, MotionUnlockedRecord> = {
    ...(current.unlockedRecords ?? {}),
  };
  const nextByAccount: Record<string, Record<string, MotionUnlockedRecord>> = {};
  for (const [accountId, map] of Object.entries(current.accountUnlockedRecords ?? {})) {
    nextByAccount[accountId] = { ...map };
  }
  let changed = false;
  for (const record of records) {
    const cleanRecord: MotionUnlockedRecord = {
      targetKey: record.targetKey,
      unlockedAt: record.unlockedAt,
      reason: record.reason,
    };
    if (record.reason === "fetch_count") {
      if (!nextLocal[record.targetKey]) {
        nextLocal[record.targetKey] = cleanRecord;
        changed = true;
      }
      continue;
    }
    if (!record.accountId) {
      continue;
    }
    const accountBucket = nextByAccount[record.accountId] ?? {};
    if (!accountBucket[record.targetKey]) {
      accountBucket[record.targetKey] = cleanRecord;
      nextByAccount[record.accountId] = accountBucket;
      changed = true;
    }
  }
  if (!changed) {
    return current;
  }
  updatePreferences({
    motionProgress: {
      fetchRounds: current.fetchRounds,
      ...(Object.keys(nextLocal).length > 0 ? { unlockedRecords: nextLocal } : {}),
      ...(Object.keys(nextByAccount).length > 0 ? { accountUnlockedRecords: nextByAccount } : {}),
    },
  });
  return getPersistedMotionProgress();
}

export function getInstalledPetCatalogMeta(petId: string): CachedMotionCatalogMeta | undefined {
  return getInitializedState().preferences.installedPetCatalogMeta?.[petId];
}

export function setInstalledPetCatalogMeta(
  petId: string,
  meta: CachedMotionCatalogMeta | undefined,
): void {
  assertSafePetId(petId);
  const current = getInitializedState().preferences.installedPetCatalogMeta ?? {};
  const next = { ...current };
  const hasContent = Boolean(
    meta && (meta.rarity !== undefined || meta.edition !== undefined || (meta.outfits && meta.outfits.length > 0)),
  );
  if (hasContent && meta) {
    next[petId] = meta;
  } else {
    delete next[petId];
  }
  updatePreferences({
    installedPetCatalogMeta: Object.keys(next).length > 0 ? next : undefined,
  });
}

/** Return the stable anonymous per-install device token used for desktop heart sync. */
export function getOrCreateInsightsDeviceId(): string {
  const existing = getInitializedState().preferences.insightsDeviceId;
  if (existing) {
    return existing;
  }
  const generated = randomUUID();
  updatePreferences({ insightsDeviceId: generated });
  return getInitializedState().preferences.insightsDeviceId ?? generated;
}

/** Return the locally remembered optional display name used when submitting feedback. */
export function getFeedbackDisplayName(): string | undefined {
  return getInitializedState().preferences.feedbackDisplayName;
}

/** Persist or clear the locally remembered display name for Control Center Feedback. */
export function setFeedbackDisplayName(displayName: string | undefined): string | undefined {
  const normalized = normalizeFeedbackDisplayNamePreference(displayName);
  updatePreferences({ feedbackDisplayName: normalized });
  return getInitializedState().preferences.feedbackDisplayName;
}

/** Replace one pet's wardrobe preference; `undefined` restores the pet's own behavior. */
export function setPetWardrobePreference(petId: string, preference: PetWardrobePreference | undefined): PetWardrobePreference | undefined {
  const state = getInitializedState();
  const next: Record<string, PetWardrobePreference> = { ...(state.preferences.petWardrobePreferences ?? {}) };
  const normalized = normalizePetWardrobePreference(preference);
  if (normalized) next[petId] = normalized;
  else delete next[petId];
  commitState(normalizeState({
    ...state,
    preferences: normalizePreferences({
      ...state.preferences,
      petWardrobePreferences: next,
    }),
  }));
  return getPetWardrobePreference(petId);
}

export function togglePetHorizontalFlip(petId: string): boolean {
  const state = getInitializedState();
  const nextFlip = togglePetHorizontalFlipMap(state.preferences.petHorizontalFlip, petId);
  commitState(normalizeState({
    ...state,
    preferences: normalizePreferences({
      ...state.preferences,
      petHorizontalFlip: nextFlip,
    }),
  }));
  return Boolean(nextFlip?.[petId]);
}

/**
 * Replace the entire pet-pool order with a new list.
 * Duplicate / unsafe IDs are removed during normalisation.
 * Pass an empty array (or undefined) to clear the pool and revert to legacy behaviour.
 */
export function setPetPoolOrder(ids: readonly string[]): OpenPetsStateV1 {
  const nextState = normalizeState({
    ...getInitializedState(),
    preferences: {
      ...getInitializedState().preferences,
      petPoolOrder: normalizePetPoolOrder(ids),
    },
  });
  commitState(nextState);
  return getAppStateSnapshot();
}

/**
 * Replace the pinned-pet list. Unsafe / duplicate IDs are dropped during normalisation,
 * which also prunes the remembered positions of pets that are no longer pinned.
 * Pass an empty array to unpin everything and return to the legacy single-pet behaviour.
 */
export function setPinnedPets(ids: readonly string[]): OpenPetsStateV1 {
  return updatePreferences({ pinnedPets: normalizePinnedPetIds(ids) ?? [] });
}

/**
 * Pin or unpin one pet against the CURRENT saved list, so a caller holding a stale
 * snapshot cannot resurrect a pin that was removed in the meantime (for example by the
 * user closing that pet's window). The list cap is applied by normalisation.
 */
export function setPetPinned(petId: string, pinned: boolean): OpenPetsStateV1 {
  const current = getInitializedState();
  const pinnedPets = current.preferences.pinnedPets ?? [];
  const nextPinnedPets = pinned
    ? [...pinnedPets, petId]
    : pinnedPets.filter((id) => id !== petId);
  return setPinnedPets(nextPinnedPets);
}

/**
 * Remember the window position of one pinned pet so it is restored on the next launch.
 * Positions for pets that are not pinned are ignored.
 */
export function recordPinnedPetPosition(petId: string, position: unknown): OpenPetsStateV1 {
  const normalizedPosition = normalizePosition(position);
  if (!normalizedPosition) return getAppStateSnapshot();

  const current = getInitializedState();
  if (!(current.preferences.pinnedPets ?? []).includes(petId)) return getAppStateSnapshot();

  updateCompanion(ensureCompanion(petId).id, { position: normalizedPosition });
  return getAppStateSnapshot();
}

/** A display key records a monitor position. An explicit reset clears that companion's monitor history. */
export function setCompanionDesktopPosition(id: string, position: DefaultPetPosition, displayKey?: string): void {
  const state = getInitializedState();
  const companion = state.companions.companions.find((item) => item.id === id);
  if (!companion || !normalizePosition(position)) return;
  const next = displayKey === undefined
    ? resetDefaultPetPositionState(position)
    : recordDefaultPetPositionState(normalizeDefaultPetPositionState(companion), position, displayKey);
  const updated = { ...companion, position: next.position ?? null, perMonitorPositions: next.perMonitorPositions };
  const companions: CompanionSnapshot = {
    ...state.companions,
    companions: state.companions.companions.map((item) => item.id === id ? updated : item),
  };
  commitState(normalizeState({ ...state, companions }));
}

export function getPetGravityEnabled(): boolean {
  return getInitializedState().preferences.petGravityEnabled;
}

export function getPetBounciness(): number {
  return getInitializedState().preferences.petBounciness;
}

/** Settings a thrown pet needs, read fresh at release so preference changes apply immediately. */
export function getPetThrowPhysics(): { readonly gravityEnabled: boolean; readonly bounciness: number; readonly floorFriction: number } {
  const { petGravityEnabled, petBounciness, petFloorFriction } = getInitializedState().preferences;
  return { gravityEnabled: petGravityEnabled, bounciness: petBounciness, floorFriction: petFloorFriction };
}

export function setPetGravityEnabled(value: boolean): OpenPetsStateV1 {
  return updatePreferences({ petGravityEnabled: value });
}

export function recordOpenPetsActivity(activity: OpenPetsActivityRecord, now: number = Date.now()): OpenPetsStateV1 {
  const state = getInitializedState();
  const companionId = activity.petId
    ? state.companions.companions.find((companion) => companion.petId === activity.petId)?.id
    : state.companions.primaryCompanionId;
  publishPluginAgentActivity({
    kind: activity.kind,
    reaction: activity.reaction,
    petId: companionId,
    surface: activity.surface ?? (activity.petId ? "agent" : "default"),
  });
  const current = state.activity;
  const reaction = activity.kind === "react" ? activity.reaction : activity.reaction;
  const petId = activity.petId;
  const nextState = normalizeState({
    ...state,
    activity: {
      messagesSent: current.messagesSent + (activity.kind === "say" ? 1 : 0),
      reactionsSent: current.reactionsSent + (reaction ? 1 : 0),
      reactionCounts: reaction
        ? { ...current.reactionCounts, [reaction]: (current.reactionCounts[reaction] ?? 0) + 1 }
        : current.reactionCounts,
      perPetActivityCounts: petId
        ? { ...current.perPetActivityCounts, [petId]: (current.perPetActivityCounts[petId] ?? 0) + 1 }
        : current.perPetActivityCounts,
      lastActivityAt: normalizeTimestamp(now) ?? Date.now(),
    },
  });

  commitState(nextState, { deferWrite: true });
  return getAppStateSnapshot();
}

function applyCatalogMetaToPreferences(
  current: Readonly<Record<string, CachedMotionCatalogMeta>> | undefined,
  petId: string,
  catalogMeta: CachedMotionCatalogMeta | null | undefined,
): Readonly<Record<string, CachedMotionCatalogMeta>> | undefined {
  if (catalogMeta === undefined) return current;
  const next = { ...(current ?? {}) };
  const hasContent = Boolean(
    catalogMeta
    && (catalogMeta.rarity !== undefined
      || catalogMeta.edition !== undefined
      || (catalogMeta.outfits && catalogMeta.outfits.length > 0)),
  );
  if (hasContent && catalogMeta) {
    next[petId] = catalogMeta;
  } else {
    delete next[petId];
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

export function installPetState(
  pet: Omit<InstalledPetState, "builtIn" | "protected" | "installed">,
  options?: { readonly catalogMeta?: CachedMotionCatalogMeta | null },
): OpenPetsStateV1 {
  const state = getInitializedState();

  if (state.pets.installed.some((installedPet) => installedPet.id === pet.id)) {
    throw new Error(`Pet is already installed: ${pet.id}`);
  }

  const nextState = normalizeState({
    ...state,
    preferences: {
      ...state.preferences,
      installedPetCatalogMeta: applyCatalogMetaToPreferences(
        state.preferences.installedPetCatalogMeta,
        pet.id,
        options?.catalogMeta,
      ),
    },
    pets: {
      installed: [
        ...state.pets.installed,
        {
          ...pet,
          builtIn: false,
          protected: false,
          installed: true,
        },
      ],
    },
  });

  commitState(nextState);
  return getAppStateSnapshot();
}

export function upsertPetState(
  pet: Omit<InstalledPetState, "builtIn" | "protected" | "installed">,
  options?: { readonly catalogMeta?: CachedMotionCatalogMeta | null },
): OpenPetsStateV1 {
  const state = getInitializedState();
  const nextPet: InstalledPetState = {
    ...pet,
    builtIn: false,
    protected: false,
    installed: true,
  };
  const exists = state.pets.installed.some((installedPet) => installedPet.id === pet.id);
  const nextState = normalizeState({
    ...state,
    preferences: {
      ...state.preferences,
      installedPetCatalogMeta: applyCatalogMetaToPreferences(
        state.preferences.installedPetCatalogMeta,
        pet.id,
        options?.catalogMeta,
      ),
    },
    pets: {
      installed: exists
        ? state.pets.installed.map((installedPet) => installedPet.id === pet.id ? nextPet : installedPet)
        : [...state.pets.installed, nextPet],
    },
  });

  commitState(nextState);
  return getAppStateSnapshot();
}

export type TeamPetOwnership = Extract<
  NonNullable<InstalledPetState["source"]>,
  { readonly kind: "team" }
>;

export function installTeamPetState(
  pet: Omit<InstalledPetState, "builtIn" | "protected" | "installed"> & {
    readonly source: TeamPetOwnership;
  },
): OpenPetsStateV1 {
  const state = getInitializedState();
  const existing = state.pets.installed.find((installedPet) => installedPet.id === pet.id);
  if (existing && existing.source?.kind !== "team") {
    throw new Error(`A personal pet already uses this id: ${pet.id}`);
  }
  return upsertPetState(pet);
}

export function removeTeamPetState(ownership: TeamPetOwnership): OpenPetsStateV1 {
  const state = getInitializedState();
  const existing = state.pets.installed.find(
    (pet) =>
      pet.source?.kind === "team"
      && pet.source.organizationId === ownership.organizationId
      && pet.source.itemId === ownership.itemId
      && pet.source.artifactVersionId === ownership.artifactVersionId,
  );
  if (!existing) return getAppStateSnapshot();
  return removePetState(existing.id, true);
}

export function removePetState(petId: string, allowTeam = false): OpenPetsStateV1 {
  if (petId === builtInPet.id) {
    throw new Error("Built-in pet cannot be removed.");
  }

  const state = getInitializedState();
  const existing = state.pets.installed.find((pet) => pet.id === petId);

  if (!existing) {
    throw new Error(`Pet is not installed: ${petId}`);
  }
  if (!allowTeam && existing.source?.kind === "team") {
    throw new Error(
      "Team pets can only be removed by leaving the organization or by organization policy.",
    );
  }

  const nextDefaultPetId = state.preferences.defaultPetId === petId ? builtInPet.id : state.preferences.defaultPetId;

  const nextState = normalizeState({
    ...state,
    preferences: {
      ...state.preferences,
      defaultPetId: nextDefaultPetId,
      enabledPetActivityIds: Object.fromEntries(
        Object.entries(state.preferences.enabledPetActivityIds ?? {}).filter(([id]) => id !== petId),
      ),
      installedPetCatalogMeta: Object.fromEntries(
        Object.entries(state.preferences.installedPetCatalogMeta ?? {}).filter(([id]) => id !== petId),
      ),
    },
    pets: {
      installed: state.pets.installed.filter((pet) => pet.id !== petId),
    },
  });

  commitState(nextState);
  return getAppStateSnapshot();
}

export function markPetBroken(petId: string, brokenReason: string): OpenPetsStateV1 {
  const state = getInitializedState();

  if (petId === builtInPet.id) {
    return getAppStateSnapshot();
  }

  const nextState = normalizeState({
    ...state,
    preferences: {
      ...state.preferences,
      defaultPetId: state.preferences.defaultPetId === petId ? builtInPet.id : state.preferences.defaultPetId,
    },
    pets: {
      installed: state.pets.installed.map((pet) => pet.id === petId ? { ...pet, broken: true, brokenReason } : pet),
    },
  });

  commitState(nextState);
  return getAppStateSnapshot();
}

export function getStateFilePath(): string {
  if (!statePath) {
    throw new Error("OpenPets app state has not been initialized.");
  }

  return statePath;
}

function getInitializedState(): OpenPetsStateV1 {
  if (!currentState) {
    throw new Error("OpenPets app state has not been initialized.");
  }

  return currentState;
}

function readStateFile(path: string): unknown {
  if (!existsSync(path)) {
    return undefined;
  }

  try {
    return JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch (error) {
    throw new Error(`Failed to read OpenPets state from ${path}.`, { cause: error });
  }
}

/** Refuse import when normalization would silently discard a source value. */
function assertPreserved(source: unknown, normalized: unknown, path: string): void {
  if (Array.isArray(source)) {
    if (!Array.isArray(normalized) || source.length !== normalized.length) throw new Error(`Invalid ${path}.`);
    source.forEach((value, index) => assertPreserved(value, normalized[index], `${path}[${index}]`));
    return;
  }
  if (isRecord(source)) {
    if (!isRecord(normalized)) throw new Error(`Invalid ${path}.`);
    for (const [key, value] of Object.entries(source)) {
      if (!Object.hasOwn(normalized, key)) throw new Error(`Unknown ${path}.${key}.`);
      assertPreserved(value, normalized[key], `${path}.${key}`);
    }
    return;
  }
  if (source !== normalized) throw new Error(`Invalid ${path}.`);
}

function validateInstalledRecords(value: unknown): readonly string[] {
  if (!isRecord(value) || !Array.isArray(value.installed) || Object.keys(value).some((key) => key !== "installed")) {
    throw new Error("Invalid installed pets.");
  }
  const ids = new Set<string>();
  for (const pet of value.installed) {
    if (!isRecord(pet) || typeof pet.id !== "string" || typeof pet.displayName !== "string" || !pet.displayName.trim()) {
      throw new Error("Invalid installed pet record.");
    }
    if (pet.id !== builtInPet.id && pet.id !== legacyBuiltInPetId) assertSafePetId(pet.id);
    if (ids.has(pet.id)) throw new Error("Duplicate installed pet.");
    ids.add(pet.id);
    const allowed = new Set(["id", "displayName", "description", "builtIn", "protected", "installed", "source", "broken", "brokenReason"]);
    if (Object.keys(pet).some((key) => !allowed.has(key))) throw new Error("Unknown installed pet field.");
    for (const key of ["builtIn", "protected", "installed", "broken"]) {
      if (pet[key] !== undefined && typeof pet[key] !== "boolean") throw new Error(`Invalid installed pet ${key}.`);
    }
    for (const key of ["description", "brokenReason"]) {
      if (pet[key] !== undefined && typeof pet[key] !== "string") throw new Error(`Invalid installed pet ${key}.`);
    }
    if (pet.source !== undefined) {
      const normalized = normalizeSource(pet.source);
      if (!normalized) throw new Error("Invalid installed pet source.");
      assertPreserved(pet.source, normalized, "pet.source");
    }
  }
  return [...ids];
}

function validateCommonState(value: unknown): { record: Record<string, unknown>; petIds: readonly string[] } {
  if (!isRecord(value) || !isRecord(value.preferences)) throw new Error("Invalid OpenPets state preferences.");
  // Pre-release v5 builds also wrote a one-time starter marker; normalization drops it.
  const allowed = new Set(["version", "preferences", "pets", "defaultPet", "activity", "companions", "starterPetInitialization"]);
  if (Object.keys(value).some((key) => !allowed.has(key))) throw new Error("Unknown OpenPets state field.");
  const petIds = validateInstalledRecords(value.pets);
  if (value.defaultPet !== undefined) assertPreserved(value.defaultPet, normalizeDefaultPetPositionState(value.defaultPet), "defaultPet");
  if (value.activity !== undefined) assertPreserved(value.activity, normalizeActivity(value.activity), "activity");
  return { record: value, petIds };
}

function validatePersistedState(value: unknown): void {
  const { record, petIds } = validateCommonState(value);
  if (record.version !== 5 || !(petIds.includes(builtInPet.id) || petIds.includes(legacyBuiltInPetId))) {
    throw new Error("Invalid V5 state version or inventory.");
  }
  const preferences = record.preferences as Record<string, unknown>;
  assertPreserved(preferences, normalizePreferences(preferences), "preferences");
  for (const key of ["defaultPetId", "openDefaultPetOnLaunch", "personality", "pinnedPets", "pinnedPetPositions"]) {
    if (Object.hasOwn(preferences, key)) throw new Error(`Unexpected V5 preference projection: ${key}.`);
  }
  if (isRecord(record.defaultPet) && Object.hasOwn(record.defaultPet, "position")) throw new Error("Unexpected V5 position projection.");
  const snapshot = record.companions;
  if (!isRecord(snapshot) || !Array.isArray(snapshot.companions) || !isRecord(snapshot.pluginPresenters)
    || typeof snapshot.primaryCompanionId !== "string"
    || Object.keys(snapshot).some((key) => !["primaryCompanionId", "companions", "pluginPresenters"].includes(key))) {
    throw new Error("Invalid V5 companion snapshot.");
  }
  const ids = new Set<string>();
  const companionPetIds = new Set<string>();
  for (const companion of snapshot.companions) {
    if (!isRecord(companion) || typeof companion.id !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(companion.id)
      || typeof companion.petId !== "string" || !petIds.includes(companion.petId)
      || ids.has(companion.id) || companionPetIds.has(companion.petId)
      || typeof companion.displayName !== "string" || !companion.displayName.trim()
      || Buffer.byteLength(companion.displayName, "utf8") > petAssistantPersonalityLimits.petNameBytes
      || typeof companion.visible !== "boolean" || typeof companion.roamingEnabled !== "boolean"
      || Object.keys(companion).some((key) => !["id", "petId", "displayName", "visible", "roamingEnabled", "position", "perMonitorPositions", "personality"].includes(key))) {
      throw new Error("Invalid V5 companion record.");
    }
    if (companion.position !== null) {
      if (!normalizePosition(companion.position)) throw new Error("Invalid companion position.");
      assertPreserved(companion.position, normalizePosition(companion.position), "companion.position");
    }
    if (companion.perMonitorPositions !== undefined) {
      assertPreserved(companion.perMonitorPositions, normalizeDefaultPetPositionState(companion).perMonitorPositions, "companion.perMonitorPositions");
    }
    const personality = validatePetAssistantPersonalityPatch(companion.personality);
    if (Object.keys(personality).length !== 5) throw new Error("Incomplete companion personality.");
    assertPreserved(companion.personality, normalizePetAssistantPersonality(companion.personality), "companion.personality");
    ids.add(companion.id);
    companionPetIds.add(companion.petId);
  }
  if (!ids.has(snapshot.primaryCompanionId) || companionPetIds.size !== petIds.length) throw new Error("Incomplete V5 companion identity.");
  for (const [pluginId, id] of Object.entries(snapshot.pluginPresenters)) {
    if (!/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(pluginId) || typeof id !== "string" || !ids.has(id)) {
      throw new Error("Invalid V5 plugin presenter.");
    }
  }
}

/**
 * v4 and earlier bundled a Classic Hoodie Cat under the id "builtin". It is now
 * the bundled Motion Hoodie Cat, so every reference to the old id moves to the
 * Motion built-in. The companion keeps its id, name, personality and position.
 */
function migrateLegacyBuiltInPet(record: Record<string, unknown>): Record<string, unknown> {
  const renameId = (id: unknown): unknown => id === legacyBuiltInPetId ? builtInPet.id : id;
  const renameKeys = (value: unknown): unknown => isRecord(value)
    ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [renameId(key) as string, entry]))
    : value;
  const migrated: Record<string, unknown> = { ...record };
  delete migrated.starterPetInitialization;

  if (isRecord(record.pets) && Array.isArray(record.pets.installed)) {
    const installed = record.pets.installed.filter((pet) => !(isRecord(pet) && pet.id === legacyBuiltInPetId));
    migrated.pets = { ...record.pets, installed };
  }

  if (isRecord(record.preferences)) {
    const preferences = record.preferences;
    migrated.preferences = {
      ...preferences,
      ...(preferences.defaultPetId === undefined ? {} : { defaultPetId: renameId(preferences.defaultPetId) }),
      ...(Array.isArray(preferences.pinnedPets) ? { pinnedPets: preferences.pinnedPets.map(renameId) } : {}),
      ...(Array.isArray(preferences.petPoolOrder) ? { petPoolOrder: preferences.petPoolOrder.map(renameId) } : {}),
      ...(preferences.pinnedPetPositions === undefined ? {} : { pinnedPetPositions: renameKeys(preferences.pinnedPetPositions) }),
      ...(preferences.petHorizontalFlip === undefined ? {} : { petHorizontalFlip: renameKeys(preferences.petHorizontalFlip) }),
      // Classic outfit choices do not exist on the Motion built-in.
      ...(isRecord(preferences.petWardrobePreferences) ? { petWardrobePreferences: withoutKey(preferences.petWardrobePreferences, legacyBuiltInPetId) } : {}),
    };
  }

  if (isRecord(record.activity)) {
    migrated.activity = { ...record.activity, perPetActivityCounts: renameKeys(record.activity.perPetActivityCounts) };
  }

  if (isRecord(record.companions) && Array.isArray(record.companions.companions)) {
    const hasLegacyCompanion = record.companions.companions.some((companion) => isRecord(companion) && companion.petId === legacyBuiltInPetId);
    const companions = record.companions.companions
      .filter((companion) => !(hasLegacyCompanion && isRecord(companion) && companion.petId === builtInPet.id))
      .map((companion) => isRecord(companion) ? { ...companion, petId: renameId(companion.petId) } : companion);
    migrated.companions = { ...record.companions, companions };
  }
  return migrated;
}

function withoutKey(record: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([entry]) => entry !== key));
}

function normalizeState(
  value: unknown,
  respectBroken = installedAvailabilityChecked,
  recoveryUserDataPath?: string,
): OpenPetsStateV1 {
  const record = migrateLegacyBuiltInPet(isRecord(value) ? value : {});
  if (record.version !== undefined && record.version !== 1 && record.version !== 5) {
    warn("state", "encountered unexpected state version; salvaging compatible fields", { version: record.version });
  }
  const defaultPetRecord = isRecord(record.defaultPet) ? record.defaultPet : {};
  const preferencesRecord = isRecord(record.preferences) ? record.preferences : {};
  const defaultState = createDefaultState();
  const defaultPet = normalizeDefaultPetPositionState(defaultPetRecord);
  const installedPets = normalizeInstalledPets(record, recoveryUserDataPath);
  const defaultPetId = typeof preferencesRecord.defaultPetId === "string"
    && installedPets.some((pet) => pet.id === preferencesRecord.defaultPetId)
    ? preferencesRecord.defaultPetId
    : builtInPet.id;

  const preferences = normalizePreferences({
    ...defaultState.preferences,
    ...preferencesRecord,
    defaultPetId,
  });
  const companionPets = respectBroken ? installedPets : installedPets.map((pet) => ({ ...pet, broken: false }));
  const legacyCompanionContext = {
    defaultPetId,
    visible: preferences.openDefaultPetOnLaunch,
    pinnedPets: preferences.pinnedPets ?? [],
    positions: preferences.pinnedPetPositions ?? {},
    defaultPosition: defaultPet,
    personality: preferences.personality,
  };
  let companions: CompanionSnapshot;
  if (record.version === 5 && isRecord(record.companions)) {
    const sanitized = sanitizeCompanionsSnapshot(record.companions);
    try {
      companions = normalizeCompanions(sanitized, companionPets, legacyCompanionContext, randomUUID);
    } catch (error) {
      warn("state", "sanitized companion state could not be normalized; rebuilding companion records from installed pets", {
        reason: error instanceof Error ? error.message : String(error),
      });
      companions = normalizeCompanions(undefined, companionPets, legacyCompanionContext, randomUUID);
    }
  } else {
    companions = normalizeCompanions(undefined, companionPets, legacyCompanionContext, randomUUID);
  }
  const primary = companions.companions.find((item) => item.id === companions.primaryCompanionId)!;
  const pinned = companions.companions.filter((item) => item.id !== primary.id && item.visible);
  return {
    version: 5,
    companions,
    preferences: {
      ...preferences,
      defaultPetId: primary.petId,
      openDefaultPetOnLaunch: primary.visible,
      personality: primary.personality,
      pinnedPets: pinned.map((item) => item.petId),
      pinnedPetPositions: Object.fromEntries(pinned.filter((item) => item.position !== null).map((item) => [item.petId, item.position!])),
    },
    pets: {
      installed: installedPets,
    },
    activity: normalizeActivity(record.activity),
  };
}

function withStartupWhatsNewSeenVersion(state: OpenPetsStateV1, isFreshInstall: boolean): OpenPetsStateV1 {
  const lastSeenWhatsNewVersion = resolveStartupLastSeenWhatsNewVersion({
    storedVersion: state.preferences.lastSeenWhatsNewVersion,
    isFreshInstall,
    currentVersion: app.getVersion(),
  });
  if (lastSeenWhatsNewVersion === state.preferences.lastSeenWhatsNewVersion) return state;

  return {
    ...state,
    preferences: {
      ...state.preferences,
      lastSeenWhatsNewVersion,
    },
  };
}

function normalizeActivity(value: unknown): OpenPetsActivityState {
  const record = isRecord(value) ? value : {};
  return {
    messagesSent: normalizeCount(record.messagesSent),
    reactionsSent: normalizeCount(record.reactionsSent),
    reactionCounts: normalizeReactionCounts(record.reactionCounts),
    perPetActivityCounts: normalizePerPetActivityCounts(record.perPetActivityCounts),
    lastActivityAt: normalizeTimestamp(record.lastActivityAt),
  };
}

function normalizeReactionCounts(value: unknown): Record<OpenPetsReaction, number> {
  const record = isRecord(value) ? value : {};
  const counts = {} as Record<OpenPetsReaction, number>;
  for (const reaction of allowedReactions) {
    counts[reaction] = normalizeCount(record[reaction]);
  }
  return counts;
}

function normalizePerPetActivityCounts(value: unknown): Record<string, number> {
  const record = isRecord(value) ? value : {};
  const counts: Record<string, number> = {};
  for (const [petId, rawCount] of Object.entries(record)) {
    // The v4 id is accepted here so validation passes before the migration renames it.
    if (petId !== builtInPet.id && petId !== legacyBuiltInPetId) {
      try {
        assertSafePetId(petId);
      } catch {
        continue;
      }
    }
    const count = normalizeCount(rawCount);
    if (count > 0) counts[petId] = count;
  }
  return counts;
}

function normalizeCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function normalizeTimestamp(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
}

function normalizePreferences(value: Partial<OpenPetsStateV1["preferences"]>): OpenPetsStateV1["preferences"] {
  const defaultState = createDefaultState();
  const pinnedPets = normalizePinnedPetIds(value.pinnedPets);

  const preferences: OpenPetsStateV1["preferences"] = {
    defaultPetId: typeof value.defaultPetId === "string" ? value.defaultPetId : builtInPet.id,
    openDefaultPetOnLaunch: typeof value.openDefaultPetOnLaunch === "boolean"
      ? value.openDefaultPetOnLaunch
      : defaultState.preferences.openDefaultPetOnLaunch,
    locale: normalizeLocalePreference(value.locale),
    appearanceTheme: normalizeAppearanceTheme(value.appearanceTheme),
    speechBubblesEnabled: typeof value.speechBubblesEnabled === "boolean"
      ? value.speechBubblesEnabled
      : defaultState.preferences.speechBubblesEnabled,
    petScale: normalizePetScale(value.petScale),
    hudScale: normalizeHudScale(value.hudScale),
    bubbleScale: normalizeBubbleScale(value.bubbleScale),
    bubbleDurationScale: normalizeBubbleDurationScale(value.bubbleDurationScale),
    motionPlaybackSpeed: normalizeMotionPlaybackSpeed(value.motionPlaybackSpeed),
    bubbleTheme: normalizeBubbleTheme(value.bubbleTheme),
    waitingAnimationDurationMs: normalizeWaitingAnimationDurationMs(value.waitingAnimationDurationMs),
    idleCursorGazeEnabled: normalizeIdleCursorGazeEnabled(value.idleCursorGazeEnabled, defaultState.preferences.idleCursorGazeEnabled),
    onboardingCompleted: normalizeOnboardingCompleted(value),
    claudeCommandPath: normalizeCommandPath(value.claudeCommandPath),
    nodeCommandPath: normalizeCommandPath(value.nodeCommandPath, true),
    opencodeCommandPath: normalizeCommandPath(value.opencodeCommandPath),
    openclawCommandPath: normalizeCommandPath(value.openclawCommandPath),
    petPoolOrder: normalizePetPoolOrder(value.petPoolOrder),
    petPoolEnabled: typeof value.petPoolEnabled === "boolean"
      ? value.petPoolEnabled
      : defaultState.preferences.petPoolEnabled,
    petConfinementEnabled: normalizePetConfinementEnabled(value.petConfinementEnabled, defaultState.preferences.petConfinementEnabled),
    petCrossDisplayEnabled: normalizePetCrossDisplayEnabled(value.petCrossDisplayEnabled, defaultState.preferences.petCrossDisplayEnabled),
    petGravityEnabled: normalizePetGravityEnabled(value.petGravityEnabled, defaultState.preferences.petGravityEnabled),
    petBounciness: normalizePetPhysicsFraction(value.petBounciness, defaultState.preferences.petBounciness),
    petFloorFriction: normalizePetPhysicsFraction(value.petFloorFriction, defaultState.preferences.petFloorFriction),
    personality: normalizePetAssistantPersonality(value.personality),
     voiceAssistantShortcut: value.voiceAssistantShortcut === "" ? "" : isCanonicalGlobalShortcut(value.voiceAssistantShortcut) ? value.voiceAssistantShortcut : defaultState.preferences.voiceAssistantShortcut,
     preferredVoiceInputDeviceId: normalizeVoiceDeviceId(value.preferredVoiceInputDeviceId),
     preferredVoiceOutputDeviceId: normalizeVoiceDeviceId(value.preferredVoiceOutputDeviceId),
    chatShortcut: isCanonicalGlobalShortcut(value.chatShortcut) ? value.chatShortcut : "",
    petToggleShortcut: isCanonicalGlobalShortcut(value.petToggleShortcut) ? value.petToggleShortcut : "",
    showChatButton: typeof value.showChatButton === "boolean" ? value.showChatButton : defaultState.preferences.showChatButton,
    showTalkButton: typeof value.showTalkButton === "boolean" ? value.showTalkButton : defaultState.preferences.showTalkButton,
    petButtonsPosition: normalizePetButtonsPosition(value.petButtonsPosition),
    petButtonsSize: normalizePetButtonsSize(value.petButtonsSize),
    petHorizontalFlip: normalizePetHorizontalFlip(value.petHorizontalFlip),
    pinnedPets,
    // Pruned here, in the one place every write path goes through, so the unpin paths
    // cannot disagree about which positions are still meaningful.
    pinnedPetPositions: prunePinnedPetPositions(normalizePinnedPetPositions(value.pinnedPetPositions), pinnedPets),
    petWardrobePreferences: normalizePetWardrobePreferences(value.petWardrobePreferences),
    enabledPetActivityIds: normalizePetActivityPreferences(value.enabledPetActivityIds),
    favoritePetIds: normalizeFavoritePetIds(value.favoritePetIds),
    motionProgress: normalizeMotionProgress(value.motionProgress),
    installedPetCatalogMeta: normalizeInstalledPetCatalogMeta(value.installedPetCatalogMeta),
    insightsDeviceId: normalizeInsightsDeviceId(value.insightsDeviceId),
    feedbackDisplayName: normalizeFeedbackDisplayNamePreference(value.feedbackDisplayName),
    lastSeenWhatsNewVersion: normalizeLastSeenWhatsNewVersion(value.lastSeenWhatsNewVersion),
    autoUpdateApp: typeof value.autoUpdateApp === "boolean"
      ? value.autoUpdateApp
      : defaultState.preferences.autoUpdateApp,
    autoUpdatePlugins: typeof value.autoUpdatePlugins === "boolean"
      ? value.autoUpdatePlugins
      : defaultState.preferences.autoUpdatePlugins,
    autoUpdatePets: typeof value.autoUpdatePets === "boolean"
      ? value.autoUpdatePets
      : defaultState.preferences.autoUpdatePets,
    appUpdateChannel: normalizeAppUpdateChannel(value.appUpdateChannel),
  };

  return preferences;
}

function normalizeFavoritePetIds(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(item)) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    normalized.push(item);
    if (normalized.length >= 500) break;
  }
  return normalized.length > 0 ? normalized : undefined;
}

const validPersistedRarities: ReadonlySet<string> = new Set<CatalogPetRarity>([
  "common",
  "rare",
  "epic",
  "legendary",
]);

const isoTimestampWithTimezone = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

function normalizeCachedRarity(value: unknown): CatalogPetRarity | undefined {
  return typeof value === "string" && validPersistedRarities.has(value) ? (value as CatalogPetRarity) : undefined;
}

function normalizeCachedEdition(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 40 || /[\u0000-\u001f\u007f]/.test(trimmed)) return undefined;
  return trimmed;
}

function normalizeCachedUnlockRule(value: unknown): CatalogUnlockRule | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const rec = value as Record<string, unknown>;
  if (rec.kind === "fetch_count") {
    if (typeof rec.target === "number" && Number.isInteger(rec.target) && rec.target >= 1 && rec.target <= 1000) {
      return { kind: "fetch_count", target: rec.target };
    }
    return undefined;
  }
  if (rec.kind === "pet_choice_vote") {
    if (rec.roundId === undefined) return { kind: "pet_choice_vote" };
    if (typeof rec.roundId === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(rec.roundId)) {
      return { kind: "pet_choice_vote", roundId: rec.roundId };
    }
    return undefined;
  }
  if (rec.kind === "challenge_won") {
    if (rec.challengeSlug === undefined) return { kind: "challenge_won" };
    if (typeof rec.challengeSlug === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(rec.challengeSlug)) {
      return { kind: "challenge_won", challengeSlug: rec.challengeSlug };
    }
    return undefined;
  }
  if (rec.kind === "limited_claim") {
    if (
      typeof rec.endsAt !== "string"
      || !isoTimestampWithTimezone.test(rec.endsAt)
      || Number.isNaN(Date.parse(rec.endsAt))
    ) {
      return undefined;
    }
    if (rec.startsAt !== undefined) {
      if (
        typeof rec.startsAt !== "string"
        || !isoTimestampWithTimezone.test(rec.startsAt)
        || Number.isNaN(Date.parse(rec.startsAt))
        || Date.parse(rec.startsAt) > Date.parse(rec.endsAt)
      ) {
        return undefined;
      }
      return { kind: "limited_claim", startsAt: rec.startsAt, endsAt: rec.endsAt };
    }
    return { kind: "limited_claim", endsAt: rec.endsAt };
  }
  return undefined;
}

const maxPersistedUnlockRecords = 10_000;

function normalizeUnlockRecordMap(
  rawRecords: unknown,
  allowedReasons: ReadonlySet<string>,
): Record<string, MotionUnlockedRecord> {
  const normalized: Record<string, MotionUnlockedRecord> = {};
  if (!rawRecords || typeof rawRecords !== "object" || Array.isArray(rawRecords)) {
    return normalized;
  }
  let count = 0;
  for (const [key, item] of Object.entries(rawRecords as Record<string, unknown>)) {
    if (count >= maxPersistedUnlockRecords) break;
    if (!parseMotionUnlockTargetKey(key)) continue;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const entry = item as Record<string, unknown>;
    const unlockedAt = typeof entry.unlockedAt === "string" && !Number.isNaN(Date.parse(entry.unlockedAt))
      ? entry.unlockedAt
      : undefined;
    const reason = typeof entry.reason === "string" && allowedReasons.has(entry.reason)
      ? (entry.reason as MotionUnlockReason)
      : undefined;
    if (!unlockedAt || !reason) continue;
    normalized[key] = { targetKey: key, unlockedAt, reason };
    count += 1;
  }
  return normalized;
}

const localOnlyUnlockReasons: ReadonlySet<string> = new Set<MotionUnlockReason>(["fetch_count"]);
const studioOnlyUnlockReasons: ReadonlySet<string> = new Set<MotionUnlockReason>([
  "pet_choice_vote",
  "challenge_won",
  "limited_claim",
]);

function normalizeMotionProgress(value: unknown): PersistedMotionProgress | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const rec = value as Record<string, unknown>;
  const fetchRounds = typeof rec.fetchRounds === "number" && Number.isInteger(rec.fetchRounds) && rec.fetchRounds >= 0
    ? Math.min(1_000_000, rec.fetchRounds)
    : 0;
  const normalizedLocal = normalizeUnlockRecordMap(rec.unlockedRecords, localOnlyUnlockReasons);
  const normalizedByAccount: Record<string, Record<string, MotionUnlockedRecord>> = {};

  // Migrate any earlier flat account-scoped records cleanly into accountUnlockedRecords.
  if (rec.unlockedRecords && typeof rec.unlockedRecords === "object" && !Array.isArray(rec.unlockedRecords)) {
    for (const [key, item] of Object.entries(rec.unlockedRecords as Record<string, unknown>)) {
      if (!parseMotionUnlockTargetKey(key) || !item || typeof item !== "object" || Array.isArray(item)) continue;
      const entry = item as Record<string, unknown>;
      const reason = typeof entry.reason === "string" && studioOnlyUnlockReasons.has(entry.reason)
        ? (entry.reason as MotionUnlockReason)
        : undefined;
      const unlockedAt = typeof entry.unlockedAt === "string" && !Number.isNaN(Date.parse(entry.unlockedAt))
        ? entry.unlockedAt
        : undefined;
      const accountId = typeof entry.accountId === "string" && entry.accountId.trim().length > 0 && entry.accountId.length <= 128
        ? entry.accountId.trim()
        : undefined;
      if (!reason || !unlockedAt || !accountId) continue;
      const bucket = normalizedByAccount[accountId] ?? {};
      bucket[key] = { targetKey: key, unlockedAt, reason };
      normalizedByAccount[accountId] = bucket;
    }
  }

  if (rec.accountUnlockedRecords && typeof rec.accountUnlockedRecords === "object" && !Array.isArray(rec.accountUnlockedRecords)) {
    let accountsCount = 0;
    for (const [rawAccountId, rawMap] of Object.entries(rec.accountUnlockedRecords as Record<string, unknown>)) {
      if (accountsCount >= 32) break;
      const accountId = rawAccountId.trim();
      if (!accountId || accountId.length > 128) continue;
      const parsedMap = normalizeUnlockRecordMap(rawMap, studioOnlyUnlockReasons);
      if (Object.keys(parsedMap).length === 0) continue;
      normalizedByAccount[accountId] = {
        ...(normalizedByAccount[accountId] ?? {}),
        ...parsedMap,
      };
      accountsCount += 1;
    }
  }

  const hasLocal = Object.keys(normalizedLocal).length > 0;
  const hasAccounts = Object.keys(normalizedByAccount).length > 0;
  if (fetchRounds === 0 && !hasLocal && !hasAccounts) return undefined;
  return {
    fetchRounds,
    ...(hasLocal ? { unlockedRecords: normalizedLocal } : {}),
    ...(hasAccounts ? { accountUnlockedRecords: normalizedByAccount } : {}),
  };
}

function normalizeInstalledPetCatalogMeta(
  value: unknown,
): Readonly<Record<string, CachedMotionCatalogMeta>> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const result: Record<string, CachedMotionCatalogMeta> = {};
  let count = 0;
  for (const [petId, rawMeta] of Object.entries(value as Record<string, unknown>)) {
    if (count >= 500) break;
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(petId)) continue;
    if (!rawMeta || typeof rawMeta !== "object" || Array.isArray(rawMeta)) continue;
    const rec = rawMeta as Record<string, unknown>;
    const rarity = normalizeCachedRarity(rec.rarity);
    const edition = normalizeCachedEdition(rec.edition);
    let outfits: CatalogMotionOutfitMeta[] | undefined;
    if (Array.isArray(rec.outfits)) {
      const seen = new Set<string>();
      const parsed: CatalogMotionOutfitMeta[] = [];
      let namedCount = 0;
      for (const rawOutfit of rec.outfits) {
        if (!rawOutfit || typeof rawOutfit !== "object" || Array.isArray(rawOutfit)) continue;
        const o = rawOutfit as Record<string, unknown>;
        if (!isSafeOutfitId(o.id) || o.id === automaticOutfitChoice || seen.has(o.id)) continue;
        if (o.id !== defaultOutfitId) {
          namedCount += 1;
          if (namedCount > maxPetOutfits) continue;
        }
        seen.add(o.id);
        const outfitRarity = normalizeCachedRarity(o.rarity);
        const outfitEdition = normalizeCachedEdition(o.edition);
        const outfitUnlock = o.id === defaultOutfitId ? undefined : normalizeCachedUnlockRule(o.unlock);
        parsed.push({
          id: o.id,
          ...(outfitRarity ? { rarity: outfitRarity } : {}),
          ...(outfitEdition ? { edition: outfitEdition } : {}),
          ...(outfitUnlock ? { unlock: outfitUnlock } : {}),
        });
      }
      if (parsed.length > 0) outfits = parsed;
    }
    if (rarity !== undefined || edition !== undefined || outfits !== undefined) {
      result[petId] = {
        ...(rarity ? { rarity } : {}),
        ...(edition ? { edition } : {}),
        ...(outfits ? { outfits } : {}),
      };
      count += 1;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function normalizeInsightsDeviceId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length < 16 || trimmed.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

function normalizeFeedbackDisplayNamePreference(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, 40);
}

function normalizeLocalePreference(value: unknown): LocalePreference {
  if (value === "system") return "system";
  return isSupportedLocale(value) ? value : "system";
}

function normalizeCommandPath(value: unknown, requireSafeNodeCommand = false): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed !== value || trimmed.length > 4096 || /[\r\n\0]/.test(trimmed) || !isAbsolute(trimmed)) return undefined;
  if (process.platform === "win32" && /[&|<>^%!]/.test(trimmed)) return undefined;
  if (requireSafeNodeCommand && !isValidZedNodeCommand(trimmed)) return undefined;
  return trimmed;
}

/** Validate newly configured commands without making persisted paths depend on availability. */
function validateAvailableCommandPath(value: unknown, requireSafeNodeCommand: boolean): boolean {
  const trimmed = normalizeCommandPath(value, requireSafeNodeCommand);
  if (!trimmed) return false;
  let normalized = normalize(trimmed);
  if (requireSafeNodeCommand) {
    try {
      normalized = realpathSync(trimmed);
    } catch {
      return false;
    }
    if (!isValidZedNodeCommand(normalized)) return false;
  }
  if (process.platform === "win32" && /[&|<>^%!]/.test(normalized)) return false;
  try {
    if (!statSync(normalized).isFile()) return false;
  } catch {
    return false;
  }
  return true;
}

function loadTeamPetOwnershipMap(userDataPath: string): ReadonlyMap<string, InstalledPetState["source"]> {
  const map = new Map<string, InstalledPetState["source"]>();
  try {
    const raw = JSON.parse(readFileSync(join(userDataPath, "openpets-team-state.json"), "utf8")) as unknown;
    if (!isRecord(raw) || typeof raw.organizationId !== "string" || !isRecord(raw.desiredPack) || !Array.isArray(raw.desiredPack.items)) {
      return map;
    }
    for (const item of raw.desiredPack.items) {
      if (!isRecord(item) || item.type !== "pet" || typeof item.id !== "string") continue;
      // Use sentinel version/release IDs so reconcileTeamPack does not assume the desired
      // version is already installed on disk and will re-verify/reinstall on next sync.
      const source = normalizeSource({
        kind: "team",
        organizationId: raw.organizationId,
        itemId: item.itemId,
        artifactVersionId: "recovered",
        releaseId: "recovered",
      });
      if (source) map.set(item.id, source);
    }
  } catch (error) {
    // Missing or unreadable team state; no team ownership metadata available.
    warn("state", "failed to read team ownership state; ignoring metadata", { error: String(error) });
    return map;
  }
  return map;
}

function normalizeInstalledPets(
  value: Record<string, unknown>,
  recoveryUserDataPath?: string,
): InstalledPetState[] {
  const hasValidInstalledArray = isRecord(value.pets) && Array.isArray(value.pets.installed);
  if (!hasValidInstalledArray && (Object.hasOwn(value, "pets") || value.version !== undefined)) {
    droppedInvalidPetsDuringStartup = true;
  }
  const installed = hasValidInstalledArray ? (value.pets as { installed: unknown[] }).installed : [];

  const teamOwnership = recoveryUserDataPath ? loadTeamPetOwnershipMap(recoveryUserDataPath) : undefined;
  const seen = new Set<string>([builtInPet.id]);
  const normalized: InstalledPetState[] = [];
  for (const raw of installed) {
    const pet = normalizeInstalledPet(raw);
    if (!pet) {
      droppedInvalidPetsDuringStartup = true;
      continue;
    }
    if (seen.has(pet.id)) continue;
    seen.add(pet.id);
    if (!pet.source && teamOwnership && recoveryUserDataPath) {
      const teamSource = teamOwnership.get(pet.id);
      if (teamSource && !existsSync(join(recoveryUserDataPath, "pets", pet.id))) {
        normalized.push({ ...pet, protected: true, source: teamSource });
        continue;
      }
    }
    normalized.push(pet);
  }

  // Only during startup recovery: if a V5 pets inventory was damaged/truncated while
  // companion records are still intact, retain pet entries for those companions so
  // their UUIDs, personalities, and chat archives survive (never run during normal uninstall).
  if (recoveryUserDataPath && teamOwnership && value.version === 5 && isRecord(value.companions) && Array.isArray(value.companions.companions)) {
    for (const entry of value.companions.companions) {
      if (!isRecord(entry) || typeof entry.petId !== "string" || seen.has(entry.petId)) continue;
      if (typeof entry.id !== "string" || !uuidV4Pattern.test(entry.id)) continue;
      try {
        assertSafePetId(entry.petId);
      } catch {
        continue;
      }
      const teamSource = teamOwnership.get(entry.petId);
      // Do not misclassify an orphaned team-pets/ directory as a personal pet if team state is unavailable.
      if (!teamSource && existsSync(join(recoveryUserDataPath, "team-pets", entry.petId)) && !existsSync(join(recoveryUserDataPath, "pets", entry.petId))) {
        continue;
      }
      const rawName = typeof entry.displayName === "string" ? entry.displayName.trim() : "";
      seen.add(entry.petId);
      normalized.push({
        id: entry.petId,
        displayName: (rawName || entry.petId).slice(0, 80),
        builtIn: false,
        protected: Boolean(teamSource),
        installed: true,
        ...(teamSource ? { source: teamSource } : {}),
      });
    }
  }

  return [builtInPet, ...normalized];
}

function normalizeInstalledPet(value: unknown): InstalledPetState | null {
  if (!isRecord(value) || typeof value.id !== "string") {
    return null;
  }

  try {
    assertSafePetId(value.id);
  } catch {
    return null;
  }

  // Keep any pet with a valid safe ID even if its displayName was damaged,
  // so its companion UUID, personality, and chat archive stay intact.
  const rawName = typeof value.displayName === "string" ? value.displayName.trim() : "";
  const displayName = (rawName || value.id).slice(0, 80);

  const source = normalizeSource(value.source);
  return {
    id: value.id,
    displayName,
    description: typeof value.description === "string" ? value.description : undefined,
    builtIn: value.id === builtInPet.id ? true : value.builtIn === true,
    protected: value.id === builtInPet.id ? true : value.protected === true,
    installed: true,
    source,
    broken: typeof value.broken === "boolean" ? value.broken : undefined,
    brokenReason: typeof value.brokenReason === "string" ? value.brokenReason : undefined,
  };
}

/**
 * During state recovery, scan userData/pets/ so users keep their installed pets
 * even when the state file was missing or corrupted.
 * Returns `complete: false` if the scan failed or skipped pets with unresolved install transactions.
 */
function mergeDiscoveredPetsOnDisk(
  state: OpenPetsStateV1,
  userDataPath: string,
): { readonly state: OpenPetsStateV1; readonly complete: boolean } {
  const discovery = discoverInstalledPetsOnDisk(userDataPath);
  if (discovery.pets.length === 0) return { state, complete: discovery.complete };

  const knownIds = new Set(state.pets.installed.map((pet) => pet.id));
  const missing = discovery.pets.filter((pet) => !knownIds.has(pet.id));
  if (missing.length === 0) return { state, complete: discovery.complete };

  warn("state", "rediscovered installed pets on disk during recovery", {
    petIds: missing.map((pet) => pet.id),
  });
  return {
    state: normalizeState({
      ...state,
      pets: {
        installed: [...state.pets.installed, ...missing],
      },
    }, false),
    complete: discovery.complete,
  };
}

function readUnresolvedTransactionPetIds(petsRoot: string): {
  readonly blockedPetIds: ReadonlySet<string>;
  readonly hasUnresolved: boolean;
  readonly unreadable: boolean;
} {
  const txRoot = join(petsRoot, transactionRootName);
  let entries: string[];
  try {
    const stats = lstatSync(txRoot);
    if (!stats.isDirectory() || stats.isSymbolicLink()) {
      return { blockedPetIds: new Set(), hasUnresolved: true, unreadable: true };
    }
    entries = readdirSync(txRoot);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return { blockedPetIds: new Set(), hasUnresolved: false, unreadable: false };
    }
    return { blockedPetIds: new Set(), hasUnresolved: true, unreadable: true };
  }

  const blockedPetIds = new Set<string>();
  let hasUnknownEntry = false;
  for (const name of entries) {
    const match = transactionPattern.exec(name);
    if (match?.[1]) blockedPetIds.add(match[1]);
    else hasUnknownEntry = true;
  }
  return { blockedPetIds, hasUnresolved: entries.length > 0, unreadable: hasUnknownEntry };
}

function discoverInstalledPetsOnDisk(userDataPath: string): {
  readonly pets: InstalledPetState[];
  readonly complete: boolean;
} {
  const petsRoot = join(userDataPath, "pets");
  let entries: string[];
  try {
    const rootStats = lstatSync(petsRoot);
    if (!rootStats.isDirectory() || rootStats.isSymbolicLink()) return { pets: [], complete: false };
    entries = readdirSync(petsRoot).sort();
  } catch (error) {
    const missing = typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
    return { pets: [], complete: missing };
  }

  const { blockedPetIds, hasUnresolved, unreadable } = readUnresolvedTransactionPetIds(petsRoot);
  if (unreadable) return { pets: [], complete: false };
  let hadTransientError = false;
  const found: InstalledPetState[] = [];
  for (const entry of entries) {
    if (entry === builtInPet.id || entry === legacyBuiltInPetId || entry.startsWith(".")) continue;
    if (blockedPetIds.has(entry)) continue;
    try {
      assertSafePetId(entry);
      const petDir = join(petsRoot, entry);
      const stats = lstatSync(petDir);
      if (!stats.isDirectory() || stats.isSymbolicLink()) continue;
      const metadata = JSON.parse(readBoundedPetManifest(join(petDir, "pet.json"))) as unknown;
      if (!isRecord(metadata)) continue;
      const rawName = typeof metadata.displayName === "string" && metadata.displayName.trim()
        ? metadata.displayName.trim()
        : typeof metadata.name === "string" && metadata.name.trim()
          ? metadata.name.trim()
          : entry;
      const description = typeof metadata.description === "string" ? metadata.description : undefined;
      found.push({
        id: entry,
        displayName: rawName.slice(0, 80),
        ...(description ? { description } : {}),
        builtIn: false,
        protected: false,
        installed: true,
      });
    } catch (error) {
      if (isFileAccessError(error)) hadTransientError = true;
    }
  }
  return { pets: found, complete: !hasUnresolved && !hadTransientError };
}

/** Probe artwork only after interrupted installation transactions have recovered. */
export function refreshInstalledPetAvailability(): OpenPetsStateV1 {
  const initial = getInitializedState();
  const discovery = needsDiskPetRediscovery
    ? mergeDiscoveredPetsOnDisk(initial, app.getPath("userData"))
    : { state: initial, complete: true };
  const state = discovery.state;
  const installed = state.pets.installed.map((pet) => {
    if (pet.id === builtInPet.id) return pet;
    const brokenReason = validateInstalledPetFiles(pet.id, pet.source);
    return { ...pet, broken: brokenReason ? true : undefined, brokenReason };
  });
  const nextState = normalizeState({ ...state, pets: { installed } }, true);
  if (JSON.stringify(nextState) !== JSON.stringify(initial)) commitState(nextState);
  if (needsDiskPetRediscovery && discovery.complete && domainRootPath) {
    rmSync(join(domainRootPath, pendingPetRediscoveryMarkerName), { force: true });
    needsDiskPetRediscovery = false;
  }
  installedAvailabilityChecked = true;
  return getAppStateSnapshot();
}

const uuidV4Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const pluginPresenterIdPattern = /^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/;

/**
 * Strip only damaged or duplicate entries from a persisted V5 companion snapshot
 * so healthy companions keep their UUIDs, names, personalities, and chat archives.
 */
function sanitizeCompanionsSnapshot(raw: Record<string, unknown>): Record<string, unknown> {
  const rawList = Array.isArray(raw.companions) ? raw.companions : [];
  const seenIds = new Set<string>();
  const seenPetIds = new Set<string>();
  const companions: Record<string, unknown>[] = [];
  for (const entry of rawList) {
    if (!isRecord(entry)) continue;
    if (typeof entry.id !== "string" || !uuidV4Pattern.test(entry.id) || seenIds.has(entry.id)) continue;
    if (typeof entry.petId !== "string" || !entry.petId || seenPetIds.has(entry.petId)) continue;
    seenIds.add(entry.id);
    seenPetIds.add(entry.petId);
    const cleaned: Record<string, unknown> = { ...entry };
    if (typeof cleaned.displayName === "string") {
      const trimmed = cleaned.displayName.trim();
      cleaned.displayName = trimmed && Buffer.byteLength(trimmed, "utf8") <= petAssistantPersonalityLimits.petNameBytes
        ? trimmed
        : undefined;
    }
    companions.push(cleaned);
  }
  const primaryCompanionId = typeof raw.primaryCompanionId === "string" && seenIds.has(raw.primaryCompanionId)
    ? raw.primaryCompanionId
    : "";
  const pluginPresenters: Record<string, string> = {};
  if (isRecord(raw.pluginPresenters)) {
    for (const [pluginId, companionId] of Object.entries(raw.pluginPresenters)) {
      if (pluginPresenterIdPattern.test(pluginId) && typeof companionId === "string" && seenIds.has(companionId)) {
        pluginPresenters[pluginId] = companionId;
      }
    }
  }
  return { primaryCompanionId, companions, pluginPresenters };
}

function createDefaultState(): OpenPetsStateV1 {
  return {
    version: 5,
    companions: { primaryCompanionId: "", companions: [], pluginPresenters: {} },
    preferences: {
      defaultPetId: builtInPet.id,
      openDefaultPetOnLaunch: true,
      locale: "system",
      appearanceTheme: defaultAppearanceTheme,
      speechBubblesEnabled: true,
      petScale: defaultPetScale,
      hudScale: defaultHudScale,
      bubbleScale: defaultBubbleScale,
      bubbleDurationScale: defaultBubbleDurationScale,
      motionPlaybackSpeed: defaultMotionPlaybackSpeed,
      bubbleTheme: defaultBubbleTheme,
      waitingAnimationDurationMs: defaultWaitingAnimationDurationMs,
      idleCursorGazeEnabled: defaultIdleCursorGazeEnabled,
      onboardingCompleted: false,
      claudeCommandPath: undefined,
      nodeCommandPath: undefined,
      opencodeCommandPath: undefined,
      openclawCommandPath: undefined,
      petPoolOrder: undefined,
      petPoolEnabled: true,
      petConfinementEnabled: true,
      petCrossDisplayEnabled: false,
      petGravityEnabled: false,
      petBounciness: defaultPetBounciness,
      petFloorFriction: defaultPetFloorFriction,
      personality: defaultPetAssistantPersonality,
      voiceAssistantShortcut: "",
      preferredVoiceInputDeviceId: null,
      preferredVoiceOutputDeviceId: null,
      chatShortcut: "",
      petToggleShortcut: "",
      showChatButton: false,
      showTalkButton: false,
      petButtonsPosition: defaultPetButtonsPosition,
      petButtonsSize: defaultPetButtonsSize,
      petHorizontalFlip: undefined,
      pinnedPets: undefined,
      pinnedPetPositions: undefined,
      petWardrobePreferences: undefined,
      favoritePetIds: undefined,
      motionProgress: undefined,
      installedPetCatalogMeta: undefined,
      insightsDeviceId: undefined,
      feedbackDisplayName: undefined,
      lastSeenWhatsNewVersion: undefined,
      autoUpdateApp: defaultAutoUpdateApp,
      autoUpdatePlugins: defaultAutoUpdatePlugins,
      autoUpdatePets: defaultAutoUpdatePets,
      appUpdateChannel: defaultAppUpdateChannel,
    },
    pets: {
      installed: [builtInPet],
    },
    activity: {
      messagesSent: 0,
      reactionsSent: 0,
      reactionCounts: normalizeReactionCounts(undefined),
      perPetActivityCounts: {},
      lastActivityAt: undefined,
    },
  };
}

function commitState(nextState: OpenPetsStateV1, options: { readonly deferWrite?: boolean } = {}): void {
  const previous = currentState?.companions;
  if (options.deferWrite) {
    currentState = nextState;
    activityDirty = true;
    if (!activityFlushTimer) {
      activityFlushTimer = setTimeout(() => {
        flushPendingAppStateSync();
      }, activityFlushDelayMs);
      activityFlushTimer.unref?.();
    }
  } else {
    clearActivityFlushTimer();
    activityDirty = false;
    writeStateToDisk(nextState);
    currentState = nextState;
  }
  if (JSON.stringify(previous) !== JSON.stringify(nextState.companions)) {
    for (const listener of companionListeners) {
      try {
        listener(structuredClone(nextState.companions));
      } catch (error) {
        console.error("Companion state listener failed.", error);
      }
    }
  }
}

function writeStateToDisk(state: OpenPetsStateV1): void {
  const path = getStateFilePath();
  const serialized = serializeState(state);
  validatePersistedState(serialized);
  writeAtomicBytes(path, encodeV5State(serialized), { mode: 0o600 });
}

function stripUndefinedKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : stripUndefinedKeys(item)));
  }
  if (value !== null && typeof value === "object") {
    const cleaned: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (entry !== undefined) {
        cleaned[key] = stripUndefinedKeys(entry);
      }
    }
    return cleaned;
  }
  return value;
}

function serializeState(state: OpenPetsStateV1): unknown {
  const {
    defaultPetId: _defaultPetId,
    openDefaultPetOnLaunch: _openDefaultPetOnLaunch,
    personality: _personality,
    pinnedPets: _pinnedPets,
    pinnedPetPositions: _pinnedPetPositions,
    ...preferences
  } = state.preferences;
  return stripUndefinedKeys({
    ...state,
    preferences,
  });
}

function validateInstalledPetFiles(petId: string, source: InstalledPetState["source"]): string | undefined {
  try {
    const dir = source?.kind === "team"
      ? getTeamPetDir(petId)
      : getInstalledPetDir(petId);
    const petJsonPath = join(dir, "pet.json");
    const metadata = JSON.parse(readBoundedPetManifest(petJsonPath)) as unknown;
    if (isRecord(metadata) && metadata.format === "motion") {
      const petPackage = validatePetPackageMetadata(metadata, petId);
      if (petPackage.format !== "motion") throw new Error("Invalid Motion pet metadata.");
      const clipsDirectory = join(dir, "clips");
      const clipsStats = lstatSync(clipsDirectory);
      if (!clipsStats.isDirectory() || clipsStats.isSymbolicLink()) throw new Error("Motion clips directory is invalid.");
      let total = 0;
      for (const [clipId, clip] of Object.entries(petPackage.metadata.clips)) {
        const clipStats = (() => {
          try {
            return lstatSync(join(dir, clip.file));
          } catch {
            throw new Error(`Motion clip ${clipId} is missing.`);
          }
        })();
        if (!clipStats.isFile() || clipStats.isSymbolicLink() || clipStats.size <= 0 || clipStats.size > motionMaxClipBytes) {
          throw new Error(`Motion clip ${clipId} is invalid or too large.`);
        }
        total += clipStats.size;
        if (total > motionMaxTotalBytes) throw new Error("Motion clips exceed the aggregate size limit.");
      }
      return undefined;
    }
    const selectedPath = validatePetSpritesheetPath(isRecord(metadata) ? metadata.spritesheetPath : undefined);
    const spritesheetPath = join(dir, selectedPath);
    const otherPath = selectedPath === "spritesheet.svg" ? "spritesheet.webp" : "spritesheet.svg";
    if (existsSync(join(dir, otherPath))) return "Installed pet contains multiple spritesheets.";
    const spritesheet = statSync(spritesheetPath);
    if (!spritesheet.isFile()) return "Installed pet spritesheet is not a file.";
    if (spritesheet.size <= 0) return "Installed pet spritesheet is empty.";
    if (spritesheet.size > 100 * 1024 * 1024) return "Installed pet spritesheet is too large.";
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : "Installed pet files are invalid.";
  }
}

function readBoundedPetManifest(path: string): string {
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stats = fstatSync(descriptor);
    if (!stats.isFile() || stats.size <= 0 || stats.size > maxCodexPetJsonBytes) throw new Error("Installed pet metadata is missing or too large.");
    const bytes = Buffer.alloc(maxCodexPetJsonBytes + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(descriptor, bytes, offset, bytes.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    if (offset > maxCodexPetJsonBytes) throw new Error("Installed pet metadata is too large.");
    return bytes.subarray(0, offset).toString("utf8");
  } finally {
    closeSync(descriptor);
  }
}

function normalizeSource(value: unknown): InstalledPetState["source"] | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  if (value.kind === "codex" && typeof value.path === "string") {
    return { kind: "codex", path: value.path };
  }

  if (
    value.kind === "team"
    && typeof value.organizationId === "string"
    && typeof value.itemId === "string"
    && typeof value.artifactVersionId === "string"
    && typeof value.releaseId === "string"
    && [
      value.organizationId,
      value.itemId,
      value.artifactVersionId,
      value.releaseId,
    ].every((part) => /^[A-Za-z0-9._:-]{1,160}$/.test(part))
  ) {
    return {
      kind: "team",
      organizationId: value.organizationId,
      itemId: value.itemId,
      artifactVersionId: value.artifactVersionId,
      releaseId: value.releaseId,
    };
  }

  if (value.catalogVersion !== 2 || typeof value.zip !== "string" || typeof value.preview !== "string") return undefined;

  const revision = typeof value.revision === "number"
    && Number.isInteger(value.revision)
    && value.revision >= 1
    && value.revision <= 1_000_000_000
    ? value.revision
    : undefined;
  const zipSha256 = typeof value.zipSha256 === "string" && /^[0-9a-f]{64}$/.test(value.zipSha256)
    ? value.zipSha256
    : undefined;

  return {
    kind: "catalog",
    catalogVersion: 2,
    zip: value.zip,
    preview: value.preview,
    ...(revision === undefined ? {} : { revision }),
    ...(zipSha256 === undefined ? {} : { zipSha256 }),
  };
}

function cloneState(state: OpenPetsStateV1): OpenPetsStateV1 {
  return structuredClone(state) as OpenPetsStateV1;
}

function acquireStartupInstallLock(userDataPath: string): string {
  mkdirSync(userDataPath, { recursive: true, mode: 0o700 });
  const lockPath = join(userDataPath, directInstallLockName);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      mkdirSync(lockPath, { mode: 0o700 });
      writeFileSync(join(lockPath, "owner.json"), `${JSON.stringify({ pid: process.pid, createdAt: Date.now(), command: "openpets-startup" })}\n`, "utf8");
      return lockPath;
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      if (code !== "EEXIST") throw error;
      if (isStaleInstallLock(lockPath)) {
        rmSync(lockPath, { recursive: true, force: true });
        continue;
      }
      throw new Error("OpenPets cannot start while a direct pet install is in progress. Wait for install-pet to finish, then reopen OpenPets.");
    }
  }
  throw new Error("Could not acquire OpenPets startup lock.");
}

function isStaleInstallLock(lockPath: string): boolean {
  try {
    const owner = JSON.parse(readFileSync(join(lockPath, "owner.json"), "utf8")) as { readonly pid?: unknown; readonly createdAt?: unknown };
    if (typeof owner.createdAt === "number" && Date.now() - owner.createdAt > directInstallLockStaleMs) return true;
    if (typeof owner.pid === "number" && owner.pid > 0) return !isProcessAlive(owner.pid);
  } catch (error) {
    // Fall back to mtime for old/partial locks.
    warn("state", "failed to inspect install lock owner metadata", { lockPath, error: String(error) });
  }
  try {
    return Date.now() - statSync(lockPath).mtimeMs > directInstallLockStaleMs;
  } catch {
    return true;
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
    return code === "EPERM";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
