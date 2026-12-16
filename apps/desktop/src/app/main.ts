import { app, dialog, globalShortcut, powerMonitor, protocol, screen, shell, type Display } from "electron";
import { builtInPet } from "../pets/built-in-pet.js";
import { existsSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";

import { completeOnboarding, getPetBounciness, getPetGravityEnabled, isOnboardingCompleted, updatePreferences } from "../state/preferences-state.js";
import { getAppStateSnapshot, getV5DomainOrigin, getV5DomainRootPath, initializeAppState, releaseStartupInstallLock } from "../state/state-store.js";
import { getCompanionSnapshot, subscribeCompanions } from "../state/companions-state.js";
import { installTeamPetState, refreshInstalledPetAvailability, removeTeamPetState, upsertPetState } from "../state/installed-pets-state.js";
import { createAppIcon } from "./assets.js";
import { summarizeLegacyCodexV2MigrationSkips } from "../pets/codex-pet-migration.js";
import { migrateLegacyCodexV2ImportsAtStartup } from "../pets/codex-pets.js";
import { recoverPetInstallTransactions } from "../pets/pet-install-transaction.js";
import { getPetsRoot } from "../pets/pet-paths.js";
import { ensureBuiltInPetInstalled } from "../pets/built-in-pet-installation.js";
import { setMotionWindowHooks } from "../pets/pet-motion-engine.js";
import { startRoamingFullscreenTracking, setRoamingPhysicsPreferencesPort, stopRoamingFullscreenTracking } from "../pets/pet-roaming-controller.js";
import { isPetWindowThrown } from "../pets/pet-throw.js";
import { startPetFullscreenHiding, stopPetFullscreenHiding } from "../pets/pet-fullscreen-hiding.js";
import { subscribeFullscreenStatus } from "../platform/window-tracker.js";
import { shutdownPetFetch } from "../pets/pet-fetch.js";
import { setLocaleFromPreference } from "../i18n/index.js";
import { applyExternalPetReaction, applyExternalPetSay, getDefaultPetPaused, hideDefaultPet, isDefaultPetVisible, openDefaultPetManagerCheckIn, presentManagerCheckInOffer, reclampDefaultPetWindow, recoverDefaultPetMouseInterop, refreshDefaultPetContent, shouldOpenDefaultPetOnLaunch, showDefaultPet } from "../pets/default-pet-controller.js";
import { installAppLifecycle, prepareForAppUpdateRestart, setHasDownloadedAppUpdate } from "./lifecycle.js";
import { initializeLanController, isDefaultPetAwayForLan, startLanController } from "../lan/lan-controller.js";
import { debug, error as logError, getLogFilePath, info, initializeLogger, warn } from "../shared/logger.js";
import { dispatchPoolToggle, startLocalIpcServer } from "../ipc/local-ipc.js";
import { initializeRemoteControlService } from "../ipc/remote-control-service.js";
import { openPetsRemoteVersion, type RemoteStatusSnapshot } from "../ipc/remote-control-protocol.js";
import { startDevPluginWatcher } from "../plugins/plugin-dev-watcher.js";
import { createElectronPluginHostCapabilities } from "../plugins/plugin-host-capabilities.js";
import { defaultPluginPetApi } from "../plugins/plugin-pet-api.js";
import { publishPluginPetEvent } from "../plugins/plugin-events-source.js";
import { getPluginPlatformSettings, initializePluginPlatformSettings, isInQuietHours } from "../state/plugin-platform-settings.js";
import { maxUserSoundBytes, userSoundMimeByExtension } from "../plugins/plugin-user-sound-store.js";
import { defaultConfirmPermissions, defaultOpenDialog, defaultSoundOpenDialog } from "../plugins/plugin-dialogs.js";
import { ElectronPluginJsHost } from "../plugins/plugin-js-host.js";
import { initializePluginService } from "../plugins/plugin-service.js";
import { selectPetAssistantConversation, startPetAssistantHost } from "../assistant/pet-assistant-host.js";
import { createV5ConversationStore } from "../assistant/v5-conversation-store.js";
import {
  endVoiceAssistant,
  getVoiceAssistantSnapshot,
  interruptVoiceAssistant,
  muteVoiceAssistant,
  onVoiceAssistantEvent,
  retryVoiceAssistant,
  startVoiceAssistant,
  startVoiceAssistantHost,
  toggleVoiceAssistant,
  unmuteVoiceAssistant,
} from "../voice/voice-assistant-host.js";
import { createAppTray, refreshTrayMenu } from "./tray.js";
import { initializeAppUpdater } from "../updates/app-updater.js";
import { getPreviewUpdateStatus, getUpdateStatus, loadUpdateReleaseManifest } from "../updates/update-checker.js";
import { getActiveSessionOverlayWebContentsId, isPluginSessionOverlayActive, setSessionOverlayAudioPolicy, subscribeSessionOverlayClosed } from "../pets/pet-session-overlay.js";
import { isPluginVoiceActive } from "../plugins/plugin-voice.js";
import { hasOpenPluginCommandForm, installPetContextMenu } from "../pets/pet-window-context-menu.js";
import {
  bindPetCarrierSurface,
  broadcastDefaultPetManagerCheckInSnapshot,
  getCarrierChatPanelHeight,
  getCarrierPanelState,
  installDefaultPetChatIpcHandlers,
  isDefaultPetChatCompactOpen,
  isDefaultPetChatExpanded,
  setDefaultPetChatCompactOpen,
  setDefaultPetChatVoiceBridge,
  subscribeDefaultPetPanelCollapse,
} from "../pets/default-pet-chat.js";
import { isPetWindowDragging, subscribePetWindowDragEnd } from "../pets/pet-window-interaction.js";
import { borrowCompanionForPet, getCompanionCarrierWindowForPetId } from "../pets/companion-carriers.js";
import { setCompanionPetEventPublisher } from "../pets/companion-carrier.js";
import { openFreshCatalogV3LookupSession, resetCatalogRemoteCache } from "../pets/catalog.js";
import { createDeferredPetRefreshQueue } from "../updates/pet-update-policy.js";
import { checkAndApplyPetUpdates } from "../updates/pet-auto-updater.js";
import { getUpdateCoordinator, initializeUpdateCoordinator } from "../updates/update-coordinator.js";
import { UpdateStateStore } from "../updates/update-state-store.js";
import { openExternalUrl } from "../platform/external-url-opener.js";
import {
  broadcastCompanionsRefresh,
  broadcastDashboardRefresh,
  broadcastManagerCheckInsRefresh,
  broadcastPetInstallProgress,
  broadcastPetsRefresh,
  broadcastPluginOverviewChanged,
  broadcastPluginRecordsRefresh,
  broadcastProvidersRefresh,
  broadcastUpdateSnapshot,
  broadcastUpdateStatusChanged,
  isPluginInspectedInControlCenter,
  openControlCenterWindow,
  openControlCenterWindowTarget,
} from "../control-center/control-center-window.js";
import { handleStudioAuthDeepLink, installInternalUiHandlers } from "../control-center/control-center-ipc.js";
import { installInternalUiProtocol } from "../control-center/control-center-protocols.js";
import { setAgentSetupTestReactionHandler } from "../integrations/agent-setup.js";
import { setPetPoolToggleHandler } from "./preferences-coordinator.js";
import { registerShellUiPort } from "../shared/shell-ui-port.js";
import { sessionMediaScheme } from "../pets/session-media-cache.js";
import { initializeGlobalShortcut } from "./global-shortcut-service.js";
import { createLifecycleScope } from "../shared/lifecycle-registry.js";
import { initializeTeamService, type TeamService } from "../teams/team-service.js";
import { TeamApiClient } from "../teams/team-api-client.js";
import { initializeManagerCheckInService, type ManagerCheckInService } from "../teams/manager-check-in-service.js";
import { findTeamEnrollmentLink } from "../teams/team-protocol.js";
import { assertPetInstallZipUrl, findPetInstallLink, type PetInstallLinkParseResult } from "../pets/pet-install-link-protocol.js";
import { findStudioAuthLink, type StudioAuthLinkParseResult } from "../studio/studio-auth-link-protocol.js";
import { createPetInstallLinkHandler, type PetInstallLinkHandler } from "../pets/pet-install-link-handler.js";
import { installPetFromZipUrlWithResult, setPetInstallationChangeHandler, setPetInstallProgressHandler, updateCatalogPet } from "../pets/pet-installation.js";
import { resolveDevControlCenterRoute } from "../control-center/control-center-route.js";
import { getSharedVoiceDeviceService } from "../voice/voice-device-service.js";
import { enumerateTrustedVoiceDevices, probeTrustedVoiceOutput } from "../voice/voice-device-electron.js";
import { invalidateDisplayCache } from "../platform/display.js";
import { reclampAgentPetWindows, refreshAgentPetContent } from "../pets/agent-pet-controller.js";
import { reclampLanVisitingPetWindows, refreshAllLanVisitingPets, refreshLanVisitingPetsForPetId } from "../lan/lan-pet-controller.js";
import { reclampPinnedPetWindows, refreshPinnedPetContent, syncPinnedPets } from "../pets/pinned-pet-controller.js";
import { PetDisplayCoordinator } from "../pets/pet-display-coordinator.js";
import { prepareCaptureSessionBeforeReady, resolveCaptureSessionDir, startCaptureSession } from "./capture-session.js";
import { readOzonePlatformSwitch } from "../platform/startup-backend-policy.js";
import { removePetActivitiesForPet, resetPetActivitiesForPet, startPetActivities, stopPetActivities, suspendPetActivities } from "../pets/pet-activities.js";
import { markOutfitRefresh, setPetWindowContextMenuInstaller, setPetWindowSurfacePort, suspendPetBodies } from "../pets/pet-window.js";
import { setPetWardrobeChangeHandler } from "../pets/pet-wardrobe.js";
import { refreshPetWindowsForPetId, registerPetRefresher } from "../pets/pet-window-refresh.js";
import { startCompanionRuntime } from "../pets/companion-runtime.js";
import { disposeCompanionCarriers, reconcileCompanionCarriers } from "../pets/companion-carriers.js";

let teamService: TeamService | null = null;
let managerCheckInService: ManagerCheckInService | null = null;
let pendingTeamEnrollmentLink: string | null = null;
let petInstallLinkHandler: PetInstallLinkHandler | null = null;
let pendingPetInstallLink: PetInstallLinkParseResult | null = null;
let studioAuthHandlerReady = false;
let pendingStudioAuthLink: StudioAuthLinkParseResult | null = null;
/** Pet Studio "Add to OpenPets" downloads are small two-file packs. */
const petInstallLinkMaxZipBytes = 25 * 1024 * 1024;
let petDisplayCoordinator: PetDisplayCoordinator<Display> | null = null;
let stopCompanionRuntime: (() => void) | null = null;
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
    hostPortDisposers.push(
      setMotionWindowHooks({
        isDragging: isPetWindowDragging,
        isThrown: isPetWindowThrown,
        screen,
      }),
      setRoamingPhysicsPreferencesPort({
        getGravityEnabled: getPetGravityEnabled,
        getBounciness: getPetBounciness,
      }),
      setPetWindowSurfacePort({
        bindCarrierSurface: bindPetCarrierSurface,
        getCarrierPanelState,
        getCarrierChatPanelHeight,
      }),
      setPetWindowContextMenuInstaller(installPetContextMenu),
      registerPetRefresher("default", {
        refreshAll: () => refreshDefaultPetContent(),
        refreshForPetId: (petId) => {
          if (petId === getAppStateSnapshot().preferences.defaultPetId) {
            refreshDefaultPetContent();
          }
        },
      }),
      registerPetRefresher("agent", {
        refreshAll: () => refreshAgentPetContent(),
        refreshForPetId: (petId) => refreshAgentPetContent(petId),
      }),
      registerPetRefresher("lan", {
        refreshAll: () => refreshAllLanVisitingPets(),
        refreshForPetId: (petId) => refreshLanVisitingPetsForPetId(petId),
      }),
      registerPetRefresher("pinned", {
        refreshAll: () => refreshPinnedPetContent(),
        refreshForPetId: (petId) => refreshPinnedPetContent(petId),
      }),
      registerShellUiPort({
        refreshTrayMenu,
        broadcastDashboardRefresh,
        broadcastPetsRefresh,
        broadcastCompanionsRefresh,
        broadcastPluginRecordsRefresh,
        broadcastProvidersRefresh,
        openControlCenterWindow,
        openControlCenterWindowTarget,
      }),
      setPetPoolToggleHandler(dispatchPoolToggle),
      setCompanionPetEventPublisher(publishPluginPetEvent),
      setSessionOverlayAudioPolicy({
        isAudioAllowed: () => getPluginPlatformSettings().allowPluginAudio && !isInQuietHours(),
        maxSoundBytes: maxUserSoundBytes,
        soundMimeByExtension: userSoundMimeByExtension,
      }),
    );
    let activeAgentSetupTestBorrow: { readonly release: () => void; readonly timer: NodeJS.Timeout } | null = null;
    const clearAgentSetupTestBorrow = (): void => {
      if (!activeAgentSetupTestBorrow) return;
      const previous = activeAgentSetupTestBorrow;
      activeAgentSetupTestBorrow = null;
      clearTimeout(previous.timer);
      previous.release();
    };
    hostPortDisposers.push(
      clearAgentSetupTestBorrow,
      setAgentSetupTestReactionHandler(async (selectedPetId) => {
        const state = getAppStateSnapshot();
        const message = "Ready to react while your coding agent works!";
        if (!selectedPetId || selectedPetId === state.preferences.defaultPetId) {
          const result = applyExternalPetSay(message, "waving");
          if (result.shown || result.reason === "disabled") {
            return { ok: true, action: "test-reaction", message: "Sent a test reaction to your pet.", changed: false };
          }
          return {
            ok: false,
            action: "test-reaction",
            message: result.reason === "paused"
              ? "Your pet is paused. Resume it from the tray or Companions page, then try again."
              : "Your pet is currently hidden. Show a pet on your desktop, then try again.",
            changed: false,
          };
        }

        clearAgentSetupTestBorrow();
        const borrow = borrowCompanionForPet(selectedPetId);
        if (!borrow) {
          return { ok: false, action: "test-reaction", message: "Selected pet is unavailable on the desktop.", changed: false };
        }
        const result = borrow.carrier.applyExternalPetSay(message, "waving");
        if (!result.shown && result.reason !== "disabled") {
          borrow.release();
          return {
            ok: false,
            action: "test-reaction",
            message: result.reason === "paused"
              ? "Selected pet is paused. Resume it first, then try again."
              : "Selected pet could not be shown.",
            changed: false,
          };
        }
        const timer = setTimeout(() => {
          clearAgentSetupTestBorrow();
        }, 4_500);
        timer.unref?.();
        activeAgentSetupTestBorrow = { release: borrow.release, timer };
        return { ok: true, action: "test-reaction", message: "Sent a test reaction to the selected pet.", changed: false };
      }),
    );
    const conversationStore = createV5ConversationStore({
      rootPath: getV5DomainRootPath(),
      onDiagnostic: (message, fields) => warn("app", message, fields),
    });
    startPetActivities();
    setPetWardrobeChangeHandler((petId, reason, retry) => {
      markOutfitRefresh(petId, reason, retry);
      refreshPetWindowsForPetId(petId, `outfit-${reason}`);
    });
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
      isDefaultPetAway: isDefaultPetAwayForLan,
      applyReaction: (reaction) => ({ shown: applyExternalPetReaction(reaction).shown }),
      applySay: (message, reaction) => ({ shown: applyExternalPetSay(message, reaction).shown }),
      log: (message) => info("remote", message),
    });
    installInternalUiProtocol();
    installInternalUiHandlers();
    hostPortDisposers.push(setDefaultPetChatVoiceBridge({
      getSnapshot: getVoiceAssistantSnapshot,
      start: startVoiceAssistant,
      toggle: toggleVoiceAssistant,
      retry: retryVoiceAssistant,
      mute: muteVoiceAssistant,
      unmute: unmuteVoiceAssistant,
      interrupt: interruptVoiceAssistant,
      end: endVoiceAssistant,
      onEvent: onVoiceAssistantEvent,
    }));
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
    // Wall-clock schedules (daily/cron/at) re-arm deterministically after sleep.
    powerMonitorScope.addListener(powerMonitor, "resume", () => pluginService.runtime.resyncSchedules());
    stopCompanionRuntime = startCompanionRuntime({
      getSnapshot: getCompanionSnapshot,
      subscribe: subscribeCompanions,
      sync: reconcileCompanionCarriers,
      dispose: disposeCompanionCarriers,
      isAway: isDefaultPetAwayForLan,
    });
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
    const updateStateStore = new UpdateStateStore({
      domainRootPath: getV5DomainRootPath(),
      onWarn: (message, fields) => warn("update", message, fields),
    });
    const updateLog = (level: "debug" | "info" | "warn", message: string, fields?: Record<string, unknown>) => {
      if (level === "warn") {
        warn("update", message, fields);
      } else if (level === "info") {
        info("update", message, fields);
      } else {
        debug("update", message, fields);
      }
    };
    const appUpdater = initializeAppUpdater({
      currentVersion: app.getVersion(),
      repository: process.env.OPENPETS_GITHUB_REPOSITORY || "OpenPetsHQ/openpets",
      isPackaged: app.isPackaged,
      platform: process.platform,
      isWindowsStore: process.windowsStore === true,
      resourcesPath: process.resourcesPath,
      executablePath: app.getPath("exe"),
      appImagePath: process.env.APPIMAGE,
      feedUrlOverride: process.env.OPENPETS_APP_UPDATE_URL,
      loadReleaseManifest: loadUpdateReleaseManifest,
      prepareForRestart: prepareForAppUpdateRestart,
      onDownloadedStateChange: setHasDownloadedAppUpdate,
      onStatusChange: (appSnapshot, throttle) => {
        getUpdateCoordinator()?.replaceAppLane(appSnapshot, { throttle });
      },
      log: updateLog,
    });
    pluginService.setPluginBusyPredicate((pluginId) => {
      return isPluginSessionOverlayActive(pluginId)
        || isPluginVoiceActive(pluginId)
        || hasOpenPluginCommandForm(pluginId)
        || isPluginInspectedInControlCenter(pluginId);
    });
    pluginService.setOnOverlayReverted((pluginId, failedVersion, reason) => {
      getUpdateCoordinator()?.recordLaneFailure("plugins", pluginId, failedVersion, reason);
    });
    pluginService.setOnCatalogStateChanged((pluginId) => {
      const coordinator = getUpdateCoordinator();
      if (!coordinator) return;
      coordinator.clearLaneFailure("plugins", pluginId);
      coordinator.updatePluginLane(pluginService.getPluginUpdateLaneSummary());
    });
    const updateCoordinator = initializeUpdateCoordinator({
      currentAppVersion: app.getVersion(),
      initialAppCapability: app.isPackaged ? "manual-fallback" : "dev-disabled",
      stateStore: updateStateStore,
      getPreferences: () => {
        const preferences = getAppStateSnapshot().preferences;
        return {
          autoUpdateApp: preferences.autoUpdateApp,
          autoUpdatePlugins: preferences.autoUpdatePlugins,
          autoUpdatePets: preferences.autoUpdatePets,
          appUpdateChannel: preferences.appUpdateChannel,
        };
      },
      runAppCheck: async (context) => getPreviewUpdateStatus() ?? appUpdater.checkForUpdates(context),
      runPluginCheck: async (context) => {
        await pluginStartup.catch(() => undefined);
        const result = await pluginService.checkAndApplyPluginUpdates({
          manual: context.manual,
          autoUpdatePlugins: context.preferences.autoUpdatePlugins,
          shouldSkipBackoff: context.shouldSkipBackoff,
          recordFailure: context.recordFailure,
          clearFailure: context.clearFailure,
          now: context.now,
        });
        if (result.updatedCount > 0 || result.pendingApprovalIds.length > 0 || result.availableIds.length > 0) {
          broadcastPluginRecordsRefresh();
        }
        return result;
      },
      runPetCheck: async (context) => {
        let activeSession: Awaited<ReturnType<typeof openFreshCatalogV3LookupSession>> | null = null;
        return checkAndApplyPetUpdates(context, {
          currentAppVersion: app.getVersion(),
          getInstalledPets: () => getAppStateSnapshot().pets.installed,
          fetchFreshCatalogIndex: async () => {
            activeSession = await openFreshCatalogV3LookupSession();
            return activeSession.index;
          },
          lookupCatalogPetsByIds: async (petIds) => {
            if (!activeSession) {
              activeSession = await openFreshCatalogV3LookupSession();
            }
            return activeSession.lookupPets(petIds);
          },
          applyPetUpdate: async (petId, catalogPet) => {
            await updateCatalogPet(petId, { catalogPet, reason: "background-update" });
            return { deferred: deferredPetRefreshQueue.hasPending(petId) };
          },
          onCatalogRefreshed: () => {
            resetCatalogRemoteCache();
          },
          log: updateLog,
        });
      },
      runPetApply: async (context) => {
        let activeSession: Awaited<ReturnType<typeof openFreshCatalogV3LookupSession>> | null = null;
        return checkAndApplyPetUpdates(
          context,
          {
            currentAppVersion: app.getVersion(),
            getInstalledPets: () => getAppStateSnapshot().pets.installed,
            fetchFreshCatalogIndex: async () => {
              activeSession = await openFreshCatalogV3LookupSession();
              return activeSession.index;
            },
            lookupCatalogPetsByIds: async (petIds) => {
              if (!activeSession) {
                activeSession = await openFreshCatalogV3LookupSession();
              }
              return activeSession.lookupPets(petIds);
            },
            applyPetUpdate: async (petId, catalogPet) => {
              await updateCatalogPet(petId, { catalogPet, reason: "install" });
              return { deferred: false };
            },
            onCatalogRefreshed: () => {
              resetCatalogRemoteCache();
            },
            log: updateLog,
          },
          { forceApply: true },
        );
      },
      log: updateLog,
    });
    let previousAppUpdateState = updateCoordinator.getSnapshot().app.state;
    let previousDownloadPercent = updateCoordinator.getSnapshot().app.downloadPercent;
    let previousUpdateVersion = updateCoordinator.getSnapshot().app.latestVersion;
    updateCoordinator.subscribe((snapshot) => {
      broadcastUpdateSnapshot(snapshot);
      broadcastUpdateStatusChanged(getUpdateStatus());
      const stateChanged = snapshot.app.state !== previousAppUpdateState;
      const percentChanged = snapshot.app.state === "downloading"
        && snapshot.app.downloadPercent !== previousDownloadPercent;
      const versionChanged = snapshot.app.latestVersion !== previousUpdateVersion;
      if (stateChanged || percentChanged || versionChanged) {
        previousUpdateVersion = snapshot.app.latestVersion;
        previousAppUpdateState = snapshot.app.state;
        previousDownloadPercent = snapshot.app.downloadPercent;
        refreshTrayMenu();
      }
    });
    updateCoordinator.start();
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
    installFromZipUrl: (zipUrl) => installPetFromZipUrlWithResult(zipUrl, {
      maxBytes: petInstallLinkMaxZipBytes,
      validateUrl: assertPetInstallZipUrl,
    }),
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
