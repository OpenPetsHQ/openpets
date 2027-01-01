import { app, dialog, globalShortcut, powerMonitor, protocol, screen, shell, type Display } from "electron";
import { builtInPet } from "../pets/built-in-pet.js";
import { existsSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";

import { completeOnboarding, isOnboardingCompleted, updatePreferences } from "../state/preferences-state.js";
import { recordOpenPetsActivity } from "../state/activity-counters-state.js";
import { getAppStateSnapshot, getV5DomainOrigin, getV5DomainRootPath, initializeAppState, releaseStartupInstallLock } from "../state/state-store.js";
import { getCompanionSnapshot, subscribeCompanions } from "../state/companions-state.js";
import { installTeamPetState, refreshInstalledPetAvailability, removeTeamPetState, upsertPetState } from "../state/installed-pets-state.js";
import { createAppIcon } from "./assets.js";
import { summarizeLegacyCodexV2MigrationSkips } from "../pets/codex-pet-migration.js";
import { migrateLegacyCodexV2ImportsAtStartup } from "../pets/codex-pets.js";
import { recoverPetInstallTransactions } from "../pets/pet-install-transaction.js";
import { getPetsRoot } from "../pets/pet-paths.js";
import { ensureBuiltInPetInstalled } from "../pets/built-in-pet-installation.js";
import { startRoamingFullscreenTracking, stopRoamingFullscreenTracking } from "../pets/pet-roaming-controller.js";
import { startPetFullscreenHiding, stopPetFullscreenHiding } from "../pets/pet-fullscreen-hiding.js";
import { subscribeFullscreenStatus } from "../platform/window-tracker.js";
import { shutdownPetFetch } from "../pets/pet-fetch.js";
import { setLocaleFromPreference } from "../i18n/index.js";
import { installAppLifecycle } from "./lifecycle.js";
import { initializeLanController, isDefaultPetAwayForLan, startLanController } from "../lan/lan-controller.js";
import { debug, error as logError, getLogFilePath, info, initializeLogger, warn } from "../shared/logger.js";
import { startLocalIpcServer } from "../ipc/local-ipc.js";
import { initializeRemoteControlService } from "../ipc/remote-control-service.js";
import { openPetsRemoteVersion, type RemoteStatusSnapshot } from "../ipc/remote-control-protocol.js";
import { startDevPluginWatcher } from "../plugins/plugin-dev-watcher.js";
import { createElectronPluginHostCapabilities } from "../plugins/plugin-host-capabilities.js";
import { defaultPluginPetApi } from "../plugins/plugin-pet-api.js";
import { getPluginPlatformSettings, initializePluginPlatformSettings } from "../state/plugin-platform-settings.js";
import { defaultConfirmPermissions, defaultOpenDialog, defaultSoundOpenDialog } from "../plugins/plugin-dialogs.js";
import { ElectronPluginJsHost } from "../plugins/plugin-js-host.js";
import { initializePluginService } from "../plugins/plugin-service.js";
import { selectPetAssistantConversation, startPetAssistantHost } from "../assistant/pet-assistant-host.js";
import { createV5ConversationStore } from "../assistant/v5-conversation-store.js";
import {
  startVoiceAssistantHost,
  toggleVoiceAssistant,
} from "../voice/voice-assistant-host.js";
import { createAppTray, refreshTrayMenu } from "./tray.js";
import { getActiveSessionOverlayWebContentsId, subscribeSessionOverlayClosed } from "../pets/pet-session-overlay.js";
import {
  broadcastDefaultPetManagerCheckInSnapshot,
  getCarrierPanelState,
  installDefaultPetChatIpcHandlers,
  isDefaultPetChatCompactOpen,
  isDefaultPetChatExpanded,
  setDefaultPetChatCompactOpen,
  subscribeDefaultPetPanelCollapse,
} from "../pets/default-pet-chat.js";
import { isPetWindowDragging, subscribePetWindowDragEnd } from "../pets/pet-window-interaction.js";
import { getCompanionCarrierWindowForPetId, listCompanionCarriers } from "../pets/companion-carriers.js";
import { createDeferredPetRefreshQueue } from "../updates/pet-update-policy.js";
import { getUpdateCoordinator } from "../updates/update-coordinator.js";
import {
  broadcastDashboardRefresh,
  broadcastManagerCheckInsRefresh,
  broadcastPetInstallProgress,
  broadcastPluginOverviewChanged,
  broadcastPluginRecordsRefresh,
  openControlCenterWindow,
  openControlCenterWindowTarget,
} from "../control-center/control-center-window.js";
import { handleStudioAuthDeepLink, handleStudioBillingDeepLink, installInternalUiHandlers } from "../control-center/control-center-ipc.js";
import { installInternalUiProtocol } from "../control-center/control-center-protocols.js";
import { sessionMediaScheme } from "../pets/session-media-cache.js";
import { initializeGlobalShortcut } from "./global-shortcut-service.js";
import { createLifecycleScope } from "../shared/lifecycle-registry.js";
import { initializeTeamService, type TeamService } from "../teams/team-service.js";
import { TeamApiClient } from "../teams/team-api-client.js";
import { initializeManagerCheckInService, type ManagerCheckInService } from "../teams/manager-check-in-service.js";
import { findTeamEnrollmentLink } from "../teams/team-protocol.js";
import { assertPetInstallZipUrl, findPetInstallLink, type PetInstallLinkParseResult } from "../pets/pet-install-link-protocol.js";
import { marketplaceOrigin } from "../plugins/plugin-marketplace.js";
import { studioProjectIdFromDownloadUrl } from "../studio/studio-contract.js";
import { findStudioAuthLink, type StudioAuthLinkParseResult } from "../studio/studio-auth-link-protocol.js";
import { findStudioBillingLink, type StudioBillingLinkParseResult } from "../studio/studio-billing-link-protocol.js";
import { createPetInstallLinkHandler, type PetInstallLinkHandler } from "../pets/pet-install-link-handler.js";
import { installAndWelcomePet } from "../pets/pet-arrival.js";
import { installPetFromZipUrlWithResult, setPetInstallationChangeHandler, setPetInstallProgressHandler } from "../pets/pet-installation.js";
import { resolveDevControlCenterRoute } from "../control-center/control-center-route.js";
import { getSharedVoiceDeviceService } from "../voice/voice-device-service.js";
import { enumerateTrustedVoiceDevices, probeTrustedVoiceOutput } from "../voice/voice-device-electron.js";
import { invalidateDisplayCache } from "../platform/display.js";
import { reclampAgentPetWindows } from "../pets/agent-pet-controller.js";
import { reclampLanVisitingPetWindows } from "../lan/lan-pet-controller.js";
import { PetDisplayCoordinator } from "../pets/pet-display-coordinator.js";
import { prepareCaptureSessionBeforeReady, resolveCaptureSessionDir, startCaptureSession } from "./capture-session.js";
import { readOzonePlatformSwitch } from "../platform/startup-backend-policy.js";
import { removePetActivitiesForPet, resetPetActivitiesForPet, startPetActivities, stopPetActivities, suspendPetActivities } from "../pets/pet-activities.js";
import { markOutfitRefresh, suspendPetBodies } from "../pets/pet-window.js";
import { subscribePetAccessoryChanges } from "../pets/pet-accessories.js";
import { setPetWardrobeChangeHandler } from "../pets/pet-wardrobe.js";
import { refreshPetWindowsForPetId } from "../pets/pet-window-refresh.js";
import { startCompanionRuntime } from "../pets/companion-runtime.js";
import { createPetAutoSleep, type PetAutoSleep } from "../pets/pet-auto-sleep.js";
import { startUsageService } from "../usage/usage-service.js";
import { registerDefaultPetChatVoicePort, registerDesktopHostPorts } from "./main-host-ports.js";
import { startDesktopUpdateServices } from "./main-update-wiring.js";
import {
  applyExternalPetReaction,
  applyExternalPetSay,
  disposeCompanionCarriers,
  getDefaultPetPaused,
  hideDefaultPet,
  isDefaultPetVisible,
  openDefaultPetManagerCheckIn,
  presentManagerCheckInOffer,
  reclampDefaultPetWindow,
  reclampPinnedPetWindows,
  reconcileCompanionCarriers,
  recoverDefaultPetMouseInterop,
  refreshDefaultPetContent,
  refreshPinnedPetContent,
  shouldOpenDefaultPetOnLaunch,
  showDefaultPet,
  syncPinnedPets,
} from "../pets/companion-carriers.js";

let teamService: TeamService | null = null;
let managerCheckInService: ManagerCheckInService | null = null;
let pendingTeamEnrollmentLink: string | null = null;
let petInstallLinkHandler: PetInstallLinkHandler | null = null;
let pendingPetInstallLink: PetInstallLinkParseResult | null = null;
let studioAuthHandlerReady = false;
let pendingStudioAuthLink: StudioAuthLinkParseResult | null = null;
let pendingStudioBillingLink: StudioBillingLinkParseResult | null = null;
/** Pet Studio "Add to OpenPets" downloads are small two-file packs. */
const petInstallLinkMaxZipBytes = 25 * 1024 * 1024;
let petDisplayCoordinator: PetDisplayCoordinator<Display> | null = null;
let stopCompanionRuntime: (() => void) | null = null;
let petAutoSleep: PetAutoSleep | null = null;
let stopUsageService: (() => void) | null = null;
let stopCompanionAssistantSelection: (() => void) | null = null;
let stopFullscreenUiRefresh: (() => void) | null = null;
let stopDeferredPetRefreshListeners: (() => void) | null = null;
let disposeRegisteredHostPorts: (() => void) | null = null;
const powerMonitorScope = createLifecycleScope();

// OpenPets stores plugin secrets via Electron safeStorage, which requires a
// real encryption backend. On Linux use the keyring so safeStorage can
// encrypt; on macOS/Windows keep Chromium from prompting for Keychain during
// startup/profile initialization.
//
// gnome-libsecret is Electron's OSCrypt backend written against real GNOME
// Keyring; on KDE, KWallet's secret-service-compat layer implements the same
// org.freedesktop.secrets D-Bus API (verified directly with secret-tool) but
// doesn't satisfy Electron's stricter gnome-libsecret compatibility check, so
// safeStorage.isEncryptionAvailable() returns false and plugin secret saves
// fail with "Secret storage encryption is unavailable on this system." Use
// the kwallet backend on KDE sessions instead.
app.commandLine.appendSwitch("use-mock-keychain");
if (process.platform === "linux") {
  const isKde = (process.env.XDG_CURRENT_DESKTOP ?? "").toLowerCase().includes("kde");
  app.commandLine.appendSwitch("password-store", isKde ? "kwallet6" : "gnome-libsecret");
} else {
  app.commandLine.appendSwitch("password-store", "basic");
}

// Chromium's native window occlusion tracker treats every window on a display
// as occluded while a fullscreen app is active there and stops painting it.
// For transparent always-on-top pet windows that means the pet goes blank
// during any fullscreen video or game even when its z-order is intact.
// Occlusion-based paint throttling saves next to nothing for windows this
// small, so trade it away to keep the pet drawn.
if (process.platform === "win32") {
  app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
}

const isLinux = process.platform === "linux";
const allowWayland = process.env.OPENPETS_ALLOW_WAYLAND === "1";
const layerShellBackend = isLinux && process.env.OPENPETS_NATIVE_WAYLAND === "1";
const requestedOzonePlatform = readOzonePlatformSwitch(process.argv);

// In layer-shell mode the pet is carried by the native helper's overlay
// surface; the hidden offscreen renderer only composites frames for it. The
// pet's sprite animation is pure CSS, and Chromium throttles animations and
// timers for background/hidden renderers (the offscreen pet window is never
// shown), which would freeze the animation and stall the frame stream. These
// switches keep the hidden renderer actively animating.
if (layerShellBackend) {
  app.commandLine.appendSwitch("disable-renderer-backgrounding");
  app.commandLine.appendSwitch("disable-background-timer-throttling");
  app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
}
// Privileged schemes must be registered before app ready, in a single call.
// Session media is served to <audio> elements, which need `stream` to seek.
protocol.registerSchemesAsPrivileged([
  { scheme: sessionMediaScheme, privileges: { stream: true, supportFetchAPI: true, corsEnabled: true } },
]);

// Dev-only screenshot session (docs/screenshots.md): an isolated profile, so
// this must precede the single-instance lock, which is scoped to userData.
const captureSessionDir = resolveCaptureSessionDir(process.env, app.isPackaged);
if (captureSessionDir) {
  prepareCaptureSessionBeforeReady(captureSessionDir);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

const onPetSystemSuspend = () => {
  shutdownPetFetch();
  suspendPetActivities(true);
  suspendPetBodies(true);
};
const onPetSystemResume = () => {
  suspendPetActivities(false);
  suspendPetBodies(false);
  getUpdateCoordinator()?.onPowerResume();
};

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  installAppLifecycle({
    onTeamEnrollmentLink: (link) => {
      const value = `openpets://teams/enroll?intent=${encodeURIComponent(link.intentId)}`;
      if (!teamService) {
        pendingTeamEnrollmentLink = value;
        return;
      }
      teamService.handleDeepLink(value);
      openControlCenterWindow("teams");
    },
    onPetInstallLink: (link) => {
      if (!petInstallLinkHandler) {
        pendingPetInstallLink = link;
        return;
      }
      handlePetInstallLink(petInstallLinkHandler, link);
    },
    onStudioAuthLink: (link) => {
      if (!studioAuthHandlerReady) {
        pendingStudioAuthLink = link;
        return;
      }
      void handleStudioAuthDeepLink(link);
    },
    onStudioBillingLink: (link) => {
      if (!studioAuthHandlerReady) {
        pendingStudioBillingLink = link;
        return;
      }
      void handleStudioBillingDeepLink(link);
    },
    stopTeams: () =>
      teamService?.stop() ?? Promise.resolve(),
    stopManagerCheckIns: () => {
      return managerCheckInService?.stop() ?? Promise.resolve();
    },
    stopPetDisplayCoordinator: () => {
      shutdownPetFetch();
      stopFullscreenUiRefresh?.();
      stopFullscreenUiRefresh = null;
      stopRoamingFullscreenTracking();
      stopPetFullscreenHiding();
      stopCompanionAssistantSelection?.();
      stopCompanionAssistantSelection = null;
      void petAutoSleep?.stop();
      petAutoSleep = null;
      stopUsageService?.();
      stopUsageService = null;
      stopCompanionRuntime?.();
      stopCompanionRuntime = null;
      powerMonitorScope.dispose();
      petDisplayCoordinator?.stop();
      stopPetActivities();
      stopDeferredPetRefreshListeners?.();
      stopDeferredPetRefreshListeners = null;
      setPetInstallationChangeHandler(null);
      setPetInstallProgressHandler(null);
      setPetWardrobeChangeHandler(null);
    },
    disposeHostPorts: () => {
      disposeRegisteredHostPorts?.();
      disposeRegisteredHostPorts = null;
    },
  });

  app.whenReady().then(async () => {
    initializeLogger();
    app.setName("OpenPets");
    if (process.platform === "win32") {
      app.setAppUserModelId("dev.openpets.app");
    }
    info("app", "startup begin", {
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      packaged: app.isPackaged,
      pid: process.pid,
      requestedOzonePlatform,
      effectiveOzonePlatform: app.commandLine.getSwitchValue("ozone-platform") || null,
      backendPolicy: layerShellBackend
        ? "native-wayland-layer-shell"
        : allowWayland
          ? "wayland-opt-out"
          : isLinux
            ? "x11-default"
            : "platform-default",
    });
    if (isLinux && allowWayland) {
      const effectiveOzone = app.commandLine.getSwitchValue("ozone-platform") || "(auto/system)";
      warn("app", "native Wayland mode active — pet positioning, gravity, walkabout, and drag are unsupported under native Wayland; remove OPENPETS_ALLOW_WAYLAND=1 to restore full functionality", { effectiveOzone });
    }
    if (isLinux && process.env.OPENPETS_NATIVE_WAYLAND === "1") {
      info("app", "experimental native Wayland layer-shell backend requested (OPENPETS_NATIVE_WAYLAND=1); pet windows will be carried by wlr-layer-shell overlay surfaces", {});
    }

    if (process.platform === "darwin") {
      // Menu bar app: no Dock icon until Control Center opens (windows.ts).
      app.dock?.setIcon(createAppIcon());
      app.setActivationPolicy("accessory");
    }

    initializeAppState();
    const hostPortDisposers: Array<() => void> = [];
    disposeRegisteredHostPorts = () => {
      while (hostPortDisposers.length > 0) {
        hostPortDisposers.pop()?.();
      }
    };
    hostPortDisposers.push(registerDesktopHostPorts());
    const conversationStore = createV5ConversationStore({
      rootPath: getV5DomainRootPath(),
      onDiagnostic: (message, fields) => warn("app", message, fields),
    });
    startPetActivities();
    setPetWardrobeChangeHandler((petId, reason, retry) => {
      markOutfitRefresh(petId, reason, retry);
      refreshPetWindowsForPetId(petId, `outfit-${reason}`);
    });
    subscribePetAccessoryChanges((petId) => refreshPetWindowsForPetId(petId, "accessories"));
    const isPetCarrierBusy = (petId: string): boolean => {
      const window = getCompanionCarrierWindowForPetId(petId);
      if (!window || window.isDestroyed()) {
        return false;
      }
      if (isPetWindowDragging(window)) {
        return true;
      }
      if (getCarrierPanelState(window) !== "collapsed") {
        return true;
      }
      const activeSessionWebContentsId = getActiveSessionOverlayWebContentsId();
      if (activeSessionWebContentsId !== null && !window.webContents.isDestroyed() && window.webContents.id === activeSessionWebContentsId) {
        return true;
      }
      return false;
    };
    const deferredPetRefreshQueue = createDeferredPetRefreshQueue({
      isPetBusy: isPetCarrierBusy,
      onRefresh: (petId) => {
        resetPetActivitiesForPet(petId, true);
        refreshPetWindowsForPetId(petId, "pet-install");
        broadcastDashboardRefresh();
      },
    });
    const flushDeferredPetRefreshes = () => {
      deferredPetRefreshQueue.flushIfIdle();
    };
    const unsubDragEnd = subscribePetWindowDragEnd(flushDeferredPetRefreshes);
    const unsubPanelCollapse = subscribeDefaultPetPanelCollapse(flushDeferredPetRefreshes);
    const unsubSessionClosed = subscribeSessionOverlayClosed(flushDeferredPetRefreshes);
    stopDeferredPetRefreshListeners = () => {
      unsubDragEnd();
      unsubPanelCollapse();
      unsubSessionClosed();
      deferredPetRefreshQueue.clear();
    };
    setPetInstallProgressHandler((progress) => {
      broadcastPetInstallProgress(progress);
    });
    setPetInstallationChangeHandler((petId, removed, reason) => {
      if (removed) {
        deferredPetRefreshQueue.clear(petId);
        removePetActivitiesForPet(petId);
        refreshPetWindowsForPetId(petId, "pet-remove");
        broadcastDashboardRefresh();
        return;
      }
      if (reason === "background-update") {
        const outcome = deferredPetRefreshQueue.requestRefresh(petId, "background-update");
        if (outcome === "deferred") {
          info("update", "deferred pet window refresh until carrier interaction finishes", { petId });
        }
        return;
      }
      deferredPetRefreshQueue.requestRefresh(petId, "install");
    });
    powerMonitorScope.dispose();
    powerMonitorScope.addListener(powerMonitor, "suspend", onPetSystemSuspend);
    powerMonitorScope.addListener(powerMonitor, "resume", onPetSystemResume);
    getSharedVoiceDeviceService({
      enumerate: enumerateTrustedVoiceDevices,
      probeOutputSelection: probeTrustedVoiceOutput,
      getPreferences: () => {
        const preferences = getAppStateSnapshot().preferences;
        return {
          preferredInputDeviceId: preferences.preferredVoiceInputDeviceId,
          preferredOutputDeviceId: preferences.preferredVoiceOutputDeviceId,
        };
      },
      savePreferences: (preferences) => updatePreferences({
        ...(preferences.preferredInputDeviceId === undefined ? {} : { preferredVoiceInputDeviceId: preferences.preferredInputDeviceId }),
        ...(preferences.preferredOutputDeviceId === undefined ? {} : { preferredVoiceOutputDeviceId: preferences.preferredOutputDeviceId }),
      }),
    });
    await recoverPetInstallTransactions({
      petsRoot: getPetsRoot(),
      onWarning: ({ message, petId }) => warn("state", message, petId ? { petId } : undefined),
    });
    await ensureBuiltInPetInstalled();
    refreshInstalledPetAvailability();
    startRoamingFullscreenTracking();
    startPetFullscreenHiding();
    stopFullscreenUiRefresh = subscribeFullscreenStatus(() => broadcastDashboardRefresh());
    try {
      app.setAsDefaultProtocolClient("openpets");
    } catch (error) {
      warn("app", "Teams enrollment protocol registration unavailable", {
        reason: error instanceof Error ? error.message : "registration_failed",
      });
    }
    try {
      const migration = await migrateLegacyCodexV2ImportsAtStartup();
      info("state", "Codex V2 import metadata migration completed", {
        repaired: migration.repaired,
        skipped: migration.skipped,
        entries: migration.entries,
        skipReasons: summarizeLegacyCodexV2MigrationSkips(migration),
      });
    } catch (migrationError) {
      warn("state", "Codex V2 import metadata migration unavailable; continuing startup", {
        error: migrationError instanceof Error ? migrationError.message : String(migrationError),
      });
    }
    initializeGlobalShortcut("voiceAssistant", globalShortcut, () => {
      void toggleVoiceAssistant().catch((error: unknown) => logError("app", "voice shortcut toggle failed", error));
    }, getAppStateSnapshot().preferences.voiceAssistantShortcut);
    initializeGlobalShortcut("chat", globalShortcut, () => {
      try {
        // With full chat history open the composer is already available.
        if (isDefaultPetChatExpanded()) return;
        setDefaultPetChatCompactOpen(!isDefaultPetChatCompactOpen());
      } catch (error: unknown) {
        logError("app", "chat shortcut toggle failed", error);
      }
    }, getAppStateSnapshot().preferences.chatShortcut);
    initializeGlobalShortcut("petToggle", globalShortcut, () => {
      try {
        if (isDefaultPetVisible()) hideDefaultPet();
        else showDefaultPet();
        // The tray's hide/show label reflects visibility; keep it in sync.
        refreshTrayMenu();
      } catch (error: unknown) {
        logError("app", "pet toggle shortcut failed", error);
      }
    }, getAppStateSnapshot().preferences.petToggleShortcut);
    // Resolve the UI language before any window or the tray is built.
    setLocaleFromPreference(getAppStateSnapshot().preferences.locale);
    initializeLanController();
    const remoteControlService = initializeRemoteControlService({
      statePath: join(app.getPath("userData"), "openpets-remote-control.json"),
      getStatusSnapshot: getRemoteStatusSnapshot,
      recordOpenPetsActivity,
      isDefaultPetAway: isDefaultPetAwayForLan,
      applyReaction: (reaction) => ({ shown: applyExternalPetReaction(reaction).shown }),
      applySay: (message, reaction) => ({ shown: applyExternalPetSay(message, reaction).shown }),
      log: (message) => info("remote", message),
    });
    installInternalUiProtocol();
    installInternalUiHandlers();
    hostPortDisposers.push(registerDefaultPetChatVoicePort());
    installDefaultPetChatIpcHandlers();
    createAppTray();
    petDisplayCoordinator = new PetDisplayCoordinator({
      displaySource: screen,
      powerSource: powerMonitor,
      invalidateDisplayCache,
      reclampDefaultPetWindow,
      reclampAgentPetWindows,
      reclampPinnedPetWindows,
      reclampLanVisitingPetWindows,
      recoverDefaultPetMouseInterop,
    });
    petDisplayCoordinator.start();
    await startLocalIpcServer();
    releaseStartupInstallLock();
    const roots = parseDevPluginEnv(process.env.OPENPETS_DEV_PLUGIN_ROOTS);
    const paths = parseDevPluginEnv(process.env.OPENPETS_DEV_PLUGIN_PATHS);
    const devPluginMode = roots.length > 0 || paths.length > 0;
    initializePluginPlatformSettings(app.getPath("userData"));
    const pluginCapabilities = createElectronPluginHostCapabilities(app.getPath("userData"));
    let devPluginWatcher: ReturnType<typeof startDevPluginWatcher> | undefined;
    let pluginServiceRef: ReturnType<typeof initializePluginService> | undefined;
    const ensureDevPluginWatcher = (extraPaths: readonly string[] = []): ReturnType<typeof startDevPluginWatcher> | undefined => {
      if (!devPluginWatcher && pluginServiceRef) {
        devPluginWatcher = startDevPluginWatcher(pluginServiceRef, roots, extraPaths, {
          onReloaded: () => broadcastPluginRecordsRefresh(),
        });
      } else if (devPluginWatcher && extraPaths.length > 0) {
        devPluginWatcher.addPaths(extraPaths);
      }
      return devPluginWatcher;
    };
    const pluginService = initializePluginService({
      userDataPath: app.getPath("userData"),
      petApi: defaultPluginPetApi,
      currentAppVersion: app.getVersion(),
      jsHost: new ElectronPluginJsHost(),
      runtimeLogger: writePluginRuntimeLog,
      disableCatalog: process.env.OPENPETS_DISABLE_PLUGIN_CATALOG === "1" || devPluginMode,
      bundledPluginSourceDirs: resolveBundledOfficialPluginRoots(),
      seedBundledPlugins: !devPluginMode,
      capabilities: pluginCapabilities,
      showOpenDialog: defaultOpenDialog,
      showSoundOpenDialog: defaultSoundOpenDialog,
      confirmPermissions: defaultConfirmPermissions,
      editableCopiesFolder: join(app.getPath("home"), "openpets-plugins"),
      onLocalPluginSourceLoaded: (sourcePath) => {
        ensureDevPluginWatcher([sourcePath]);
      },
      onLocalPluginSourceRemoved: (sourcePath) => devPluginWatcher?.removePath(sourcePath),
      applyFreshInstallDefaults: getV5DomainOrigin() === "fresh",
      onPluginStateChanged: () => broadcastPluginRecordsRefresh(),
      onPluginOverviewChanged: (pluginId) => broadcastPluginOverviewChanged(pluginId),
    });
    pluginServiceRef = pluginService;
    const teamsApiClient = new TeamApiClient({ production: app.isPackaged });
    teamService = initializeTeamService({
      userDataPath: app.getPath("userData"),
      apiClient: teamsApiClient,
      pluginService,
      petState: {
        snapshot: getAppStateSnapshot,
        install: installTeamPetState,
        remove: removeTeamPetState,
        upsert: upsertPetState,
      },
      log: (level, message, fields) =>
        level === "error"
          ? logError("teams", message, fields)
          : level === "warn"
            ? warn("teams", message, fields)
            : info("teams", message, fields),
    });
    teamService.subscribeToEnrollmentPreview(() => {
      // Reuse the existing route event so an already-running Control Center
      // refetches the authoritative preview instead of retaining its initial
      // pending snapshot with null identity and expiry.
      openControlCenterWindow("teams");
    });
    managerCheckInService = initializeManagerCheckInService({
      teamStateStore: teamService.stateStore,
      credentialStore: teamService.credentialStore,
      apiClient: teamsApiClient,
      stateOptions: { userDataPath: app.getPath("userData") },
      offerWeeklyCheckIn: (offer, onPresented) => presentManagerCheckInOffer(
        offer,
        () => openDefaultPetManagerCheckIn(),
        onPresented,
      ),
      log: (level, message, fields) => {
        if (level === "error") {
          logError("teams", message, fields);
        } else if (level === "warn") {
          warn("teams", message, fields);
        } else {
          info("teams", message, fields);
        }
      },
    });
    managerCheckInService.subscribe((snapshot) => {
      broadcastDefaultPetManagerCheckInSnapshot(snapshot);
      broadcastManagerCheckInsRefresh();
    });
    powerMonitorScope.addListener(powerMonitor, "resume", () => {
      void teamService?.syncNow().catch(() => undefined);
      void managerCheckInService?.syncNow().catch(() => undefined);
    });
    const startupTeamLink = findTeamEnrollmentLink(process.argv);
    if (startupTeamLink) {
      teamService.handleDeepLink(
        `openpets://teams/enroll?intent=${encodeURIComponent(startupTeamLink.intentId)}`,
      );
      openControlCenterWindow("teams");
    }
    if (pendingTeamEnrollmentLink) {
      teamService.handleDeepLink(pendingTeamEnrollmentLink);
      pendingTeamEnrollmentLink = null;
      openControlCenterWindow("teams");
    }
    petInstallLinkHandler = createDesktopPetInstallLinkHandler();
    const startupPetInstallLink = pendingPetInstallLink ?? findPetInstallLink(process.argv);
    pendingPetInstallLink = null;
    if (startupPetInstallLink) {
      handlePetInstallLink(petInstallLinkHandler, startupPetInstallLink);
    }
    studioAuthHandlerReady = true;
    const startupStudioAuthLink = pendingStudioAuthLink ?? findStudioAuthLink(process.argv);
    pendingStudioAuthLink = null;
    if (startupStudioAuthLink) {
      void handleStudioAuthDeepLink(startupStudioAuthLink);
    }
    const startupStudioBillingLink = pendingStudioBillingLink ?? findStudioBillingLink(process.argv);
    pendingStudioBillingLink = null;
    if (startupStudioBillingLink) {
      void handleStudioBillingDeepLink(startupStudioBillingLink);
    }
    // Wall-clock schedules (daily/cron/at) re-arm deterministically after sleep.
    powerMonitorScope.addListener(powerMonitor, "resume", () => pluginService.runtime.resyncSchedules());
    stopCompanionRuntime = startCompanionRuntime({
      getSnapshot: getCompanionSnapshot,
      subscribe: subscribeCompanions,
      sync: reconcileCompanionCarriers,
      dispose: disposeCompanionCarriers,
      isAway: isDefaultPetAwayForLan,
    });
    // Captures run unattended; a pet dozing off halfway would ruin the recording.
    if (!captureSessionDir) {
      petAutoSleep = createPetAutoSleep({
        isEnabled: () => getAppStateSnapshot().preferences.petFeelingsEnabled,
        getIdleSeconds: () => powerMonitor.getSystemIdleTime(),
        listPets: () => listCompanionCarriers().map(([, carrier]) => carrier.sleeper),
        setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
        clearTimeout: (timer) => clearTimeout(timer as NodeJS.Timeout),
        log: (message, fields) => info("pet.activities", message, fields),
      });
      petAutoSleep.start();
      // A capture profile has nobody to count days with either.
      stopUsageService = startUsageService({
        rootPath: getV5DomainRootPath(),
        getIdleSeconds: () => powerMonitor.getSystemIdleTime(),
        readPluginValue: (pluginId, key) => pluginService.readStoredValue(pluginId, key),
        readPluginConfig: (pluginId) => pluginService.stateStore.getRecord(pluginId)?.config ?? {},
      });
    }
    startLanController();
    try {
      await remoteControlService.start();
    } catch {
      warn("remote", "remote control listener unavailable");
    }
    refreshTrayMenu();
    const pluginStartup = (async () => {
      const service = pluginService;
      await service.start();
      await teamService?.start();
      await managerCheckInService?.start();
      const assistant = startPetAssistantHost(service, pluginCapabilities.secretsStore, {
        // App state is host-owned and synchronous; the service snapshots this
        // profile before each turn.
        compositionProvider: () => ({ personality: getAppStateSnapshot().preferences.personality }),
        providerOperations: pluginCapabilities.providerService,
        getConversationId: () => conversationStore.getConversationId(getCompanionSnapshot().primaryCompanionId),
        getArchive: conversationStore.getArchive,
      });
      startVoiceAssistantHost(pluginCapabilities.providerService, assistant, {
        isChatExpanded: isDefaultPetChatExpanded,
        isNativeRealtimeSelected: () => {
          const settings = getPluginPlatformSettings();
          const selected = settings.selections.text;
          return selected !== null && settings.profiles[selected]?.adapter === "openai-realtime";
        },
      });
      let assistantCompanionId = getCompanionSnapshot().primaryCompanionId;
      stopCompanionAssistantSelection = subscribeCompanions((snapshot) => {
        if (snapshot.primaryCompanionId === assistantCompanionId) return;
        assistantCompanionId = snapshot.primaryCompanionId;
        void selectPetAssistantConversation(conversationStore.getConversationId(assistantCompanionId))
          .catch((error: unknown) => logError("app", "companion conversation switch failed", error));
      });
      const persistedPaths = service.getLocalSourcePaths();
      for (const path of paths) {
        const result = await service.loadLocalPath(path, { autoApprove: true });
        if (!result.ok) logError("app", "dev plugin path load failed", new Error(result.error));
      }
      for (const path of persistedPaths.filter((path) => !paths.includes(path))) {
        const result = await service.loadLocalPath(path, { autoApprove: true });
        if (!result.ok) logError("app", "persisted local plugin load failed", new Error(result.error));
      }
      if (roots.length > 0) {
        const results = await service.loadLocalRoots(roots, { autoApprove: true, pruneStale: true });
        for (const result of results) if (!result.ok) logError("app", "dev plugin root load failed", new Error(`${result.path}: ${result.error}`));
      }
      const watchPaths = Array.from(new Set([...paths, ...service.getLocalSourcePaths()]));
      if (devPluginMode || watchPaths.length > 0) ensureDevPluginWatcher(watchPaths);
      broadcastPluginRecordsRefresh();
    })();
    pluginStartup.catch((error) => logError("app", "plugin service startup failed", error));
    if (captureSessionDir) {
      startCaptureSession({ sessionDir: captureSessionDir, pluginService, pluginCapabilities, pluginStartup });
    }
    startDesktopUpdateServices({
      pluginService,
      pluginStartup,
      deferredPetRefreshQueue,
    });
    info("app", "startup complete", { logFile: getLogFilePath(), openDefaultPetOnLaunch: shouldOpenDefaultPetOnLaunch() });
    const devRoute = app.isPackaged
      ? null
      : resolveDevControlCenterRoute(process.env.OPENPETS_DEV_ROUTE, false);
    if (devRoute?.kind === "invalid") {
      warn("ui", "ignored invalid OPENPETS_DEV_ROUTE", { value: devRoute.rawValue });
    } else if (devRoute?.kind === "route") {
      openControlCenterWindow(devRoute.route);
    } else if (devRoute?.kind === "target") {
      openControlCenterWindowTarget(devRoute.target);
    } else if (getV5DomainOrigin() === "fresh" && !isOnboardingCompleted()) {
      openControlCenterWindow("pets");
      completeOnboarding();
    }
    console.log("OpenPets desktop shell ready.");
  }).catch(async (error: unknown) => {
    releaseStartupInstallLock();
    logError("app", "startup failed", error);
    console.error("Failed to start OpenPets desktop shell.", error);
    const detail = error instanceof Error ? error.message : "The application could not initialize its data.";
    try {
      const result = await dialog.showMessageBox({
        type: "error",
        title: "OpenPets could not start",
        message: "OpenPets could not start",
        detail: `${detail}\n\nYour data folder and logs are preserved so nothing is lost.`,
        buttons: ["Quit", "Open Data Folder", "Open Logs"],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      if (result.response === 1) {
        await shell.openPath(app.getPath("userData"));
      } else if (result.response === 2) {
        const logFile = getLogFilePath();
        if (logFile) {
          shell.showItemInFolder(logFile);
        } else {
          await shell.openPath(app.getPath("userData"));
        }
      }
    } catch {
      dialog.showErrorBox("OpenPets could not start", detail);
    }
    app.quit();
  });
}

function parseDevPluginEnv(value: string | undefined): string[] {
  if (!value) return [];
  return value.split(delimiter).map((item) => item.trim()).filter(Boolean).map((item) => resolve(item));
}

function resolveBundledOfficialPluginRoots(): string[] {
  const candidates = [join(process.resourcesPath, "plugins", "official"), resolve(process.cwd(), "plugins", "official"), resolve(app.getAppPath(), "..", "..", "plugins", "official")];
  return Array.from(new Set(candidates.filter((candidate) => existsSync(candidate))));
}

function writePluginRuntimeLog(level: "debug" | "info" | "warn" | "error", message: string, fields?: Record<string, unknown>): void {
  if (level === "error") logError("plugin", message, fields);
  else if (level === "info") info("plugin", message, fields);
  else if (level === "warn") warn("plugin", message, fields);
  else debug("plugin", message, fields);
}

function getRemoteStatusSnapshot(): RemoteStatusSnapshot {
  const state = getAppStateSnapshot();
  const configuredDefault = state.pets.installed.find((pet) => pet.id === state.preferences.defaultPetId);
  const defaultPet = configuredDefault && !configuredDefault.broken ? configuredDefault : state.pets.installed.find((pet) => pet.builtIn) ?? state.pets.installed[0];
  return {
    ok: true,
    appRunning: true,
    protocolVersion: openPetsRemoteVersion,
    defaultPet: {
      id: defaultPet?.id ?? builtInPet.id,
      builtIn: defaultPet?.builtIn === true,
      broken: defaultPet?.broken === true,
    },
    paused: getDefaultPetPaused(),
    defaultPetVisible: isDefaultPetVisible(),
    openDefaultPetOnLaunch: state.preferences.openDefaultPetOnLaunch,
    speechBubblesEnabled: state.preferences.speechBubblesEnabled,
  };
}

function createDesktopPetInstallLinkHandler(): PetInstallLinkHandler {
  return createPetInstallLinkHandler({
    confirmInstall: async ({ title, message, detail }) => {
      const result = await dialog.showMessageBox({
        type: "question",
        title,
        message,
        detail,
        buttons: ["Install", "Cancel"],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      });
      return result.response === 0;
    },
    installFromZipUrl: (zipUrl) => installAndWelcomePet(() => installPetFromZipUrlWithResult(zipUrl, {
      maxBytes: petInstallLinkMaxZipBytes,
      validateUrl: assertPetInstallZipUrl,
      studioProjectId: studioProjectIdFromDownloadUrl(zipUrl, marketplaceOrigin()),
    })),
    onInstalled: () => {
      // Same follow-up as a Control Center ZIP import, then reveal the Pets view.
      refreshDefaultPetContent();
      syncPinnedPets();
      broadcastDashboardRefresh();
      openControlCenterWindow("pets");
    },
    showError: async ({ title, message, detail }) => {
      await dialog.showMessageBox({
        type: "error",
        title,
        message,
        detail,
        buttons: ["OK"],
        noLink: true,
      });
    },
    log: (level, message, fields) => {
      if (level === "error") {
        logError("pet.install", message, fields);
      } else if (level === "warn") {
        warn("pet.install", message, fields);
      } else {
        info("pet.install", message, fields);
      }
    },
  });
}

function handlePetInstallLink(handler: PetInstallLinkHandler, link: PetInstallLinkParseResult): void {
  void handler.handle(link).catch((error: unknown) => {
    logError("pet.install", "pet install link handling failed", {
      reason: error instanceof Error ? error.message.slice(0, 200) : "unknown",
    });
  });
}
