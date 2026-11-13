import { realpath, stat } from "node:fs/promises";
import { petSpritesheetMimeType, validateSvgSpritesheet } from "install-pet/spritesheet";
import { readBoundedRegularFile } from "@open-pets/pet-format/node/files";
import { join, resolve, relative } from "node:path";
import sharp from "sharp";

import { app, BrowserWindow, dialog, ipcMain, protocol, screen, type WebContents } from "electron";

import { getAgentSetupSnapshot, runAgentSetupAction, updateAgentSetupCommandPaths } from "./agent-setup.js";
import { refreshAgentPetContent } from "./agent-pet-controller.js";
import { bubbleDurationScaleOptions, bubbleScaleOptions, getAppStateSnapshot, getLastSeenWhatsNewVersion, hudScaleOptions, markWhatsNewSeen, normalizePetPoolOrder, petScaleOptions, resolveCompanionDisplayName, setPetPinned, setPetPoolOrder, updatePreferences } from "./app-state.js";
import { applyRoamingToAllPets } from "./pet-roaming-controller.js";
import { getFullscreenStatus } from "./window-tracker.js";
import { createAppIcon } from "./assets.js";
import { getCatalogPageUiState, getCatalogSearchUiState, getCatalogUiState } from "./catalog.js";
import { getCodexPetsUiState, importCodexPet, readCodexPetSpritesheet } from "./codex-pets.js";
import { codexV2SpriteLayout, getCodexPetSpriteLayout, type CodexPetSpriteLayout } from "@open-pets/pet-format/sprite-layout";
import { maxCodexSpritesheetBytes } from "@open-pets/pet-format/metadata";
import { setConfinementEnabled } from "./confinement-manager.js";
import { setCrossDisplayRoamingEnabled } from "./display.js";
import { getActiveLocale, getActiveMessages, LOCALE_LABELS, SUPPORTED_LOCALES, setLocaleFromPreference, t, type Locale, type LocalePreference } from "./i18n/index.js";
import { applyExternalPetSay, getDefaultPetPluginBubbles, recoverDefaultPetMouseInterop, refreshDefaultPetContent, resetDefaultPetToInitialPosition } from "./default-pet-controller.js";
import { readInstalledPetPackage, readInstalledPetPresentation, readInstalledPetPreview } from "./installed-pet-layout.js";
import { defaultOutfitId, isSafeOutfitId } from "@open-pets/pet-format/wardrobe";
import { getPetWardrobeSnapshot, retryPetOutfit, subscribePetWardrobeChanges, updatePetWardrobe } from "./pet-wardrobe.js";
import { getRenderedOutfits, subscribeRenderedOutfits } from "./pet-wardrobe-render-state.js";
import { getPetActivities, playPetActivity, readPetActivityPreview, setPetActivityEnabled } from "./pet-activities.js";
import { installControlCenterPetActivitiesIpcHandlers } from "./control-center-pet-activities-ipc.js";
import { installControlCenterCompanionsIpcHandlers } from "./control-center-companions-ipc.js";
import { ensureCompanion, getCompanionSnapshot, setPrimaryCompanion, updateCompanion, setPluginPresenter } from "./app-state.js";
import { reconcileCompanionRuntime } from "./companion-runtime.js";
import { refreshAllPetWindows, refreshPetWindowsForPetId } from "./pet-window-refresh.js";
import { refreshPetGazePreference, setPetWindowOverlaySuppressed } from "./pet-window.js";
import { getLanStatusSnapshot, isDefaultPetAwayForLan } from "./lan-controller.js";
import { validatePreferencePatch } from "./preference-patch.js";
import { refreshPinnedPetContent, syncPinnedPets } from "./pinned-pet-controller.js";
import { maxPinnedPets } from "./pinned-pets.js";
import { assertSafePetId, getPetDir } from "./pet-paths.js";
import { debug, error as logError, warn } from "./logger.js";
import {
  getPluginService,
  type PluginConfigSoundPickResult,
  type PluginServiceResult,
} from "./plugin-service.js";
import { builtInPet, builtInPetOutfitFileName } from "./built-in-pet.js";
import { defaultPetSprite, getConfiguredSpriteStates, reactionAnimationMetadata, selectableAnimationMetadata, waitingAnimationDurationOptions } from "@open-pets/pet-format/animation";
import { readSafePluginManifest } from "./plugin-manifest-reader.js";
import { registerSessionMediaProtocol } from "./session-media-cache.js";
import { registerPluginAssetProtocol } from "./plugin-asset-protocol.js";
import { installControlCenterPluginIpcHandlers } from "./control-center-plugin-ipc.js";
import { installControlCenterAgentSetupIpcHandlers } from "./control-center-agent-setup-ipc.js";
import { openExternalUrl } from "./external-url-opener.js";
import { installControlCenterRemoteIpcHandlers } from "./control-center-remote-ipc.js";
import { installControlCenterWhatsNewIpcHandlers } from "./control-center-whats-new-ipc.js";
import { installControlCenterAnnouncementsIpcHandlers } from "./control-center-announcements-ipc.js";
import { AnnouncementsService } from "./announcements-service.js";
import { isWhatsNewPreviewEnabled, whatsNewEntries } from "./whats-new.js";
import { getPetAssistantConversationController, getPetAssistantService, holdPetAssistantConversationSwitch, selectPetAssistantConversation } from "./pet-assistant-host.js";
import { companionConversationId } from "./v5-conversation-store.js";
import { PrimaryCompanionSelection } from "./primary-companion-selection.js";
import { clearConversationHistory, deleteConversationHistoryMessage, getConversationHistory } from "./pet-assistant-history-ipc.js";
import { checkForGitHubReleaseUpdate, getCurrentAppVersion, getUpdateStatus, openUpdateReleasePage } from "./update-checker.js";
import { getRemoteControlService } from "./remote-control-service.js";
import { configureVoiceAssistantShortcut, getVoiceAssistantShortcutSnapshot, resolveVoiceAssistantShortcutPreference } from "./voice-assistant-shortcut.js";
import { configureChatShortcut, getChatShortcutSnapshot, resolveChatShortcutPreference } from "./chat-shortcut.js";
import { configurePetToggleShortcut, getPetToggleShortcutSnapshot, resolvePetToggleShortcutPreference } from "./pet-toggle-shortcut.js";
import { getTeamService } from "./team-service.js";
import { getManagerCheckInService } from "./manager-check-in-service.js";
import { normalizeControlCenterRoute, normalizeControlCenterRouteTarget, type ControlCenterRoute, type ControlCenterRouteTarget } from "./control-center-route.js";
import { getSharedVoiceDeviceService } from "./voice-device-service.js";
import { normalizeVoiceDeviceId } from "./voice-device-resolver.js";
import { installControlCenterProviderIpcHandlers, type ControlCenterProviderIpcLifecycle } from "./control-center-provider-ipc.js";
import { installControlCenterPetManagementIpcHandlers } from "./control-center-pet-management-ipc.js";
import { installPet, installPetFromFolder, installPetFromZipFile, installPetWardrobe, removePet, setDefaultInstalledPet } from "./pet-installation.js";

type InternalUiWindowKind = "control-center";
export type { ControlCenterRoute } from "./control-center-route.js";
let controlCenterWindow: BrowserWindow | null = null;

function broadcastWardrobeChanged(petId: string): void {
  if (!controlCenterWindow || controlCenterWindow.isDestroyed()) return;
  controlCenterWindow.webContents.send("openpets:pet-wardrobe-changed", petId);
}

let internalUiHandlersInstalled = false;
let pendingControlCenterRouteTarget: ControlCenterRouteTarget | null = null;
let pendingDockTimer: NodeJS.Timeout | null = null;
let lastDockHideAt = 0;
let controlCenterProviderIpc: ControlCenterProviderIpcLifecycle | null = null;
let announcementsService: AnnouncementsService | null = null;
const dockHideShowCooldownMs = 1100;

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

function hasOpenInternalUiWindows(): boolean {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) return true;
  return false;
}

function syncDockVisibilityForInternalUi(): void {
  if (process.platform !== "darwin") return;
  const dock = app.dock;
  if (!dock) return;

  if (pendingDockTimer) {
    clearTimeout(pendingDockTimer);
    pendingDockTimer = null;
  }

  if (hasOpenInternalUiWindows()) {
    const elapsedSinceHide = Date.now() - lastDockHideAt;
    const delayMs = elapsedSinceHide < dockHideShowCooldownMs ? dockHideShowCooldownMs - elapsedSinceHide : 0;
    pendingDockTimer = setTimeout(() => {
      pendingDockTimer = null;
      dock.setIcon(createAppIcon());
      dock.show();
    }, delayMs);
  } else {
    dock.hide();
    lastDockHideAt = Date.now();
  }
}

function getSettingsStateSnapshot(): {
  preferences: Pick<ReturnType<typeof getAppStateSnapshot>["preferences"], "openDefaultPetOnLaunch" | "appearanceTheme" | "petScale" | "hudScale" | "bubbleScale" | "bubbleDurationScale" | "bubbleTheme" | "waitingAnimationDurationMs" | "idleCursorGazeEnabled" | "reactionAnimationOverrides" | "petPoolOrder" | "petPoolEnabled" | "pinnedPets" | "petConfinementEnabled" | "petCrossDisplayEnabled" | "petGravityEnabled" | "petBounciness" | "petFloorFriction" | "personality" | "voiceAssistantShortcut" | "chatShortcut" | "petToggleShortcut" | "showChatButton" | "showTalkButton" | "petButtonsPosition" | "petButtonsSize">;
  petScaleOptions: typeof petScaleOptions;
  hudScaleOptions: typeof hudScaleOptions;
  bubbleScaleOptions: typeof bubbleScaleOptions;
  bubbleDurationScaleOptions: typeof bubbleDurationScaleOptions;
  /** Non-broken, non-built-in installed pets available for pool selection. */
  petPoolCandidates: ReadonlyArray<{ readonly id: string; readonly displayName: string }>;
  /** Maximum number of pets that can be pinned at the same time. */
  pinnedPetsLimit: number;
  voiceAssistantShortcutStatus: ReturnType<typeof getVoiceAssistantShortcutSnapshot>;
  chatShortcutStatus: ReturnType<typeof getChatShortcutSnapshot>;
  petToggleShortcutStatus: ReturnType<typeof getPetToggleShortcutSnapshot>;
} {
  const state = getAppStateSnapshot();
  return {
    preferences: {
      openDefaultPetOnLaunch: state.preferences.openDefaultPetOnLaunch,
      appearanceTheme: state.preferences.appearanceTheme,
      petScale: state.preferences.petScale,
      hudScale: state.preferences.hudScale,
      bubbleScale: state.preferences.bubbleScale,
      bubbleDurationScale: state.preferences.bubbleDurationScale,
      bubbleTheme: state.preferences.bubbleTheme,
      waitingAnimationDurationMs: state.preferences.waitingAnimationDurationMs,
      idleCursorGazeEnabled: state.preferences.idleCursorGazeEnabled,
      reactionAnimationOverrides: state.preferences.reactionAnimationOverrides,
      petPoolOrder: state.preferences.petPoolOrder,
      petPoolEnabled: state.preferences.petPoolEnabled,
      pinnedPets: state.preferences.pinnedPets,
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
    },
    petScaleOptions,
    hudScaleOptions,
    bubbleScaleOptions,
    bubbleDurationScaleOptions,
    petPoolCandidates: state.pets.installed
      .filter((p) => !p.builtIn && !p.broken && p.id !== state.preferences.defaultPetId)
      .map(({ id, displayName }) => ({ id, displayName })),
    pinnedPetsLimit: maxPinnedPets,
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

async function getDashboardSnapshot(): Promise<{
  readonly defaultPet: { readonly id: string; readonly displayName: string; readonly assetName: string; readonly petName?: string; readonly previewSpriteUrl: string; readonly format: "classic" | "motion"; readonly previewFormat: "atlas" | "image"; readonly spriteLayout?: CodexPetSpriteLayout; readonly previewWidth?: number; readonly previewHeight?: number; readonly previewOutfitId?: string; readonly previewOutfitSource?: "committed" | "requested" };
  readonly installedPetCount: number;
  readonly catalog: { readonly source: string; readonly total?: number; readonly page?: number; readonly pageCount?: number; readonly error?: string };
  readonly plugins: { readonly installed: number; readonly enabled: number; readonly broken: number };
  readonly updateStatus: ReturnType<typeof getUpdateStatus>;
  readonly activity: Pick<ReturnType<typeof getAppStateSnapshot>["activity"], "messagesSent" | "reactionsSent" | "reactionCounts" | "perPetActivityCounts" | "lastActivityAt">;
}> {
  const state = getAppStateSnapshot();
  const defaultPet = state.pets.installed.find((pet) => pet.id === state.preferences.defaultPetId && !pet.broken) ?? state.pets.installed[0];
  const assetName = defaultPet?.displayName ?? "OpenPets";
  const personalName = state.preferences.personality?.petName;
  const companionDisplayName = resolveCompanionDisplayName(personalName, assetName);
  const preview = await getDefaultPetPreviewSpriteInfo();
  const catalog = await getCatalogUiState().catch((error: unknown) => ({ source: "error" as const, pets: [], total: undefined, page: undefined, pageCount: undefined, error: error instanceof Error ? error.message : "Catalog unavailable." }));
  const pluginSnapshot = await getPluginService().getSnapshot().catch((error: unknown) => {
    warn("ui", "dashboard plugin snapshot unavailable", { error: error instanceof Error ? error.message : String(error) });
    return { plugins: [] } as const;
  });
  const installedPlugins = pluginSnapshot.plugins.length;
  const brokenPlugins = pluginSnapshot.plugins.filter((plugin) => Boolean(plugin.brokenReason)).length;
  const enabledPlugins = pluginSnapshot.plugins.filter((plugin) => plugin.enabled && !plugin.brokenReason).length;

  return {
    defaultPet: {
      id: defaultPet?.id ?? state.preferences.defaultPetId,
      displayName: companionDisplayName,
      assetName,
      petName: personalName,
      previewSpriteUrl: `openpets-pet-preview://spritesheet/default?v=${encodeURIComponent(preview.version)}`,
      ...previewPresentation(preview),
    },
    installedPetCount: state.pets.installed.length,
    catalog: {
      source: catalog.source,
      total: catalog.total,
      page: catalog.page,
      pageCount: catalog.pageCount,
      error: catalog.error,
    },
    plugins: {
      installed: installedPlugins,
      enabled: enabledPlugins,
      broken: brokenPlugins,
    },
    updateStatus: getUpdateStatus(),
    activity: {
      messagesSent: state.activity.messagesSent,
      reactionsSent: state.activity.reactionsSent,
      reactionCounts: state.activity.reactionCounts,
      perPetActivityCounts: state.activity.perPetActivityCounts,
      lastActivityAt: state.activity.lastActivityAt,
    },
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
    getCatalogPageUiState,
    getCatalogSearchUiState,
    getCodexPetsUiState,
    setDefaultInstalledPet: (petId) => primaryCompanionSelection.setDefaultPet(petId),
    refreshDefaultPetContent,
    recoverDefaultPetMouseInterop,
    broadcastDashboardRefresh,
    normalizePetPoolOrder,
    setPetPoolOrder,
    setPetPinned,
    syncPinnedPets,
    getPetWardrobeSnapshot,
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
    afterPresenterMutation: broadcastDashboardRefresh,
    afterMutation: () => {
      reconcileCompanionRuntime();
      broadcastDashboardRefresh();
    },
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

  ipcMain.handle("openpets:get-dashboard-snapshot", async (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getDashboardSnapshot();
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

  ipcMain.handle("openpets:get-reaction-animation-settings", async (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getReactionAnimationSettingsSnapshot();
  });

  installControlCenterPluginIpcHandlers({
    registerHandle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender: (event) => assertAllowedSender(event, ["control-center"]),
    getPluginService,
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

  installControlCenterAnnouncementsIpcHandlers({
    registerHandle: (channel, handler) => ipcMain.handle(channel, handler),
    authorizeSender: (event) => assertAllowedSender(event, ["control-center"]),
    getService: () => {
      announcementsService ??= new AnnouncementsService({
        userData: app.getPath("userData"),
        version: getCurrentAppVersion(),
        preview: !app.isPackaged && process.env.OPENPETS_ANNOUNCEMENTS_PREVIEW === "1",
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

  ipcMain.handle("openpets:update-preferences", (event, patch: unknown) => {
    assertAllowedSender(event, ["control-center"]);
    const previousScale = getAppStateSnapshot().preferences.petScale;
    const previousHudScale = getAppStateSnapshot().preferences.hudScale;
    const previousBubbleScale = getAppStateSnapshot().preferences.bubbleScale;
    const previousBubbleTheme = getAppStateSnapshot().preferences.bubbleTheme;
    const previousWaitingAnimationDurationMs = getAppStateSnapshot().preferences.waitingAnimationDurationMs;
    const previousIdleCursorGazeEnabled = getAppStateSnapshot().preferences.idleCursorGazeEnabled;
    const previousOverrides = JSON.stringify(getAppStateSnapshot().preferences.reactionAnimationOverrides ?? {});
    const previousLocale = getActiveLocale();
    const previousPoolEnabled = getAppStateSnapshot().preferences.petPoolEnabled;
    const previousPersonalityPetName = getAppStateSnapshot().preferences.personality.petName;
    const validatedPatch = validatePreferencePatch(patch);
    const currentShortcut = getAppStateSnapshot().preferences.voiceAssistantShortcut;
    const shortcutSnapshot = validatedPatch.voiceAssistantShortcut !== undefined
      ? configureVoiceAssistantShortcut(validatedPatch.voiceAssistantShortcut)
      : null;
    let effectivePatch = shortcutSnapshot && validatedPatch.voiceAssistantShortcut !== undefined
      ? { ...validatedPatch, voiceAssistantShortcut: resolveVoiceAssistantShortcutPreference(currentShortcut, validatedPatch.voiceAssistantShortcut, shortcutSnapshot) }
      : validatedPatch;
    if (validatedPatch.chatShortcut !== undefined) {
      const currentChatShortcut = getAppStateSnapshot().preferences.chatShortcut;
      const chatSnapshot = configureChatShortcut(validatedPatch.chatShortcut);
      effectivePatch = { ...effectivePatch, chatShortcut: resolveChatShortcutPreference(currentChatShortcut, validatedPatch.chatShortcut, chatSnapshot) };
    }
    if (validatedPatch.petToggleShortcut !== undefined) {
      const currentPetToggleShortcut = getAppStateSnapshot().preferences.petToggleShortcut;
      const petToggleSnapshot = configurePetToggleShortcut(validatedPatch.petToggleShortcut);
      effectivePatch = { ...effectivePatch, petToggleShortcut: resolvePetToggleShortcutPreference(currentPetToggleShortcut, validatedPatch.petToggleShortcut, petToggleSnapshot) };
    }
    const state = updatePreferences(effectivePatch);
    if (validatedPatch.personality) debug("ui", "Pet Assistant personality preferences updated", { fields: Object.keys(validatedPatch.personality) });
    const nextOverrides = JSON.stringify(state.preferences.reactionAnimationOverrides ?? {});
    const petButtonPrefsChanged = validatedPatch.showChatButton !== undefined
      || validatedPatch.showTalkButton !== undefined
      || validatedPatch.petButtonsPosition !== undefined
      || validatedPatch.petButtonsSize !== undefined;
    const personalityPetNameChanged = state.preferences.personality.petName !== previousPersonalityPetName;
    if (personalityPetNameChanged) {
      refreshDefaultPetContent();
      broadcastDashboardRefresh();
    }
    if (state.preferences.petScale !== previousScale || state.preferences.hudScale !== previousHudScale || state.preferences.waitingAnimationDurationMs !== previousWaitingAnimationDurationMs || nextOverrides !== previousOverrides || petButtonPrefsChanged) {
      refreshDefaultPetContent();
      refreshAgentPetContent();
      refreshPinnedPetContent();
    }
    const bubbleLookChanged = state.preferences.bubbleScale !== previousBubbleScale
      || state.preferences.bubbleTheme !== previousBubbleTheme;
    if (bubbleLookChanged) {
      // Speech bubbles show on every pet role, including plugin-spawned pets and LAN visitors.
      refreshAllPetWindows("speech bubble change");
    }
    if (state.preferences.idleCursorGazeEnabled !== previousIdleCursorGazeEnabled) {
      refreshPetGazePreference();
    }
    if (setLocaleFromPreference(state.preferences.locale) !== previousLocale) {
      // Tray labels are rendered eagerly, so rebuild the menu in the new language.
      void import("./tray.js").then(({ refreshTrayMenu }) => refreshTrayMenu());
      // Control Center plugin labels are resolved at display time; nudge it to re-fetch the
      // SafePluginRecords so manifest/config labels re-render in the new language.
      broadcastPluginRecordsRefresh();
    }
    // Propagate petConfinementEnabled into the confinement-manager flag on every pref update.
    setConfinementEnabled(state.preferences.petConfinementEnabled);
    // Propagate petCrossDisplayEnabled into the display-module flag on every pref update.
    setCrossDisplayRoamingEnabled(state.preferences.petCrossDisplayEnabled);
    // Propagate petGravityEnabled to all live pets on every pref update.
    applyRoamingToAllPets();
    // Propagate petPoolEnabled — despawn on disable, respawn on enable.
    if (state.preferences.petPoolEnabled !== previousPoolEnabled) {
      void import("./local-ipc.js").then(({ dispatchPoolToggle }) => dispatchPoolToggle(state.preferences.petPoolEnabled));
    }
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

  ipcMain.handle("openpets:get-update-status", (event) => {
    assertAllowedSender(event, ["control-center"]);
    return getUpdateStatus();
  });

  ipcMain.handle("openpets:check-for-updates", async (event) => {
    assertAllowedSender(event, ["control-center"]);
    const status = await checkForGitHubReleaseUpdate();
    const { refreshTrayMenu } = await import("./tray.js");
    refreshTrayMenu();
    return status;
  });

  ipcMain.handle("openpets:open-update-release-page", async (event) => {
    assertAllowedSender(event, ["control-center"]);
    await openUpdateReleasePage();
  });

  ipcMain.handle("openpets:open-organizations-page", async (event) => {
    assertAllowedSender(event, ["control-center"]);
    await openExternalUrl("https://openpets.dev/organizations");
  });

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
      if (url.search) return new Response(null, { status: 404 });
      if (url.hostname !== "spritesheet") return new Response(null, { status: 404 });
      // `/{petId}` serves the base atlas; `/{petId}/{outfitId}` one wardrobe outfit.
      const [petId = "", outfitId, ...rest] = url.pathname.replace(/^\//, "").split("/").map((part) => decodeURIComponent(part));
      if (rest.length > 0 || (outfitId !== undefined && !isSafeOutfitId(outfitId))) return new Response(null, { status: 404 });
      if (petId === builtInPet.id) {
        // The built-in pet's wardrobe ships in the app bundle, not in the pets directory.
        const fileName = outfitId === undefined || outfitId === defaultOutfitId ? defaultPetSprite.fileName : builtInPetOutfitFileName(outfitId);
        if (!fileName) return new Response(null, { status: 404 });
        const path = join(app.getAppPath(), "assets", fileName);
        return new Response(await readBoundedRegularFile(path, maxCodexSpritesheetBytes, fileName), {
          headers: { "Content-Type": petSpritesheetMimeType(path), "Cache-Control": "private, max-age=60" },
        });
      }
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
      // `/default` follows the user's default pet; `/builtin` is always the bundled Hoodie Cat.
      const isBuiltInRequest = url.pathname === "/builtin";
      if (url.hostname !== "spritesheet" || (url.pathname !== "/default" && !isBuiltInRequest) || url.hash) return new Response(null, { status: 404 });
      const version = url.searchParams.get("v");
      if ([...url.searchParams.keys()].some((key) => key !== "v") || (version !== null && !/^[a-z0-9_-]+-\d+-\d+$/.test(version))) return new Response(null, { status: 404 });
      const preview = isBuiltInRequest
        ? getBuiltInPetPreviewSpriteInfo()
        : await getDefaultPetPreviewSpriteInfo();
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

export function openControlCenterWindow(route: ControlCenterRoute = "dashboard"): void {
  openControlCenterWindowTarget({ route: normalizeControlCenterRoute(route) });
}

export function openControlCenterWindowTarget(target: ControlCenterRouteTarget): void {
  const safeTarget = normalizeControlCenterRouteTarget(target);
  setPetWindowOverlaySuppressed(true);
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    syncDockVisibilityForInternalUi();
    if (controlCenterWindow.isMinimized()) controlCenterWindow.restore();
    controlCenterWindow.show();
    controlCenterWindow.focus();
    controlCenterWindow.moveTop();
    routeControlCenterWindow(controlCenterWindow, safeTarget);
    return;
  }

  // Near-square shape reads best for the control center; clamp to the work
  // area so the window never spawns larger than small laptop screens.
  const { workAreaSize } = screen.getPrimaryDisplay();
  const window = new BrowserWindow({
    title: "OpenPets — Control Center",
    width: Math.min(1020, Math.floor(workAreaSize.width * 0.9)),
    height: Math.min(1000, Math.floor(workAreaSize.height * 0.9)),
    minWidth: 820,
    minHeight: 620,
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
    console.error("Control Center renderer process gone.", details);
    logError("ui", "control center renderer gone", details);
    void controlCenterProviderIpc?.cancelForSender(webContentsId, "Control Center renderer was lost.");
  });
  window.on("closed", () => {
    unsubscribeWardrobe();
    unsubscribeRendered();
    void controlCenterProviderIpc?.cancelForSender(webContentsId, "Control Center window was closed.");
    controlCenterWindow = null;
    setPetWindowOverlaySuppressed(false);
    syncDockVisibilityForInternalUi();
  });
  window.on("focus", () => {
    setPetWindowOverlaySuppressed(true);
    window.moveTop();
  });
  window.on("blur", () => setPetWindowOverlaySuppressed(false));
  window.once("ready-to-show", () => {
    setPetWindowOverlaySuppressed(true);
    window.show();
    window.focus();
    window.moveTop();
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
    if (controlCenterWindow.isMinimized()) controlCenterWindow.restore();
    controlCenterWindow.show();
    controlCenterWindow.focus();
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

export function broadcastPluginRecordsRefresh(): void {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("openpets:plugins-refresh");
  }
}

/** Tell the open Control Center to re-fetch the dashboard snapshot (e.g. after personality or default pet changes). */
export function broadcastDashboardRefresh(): void {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("openpets:dashboard-refresh");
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

function controlCenterRouteQuery(target: ControlCenterRouteTarget): { route: string; assistantTab?: string; petId?: string } {
  return {
    route: target.route,
    ...(target.assistantTab ? { assistantTab: target.assistantTab } : {}),
    ...(target.petId ? { petId: target.petId } : {}),
  };
}

function withControlCenterRoute(rawUrl: string, target: ControlCenterRouteTarget): string {
  const url = new URL(rawUrl);
  url.searchParams.set("route", target.route);
  if (target.assistantTab) url.searchParams.set("assistantTab", target.assistantTab);
  if (target.petId) url.searchParams.set("petId", target.petId);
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

async function getReactionAnimationSettingsSnapshot(): Promise<unknown> {
  const state = getAppStateSnapshot();
  const preview = await getDefaultPetPreviewSpriteInfo();
  return {
    reactions: reactionAnimationMetadata.map((reaction) => ({
      ...reaction,
      label: t(`settings.reaction.${reaction.id}.label`),
      description: t(`settings.reaction.${reaction.id}.description`),
    })),
    animations: selectableAnimationMetadata.map((animation) => ({
      ...animation,
      label: t(`settings.animation.${animation.id}.label`),
      description: t(`settings.animation.${animation.id}.description`),
    })),
    sprite: { ...defaultPetSprite, ...(preview.previewFormat === "atlas" ? preview.spriteLayout : {}), states: getConfiguredSpriteStates(state.preferences.waitingAnimationDurationMs) },
    ...previewPresentation(preview),
    waitingAnimationDurationMs: state.preferences.waitingAnimationDurationMs,
    waitingAnimationDurationOptions: waitingAnimationDurationOptions.map((option) => ({
      value: option.value,
      label: option.value === 1010
        ? t("settings.waitingAnimationDuration.normal")
        : t("settings.waitingAnimationDuration.relaxed"),
    })),
    overrides: state.preferences.reactionAnimationOverrides ?? {},
    previewSpriteUrl: `openpets-pet-preview://spritesheet/default?v=${encodeURIComponent(preview.version)}`,
  };
}

type PetPreviewInfo =
  | { readonly previewFormat: "atlas"; readonly path: string; readonly spriteLayout: CodexPetSpriteLayout; readonly version: string }
  | { readonly previewFormat: "image"; readonly petId: string; readonly source: "personal" | "team"; readonly outfitId: string; readonly outfitSource: "committed" | "requested"; readonly previewWidth: number; readonly previewHeight: number; readonly version: string };

function previewPresentation(preview: PetPreviewInfo): { readonly format: "classic" | "motion"; readonly previewFormat: "atlas" | "image"; readonly spriteLayout?: CodexPetSpriteLayout; readonly previewWidth?: number; readonly previewHeight?: number; readonly previewOutfitId?: string; readonly previewOutfitSource?: "committed" | "requested" } {
  return preview.previewFormat === "image"
    ? { format: "motion", previewFormat: "image", previewWidth: preview.previewWidth, previewHeight: preview.previewHeight, previewOutfitId: preview.outfitId, previewOutfitSource: preview.outfitSource }
    : { format: "classic", previewFormat: "atlas", spriteLayout: preview.spriteLayout };
}

function getBuiltInPetPreviewSpriteInfo(): Extract<PetPreviewInfo, { previewFormat: "atlas" }> {
  return {
    previewFormat: "atlas",
    path: join(app.getAppPath(), "assets", defaultPetSprite.fileName),
    spriteLayout: codexV2SpriteLayout,
    version: "builtin-0-0",
  };
}

async function getDefaultPetPreviewSpriteInfo(): Promise<PetPreviewInfo> {
  const state = getAppStateSnapshot();
  const selected = state.pets.installed.find((pet) => pet.id === state.preferences.defaultPetId);
  const builtInPath = getBuiltInPetPreviewSpriteInfo().path;
  const usesInstalledCandidate = Boolean(selected && !selected.broken && !selected.builtIn);
  let motionSelected = false;
  try {
    const source = selected?.source?.kind === "team" ? "team" : "personal";
    const petPackage = usesInstalledCandidate && selected
      ? await readInstalledPetPackage(selected.id, source)
      : undefined;
    if (petPackage?.format === "motion" && selected) {
      motionSelected = true;
      const manifest = await stat(join(getPetDir(selected.id, source), "pet.json"));
      const rendered = getRenderedOutfits(selected.id).find((entry) => entry.isDefault);
      const outfitId = rendered?.outfitId ?? (await getPetWardrobeSnapshot(selected.id))?.requested ?? defaultOutfitId;
      return {
        previewFormat: "image", petId: selected.id, source, outfitId, outfitSource: rendered?.outfitId ? "committed" : "requested",
        previewWidth: petPackage.metadata.geometry.width,
        previewHeight: petPackage.metadata.geometry.height,
        version: `${selected.id}-${outfitId}-${Math.round(manifest.mtimeMs)}-${manifest.size}`,
      };
    }
    const metadata = petPackage?.format === "classic" ? petPackage.metadata : undefined;
    const candidatePath = metadata && selected
      ? join(getPetDir(selected.id, selected.source?.kind === "team" ? "team" : "personal"), metadata.spritesheetPath)
      : builtInPath;
    const spritesheet = await stat(candidatePath);
    if (spritesheet.isFile() && spritesheet.size > 0 && spritesheet.size <= 100 * 1024 * 1024) {
      const spriteLayout = metadata ? getCodexPetSpriteLayout(metadata) : codexV2SpriteLayout;
      return { previewFormat: "atlas", path: candidatePath, version: `${usesInstalledCandidate && selected ? selected.id : "builtin"}-${Math.round(spritesheet.mtimeMs)}-${spritesheet.size}`, spriteLayout };
    }
  } catch (error) {
    if (motionSelected) throw error;
    // Fall back to the bundled pet if an installed default disappears while Settings is open.
  }
  const fallback = await stat(builtInPath);
  return { previewFormat: "atlas", path: builtInPath, version: `builtin-${Math.round(fallback.mtimeMs)}-${fallback.size}`, spriteLayout: codexV2SpriteLayout };
}

function getLaunchAtLoginState(): { supported: boolean; enabled: boolean } {
  if (!isLaunchAtLoginSupported()) return { supported: false, enabled: false };
  return { supported: true, enabled: app.getLoginItemSettings().openAtLogin };
}

function isLaunchAtLoginSupported(): boolean {
  return process.platform === "darwin" || process.platform === "win32";
}
