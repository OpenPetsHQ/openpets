import { app } from "electron";

import {
  broadcastPluginRecordsRefresh,
  broadcastUpdateSnapshot,
  broadcastUpdateStatusChanged,
  isPluginInspectedInControlCenter,
} from "../control-center/control-center-window.js";
import { openFreshCatalogV3LookupSession, resetCatalogRemoteCache } from "../pets/catalog.js";
import { updateCatalogPet } from "../pets/pet-installation.js";
import { isPluginSessionOverlayActive } from "../pets/pet-session-overlay.js";
import { hasOpenPluginCommandForm } from "../pets/pet-window-context-menu.js";
import type { PluginService } from "../plugins/plugin-service.js";
import { isPluginVoiceActive } from "../plugins/plugin-voice.js";
import { debug, info, warn } from "../shared/logger.js";
import { getAppStateSnapshot, getV5DomainRootPath } from "../state/state-store.js";
import { initializeAppUpdater } from "../updates/app-updater.js";
import { checkAndApplyPetUpdates, type PetAutoUpdaterDependencies } from "../updates/pet-auto-updater.js";
import { getPreviewUpdateStatus, getUpdateStatus, loadUpdateReleaseManifest } from "../updates/update-checker.js";
import { initializeUpdateCoordinator } from "../updates/update-coordinator.js";
import { UpdateStateStore } from "../updates/update-state-store.js";
import { prepareForAppUpdateRestart, setHasDownloadedAppUpdate } from "./lifecycle.js";
import { refreshTrayMenu } from "./tray.js";

function logUpdateMessage(level: "debug" | "info" | "warn", message: string, fields?: Record<string, unknown>): void {
  if (level === "warn") {
    warn("update", message, fields);
  } else if (level === "info") {
    info("update", message, fields);
  } else {
    debug("update", message, fields);
  }
}

function createPetUpdatePorts(
  reason: "background-update" | "install",
  isDeferred: (petId: string) => boolean,
): PetAutoUpdaterDependencies {
  let activeSession: Awaited<ReturnType<typeof openFreshCatalogV3LookupSession>> | null = null;
  const ensureSession = async () => {
    if (!activeSession) {
      activeSession = await openFreshCatalogV3LookupSession();
    }
    return activeSession;
  };
  return {
    currentAppVersion: app.getVersion(),
    getInstalledPets: () => getAppStateSnapshot().pets.installed,
    fetchFreshCatalogIndex: async () => (await ensureSession()).index,
    lookupCatalogPetsByIds: async (petIds) => (await ensureSession()).lookupPets(petIds),
    applyPetUpdate: async (petId, catalogPet) => {
      await updateCatalogPet(petId, { catalogPet, reason });
      return { deferred: isDeferred(petId) };
    },
    onCatalogRefreshed: () => {
      resetCatalogRemoteCache();
    },
    log: logUpdateMessage,
  };
}

/** Initialize app, plugin, and pet update services and start periodic update coordination. */
export function startDesktopUpdateServices(options: {
  readonly pluginService: PluginService;
  readonly pluginStartup: Promise<void>;
  readonly deferredPetRefreshQueue: { hasPending(petId: string): boolean };
}): void {
  const { pluginService, pluginStartup, deferredPetRefreshQueue } = options;
  const updateStateStore = new UpdateStateStore({
    domainRootPath: getV5DomainRootPath(),
    onWarn: (message, fields) => warn("update", message, fields),
  });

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
      updateCoordinator?.replaceAppLane(appSnapshot, { throttle });
    },
    log: logUpdateMessage,
  });

  pluginService.setPluginBusyPredicate((pluginId) => {
    return isPluginSessionOverlayActive(pluginId)
      || isPluginVoiceActive(pluginId)
      || hasOpenPluginCommandForm(pluginId)
      || isPluginInspectedInControlCenter(pluginId);
  });
  pluginService.setOnOverlayReverted((pluginId, failedVersion, reason) => {
    updateCoordinator.recordLaneFailure("plugins", pluginId, failedVersion, reason);
  });
  pluginService.setOnCatalogStateChanged((pluginId) => {
    updateCoordinator.clearLaneFailure("plugins", pluginId);
    updateCoordinator.updatePluginLane(pluginService.getPluginUpdateLaneSummary());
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
    runPetCheck: async (context) => checkAndApplyPetUpdates(
      context,
      createPetUpdatePorts("background-update", (petId) => deferredPetRefreshQueue.hasPending(petId)),
    ),
    runPetApply: async (context) => checkAndApplyPetUpdates(
      context,
      createPetUpdatePorts("install", () => false),
      { forceApply: true },
    ),
    log: logUpdateMessage,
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
}
