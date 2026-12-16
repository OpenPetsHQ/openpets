import { realpath, stat } from "node:fs/promises";
import { petSpritesheetMimeType, validateSvgSpritesheet } from "install-pet/spritesheet";
import { readBoundedRegularFile } from "@open-pets/pet-format/node/files";
import { join, resolve, relative } from "node:path";
import sharp from "sharp";

import { app, BrowserWindow, clipboard, dialog, ipcMain, protocol, screen, shell, type IpcMainInvokeEvent, type WebContents } from "electron";

import { getAgentSetupSnapshot, runAgentSetupAction, updateAgentSetupCommandPaths } from "./agent-setup.js";
import { bubbleDurationScaleOptions, bubbleScaleOptions, motionPlaybackSpeedOptions, getAppStateSnapshot, getFeedbackDisplayName, getInstalledPetCatalogMeta, getLastSeenWhatsNewVersion, getMotionLocalProgress, getOrCreateInsightsDeviceId, hudScaleOptions, incrementMotionFetchRounds, markWhatsNewSeen, normalizePetPoolOrder, petScaleOptions, recordUnlockedMotionRecords, setFeedbackDisplayName, setInstalledPetCatalogMeta, setPetFavorite as persistPetFavorite, setPetPoolOrder } from "./app-state.js";
import { applyPreferencesPatch, subscribeSettingsChanged } from "./preferences-coordinator.js";
import {
  clearAgentProvisioningActivity,
  getAiSetupPrompt,
  getAiSetupSkill,
  getAiSetupSnapshot,
  subscribeAgentProvisioningActivity,
  type AgentProvisioningActivityItem,
} from "./agent-provisioning-service.js";
import { applyRoamingToAllPets } from "./pet-roaming-controller.js";
import { getFullscreenStatus } from "./window-tracker.js";
import { createAppIcon } from "./assets.js";
import { getCatalogPageUiState, getCatalogSearchUiState, getCatalogUiState, getMotionCatalogUiState } from "./catalog.js";
import { getCatalogInsightsSummary, recordCatalogPetView, setCatalogPetDeviceHeart } from "./pet-catalog-insights.js";
import { getCodexPetsUiState, importCodexPet, readCodexPetSpritesheet } from "./codex-pets.js";
import { getCodexPetSpriteLayout, type CodexPetSpriteLayout } from "@open-pets/pet-format/sprite-layout";
import { setConfinementEnabled } from "./confinement-manager.js";
import { setCrossDisplayRoamingEnabled } from "./display.js";
import { getActiveLocale, getActiveMessages, LOCALE_LABELS, SUPPORTED_LOCALES, t, type Locale, type LocalePreference } from "./i18n/index.js";
import { applyExternalPetSay, getDefaultPetPluginBubbles, recoverDefaultPetMouseInterop, refreshDefaultPetContent, resetDefaultPetToInitialPosition } from "./default-pet-controller.js";
import { readInstalledMotionClip, readInstalledPetPackage, readInstalledPetPresentation, readInstalledPetPreview } from "./installed-pet-layout.js";
import { describePetAnimations } from "./pet-animation-catalog.js";
import type { PetAnimationCatalog } from "./pet-animation-catalog-types.js";
import { defaultOutfitId, isSafeOutfitId } from "@open-pets/pet-format/wardrobe";
import { getPetWardrobeSnapshot, notifyMotionWardrobeUnlocksChanged, retryPetOutfit, subscribePetWardrobeChanges, updatePetWardrobe } from "./pet-wardrobe.js";
import { getCompanionCarrier } from "./companion-carriers.js";
import { getPetFetchMenuState, startPetFetch } from "./pet-fetch.js";
import {
  configureMotionUnlocksService,
  createMotionUnlocksService,
  getSharedMotionUnlocksService,
  type MotionUnlocksChangeEvent,
} from "./motion-unlocks-service.js";
import { getRenderedOutfits, subscribeRenderedOutfits } from "./pet-wardrobe-render-state.js";
import { getPetActivities, playPetActivity, readPetActivityPreview, setPetActivityEnabled } from "./pet-activities.js";
import { installControlCenterPetActivitiesIpcHandlers } from "./control-center-pet-activities-ipc.js";
import { installControlCenterCompanionsIpcHandlers } from "./control-center-companions-ipc.js";
import { ensureCompanion, getCompanionSnapshot, setPrimaryCompanion, updateCompanion, setPluginPresenter } from "./app-state.js";
import { reconcileCompanionRuntime } from "./companion-runtime.js";
import { installControlCenterAppLauncherIpcHandlers } from "./control-center-app-launcher-ipc.js";
import { getAppLauncherService, pickAppLauncherTarget } from "./app-launcher-runtime.js";
import { refreshPetWindowsForPetId } from "./pet-window-refresh.js";
import { getCompanionPresentation, setPetWindowOverlaySuppressed } from "./pet-window.js";
import { getLanStatusSnapshot, isDefaultPetAwayForLan } from "./lan-controller.js";
import { syncPinnedPets } from "./pinned-pet-controller.js";
import { assertSafePetId, getPetDir } from "./pet-paths.js";
import { debug, error as logError, info, warn } from "./logger.js";
import {
  getPluginService,
  type PluginConfigSoundPickResult,
  type PluginServiceResult,
} from "./plugin-service.js";
import { builtInPet } from "./built-in-pet.js";
import { readSafePluginManifest } from "./plugin-manifest-reader.js";
import { registerSessionMediaProtocol } from "./session-media-cache.js";
import { registerPluginAssetProtocol } from "./plugin-asset-protocol.js";
import { installControlCenterPluginIpcHandlers } from "./control-center-plugin-ipc.js";
import { installControlCenterAgentSetupIpcHandlers } from "./control-center-agent-setup-ipc.js";
import { openExternalUrl } from "./external-url-opener.js";
import { installControlCenterRemoteIpcHandlers } from "./control-center-remote-ipc.js";
import { installControlCenterWhatsNewIpcHandlers } from "./control-center-whats-new-ipc.js";
import { installControlCenterFeedbackIpcHandlers } from "./control-center-feedback-ipc.js";
import { installControlCenterFeedIpcHandlers, type ControlCenterFeedIpcController } from "./control-center-feed-ipc.js";
import { createFeedbackClient } from "./feedback-client.js";
import type { FeedbackDiagnostics } from "./feedback-contract.js";
import { createStudioClient } from "./studio-client.js";
import { ElectronStudioSessionStore } from "./studio-session.js";
import type { StudioAuthLinkParseResult } from "./studio-auth-link-protocol.js";
import { installControlCenterAnnouncementsIpcHandlers } from "./control-center-announcements-ipc.js";
import { AnnouncementsService, resolveAnnouncementsPreviewEnv } from "./announcements-service.js";
import { isWhatsNewPreviewEnabled, whatsNewEntries } from "./whats-new.js";
import { getPetAssistantConversationController, getPetAssistantService, holdPetAssistantConversationSwitch, selectPetAssistantConversation } from "./pet-assistant-host.js";
import { companionConversationId } from "./v5-conversation-store.js";
import { PrimaryCompanionSelection } from "./primary-companion-selection.js";
import { clearConversationHistory, deleteConversationHistoryMessage, getConversationHistory } from "./pet-assistant-history-ipc.js";
import {
  checkForAppUpdate,
  downloadAvailableAppUpdate,
  getCurrentAppVersion,
  getUpdateStatus,
  openUpdateReleaseNotes,
  openUpdateReleasePage,
  refreshUpdateStatusIfStale,
  restartToInstallAppUpdate,
  skipCurrentUpdateVersion,
  snoozeCurrentUpdate,
  type UpdateStatus,
} from "./update-checker.js";
import { isUpdateVersion } from "./update-contract.js";
import { installControlCenterUpdatesIpcHandlers } from "./control-center-updates-ipc.js";
import { getUpdateCoordinator } from "./update-coordinator.js";
import { createInitialUnifiedUpdateSnapshot, type UnifiedUpdateSnapshot } from "./update-coordinator-core.js";
import { getRemoteControlService } from "./remote-control-service.js";
import { getVoiceAssistantShortcutSnapshot } from "./voice-assistant-shortcut.js";
import { getChatShortcutSnapshot } from "./chat-shortcut.js";
import { getPetToggleShortcutSnapshot } from "./pet-toggle-shortcut.js";
import { getTeamService } from "./team-service.js";
import { getManagerCheckInService } from "./manager-check-in-service.js";
import { normalizeControlCenterRoute, normalizeControlCenterRouteTarget, type ControlCenterRoute, type ControlCenterRouteTarget } from "./control-center-route.js";
import { getSharedVoiceDeviceService } from "./voice-device-service.js";
import { normalizeVoiceDeviceId } from "./voice-device-resolver.js";
import { installControlCenterProviderIpcHandlers, type ControlCenterProviderIpcLifecycle } from "./control-center-provider-ipc.js";
import { installControlCenterPetManagementIpcHandlers } from "./control-center-pet-management-ipc.js";
import { installPet, installPetFromFolder, installPetFromZipFile, installPetFromZipUrlWithResult, installPetWardrobe, removePet, setDefaultInstalledPet, type PetInstallProgress } from "./pet-installation.js";

type InternalUiWindowKind = "control-center";
export type { ControlCenterRoute } from "./control-center-route.js";
let controlCenterWindow: BrowserWindow | null = null;
let inspectedPluginId: string | null = null;

export function isPluginInspectedInControlCenter(id: string): boolean {
  return inspectedPluginId === id;
}

function broadcastWardrobeChanged(petId: string): void {
  if (!controlCenterWindow || controlCenterWindow.isDestroyed()) return;
  controlCenterWindow.webContents.send("openpets:pet-wardrobe-changed", petId);
}

let internalUiHandlersInstalled = false;
let pendingControlCenterRouteTarget: ControlCenterRouteTarget | null = null;
let controlCenterProviderIpc: ControlCenterProviderIpcLifecycle | null = null;
let controlCenterFeedIpc: ControlCenterFeedIpcController | null = null;
let studioSessionStore: ElectronStudioSessionStore | null = null;
const feedCommunityPetMaxZipBytes = 25 * 1024 * 1024;

function broadcastStudioSessionChanged(): void {
  if (!controlCenterWindow || controlCenterWindow.isDestroyed()) return;
  controlCenterWindow.webContents.send("openpets:studio-session-changed");
}

function broadcastStudioAuthError(message: string): void {
  if (!controlCenterWindow || controlCenterWindow.isDestroyed()) return;
  controlCenterWindow.webContents.send("openpets:studio-auth-error", message);
}

function broadcastMotionUnlocksChanged(event: MotionUnlocksChangeEvent): void {
  if (!controlCenterWindow || controlCenterWindow.isDestroyed()) return;
  controlCenterWindow.webContents.send("openpets:motion-unlocks-changed", event);
}

const motionUnlockCelebrateOwner = { pluginId: "openpets.host.unlocks", generation: 1 } as const;

function celebratePrimaryCompanionForUnlock(): void {
  const snapshot = getCompanionSnapshot();
  const candidates = [
    ...snapshot.companions.filter((companion) => companion.id === snapshot.primaryCompanionId),
    ...snapshot.companions.filter((companion) => companion.id !== snapshot.primaryCompanionId),
  ];
  for (const companion of candidates) {
    if (!companion.visible) continue;
    const window = getCompanionCarrier(companion.id)?.getDefaultPetWindowForPlugins();
    if (!window || window.isDestroyed() || !window.isVisible()) continue;
    try {
      void getCompanionPresentation(window, companion.id)
        .perform(motionUnlockCelebrateOwner, "celebrate", { expiresAt: Date.now() + 8_000 })
        .catch(() => {});
      return;
    } catch (error) {
      debug("ui", "companion celebrate skipped", { companionId: companion.id, error: String(error) });
    }
  }
}

async function startPrimaryFetchFromControlCenter(): Promise<{
  readonly started: boolean;
  readonly petId?: string;
  readonly reason?: string;
}> {
  const snapshot = getCompanionSnapshot();
  const candidates = [
    ...snapshot.companions.filter((companion) => companion.id === snapshot.primaryCompanionId),
    ...snapshot.companions.filter((companion) => companion.id !== snapshot.primaryCompanionId),
  ];
  let fullscreenBlocked = false;
  for (const companion of candidates) {
    if (!companion.visible) continue;
    const menu = getPetFetchMenuState(companion.petId);
    if (!menu.supported) continue;
    if (menu.blockedReason === "fullscreen") {
      fullscreenBlocked = true;
      continue;
    }
    if (menu.active) {
      return { started: true, petId: companion.petId };
    }
    try {
      await startPetFetch(companion.petId);
      return { started: true, petId: companion.petId };
    } catch (error) {
      return {
        started: false,
        petId: companion.petId,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  }
  return {
    started: false,
    reason: fullscreenBlocked
      ? "Fetch is unavailable while a fullscreen app is active."
      : "Show a fetch-ready Motion companion on your desktop to play Fetch.",
  };
}

export async function handleStudioAuthDeepLink(link: StudioAuthLinkParseResult): Promise<void> {
  if (!controlCenterFeedIpc) {
    warn("ui", "studio auth deep link arrived before feed IPC was initialized");
    return;
  }
  const result = await controlCenterFeedIpc.completeDesktopOAuthLink(link);
  openControlCenterWindowTarget({ route: "feed" });
  if (!result.ok) {
    warn("ui", "studio auth deep link failed", { kind: result.kind, message: result.message });
    broadcastStudioAuthError(result.message);
    return;
  }
  broadcastStudioSessionChanged();
}
let announcementsService: AnnouncementsService | null = null;

async function preparePrimaryConversation(companionId: string): Promise<void> {
  const companion = getCompanionSnapshot().companions.find((item) => item.id === companionId);
  if (!companion || !getAppStateSnapshot().pets.installed.some((pet) => pet.id === companion.petId && !pet.broken)) {
    throw new Error(`Companion is not available: ${companionId}`);
  }
  if (getPetAssistantService()) {
    await selectPetAssistantConversation(companionConversationId(companionId));
  }
}

const primaryCompanionSelection = new PrimaryCompanionSelection({
  getSnapshot: getCompanionSnapshot,
  getCompanionIdForPet: (petId) => ensureCompanion(petId).id,
  prepare: preparePrimaryConversation,
  setPrimary: setPrimaryCompanion,
  setDefaultPet: setDefaultInstalledPet,
  hold: holdPetAssistantConversationSwitch,
});

export function reconcileAfterCompanionMutation(): void {
  reconcileCompanionRuntime();
  broadcastCompanionsRefresh();
  broadcastPetsRefresh();
  broadcastDashboardRefresh();
  // The tray names the primary pet; renames and primary changes must show there.
  void import("./tray.js")
    .then(({ refreshTrayMenu }) => refreshTrayMenu())
    .catch((error: unknown) => warn("ui", "tray refresh after companion change failed", { error: error instanceof Error ? error.message : String(error) }));
}

export async function setPrimaryCompanionWithRuntime(companionId: string): Promise<ReturnType<typeof getCompanionSnapshot>> {
  const snapshot = await primaryCompanionSelection.setPrimary(companionId);
  reconcileAfterCompanionMutation();
  return snapshot;
}

export async function setDefaultPetWithRuntime(petId: string): Promise<ReturnType<typeof getAppStateSnapshot>> {
  await primaryCompanionSelection.setDefaultPet(petId);
  refreshDefaultPetContent();
  recoverDefaultPetMouseInterop("default-pet-changed");
  setTimeout(() => recoverDefaultPetMouseInterop("default-pet-changed+500ms"), 500).unref?.();
  syncPinnedPets();
  reconcileAfterCompanionMutation();
  return getAppStateSnapshot();
}

function hasOpenInternalUiWindows(): boolean {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) return true;
  return false;
}

/**
 * On macOS OpenPets is a menu bar app: it appears in the Dock and ⌘-Tab only
 * while Control Center is open. The activation policy applies immediately,
 * unlike app.dock.hide()/show() (TransformProcessType), which is asynchronous
 * and can leave the app unable to take focus or update the cursor.
 */
function syncDockVisibilityForInternalUi(): void {
  if (process.platform !== "darwin") return;

  if (hasOpenInternalUiWindows()) {
    app.dock?.setIcon(createAppIcon());
    app.setActivationPolicy("regular");
  } else {
    app.setActivationPolicy("accessory");
  }
}

function getSettingsStateSnapshot(): {
  preferences: Pick<
    ReturnType<typeof getAppStateSnapshot>["preferences"],
    | "openDefaultPetOnLaunch"
    | "speechBubblesEnabled"
    | "appearanceTheme"
    | "petScale"
    | "hudScale"
    | "bubbleScale"
    | "bubbleDurationScale"
    | "motionPlaybackSpeed"
    | "bubbleTheme"
    | "waitingAnimationDurationMs"
    | "idleCursorGazeEnabled"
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
  >;
  petScaleOptions: typeof petScaleOptions;
  hudScaleOptions: typeof hudScaleOptions;
  bubbleScaleOptions: typeof bubbleScaleOptions;
  bubbleDurationScaleOptions: typeof bubbleDurationScaleOptions;
  motionPlaybackSpeedOptions: typeof motionPlaybackSpeedOptions;
  /** Non-broken, non-built-in installed pets available for pool selection. */
  petPoolCandidates: ReadonlyArray<{ readonly id: string; readonly displayName: string }>;
  voiceAssistantShortcutStatus: ReturnType<typeof getVoiceAssistantShortcutSnapshot>;
  chatShortcutStatus: ReturnType<typeof getChatShortcutSnapshot>;
  petToggleShortcutStatus: ReturnType<typeof getPetToggleShortcutSnapshot>;
} {
  const state = getAppStateSnapshot();
  return {
    preferences: {
      openDefaultPetOnLaunch: state.preferences.openDefaultPetOnLaunch,
      speechBubblesEnabled: state.preferences.speechBubblesEnabled,
      appearanceTheme: state.preferences.appearanceTheme,
      petScale: state.preferences.petScale,
      hudScale: state.preferences.hudScale,
      bubbleScale: state.preferences.bubbleScale,
      bubbleDurationScale: state.preferences.bubbleDurationScale,
      motionPlaybackSpeed: state.preferences.motionPlaybackSpeed,
      bubbleTheme: state.preferences.bubbleTheme,
      waitingAnimationDurationMs: state.preferences.waitingAnimationDurationMs,
      idleCursorGazeEnabled: state.preferences.idleCursorGazeEnabled,
      petPoolOrder: state.preferences.petPoolOrder,
      petPoolEnabled: state.preferences.petPoolEnabled,
      petConfinementEnabled: state.preferences.petConfinementEnabled,
      petCrossDisplayEnabled: state.preferences.petCrossDisplayEnabled,
      petGravityEnabled: state.preferences.petGravityEnabled,
      petBounciness: state.preferences.petBounciness,
      petFloorFriction: state.preferences.petFloorFriction,
      personality: state.preferences.personality,
      voiceAssistantShortcut: state.preferences.voiceAssistantShortcut,
      chatShortcut: state.preferences.chatShortcut,
      petToggleShortcut: state.preferences.petToggleShortcut,
      showChatButton: state.preferences.showChatButton,
      showTalkButton: state.preferences.showTalkButton,
      petButtonsPosition: state.preferences.petButtonsPosition,
      petButtonsSize: state.preferences.petButtonsSize,
      autoUpdateApp: state.preferences.autoUpdateApp,
      autoUpdatePlugins: state.preferences.autoUpdatePlugins,
      autoUpdatePets: state.preferences.autoUpdatePets,
      appUpdateChannel: state.preferences.appUpdateChannel,
    },
    petScaleOptions,
    hudScaleOptions,
    bubbleScaleOptions,
    bubbleDurationScaleOptions,
    motionPlaybackSpeedOptions,
    petPoolCandidates: state.pets.installed
      .filter((p) => !p.builtIn && !p.broken && p.id !== state.preferences.defaultPetId)
      .map(({ id, displayName }) => ({ id, displayName })),
    voiceAssistantShortcutStatus: getVoiceAssistantShortcutSnapshot(),
    chatShortcutStatus: getChatShortcutSnapshot(),
    petToggleShortcutStatus: getPetToggleShortcutSnapshot(),
  };
}

function getI18nSnapshot(): {
  locale: Locale;
  localePreference: LocalePreference;
  availableLocales: { value: Locale; label: string }[];
  messages: ReturnType<typeof getActiveMessages>;
} {
  return {
    locale: getActiveLocale(),
    localePreference: getAppStateSnapshot().preferences.locale,
    availableLocales: SUPPORTED_LOCALES.map((value) => ({ value, label: LOCALE_LABELS[value] })),
    messages: getActiveMessages(),
  };
}

export function installInternalUiHandlers(): void {
  if (internalUiHandlersInstalled) {
    return;
  }

  internalUiHandlersInstalled = true;
  // Apply the persisted petConfinementEnabled preference as the initial value
  // for the confinement-manager flag. This runs once after app-state is loaded.
  setConfinementEnabled(getAppStateSnapshot().preferences.petConfinementEnabled);
  setCrossDisplayRoamingEnabled(getAppStateSnapshot().preferences.petCrossDisplayEnabled);
  // Apply the persisted petGravityEnabled preference on startup.
  applyRoamingToAllPets();

  installControlCenterPetManagementIpcHandlers({
    registerHandle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender: (event) => assertAllowedSender(event, ["control-center"]),
    isCurrentControlCenterSender: (event) => getInternalUiWindowKindForWebContents(event.sender.id) === "control-center",
    getOwnerForSender: (event) => BrowserWindow.fromWebContents(event.sender as WebContents) ?? undefined,
    showMessageBox: (owner, options) => owner
      ? dialog.showMessageBox(owner as BrowserWindow, options)
      : dialog.showMessageBox(options),
    showOpenDialog: (owner, options) => owner
      ? dialog.showOpenDialog(owner as BrowserWindow, options)
      : dialog.showOpenDialog(options),
    stat,
    openExternal: (url) => openExternalUrl(url),
    setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
    getAppStateSnapshot,
    getSettingsStateSnapshot,
    readInstalledPetPresentation,
    getCatalogUiState,
    getMotionCatalogUiState,
    getMotionUnlocks: async (options) => {
      const service = getSharedMotionUnlocksService();
      if (!service) {
        return {
          localProgress: getMotionLocalProgress(studioSessionStore?.getCachedUser()?.id ?? null),
          studioProgress: { signedIn: false, votedRoundIds: [], voteCount: 0, challengeWonSlugs: [], claimedKeys: {} },
          targets: {},
          newlyUnlocked: [],
        };
      }
      return service.getSnapshot(options);
    },
    claimMotionUnlock: async (targetKey) => {
      const service = getSharedMotionUnlocksService();
      if (!service) {
        return { ok: false, kind: "server", message: "Unlock claims are unavailable." };
      }
      return service.claimUnlock(targetKey);
    },
    startPrimaryFetch: startPrimaryFetchFromControlCenter,
    getCatalogPageUiState,
    getCatalogSearchUiState,
    getCatalogInsightsSummary,
    recordCatalogPetView,
    setPetFavorite: async (petId, favorited, insightsSlug) => {
      const favoritePetIds = persistPetFavorite(petId, favorited);
      if (!insightsSlug) {
        return { favoritePetIds };
      }
      const deviceId = getOrCreateInsightsDeviceId();
      const result = await setCatalogPetDeviceHeart(insightsSlug, deviceId, favorited);
      return {
        favoritePetIds,
        synced: result.synced,
        ...(result.hearts === undefined ? {} : { hearts: result.hearts }),
      };
    },
    getCodexPetsUiState,
    setDefaultInstalledPet: (petId) => primaryCompanionSelection.setDefaultPet(petId),
    refreshDefaultPetContent,
    recoverDefaultPetMouseInterop,
    broadcastDashboardRefresh,
    normalizePetPoolOrder,
    setPetPoolOrder,
    syncPinnedPets,
    getPetWardrobeSnapshot,
    getPetAnimations,
    getPetAnimationClip,
    updatePetWardrobe,
    retryPetOutfit,
    installPetWardrobe,
    refreshPetWindowsForPetId,
    installPet,
    installPetFromFolder,
    installPetFromZipFile,
    importCodexPet,
    removePet,
    resetDefaultPetToInitialPosition,
    logger: {
      debug: (message, fields) => debug("ui", message, fields),
      error: (message, fields) => logError("ui", message, fields),
    },
  });

  installControlCenterPetActivitiesIpcHandlers({
    registerHandle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender: (event) => assertAllowedSender(event, ["control-center"]),
    getPetActivities,
    setPetActivityEnabled,
    playPetActivity,
  });

  installControlCenterCompanionsIpcHandlers({
    registerHandle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender: (event) => assertAllowedSender(event, ["control-center"]),
    getCompanionSnapshot,
    setPrimaryCompanion: (id) => primaryCompanionSelection.setPrimary(id),
    updateCompanion,
    setPluginPresenter,
    isPluginInstalled: async (pluginId) =>
      (await getPluginService().getSnapshot()).plugins.some((plugin) => plugin.id === pluginId),
    afterPresenterMutation: () => {
      broadcastCompanionsRefresh();
      broadcastPluginRecordsRefresh();
      broadcastDashboardRefresh();
    },
    afterMutation: reconcileAfterCompanionMutation,
  });

  installControlCenterAppLauncherIpcHandlers<IpcMainInvokeEvent>({
    registerHandle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender: (event) => assertAllowedSender(event, ["control-center"]),
    service: getAppLauncherService(),
    pickTarget: (event) => pickAppLauncherTarget(event.sender, t("settings.launchers.pickerTitle")),
  });

  ipcMain.handle("openpets:get-settings-state", (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getSettingsStateSnapshot();
  });

  ipcMain.handle("openpets:voice-devices-get", async (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getSharedVoiceDeviceService().refresh();
  });

  ipcMain.handle("openpets:voice-devices-refresh", async (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getSharedVoiceDeviceService().refresh();
  });

  ipcMain.handle("openpets:voice-devices-save-preferences", (event, input: unknown) => {
    assertAllowedSender(event, ["control-center"]);
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Voice device preferences must be an object.");
    const value = input as { readonly preferredInputDeviceId?: unknown; readonly preferredOutputDeviceId?: unknown };
    if (value.preferredInputDeviceId !== undefined && value.preferredInputDeviceId !== null && typeof value.preferredInputDeviceId !== "string") throw new Error("Preferred input device id is invalid.");
    if (value.preferredOutputDeviceId !== undefined && value.preferredOutputDeviceId !== null && typeof value.preferredOutputDeviceId !== "string") throw new Error("Preferred output device id is invalid.");
    if (typeof value.preferredInputDeviceId === "string" && normalizeVoiceDeviceId(value.preferredInputDeviceId) === null) throw new Error("Preferred input device id is invalid.");
    if (typeof value.preferredOutputDeviceId === "string" && normalizeVoiceDeviceId(value.preferredOutputDeviceId) === null) throw new Error("Preferred output device id is invalid.");
    return getSharedVoiceDeviceService().savePreferences({
      ...(value.preferredInputDeviceId === undefined ? {} : { preferredInputDeviceId: value.preferredInputDeviceId === null ? null : normalizeVoiceDeviceId(value.preferredInputDeviceId) }),
      ...(value.preferredOutputDeviceId === undefined ? {} : { preferredOutputDeviceId: value.preferredOutputDeviceId === null ? null : normalizeVoiceDeviceId(value.preferredOutputDeviceId) }),
    });
  });

  ipcMain.handle("openpets:get-lan-status", (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getLanStatusSnapshot();
  });

  ipcMain.handle("openpets:get-i18n", (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getI18nSnapshot();
  });

  // Archive management remains a host-owned Control Center capability. It is
  // intentionally not part of the companion chat bridge; Settings can own the
  // presentation in a later phase without giving the pet renderer authority.
  ipcMain.handle("openpets:get-conversation-history", (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getConversationHistory(getPetAssistantConversationController());
  });
  ipcMain.handle("openpets:delete-conversation-history-message", (event, id: unknown): { deleted: boolean } => {
    assertAllowedSender(event, ["control-center"]);
    return deleteConversationHistoryMessage(getPetAssistantConversationController(), id);
  });
  ipcMain.handle("openpets:clear-conversation-history", (event): { cleared: true } => {
    assertAllowedSender(event, ["control-center"]);
    return clearConversationHistory(getPetAssistantConversationController());
  });

  ipcMain.handle("openpets:get-fullscreen-status", (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getFullscreenStatus();
  });

  ipcMain.handle("openpets:teams-snapshot", (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getTeamService().getSnapshot();
  });
  ipcMain.handle("openpets:teams-enroll", async (event, displayName: unknown) => {
    assertAllowedSender(event, ["control-center"]);
    if (
      typeof displayName !== "string"
      || displayName.length > 120
      || displayName.trim().length === 0
    ) {
      throw new Error("Invalid Teams display name.");
    }
    const result = await getTeamService().submitEnrollment(displayName.trim());
    await getManagerCheckInService().syncNow().catch(() => undefined);
    return result;
  });
  ipcMain.handle("openpets:teams-sync", async (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getTeamService().syncNow();
  });
  ipcMain.handle("openpets:teams-approve-plugin-permissions", async (event, id: unknown, approvalToken: unknown) => {
    assertAllowedSender(event, ["control-center"]);
    if (
      typeof id !== "string"
      || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)
      || typeof approvalToken !== "string"
      || !/^[A-Za-z0-9_-]{43}$/.test(approvalToken)
    ) throw new Error("Invalid Team plugin approval request.");
    return getTeamService().approveTeamPluginPermissions(id, approvalToken);
  });
  ipcMain.handle("openpets:teams-set-plugin-enabled", async (event, id: unknown, enabled: unknown) => {
    assertAllowedSender(event, ["control-center"]);
    if (
      typeof id !== "string"
      || !/^[a-z0-9][a-z0-9._-]{1,62}[a-z0-9]$/.test(id)
      || typeof enabled !== "boolean"
    ) {
      throw new Error("Invalid Team plugin enabled state request.");
    }
    return getTeamService().setTeamPluginEnabled(id, enabled);
  });
  ipcMain.handle("openpets:teams-leave", async (event) => {
    assertAllowedSender(event, ["control-center"]);
    await getManagerCheckInService().stop();
    try {
      return await getTeamService().leave();
    } finally {
      await getManagerCheckInService().start();
    }
  });

  ipcMain.handle("openpets:manager-check-ins-snapshot", async (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getManagerCheckInService().getSnapshot();
  });
  ipcMain.handle("openpets:manager-check-ins-sync", async (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getManagerCheckInService().syncNow();
  });
  ipcMain.handle("openpets:manager-check-ins-history", async (event, cursor: unknown) => {
    assertAllowedSender(event, ["control-center"]);
    if (!isValidManagerCheckInHistoryCursor(cursor)) {
      throw new Error("Invalid manager check-in history cursor.");
    }
    return getManagerCheckInService().getHistory(cursor);
  });
  ipcMain.handle("openpets:manager-check-ins-set-device-paused", async (event, paused: unknown) => {
    assertAllowedSender(event, ["control-center"]);
    if (typeof paused !== "boolean") {
      throw new Error("Invalid manager check-in pause request.");
    }
    return getManagerCheckInService().setDevicePaused(paused);
  });

  installControlCenterPluginIpcHandlers({
    registerHandle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender: (event) => assertAllowedSender(event, ["control-center"]),
    getPluginService,
    setInspectedPluginId: (id) => {
      inspectedPluginId = id;
    },
    revealPathInFolder: async (folderPath) => {
      const error = await shell.openPath(folderPath);
      if (error) {
        shell.showItemInFolder(folderPath);
      }
    },
    logger: {
      debug: (message, fields) => debug("ui", message, fields),
      warn: (message, fields) => warn("ui", message, fields),
      error: (message, fields) => logError("ui", message, fields),
    },
  });

  installControlCenterAgentSetupIpcHandlers({
    registerHandle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender: (event) => assertAllowedSender(event, ["control-center"]),
    getAgentSetupSnapshot,
    runAgentSetupAction,
    updateAgentSetupCommandPaths,
  });

  installControlCenterRemoteIpcHandlers({
    registerHandle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender: (event) => assertAllowedSender(event, ["control-center"]),
    getRemoteControlService,
  });

  installControlCenterWhatsNewIpcHandlers({
    registerHandle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender: (event) => assertAllowedSender(event, ["control-center"]),
    entries: whatsNewEntries,
    getCurrentVersion: getCurrentAppVersion,
    getLastSeenVersion: getLastSeenWhatsNewVersion,
    markSeen: (currentVersion) => {
      markWhatsNewSeen(currentVersion);
    },
    isPreviewEnabled: () => isWhatsNewPreviewEnabled(process.env),
    openExternal: (url) => openExternalUrl(url),
    logger: { debug: (message, fields) => debug("ui", message, fields) },
  });

  installControlCenterFeedbackIpcHandlers({
    registerHandle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender: (event) => assertAllowedSender(event, ["control-center"]),
    client: createFeedbackClient(),
    getDeviceId: getOrCreateInsightsDeviceId,
    getDisplayName: getFeedbackDisplayName,
    setDisplayName: (displayName) => {
      setFeedbackDisplayName(displayName);
    },
    getLocale: getActiveLocale,
    collectDiagnostics: async (): Promise<FeedbackDiagnostics> => {
      const state = getAppStateSnapshot();
      const installedPets = state.pets.installed;
      let motionPetCount = 0;
      for (const pet of installedPets) {
        try {
          const presentation = await readInstalledPetPresentation(pet.id);
          if (presentation?.format === "motion") {
            motionPetCount += 1;
          }
        } catch (error) {
          debug("ui", "diagnostics skipped unreadable pet", { petId: pet.id, error: String(error) });
        }
      }
      let enabledPluginCount = 0;
      try {
        const snapshot = await getPluginService().getSnapshot();
        enabledPluginCount = snapshot.plugins.filter((plugin) => plugin.enabled).length;
      } catch (error) {
        debug("ui", "diagnostics skipped unavailable plugin snapshot", { error: String(error) });
      }
      const platform = process.platform === "darwin" || process.platform === "win32" || process.platform === "linux"
        ? process.platform
        : undefined;
      const arch = process.arch === "arm64" || process.arch === "x64" || process.arch === "ia32" || process.arch === "arm"
        ? process.arch
        : undefined;
      return {
        appVersion: getCurrentAppVersion(),
        ...(platform ? { platform } : {}),
        ...(arch ? { arch } : {}),
        installedPetCount: installedPets.length,
        motionPetCount,
        enabledPluginCount,
      };
    },
    logger: {
      debug: (message, fields) => debug("ui", message, fields),
      warn: (message, fields) => warn("ui", message, fields),
    },
  });

  studioSessionStore = new ElectronStudioSessionStore(app.getPath("userData"));
  const studioClient = createStudioClient({
    onUnauthorized: (failedToken) => {
      studioSessionStore?.clearIfTokenMatches(failedToken);
    },
  });
  const motionUnlocksService = createMotionUnlocksService({
    getMotionCatalog: () => getMotionCatalogUiState(),
    getInstalledPets: () => getAppStateSnapshot().pets.installed,
    getMotionLocalProgress,
    incrementMotionFetchRounds,
    recordUnlockedMotionRecords,
    getInstalledPetCatalogMeta,
    setInstalledPetCatalogMeta,
    getStudioSession: () => studioSessionStore,
    getStudioClient: () => studioClient,
    celebrateActiveCompanion: celebratePrimaryCompanionForUnlock,
  });
  configureMotionUnlocksService(motionUnlocksService);
  motionUnlocksService.subscribe((event) => {
    if (event.affectedInstalledPetIds.length > 0) {
      notifyMotionWardrobeUnlocksChanged(event.affectedInstalledPetIds);
    }
    broadcastMotionUnlocksChanged(event);
  });
  studioSessionStore.subscribe(() => {
    broadcastStudioSessionChanged();
    motionUnlocksService.onStudioSessionChanged();
  });
  void motionUnlocksService.warmUp().catch((error: unknown) => {
    warn("ui", "motion unlocks startup warmup failed", { error: String(error) });
  });
  controlCenterFeedIpc = installControlCenterFeedIpcHandlers({
    registerHandle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender: (event) => assertAllowedSender(event, ["control-center"]),
    getOwnerForSender: (event) => BrowserWindow.fromWebContents(event.sender as WebContents) ?? undefined,
    showOpenDialog: (owner, options) => owner
      ? dialog.showOpenDialog(owner as BrowserWindow, options)
      : dialog.showOpenDialog(options),
    writeClipboardText: (text) => clipboard.writeText(text),
    openExternal: (url) => openExternalUrl(url),
    sessionStore: studioSessionStore,
    client: studioClient,
    installCommunityPetFromZipUrl: async (zipUrl, validateUrl) => {
      const result = await installPetFromZipUrlWithResult(zipUrl, {
        maxBytes: feedCommunityPetMaxZipBytes,
        validateUrl,
      });
      return { petId: result.petId, displayName: result.displayName };
    },
    afterCommunityPetInstalled: () => {
      syncPinnedPets();
      broadcastDashboardRefresh();
    },
    onVoteSucceeded: () => {
      void motionUnlocksService.refreshAfterStudioActivity().catch((error: unknown) => {
        warn("ui", "motion unlocks refresh after vote failed", { error: String(error) });
      });
    },
    logger: {
      debug: (message, fields) => debug("ui", message, fields),
      warn: (message, fields) => warn("ui", message, fields),
    },
  });

  installControlCenterAnnouncementsIpcHandlers({
    registerHandle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender: (event) => assertAllowedSender(event, ["control-center"]),
    getService: () => {
      announcementsService ??= new AnnouncementsService({
        userData: app.getPath("userData"),
        version: getCurrentAppVersion(),
        getLocale: getActiveLocale,
        preview: resolveAnnouncementsPreviewEnv(app.isPackaged, process.env.OPENPETS_ANNOUNCEMENTS_PREVIEW),
        openExternal: openExternalUrl,
        log: (message, fields) => debug("ui", message, fields),
      });
      return announcementsService;
    },
  });

  controlCenterProviderIpc = installControlCenterProviderIpcHandlers({
    registerHandle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender: (event) => assertAllowedSender(event, ["control-center"]),
    registerBeforeQuit: (listener) => app.on("before-quit", () => listener()),
    logger: { debug: (message, fields) => debug("plugin", message, fields) },
  });

  subscribeSettingsChanged((event) => {
    if (event.personalityPetNameChanged) {
      broadcastDashboardRefresh();
    }
    if (event.localeChanged) {
      broadcastPluginRecordsRefresh();
    }
    if (event.preferencesChanged) {
      broadcastSettingsRefresh();
    }
    if (event.gatesChanged) {
      broadcastProvidersRefresh();
    }
  });

  subscribeAgentProvisioningActivity((items) => {
    broadcastAiSetupActivity(items);
  });

  ipcMain.handle("openpets:ai-setup-snapshot", (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getAiSetupSnapshot();
  });

  ipcMain.handle("openpets:ai-setup-prompt", (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getAiSetupPrompt();
  });

  ipcMain.handle("openpets:ai-setup-skill", (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getAiSetupSkill();
  });

  ipcMain.handle("openpets:ai-setup-clear-activity", (event) => {
    assertAllowedSender(event, ["control-center"]);
    clearAgentProvisioningActivity();
    return getAiSetupSnapshot();
  });

  ipcMain.handle("openpets:update-preferences", (event, patch: unknown) => {
    assertAllowedSender(event, ["control-center"]);
    const state = applyPreferencesPatch(patch);
    return getInternalUiWindowKindForWebContents(event.sender.id) === "control-center" ? getSettingsStateSnapshot() : state;
  });

  ipcMain.handle("openpets:get-launch-at-login", (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getLaunchAtLoginState();
  });

  ipcMain.handle("openpets:set-launch-at-login", (event, enabled: unknown) => {
    assertAllowedSender(event, ["control-center"]);
    if (typeof enabled !== "boolean") throw new Error("Invalid launch-at-login value.");
    if (!isLaunchAtLoginSupported()) return getLaunchAtLoginState();
    app.setLoginItemSettings({ openAtLogin: enabled, openAsHidden: true });
    return getLaunchAtLoginState();
  });

  ipcMain.handle("openpets:show-test-speech-bubble", (event): { readonly shown: boolean; readonly reason?: string } => {
    assertAllowedSender(event, ["control-center"]);
    if (!getAppStateSnapshot().preferences.speechBubblesEnabled) {
      return { shown: false, reason: "disabled" };
    }
    // A default pet visiting another LAN host must not be woken here.
    if (isDefaultPetAwayForLan()) {
      return { shown: false, reason: "away" };
    }
    // A plugin bubble in the transient slot is drawn instead of the sample.
    if (getDefaultPetPluginBubbles()?.transient) {
      return { shown: false, reason: "plugin-bubble" };
    }
    const result = applyExternalPetSay(t("settings.general.bubbleTest.message"), "waving");
    debug("ui", "test speech bubble requested", { shown: result.shown, reason: result.reason });
    return result;
  });

  installControlCenterUpdatesIpcHandlers({
    registerHandle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender: (event) => assertAllowedSender(event, ["control-center"]),
    getStatus: () => {
      refreshUpdateStatusIfStale();
      return getUpdateStatus();
    },
    checkForUpdates: checkForAppUpdate,
    openReleasePage: openUpdateReleasePage,
    openReleaseNotes: openUpdateReleaseNotes,
    snoozeUpdate: (version) => {
      const status = snoozeCurrentUpdate(version);
      broadcastUpdateStatusChanged(status);
      return status;
    },
    skipUpdateVersion: (version) => {
      const status = skipCurrentUpdateVersion(version);
      broadcastUpdateStatusChanged(status);
      return status;
    },
  });

  ipcMain.handle("openpets:get-unified-update-snapshot", (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getUpdateCoordinator()?.getSnapshot()
      ?? createInitialUnifiedUpdateSnapshot(getCurrentAppVersion());
  });

  ipcMain.handle("openpets:check-all-updates", async (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getUpdateCoordinator()?.checkAll({ manual: true })
      ?? createInitialUnifiedUpdateSnapshot(getCurrentAppVersion());
  });

  ipcMain.handle("openpets:download-app-update", (event, version: unknown) => {
    assertAllowedSender(event, ["control-center"]);
    if (!isUpdateVersion(version)) {
      throw new Error("Invalid update version.");
    }
    return downloadAvailableAppUpdate(version);
  });

  ipcMain.handle("openpets:restart-to-install-update", async (event) => {
    assertAllowedSender(event, ["control-center"]);
    await restartToInstallAppUpdate();
  });

  ipcMain.handle("openpets:apply-pet-updates", async (event) => {
    assertAllowedSender(event, ["control-center"]);
    const coordinator = getUpdateCoordinator();
    if (!coordinator) {
      return createInitialUnifiedUpdateSnapshot(getCurrentAppVersion());
    }
    return coordinator.applyAvailablePetUpdates();
  });

  ipcMain.handle("openpets:open-organizations-page", async (event) => {
    assertAllowedSender(event, ["control-center"]);
    await openExternalUrl("https://openpets.dev/organizations");
  });

}

function installedPetSource(petId: string): "personal" | "team" {
  assertSafePetId(petId);
  const pet = getAppStateSnapshot().pets.installed.find((candidate) => candidate.id === petId && !candidate.broken);
  if (!pet) throw new Error("This pet is unavailable.");
  return pet.source?.kind === "team" ? "team" : "personal";
}

async function getPetAnimations(petId: string, outfitId: string): Promise<PetAnimationCatalog> {
  if (!isSafeOutfitId(outfitId)) throw new Error("Invalid outfit id.");
  const petPackage = await readInstalledPetPackage(petId, installedPetSource(petId));
  const catalog = describePetAnimations(petPackage, outfitId);
  const shown = catalog.entries.filter((entry) => entry.preview).length;
  debug("ui", "pet animations described", { petId, outfitId, format: catalog.format, entries: catalog.entries.length, shown });
  return catalog;
}

async function getPetAnimationClip(petId: string, clipId: string): Promise<Uint8Array> {
  const clip = await readInstalledMotionClip(petId, installedPetSource(petId), clipId, false);
  debug("ui", "pet animation clip read", { petId, clipId, bytes: clip.bytes.byteLength });
  return clip.bytes;
}

export function installInternalUiProtocol(): void {
  registerPluginAssetProtocol(protocol, getPluginService);
  registerSessionMediaProtocol(protocol);
  protocol.handle("openpets-codex", async (request) => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
      const url = new URL(request.url);
      if (url.hostname !== "spritesheet" || url.search || url.hash) return new Response(null, { status: 404 });
      const petId = decodeURIComponent(url.pathname.replace(/^\//, ""));
      const spritesheet = await readCodexPetSpritesheet(petId);
      return new Response(spritesheet.bytes, {
        headers: {
          "Content-Type": spritesheet.mimeType,
          "Cache-Control": "private, max-age=60",
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });

  protocol.handle("openpets-installed", async (request) => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
      const url = new URL(request.url);
      if (url.hash) return new Response(null, { status: 404 });
      if (url.hostname === "activity") {
        const parts = url.pathname.replace(/^\//, "").split("/").map(decodeURIComponent);
        if (parts.length !== 3) return new Response(null, { status: 404 });
        const [petId = "", activityId = "", outfitId = ""] = parts;
        if (!isSafeOutfitId(outfitId)) return new Response(null, { status: 404 });
        const keys = [...url.searchParams.keys()];
        const allowed = ["windowId", "snapshotId", "presentationId"];
        if (keys.some((key) => !allowed.includes(key)) || new Set(keys).size !== keys.length || (keys.length !== 0 && keys.length !== allowed.length)) return new Response(null, { status: 404 });
        let target: { windowId: number; snapshotId: string; presentationId: string } | undefined;
        if (keys.length) {
          const windowId = Number(url.searchParams.get("windowId"));
          const snapshotId = url.searchParams.get("snapshotId");
          const presentationId = url.searchParams.get("presentationId");
          if (!Number.isSafeInteger(windowId) || windowId <= 0 || !snapshotId || !presentationId) return new Response(null, { status: 404 });
          target = { windowId, snapshotId, presentationId };
        }
        const preview = await readPetActivityPreview(petId, activityId, outfitId, target);
        return new Response(preview.bytes, {
          headers: { "Content-Type": preview.mimeType, "Cache-Control": "no-store" },
        });
      }
      if (url.hostname === "clip") {
        const parts = url.pathname.replace(/^\//, "").split("/").map(decodeURIComponent);
        const keys = [...url.searchParams.keys()];
        // Only first-frame posters are served here; animated previews read bytes over IPC.
        const poster = url.searchParams.get("poster") === "1";
        if (parts.length !== 2 || keys.length !== 1 || !poster) return new Response(null, { status: 404 });
        const [petId = "", clipId = ""] = parts;
        const clip = await readInstalledMotionClip(petId, installedPetSource(petId), clipId, true);
        return new Response(clip.bytes, {
          headers: { "Content-Type": clip.mimeType, "Cache-Control": "private, max-age=60" },
        });
      }
      if (url.search) return new Response(null, { status: 404 });
      if (url.hostname !== "spritesheet") return new Response(null, { status: 404 });
      // `/{petId}` serves the base atlas; `/{petId}/{outfitId}` one wardrobe outfit.
      const [petId = "", outfitId, ...rest] = url.pathname.replace(/^\//, "").split("/").map((part) => decodeURIComponent(part));
      if (rest.length > 0 || (outfitId !== undefined && !isSafeOutfitId(outfitId))) return new Response(null, { status: 404 });
      assertSafePetId(petId);
      const pet = getAppStateSnapshot().pets.installed.find((candidate) => candidate.id === petId && !candidate.broken);
      if (!pet) return new Response(null, { status: 404 });
      const spritesheet = await readInstalledPetPreview(petId, pet.source?.kind === "team" ? "team" : "personal", outfitId);
      return new Response(spritesheet.bytes, {
        headers: {
          "Content-Type": spritesheet.mimeType,
          "Cache-Control": "private, max-age=60",
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });

  protocol.handle("openpets-pet-preview", async (request) => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
      const url = new URL(request.url);
      // `/default` follows the user's primary pet.
      if (url.hostname !== "spritesheet" || url.pathname !== "/default" || url.hash) return new Response(null, { status: 404 });
      const version = url.searchParams.get("v");
      if ([...url.searchParams.keys()].some((key) => key !== "v") || (version !== null && !/^[a-z0-9_-]+-\d+-\d+$/.test(version))) return new Response(null, { status: 404 });
      const preview = await getDefaultPetPreviewSpriteInfo();
      let bytes: Buffer;
      let mimeType: string;
      if (preview.previewFormat === "image") {
        ({ bytes, mimeType } = await readInstalledPetPreview(preview.petId, preview.source, preview.outfitId));
      } else {
        bytes = await readBoundedRegularFile(preview.path, 100 * 1024 * 1024, "Pet preview spritesheet");
        mimeType = petSpritesheetMimeType(preview.path);
        if (mimeType === "image/svg+xml") {
          validateSvgSpritesheet(bytes, preview.spriteLayout.frameWidth * preview.spriteLayout.columns, preview.spriteLayout.frameHeight * preview.spriteLayout.rows);
        }
      }
      return new Response(bytes, {
        headers: {
          "Content-Type": mimeType,
          "Cache-Control": "no-store",
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

// The renderer layout reads slightly oversized at native scale; zoom the whole
// control center out a notch so more content fits without restyling every view.
const controlCenterZoomFactor = 0.9;

export function getControlCenterWindow(): BrowserWindow | null {
  return controlCenterWindow && !controlCenterWindow.isDestroyed() ? controlCenterWindow : null;
}

/**
 * Opening Control Center is an explicit request, so it comes in front of
 * other apps. OpenPets runs without a Dock icon, and on macOS focusing a
 * window does not activate such an app; activate it explicitly.
 */
function bringControlCenterToFront(window: BrowserWindow): void {
  if (window.isMinimized()) window.restore();
  window.show();
  if (process.platform === "darwin") {
    app.focus({ steal: true });
  }
  window.focus();
  window.moveTop();
  info("ui", "control center bring to front", {
    dockVisible: process.platform === "darwin" ? app.dock?.isVisible() ?? null : null,
    focused: window.isFocused(),
  });
  // Activation is asynchronous on macOS; record whether it actually landed.
  setTimeout(() => {
    if (window.isDestroyed()) return;
    const focusedWindow = BrowserWindow.getFocusedWindow();
    info("ui", "control center focus settled", {
      focused: window.isFocused(),
      visible: window.isVisible(),
      focusedWindowId: focusedWindow?.id ?? null,
      controlCenterWindowId: window.id,
    });
  }, 400);
}

export function openControlCenterWindow(route: ControlCenterRoute = "pets"): void {
  openControlCenterWindowTarget({ route: normalizeControlCenterRoute(route) });
}

export function openControlCenterWindowTarget(target: ControlCenterRouteTarget): void {
  const safeTarget = normalizeControlCenterRouteTarget(target);
  setPetWindowOverlaySuppressed(true);
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    syncDockVisibilityForInternalUi();
    bringControlCenterToFront(controlCenterWindow);
    routeControlCenterWindow(controlCenterWindow, safeTarget);
    return;
  }

  // Wide enough for the sidebar plus the pet page's two side-by-side panels;
  // clamp to the work area so it never spawns larger than small laptop screens.
  const { workAreaSize } = screen.getPrimaryDisplay();
  const window = new BrowserWindow({
    title: "OpenPets — Control Center",
    width: Math.min(1020, Math.floor(workAreaSize.width * 0.85)),
    height: Math.min(720, Math.floor(workAreaSize.height * 0.85)),
    minWidth: 780,
    minHeight: 560,
    show: false,
    icon: createAppIcon(),
    backgroundColor: "#f8fbff",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: getControlCenterPreloadPath(),
      zoomFactor: controlCenterZoomFactor,
    },
  });

  controlCenterWindow = window;
  const unsubscribeWardrobe = subscribePetWardrobeChanges(broadcastWardrobeChanged);
  const unsubscribeRendered = subscribeRenderedOutfits(broadcastWardrobeChanged);
  // Capture webContents.id now, before it can ever be destroyed -- the
  // "closed" handler below fires after window.webContents is already gone,
  // and reading .webContents.id at that point throws "Object has been
  // destroyed" (same bug class as the original Control Center crash fixed
  // in #179, recurring here at a different call site introduced later).
  const webContentsId = window.webContents.id;
  syncDockVisibilityForInternalUi();
  window.setMenu(null);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.on("will-redirect", (event) => event.preventDefault());
  window.webContents.on("did-start-navigation", ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) {
      inspectedPluginId = null;
    }
  });
  window.webContents.on("did-fail-load", (_event, errorCode, errorDescription) => {
    console.error("Failed to load Control Center renderer.", { errorCode, errorDescription });
    logError("ui", "control center load failed", { errorCode, errorDescription });
  });
  window.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    const fields = { level, line, sourceId, message };
    if (level >= 3) logError("ui", "control center console", fields);
    else if (level === 2) warn("ui", "control center console", fields);
    else debug("ui", "control center console", fields);
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    inspectedPluginId = null;
    controlCenterFeedIpc?.clearStagedImages();
    console.error("Control Center renderer process gone.", details);
    logError("ui", "control center renderer gone", details);
    void controlCenterProviderIpc?.cancelForSender(webContentsId, "Control Center renderer was lost.");
  });
  window.on("closed", () => {
    unsubscribeWardrobe();
    unsubscribeRendered();
    controlCenterFeedIpc?.clearStagedImages();
    void controlCenterProviderIpc?.cancelForSender(webContentsId, "Control Center window was closed.");
    controlCenterWindow = null;
    inspectedPluginId = null;
    for (const timer of pendingOverviewBroadcasts.values()) {
      clearTimeout(timer);
    }
    pendingOverviewBroadcasts.clear();
    setPetWindowOverlaySuppressed(false);
    syncDockVisibilityForInternalUi();
  });
  window.on("focus", () => {
    debug("ui", "control center focused", {});
    setPetWindowOverlaySuppressed(true);
    window.moveTop();
  });
  window.on("blur", () => {
    debug("ui", "control center blurred", { focusedWindowId: BrowserWindow.getFocusedWindow()?.id ?? null });
    setPetWindowOverlaySuppressed(false);
  });
  window.once("ready-to-show", () => {
    setPetWindowOverlaySuppressed(true);
    bringControlCenterToFront(window);
  });
  pendingControlCenterRouteTarget = safeTarget;
  window.webContents.on("did-finish-load", () => {
    // Chromium remembers per-host zoom, which can override the initial
    // webPreferences value after reloads; pin it on every load.
    window.webContents.setZoomFactor(controlCenterZoomFactor);
    flushPendingControlCenterRoute(window);
  });

  const devUrl = getSafeControlCenterDevUrl();
  const load = devUrl ? window.loadURL(withControlCenterRoute(devUrl, safeTarget)) : window.loadFile(join(app.getAppPath(), "dist", "renderer", "index.html"), { query: controlCenterRouteQuery(safeTarget) });
  load.catch((error: unknown) => {
    console.error("Failed to load Control Center.", error);
  });
}

export function focusOpenTaskWindows(): void {
  syncDockVisibilityForInternalUi();
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    bringControlCenterToFront(controlCenterWindow);
  }
}

function sendControlCenterRoute(window: BrowserWindow, target: ControlCenterRouteTarget): void {
  if (window.isDestroyed()) return;
  window.webContents.send("openpets:control-center-route", target);
}

/** Tell the open Control Center to re-fetch the plugin snapshot (e.g. after a locale change). */
/** Tells an open Control Center that Manager Check-in data changed (sync, submission, pause). */
export function broadcastManagerCheckInsRefresh(): void {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("openpets:manager-check-ins-refresh");
  }
}

const pendingOverviewBroadcasts = new Map<string, ReturnType<typeof setTimeout>>();

export function broadcastPluginRecordsRefresh(): void {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("openpets:plugins-refresh");
  }
}

export function broadcastPluginOverviewChanged(pluginId: string): void {
  if (!controlCenterWindow || controlCenterWindow.isDestroyed()) {
    return;
  }
  if (pendingOverviewBroadcasts.has(pluginId)) {
    return;
  }
  const timer = setTimeout(() => {
    pendingOverviewBroadcasts.delete(pluginId);
    if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
      controlCenterWindow.webContents.send("openpets:plugin-overview-changed", pluginId);
    }
  }, 50);
  timer.unref?.();
  pendingOverviewBroadcasts.set(pluginId, timer);
}

/** Tell the open Control Center that update status changed (e.g. background check, snooze, or skip). */
export function broadcastUpdateStatusChanged(status: UpdateStatus): void {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("openpets:update-status-changed", status);
  }
}

/** Tell the open Control Center to re-fetch the dashboard snapshot (e.g. after personality or default pet changes). */
export function broadcastDashboardRefresh(): void {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("openpets:dashboard-refresh");
  }
}

export function broadcastSettingsRefresh(): void {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("openpets:settings-refresh");
  }
}

export function broadcastCompanionsRefresh(): void {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("openpets:companions-refresh");
  }
}

export function broadcastPetsRefresh(): void {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("openpets:pets-refresh");
  }
}

export function broadcastProvidersRefresh(): void {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("openpets:providers-refresh");
  }
}

export function broadcastAiSetupActivity(items: readonly AgentProvisioningActivityItem[]): void {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("openpets:ai-setup-activity", items);
  }
}

/** Push throttled unified update snapshots only while Control Center is open. */
export function broadcastUpdateSnapshot(snapshot: UnifiedUpdateSnapshot): void {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("openpets:update-snapshot-changed", snapshot);
  }
}

/** Push catalog pet download/extraction progress to Control Center while open. */
export function broadcastPetInstallProgress(progress: PetInstallProgress | null): void {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("openpets:pet-install-progress", progress);
  }
}

function routeControlCenterWindow(window: BrowserWindow, target: ControlCenterRouteTarget): void {
  pendingControlCenterRouteTarget = target;
  if (window.webContents.isLoading()) return;
  flushPendingControlCenterRoute(window);
}

function flushPendingControlCenterRoute(window: BrowserWindow): void {
  if (window.isDestroyed() || !pendingControlCenterRouteTarget) return;
  const target = pendingControlCenterRouteTarget;
  pendingControlCenterRouteTarget = null;
  sendControlCenterRoute(window, target);
}

function controlCenterRouteQuery(
  target: ControlCenterRouteTarget,
): { route: string; assistantTab?: string; petId?: string; feedFilter?: string; feedCompose?: string } {
  return {
    route: target.route,
    ...(target.assistantTab ? { assistantTab: target.assistantTab } : {}),
    ...(target.petId ? { petId: target.petId } : {}),
    ...(target.route === "feed" && target.feedFilter ? { feedFilter: target.feedFilter } : {}),
    ...(target.route === "feed" && target.feedCompose ? { feedCompose: "1" } : {}),
  };
}

function withControlCenterRoute(rawUrl: string, target: ControlCenterRouteTarget): string {
  const url = new URL(rawUrl);
  url.searchParams.set("route", target.route);
  if (target.assistantTab) url.searchParams.set("assistantTab", target.assistantTab);
  if (target.petId) url.searchParams.set("petId", target.petId);
  if (target.route === "feed" && target.feedFilter) url.searchParams.set("feedFilter", target.feedFilter);
  if (target.route === "feed" && target.feedCompose) url.searchParams.set("feedCompose", "1");
  return url.toString();
}

function pluginUiError(error: string): PluginServiceResult {
  return { ok: false, error, snapshot: { plugins: [] } };
}

function pluginUiSoundError(error: string): PluginConfigSoundPickResult {
  return { ok: false, error, snapshot: { plugins: [] } };
}

function isValidManagerCheckInHistoryCursor(value: unknown): boolean {
  return value === undefined
    || (typeof value === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(value));
}

function getControlCenterPreloadPath(): string {
  return join(app.getAppPath(), "control-center-preload.cjs");
}

function getSafeControlCenterDevUrl(): string | null {
  if (app.isPackaged) return null;
  const raw = process.env.OPENPETS_RENDERER_URL;
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if ((url.protocol === "http:" || url.protocol === "https:") && ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)) {
      return url.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function assertAllowedSender(event: { readonly sender: { readonly id: number } }, allowedKinds: readonly InternalUiWindowKind[]): void {
  const actualKind = getInternalUiWindowKindForWebContents(event.sender.id);

  if (!actualKind || !allowedKinds.includes(actualKind)) {
    throw new Error("OpenPets internal UI request came from an unexpected window.");
  }
}

function getInternalUiWindowKindForWebContents(webContentsId: number): InternalUiWindowKind | null {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed() && controlCenterWindow.webContents.id === webContentsId) {
    return "control-center";
  }
  return null;
}

type PetPreviewInfo =
  | { readonly previewFormat: "atlas"; readonly path: string; readonly spriteLayout: CodexPetSpriteLayout; readonly version: string }
  | { readonly previewFormat: "image"; readonly petId: string; readonly source: "personal" | "team"; readonly outfitId: string; readonly outfitSource: "committed" | "requested"; readonly previewWidth: number; readonly previewHeight: number; readonly version: string };

/** Preview the primary pet, falling back to the built-in while an installed pet is unavailable. */
async function getDefaultPetPreviewSpriteInfo(): Promise<PetPreviewInfo> {
  const state = getAppStateSnapshot();
  const selected = state.pets.installed.find((pet) => pet.id === state.preferences.defaultPetId && !pet.broken);
  if (!selected || selected.id === builtInPet.id) return getInstalledPetPreviewInfo(builtInPet.id);
  try {
    return await getInstalledPetPreviewInfo(selected.id);
  } catch (error) {
    warn("pet.window", "primary pet preview unavailable, showing the built-in pet", { petId: selected.id, error: error instanceof Error ? error.message : String(error) });
    return getInstalledPetPreviewInfo(builtInPet.id);
  }
}

async function getInstalledPetPreviewInfo(petId: string): Promise<PetPreviewInfo> {
  const pet = getAppStateSnapshot().pets.installed.find((candidate) => candidate.id === petId);
  if (!pet) throw new Error(`Pet is not installed: ${petId}`);
  const source = pet.source?.kind === "team" ? "team" : "personal";
  const petPackage = await readInstalledPetPackage(pet.id, source);
  if (petPackage.format === "motion") {
    const manifest = await stat(join(getPetDir(pet.id, source), "pet.json"));
    const rendered = getRenderedOutfits(pet.id).find((entry) => entry.isCompanion);
    const outfitId = rendered?.outfitId ?? (await getPetWardrobeSnapshot(pet.id))?.requested ?? defaultOutfitId;
    return {
      previewFormat: "image",
      petId: pet.id,
      source,
      outfitId,
      outfitSource: rendered?.outfitId ? "committed" : "requested",
      previewWidth: petPackage.metadata.geometry.width,
      previewHeight: petPackage.metadata.geometry.height,
      version: `${pet.id}-${outfitId}-${Math.round(manifest.mtimeMs)}-${manifest.size}`,
    };
  }
  const path = join(getPetDir(pet.id, source), petPackage.metadata.spritesheetPath);
  const spritesheet = await stat(path);
  if (!spritesheet.isFile() || spritesheet.size <= 0 || spritesheet.size > 100 * 1024 * 1024) {
    throw new Error(`Pet spritesheet is unavailable: ${pet.id}`);
  }
  return {
    previewFormat: "atlas",
    path,
    version: `${pet.id}-${Math.round(spritesheet.mtimeMs)}-${spritesheet.size}`,
    spriteLayout: getCodexPetSpriteLayout(petPackage.metadata),
  };
}

function getLaunchAtLoginState(): { supported: boolean; enabled: boolean } {
  if (!isLaunchAtLoginSupported()) return { supported: false, enabled: false };
  return { supported: true, enabled: app.getLoginItemSettings().openAtLogin };
}

function isLaunchAtLoginSupported(): boolean {
  return process.platform === "darwin" || process.platform === "win32";
}
