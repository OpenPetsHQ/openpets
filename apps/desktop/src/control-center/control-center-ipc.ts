import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import { app, BrowserWindow, clipboard, dialog, ipcMain, shell, type IpcMainInvokeEvent, type WebContents } from "electron";

import { getAppLauncherService, pickAppLauncherTarget } from "../app-launcher/app-launcher-runtime.js";
import { getGlobalShortcutSnapshot, type GlobalShortcutSnapshot } from "../app/global-shortcut-service.js";
import { applyPreferencesPatch, subscribeSettingsChanged } from "../app/preferences-coordinator.js";
import { clearConversationHistory, deleteConversationHistoryMessage, getConversationHistory } from "../assistant/pet-assistant-history-ipc.js";
import { getPetAssistantConversationController } from "../assistant/pet-assistant-host.js";
import { getActiveLocale, getActiveMessages, LOCALE_LABELS, SUPPORTED_LOCALES, t, type Locale, type LocalePreference } from "../i18n/index.js";
import {
  clearAgentProvisioningActivity,
  getAiSetupPrompt,
  getAiSetupSkill,
  getAiSetupSnapshot,
  subscribeAgentProvisioningActivity,
} from "../integrations/agent-provisioning-service.js";
import { getAgentSetupSnapshot, runAgentSetupAction, updateAgentSetupCommandPaths } from "../integrations/agent-setup.js";
import { getRemoteControlService } from "../ipc/remote-control-service.js";
import { getLanStatusSnapshot, isDefaultPetAwayForLan } from "../lan/lan-controller.js";
import { getCatalogInsightsSummary, recordCatalogPetView, setCatalogPetDeviceHeart, setPetDeviceRating } from "../pets/pet-catalog-insights.js";
import { getCatalogPageUiState, getCatalogSearchUiState, getCatalogUiState, getMotionCatalogUiState } from "../pets/catalog.js";
import { applyCompanionPatch, primaryCompanionSelection, reconcileAfterCompanionMutation } from "../pets/companion-mutations.js";
import {
  applyExternalPetSay,
  getCompanionCarrier,
  getDefaultPetPluginBubbles,
  recoverDefaultPetMouseInterop,
  refreshDefaultPetContent,
  resetDefaultPetToInitialPosition,
  syncPinnedPets,
} from "../pets/companion-carriers.js";
import { readInstalledPetPresentation } from "../pets/installed-pet-layout.js";
import { installAndWelcomePet } from "../pets/pet-arrival.js";
import { getPetActivities, playPetActivity, setPetActivityEnabled } from "../pets/pet-activities.js";
import { getPetFetchMenuState, startPetFetch } from "../pets/pet-fetch.js";
import { installPet, installPetFromFolderWithResult, installPetFromZipFileWithResult, installPetFromZipUrlWithResult, installPetWardrobe, removePet, type PetZipUrlInstallOptions } from "../pets/pet-installation.js";
import { normalizePetPoolOrder } from "../pets/pet-pool.js";
import { applyRoamingToAllPets } from "../pets/pet-roaming-controller.js";
import { getPetModelSnapshot, readInstalledPetModel, updatePetAccessory } from "../pets/pet-accessories.js";
import { getPetWardrobeSnapshot, getRequestedPetOutfitId, notifyMotionWardrobeUnlocksChanged, retryPetOutfit, updatePetWardrobe } from "../pets/pet-wardrobe.js";
import { refreshPetWindowsForPetId } from "../pets/pet-window-refresh.js";
import { getCompanionPresentation } from "../pets/pet-window.js";
import { setConfinementEnabled } from "../platform/confinement-manager.js";
import { setCrossDisplayRoamingEnabled } from "../platform/display.js";
import { openExternalUrl } from "../platform/external-url-opener.js";
import { getFullscreenStatus } from "../platform/window-tracker.js";
import { getPluginService } from "../plugins/plugin-service.js";
import { debug, error as logError, warn } from "../shared/logger.js";
import { getCompanionSnapshot, setPluginPresenter } from "../state/companions-state.js";
import {
  bubbleDurationScaleOptions,
  bubbleScaleOptions,
  bubbleTextScaleOptions,
  hudScaleOptions,
  motionPlaybackSpeedOptions,
  petScaleOptions,
} from "../state/app-state-core.js";
import type { OpenPetsStateV1 } from "../state/app-state-types.js";
import { getFeedbackDisplayName, getInstalledPetCatalogMeta, getMotionLocalProgress, getOrCreateInsightsDeviceId, incrementMotionFetchRounds, recordUnlockedMotionRecords, setFeedbackDisplayName, setInstalledPetCatalogMeta } from "../state/motion-progress-state.js";
import { getLastSeenWhatsNewVersion, markWhatsNewSeen, setPetFavorite as persistPetFavorite, setPetPoolOrder, setPetRating as persistPetRating } from "../state/preferences-state.js";
import { getAppStateSnapshot, getV5DomainRootPath } from "../state/state-store.js";
import { addCustomScene, customScenesDirectory, listCustomScenes, removeCustomScene } from "../pets/custom-scenes.js";
import {
  configureMotionUnlocksService,
  createMotionUnlocksService,
  getSharedMotionUnlocksService,
} from "../studio/motion-unlocks-service.js";
import type { StudioAuthLinkParseResult } from "../studio/studio-auth-link-protocol.js";
import type { StudioBillingLinkParseResult } from "../studio/studio-billing-link-protocol.js";
import { marketplaceOrigin } from "../plugins/plugin-marketplace.js";
import { createStudioClient } from "../studio/studio-client.js";
import { studioProjectIdFromDownloadUrl } from "../studio/studio-contract.js";
import { ElectronStudioSessionStore } from "../studio/studio-session.js";
import { getManagerCheckInService } from "../teams/manager-check-in-service.js";
import { sendCreatorRequest } from "../creators/creator-request.js";
import { sendTeamAccessRequest } from "../teams/team-access-request.js";
import { getTeamService } from "../teams/team-service.js";
import { AnnouncementsService, resolveAnnouncementsPreviewEnv } from "../updates/announcements-service.js";
import { createFeedbackClient } from "../updates/feedback-client.js";
import type { FeedbackDiagnostics } from "../updates/feedback-contract.js";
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
} from "../updates/update-checker.js";
import { getUpdateCoordinator } from "../updates/update-coordinator.js";
import { createInitialUnifiedUpdateSnapshot } from "../updates/update-coordinator-core.js";
import { isWhatsNewPreviewEnabled, whatsNewEntries } from "../updates/whats-new.js";
import { getSharedVoiceDeviceService } from "../voice/voice-device-service.js";
import { installControlCenterAgentSetupIpcHandlers } from "./control-center-agent-setup-ipc.js";
import { createTypedControlCenterRegistrar } from "./control-center-ipc-registrar.js";
import { installControlCenterAiSetupIpcHandlers } from "./control-center-ai-setup-ipc.js";
import { installControlCenterAnnouncementsIpcHandlers } from "./control-center-announcements-ipc.js";
import { installControlCenterAppLauncherIpcHandlers } from "./control-center-app-launcher-ipc.js";
import { installControlCenterCompanionsIpcHandlers } from "./control-center-companions-ipc.js";
import { installControlCenterCustomScenesIpcHandlers } from "./control-center-custom-scenes-ipc.js";
import { installControlCenterFeedIpcHandlers, type ControlCenterFeedIpcController } from "./control-center-feed-ipc.js";
import { installControlCenterStudioIpcHandlers, type ControlCenterStudioIpcController } from "./control-center-studio-ipc.js";
import { installControlCenterFeedbackIpcHandlers } from "./control-center-feedback-ipc.js";
import { installControlCenterHistoryIpcHandlers } from "./control-center-history-ipc.js";
import { installControlCenterPetActivitiesIpcHandlers } from "./control-center-pet-activities-ipc.js";
import { installControlCenterPetManagementIpcHandlers } from "./control-center-pet-management-ipc.js";
import { installControlCenterPluginIpcHandlers } from "./control-center-plugin-ipc.js";
import { getPetAnimationClip, getPetAnimations } from "./control-center-protocols.js";
import { installControlCenterProviderIpcHandlers, type ControlCenterProviderIpcLifecycle } from "./control-center-provider-ipc.js";
import { installControlCenterRemoteIpcHandlers } from "./control-center-remote-ipc.js";
import {
  installControlCenterSettingsIpcHandlers,
  isLaunchAtLoginSupported,
} from "./control-center-settings-ipc.js";
import { installControlCenterCreatorsIpcHandlers } from "./control-center-creators-ipc.js";
import { installControlCenterSupportIpcHandlers } from "./control-center-support-ipc.js";
import { getUsageProgress } from "../usage/usage-service.js";
import { installControlCenterUsageIpcHandlers } from "./control-center-usage-ipc.js";
import { installControlCenterTeamsIpcHandlers } from "./control-center-teams-ipc.js";
import { installControlCenterUpdatesIpcHandlers } from "./control-center-updates-ipc.js";
import { installControlCenterVoiceDevicesIpcHandlers } from "./control-center-voice-devices-ipc.js";
import { installControlCenterWhatsNewIpcHandlers } from "./control-center-whats-new-ipc.js";
import {
  assertAllowedControlCenterSender,
  broadcastAiSetupActivity,
  broadcastCompanionsRefresh,
  broadcastDashboardRefresh,
  broadcastMotionUnlocksChanged,
  broadcastPluginRecordsRefresh,
  broadcastProvidersRefresh,
  broadcastSettingsRefresh,
  broadcastStudioAuthError,
  broadcastStudioBillingResult,
  broadcastStudioCreditsChanged,
  broadcastStudioSessionChanged,
  broadcastUpdateStatusChanged,
  focusOrOpenControlCenterWindowTarget,
  registerControlCenterWindowCleanup,
  setInspectedPluginId,
} from "./control-center-window.js";

const feedCommunityPetMaxZipBytes = 25 * 1024 * 1024;
const motionUnlockCelebrateOwner = { pluginId: "openpets.host.unlocks", generation: 1 } as const;

let internalUiHandlersInstalled = false;
let controlCenterProviderIpc: ControlCenterProviderIpcLifecycle | null = null;
let controlCenterFeedIpc: ControlCenterFeedIpcController | null = null;
let controlCenterStudioIpc: ControlCenterStudioIpcController | null = null;
let studioSessionStore: ElectronStudioSessionStore | null = null;
let announcementsService: AnnouncementsService | null = null;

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

function getLaunchAtLoginState(): { supported: boolean; enabled: boolean } {
  if (!isLaunchAtLoginSupported()) return { supported: false, enabled: false };
  return { supported: true, enabled: app.getLoginItemSettings().openAtLogin };
}

function getSettingsStateSnapshot(): {
  preferences: Pick<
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
  >;
  petScaleOptions: typeof petScaleOptions;
  hudScaleOptions: typeof hudScaleOptions;
  bubbleScaleOptions: typeof bubbleScaleOptions;
  bubbleTextScaleOptions: typeof bubbleTextScaleOptions;
  bubbleDurationScaleOptions: typeof bubbleDurationScaleOptions;
  motionPlaybackSpeedOptions: typeof motionPlaybackSpeedOptions;
  /** Non-broken, non-built-in installed pets available for pool selection. */
  petPoolCandidates: ReadonlyArray<{ readonly id: string; readonly displayName: string }>;
  voiceAssistantShortcutStatus: GlobalShortcutSnapshot;
  chatShortcutStatus: GlobalShortcutSnapshot;
  petToggleShortcutStatus: GlobalShortcutSnapshot;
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
      petLiveliness: state.preferences.petLiveliness,
      bubbleTheme: state.preferences.bubbleTheme,
      bubbleTextScale: state.preferences.bubbleTextScale,
      bubbleStyle: state.preferences.bubbleStyle,
      bubbleAccent: state.preferences.bubbleAccent,
      bubbleFont: state.preferences.bubbleFont,
      waitingAnimationDurationMs: state.preferences.waitingAnimationDurationMs,
      idleCursorGazeEnabled: state.preferences.idleCursorGazeEnabled,
      petFeelingsEnabled: state.preferences.petFeelingsEnabled,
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
    bubbleTextScaleOptions,
    bubbleDurationScaleOptions,
    motionPlaybackSpeedOptions,
    petPoolCandidates: state.pets.installed
      .filter((p) => !p.builtIn && !p.broken && p.id !== state.preferences.defaultPetId)
      .map(({ id, displayName }) => ({ id, displayName })),
    voiceAssistantShortcutStatus: getGlobalShortcutSnapshot("voiceAssistant"),
    chatShortcutStatus: getGlobalShortcutSnapshot("chat"),
    petToggleShortcutStatus: getGlobalShortcutSnapshot("petToggle"),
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

export async function handleStudioAuthDeepLink(link: StudioAuthLinkParseResult): Promise<void> {
  if (!controlCenterFeedIpc) {
    warn("ui", "studio auth deep link arrived before feed IPC was initialized");
    return;
  }
  const result = await controlCenterFeedIpc.completeDesktopOAuthLink(link);
  focusOrOpenControlCenterWindowTarget({ route: "feed" });
  if (!result.ok) {
    warn("ui", "studio auth deep link failed", { kind: result.kind, message: result.message });
    broadcastStudioAuthError(result.message);
    return;
  }
  broadcastStudioSessionChanged();
}

export async function handleStudioBillingDeepLink(link: StudioBillingLinkParseResult): Promise<void> {
  if (!controlCenterStudioIpc) {
    warn("ui", "studio billing deep link arrived before studio IPC was initialized");
    return;
  }
  await controlCenterStudioIpc.completeDesktopBillingLink(link);
  focusOrOpenControlCenterWindowTarget({ route: "studio" });
}

function describeOperatingSystem(): string {
  const names: Partial<Record<NodeJS.Platform, string>> = { darwin: "macOS", win32: "Windows", linux: "Linux" };
  return `${names[process.platform] ?? process.platform} ${process.getSystemVersion()}`;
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

  registerControlCenterWindowCleanup({
    onRenderProcessGone: (webContentsId) => {
      controlCenterFeedIpc?.clearStagedImages();
      controlCenterStudioIpc?.clearStagedPhotos();
      void controlCenterProviderIpc?.cancelForSender(webContentsId, "Control Center renderer was lost.");
    },
    onClosed: (webContentsId) => {
      controlCenterFeedIpc?.clearStagedImages();
      controlCenterStudioIpc?.clearStagedPhotos();
      void controlCenterProviderIpc?.cancelForSender(webContentsId, "Control Center window was closed.");
    },
  });

  const authorizeSender = (event: { readonly sender: { readonly id: number } }) =>
    assertAllowedControlCenterSender(event, ["control-center"]);
  const registerHandle = createTypedControlCenterRegistrar<IpcMainInvokeEvent>({
    handle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender,
  });

  installControlCenterPetManagementIpcHandlers({
    registerHandle,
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
    getRequestedPetOutfitId,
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
    setPetRating: async (petId, paws, insightsTarget) => {
      const petRatings = persistPetRating(petId, paws === null ? null : { paws });
      if (!insightsTarget) {
        return { petRatings };
      }
      const deviceId = getOrCreateInsightsDeviceId();
      const result = await setPetDeviceRating(insightsTarget, deviceId, paws);
      return {
        petRatings,
        synced: result.synced,
        ...(result.summary ? { summary: result.summary } : {}),
      };
    },
    setDefaultInstalledPet: (petId) => primaryCompanionSelection.setDefaultPet(petId),
    refreshDefaultPetContent,
    recoverDefaultPetMouseInterop,
    broadcastDashboardRefresh,
    normalizePetPoolOrder,
    setPetPoolOrder,
    syncPinnedPets,
    getPetWardrobeSnapshot,
    getPetModelSnapshot,
    readInstalledPetModel,
    updatePetAccessory,
    getPetAnimations,
    getPetAnimationClip,
    updatePetWardrobe,
    retryPetOutfit,
    installPetWardrobe,
    refreshPetWindowsForPetId,
    installPet: (petId) => installAndWelcomePet(async () => {
      await installPet(petId);
      return { petId };
    }),
    installPetFromFolder: (path) => installAndWelcomePet(() => installPetFromFolderWithResult(path)),
    installPetFromZipFile: (path) => installAndWelcomePet(() => installPetFromZipFileWithResult(path)),
    removePet,
    resetDefaultPetToInitialPosition,
    logger: {
      debug: (message, fields) => debug("ui", message, fields),
      error: (message, fields) => logError("ui", message, fields),
    },
  });

  installControlCenterPetActivitiesIpcHandlers({
    registerHandle,
    getPetActivities,
    setPetActivityEnabled,
    playPetActivity,
  });

  installControlCenterCompanionsIpcHandlers({
    registerHandle,
    getCompanionSnapshot,
    setPrimaryCompanion: (id) => primaryCompanionSelection.setPrimary(id),
    updateCompanion: applyCompanionPatch,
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

  const scenesDirectory = customScenesDirectory(getV5DomainRootPath());
  installControlCenterCustomScenesIpcHandlers({
    registerHandle,
    listCustomScenes: () => listCustomScenes(scenesDirectory),
    addCustomScene: (bytes) => addCustomScene(scenesDirectory, bytes),
    removeCustomScene: (id) => removeCustomScene(scenesDirectory, id),
    debug: (message, fields) => debug("ui", message, fields),
  });

  installControlCenterAppLauncherIpcHandlers<IpcMainInvokeEvent>({
    registerHandle,
    service: getAppLauncherService(),
    pickTarget: (event) => pickAppLauncherTarget(event.sender, t("settings.launchers.pickerTitle")),
  });

  installControlCenterSettingsIpcHandlers({
    registerHandle,
    getSettingsStateSnapshot,
    getI18nSnapshot,
    getAppStateSnapshot,
    applyPreferencesPatch,
    getLanStatusSnapshot,
    getFullscreenStatus,
    getLaunchAtLoginState,
    setLaunchAtLoginEnabled: (enabled) => {
      if (!isLaunchAtLoginSupported()) return getLaunchAtLoginState();
      app.setLoginItemSettings({ openAtLogin: enabled, openAsHidden: true });
      return getLaunchAtLoginState();
    },
    isDefaultPetAwayForLan,
    hasTransientPluginBubble: () => Boolean(getDefaultPetPluginBubbles()?.transient),
    showTestSpeechBubble: () => applyExternalPetSay(t("settings.general.bubbleTest.message"), "waving"),
    openExternal: openExternalUrl,
    logDebug: (message, fields) => debug("ui", message, fields),
  });

  installControlCenterVoiceDevicesIpcHandlers({
    registerHandle,
    refreshVoiceDevices: () => getSharedVoiceDeviceService().refresh(),
    saveVoiceDevicePreferences: (patch) => getSharedVoiceDeviceService().savePreferences(patch),
  });

  installControlCenterHistoryIpcHandlers({
    registerHandle,
    getConversationHistory: () => getConversationHistory(getPetAssistantConversationController()),
    deleteConversationHistoryMessage: (id) => deleteConversationHistoryMessage(getPetAssistantConversationController(), id),
    clearConversationHistory: () => clearConversationHistory(getPetAssistantConversationController()),
  });

  installControlCenterTeamsIpcHandlers({
    registerHandle,
    getTeamsSnapshot: () => getTeamService().getSnapshot(),
    enrollTeam: (displayName) => getTeamService().submitEnrollment(displayName),
    syncTeamsNow: () => getTeamService().syncNow(),
    approveTeamPluginPermissions: (id, approvalToken) => getTeamService().approveTeamPluginPermissions(id, approvalToken),
    setTeamPluginEnabled: (id, enabled) => getTeamService().setTeamPluginEnabled(id, enabled),
    leaveTeam: async () => {
      await getManagerCheckInService().stop();
      try {
        return await getTeamService().leave();
      } finally {
        await getManagerCheckInService().start();
      }
    },
    getManagerCheckInsSnapshot: () => getManagerCheckInService().getSnapshot(),
    syncManagerCheckInsNow: () => getManagerCheckInService().syncNow(),
    getManagerCheckInsHistory: (cursor) => getManagerCheckInService().getHistory(cursor),
    setManagerCheckInsDevicePaused: (paused) => getManagerCheckInService().setDevicePaused(paused),
    requestTeamAccess: async (request) => {
      const result = await sendTeamAccessRequest(request);
      // The answers identify a person and a company, so only the outcome is logged.
      if (result.ok) {
        debug("ui", "team access requested", { teamSize: request.teamSize, hosting: request.hosting });
      } else {
        warn("ui", "team access request failed", { reason: result.reason });
      }
      return result;
    },
    openOrganizationsPage: () => openExternalUrl("https://openpets.dev/organizations"),
  });

  installControlCenterCreatorsIpcHandlers({
    registerHandle,
    sendCreatorRequest: async (request) => {
      const result = await sendCreatorRequest(request);
      // The answers identify a person, so only the outcome is logged.
      if (result.ok) {
        debug("ui", "creator request sent", { kind: request.kind });
      } else {
        warn("ui", "creator request failed", { reason: result.reason });
      }
      return result;
    },
  });

  installControlCenterPluginIpcHandlers({
    registerHandle,
    getPluginService,
    setInspectedPluginId,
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
    registerHandle,
    getAgentSetupSnapshot,
    runAgentSetupAction,
    updateAgentSetupCommandPaths,
  });

  installControlCenterRemoteIpcHandlers({
    registerHandle,
    getRemoteControlService,
  });

  installControlCenterWhatsNewIpcHandlers({
    registerHandle,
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
    registerHandle,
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
    broadcastStudioCreditsChanged();
    motionUnlocksService.onStudioSessionChanged();
  });
  void motionUnlocksService.warmUp().catch((error: unknown) => {
    warn("ui", "motion unlocks startup warmup failed", { error: String(error) });
  });
  const installCommunityPetFromZipUrl = async (
    zipUrl: string,
    validateUrl: (value: string) => void,
    studioOptions?: Pick<PetZipUrlInstallOptions, "studioVersion" | "replacesOfficialPet">,
  ) => {
    const result = await installAndWelcomePet(() => installPetFromZipUrlWithResult(zipUrl, {
      maxBytes: feedCommunityPetMaxZipBytes,
      validateUrl,
      studioProjectId: studioProjectIdFromDownloadUrl(zipUrl, marketplaceOrigin()),
      ...studioOptions,
    }));
    return { petId: result.petId, displayName: result.displayName };
  };
  controlCenterFeedIpc = installControlCenterFeedIpcHandlers({
    registerHandle,
    getOwnerForSender: (event) => BrowserWindow.fromWebContents(event.sender as WebContents) ?? undefined,
    showOpenDialog: (owner, options) => owner
      ? dialog.showOpenDialog(owner as BrowserWindow, options)
      : dialog.showOpenDialog(options),
    readCoverTemplate: (id) => readFile(join(app.getAppPath(), "assets", "profile-covers", `${id}.webp`)),
    writeClipboardText: (text) => clipboard.writeText(text),
    openExternal: (url) => openExternalUrl(url),
    sessionStore: studioSessionStore,
    client: studioClient,
    installCommunityPetFromZipUrl,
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

  installControlCenterSupportIpcHandlers({
    registerHandle,
    sessionStore: studioSessionStore,
    client: studioClient,
    appLabel: `OpenPets ${getCurrentAppVersion()} · ${describeOperatingSystem()}`,
    logger: {
      debug: (message, fields) => debug("ui", message, fields),
      warn: (message, fields) => warn("ui", message, fields),
    },
  });

  installControlCenterUsageIpcHandlers({
    registerHandle,
    sessionStore: studioSessionStore,
    client: studioClient,
    getProgress: getUsageProgress,
    logger: { warn: (message, fields) => warn("usage", message, fields) },
  });

  controlCenterStudioIpc = installControlCenterStudioIpcHandlers({
    registerHandle,
    getOwnerForSender: (event) => BrowserWindow.fromWebContents(event.sender as WebContents) ?? undefined,
    showOpenDialog: (owner, options) => owner
      ? dialog.showOpenDialog(owner as BrowserWindow, options)
      : dialog.showOpenDialog(options),
    openExternal: (url) => openExternalUrl(url),
    sessionStore: studioSessionStore,
    client: studioClient,
    motionUnlocksService,
    installCommunityPetFromZipUrl,
    afterCommunityPetInstalled: () => {
      syncPinnedPets();
      broadcastDashboardRefresh();
    },
    notifyCreditsChanged: broadcastStudioCreditsChanged,
    notifyBillingResult: broadcastStudioBillingResult,
    logger: {
      debug: (message, fields) => debug("ui", message, fields),
      warn: (message, fields) => warn("ui", message, fields),
    },
  });

  installControlCenterAnnouncementsIpcHandlers({
    registerHandle,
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
    registerHandle,
    registerBeforeQuit: (listener) => app.on("before-quit", () => listener()),
    logger: { debug: (message, fields) => debug("plugin", message, fields) },
    openExternal: openExternalUrl,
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

  installControlCenterAiSetupIpcHandlers({
    registerHandle,
    getAiSetupSnapshot,
    getAiSetupPrompt,
    getAiSetupSkill,
    clearAgentProvisioningActivity,
  });

  installControlCenterUpdatesIpcHandlers({
    registerHandle,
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
    getUnifiedSnapshot: () =>
      getUpdateCoordinator()?.getSnapshot()
      ?? createInitialUnifiedUpdateSnapshot(getCurrentAppVersion()),
    checkAllUpdates: () =>
      getUpdateCoordinator()?.checkAll({ manual: true })
      ?? Promise.resolve(createInitialUnifiedUpdateSnapshot(getCurrentAppVersion())),
    downloadAppUpdate: (version) => downloadAvailableAppUpdate(version),
    restartToInstallAppUpdate,
    applyAvailablePetUpdates: () => {
      const coordinator = getUpdateCoordinator();
      if (!coordinator) {
        return Promise.resolve(createInitialUnifiedUpdateSnapshot(getCurrentAppVersion()));
      }
      return coordinator.applyAvailablePetUpdates();
    },
  });
}
