import { app } from "electron";
import { closeAllAgentPets } from "../pets/agent-pet-controller.js";
import { disposeCompanionCarriers } from "../pets/companion-carriers.js";
import { flushPendingAppStateSync } from "../state/state-store.js";
import { drainLogs, info, warn } from "../shared/logger.js";
import { cleanupAllMotionSnapshots } from "../pets/pet-motion-snapshot.js";
import { stopLocalIpcServer } from "../ipc/local-ipc.js";
import { stopLanController } from "../lan/lan-controller.js";
import { stopRemoteControlService } from "../ipc/remote-control-service.js";
import { closeAllLanVisitingPets } from "../lan/lan-pet-controller.js";
import { stopPluginService } from "../plugins/plugin-service.js";
import { stopPluginEventSources } from "../plugins/plugin-events-source.js";
import { stopDeliverySystem } from "../plugins/plugin-delivery.js";
import { stopPetAssistantHost } from "../assistant/pet-assistant-host.js";
import { stopVoiceAssistantHost } from "../voice/voice-assistant-host.js";
import { shutdownPluginVoice } from "../plugins/plugin-voice.js";
import { parseTeamEnrollmentLink, type TeamEnrollmentLink } from "../teams/team-protocol.js";
import { findPetInstallLink, parsePetInstallLink, type PetInstallLinkParseResult } from "../pets/pet-install-link-protocol.js";
import { findStudioAuthLink, parseStudioAuthLink, type StudioAuthLinkParseResult } from "../studio/studio-auth-link-protocol.js";
import { findStudioBillingLink, parseStudioBillingLink, type StudioBillingLinkParseResult } from "../studio/studio-billing-link-protocol.js";
import { focusOpenTaskWindows } from "../control-center/control-center-window.js";
import { shutdownAllGlobalShortcuts } from "./global-shortcut-service.js";
import { stopUpdateCoordinator } from "../updates/update-coordinator.js";

let intentionalQuit = false;
let cleanupStarted = false;
let cleanupFinished = false;
let cleanupPromise: Promise<void> | null = null;
let installedLifecycleOptions: AppLifecycleOptions = {};
let hasDownloadedAppUpdate = false;
let hardExitTimer: NodeJS.Timeout | null = null;
const forcedExitDrainMs = 250;
const appUpdateTeardownTimeoutMs = 5_000;

export type AppLifecycleOptions = {
  readonly onTeamEnrollmentLink?: (link: TeamEnrollmentLink) => void;
  readonly onPetInstallLink?: (link: PetInstallLinkParseResult) => void;
  readonly onStudioAuthLink?: (link: StudioAuthLinkParseResult) => void;
  readonly onStudioBillingLink?: (link: StudioBillingLinkParseResult) => void;
  readonly stopManagerCheckIns?: () => Promise<void>;
  readonly stopTeams?: () => Promise<void>;
  readonly stopPetDisplayCoordinator?: () => void;
  readonly disposeHostPorts?: () => void;
};

export function installAppLifecycle(options: AppLifecycleOptions = {}): void {
  installedLifecycleOptions = options;
  app.on("open-url", (event, url) => {
    event.preventDefault();
    const link = parseTeamEnrollmentLink(url);
    if (link) {
      options.onTeamEnrollmentLink?.(link);
      return;
    }
    const petInstallLink = parsePetInstallLink(url);
    if (petInstallLink) {
      options.onPetInstallLink?.(petInstallLink);
      return;
    }
    const studioAuthLink = parseStudioAuthLink(url);
    if (studioAuthLink) {
      options.onStudioAuthLink?.(studioAuthLink);
      return;
    }
    const studioBillingLink = parseStudioBillingLink(url);
    if (studioBillingLink) {
      options.onStudioBillingLink?.(studioBillingLink);
    }
  });
  app.on("second-instance", (_event, commandLine) => {
    info("app", "second instance requested");
    console.log("Second OpenPets launch requested; keeping existing instance.");
    focusOpenTaskWindows();
    const value = commandLine
      .map((item) => parseTeamEnrollmentLink(item))
      .find((item): item is TeamEnrollmentLink => Boolean(item));
    if (value) {
      options.onTeamEnrollmentLink?.(value);
      return;
    }
    const petInstallLink = findPetInstallLink(commandLine);
    if (petInstallLink) {
      options.onPetInstallLink?.(petInstallLink);
      return;
    }
    const studioAuthLink = findStudioAuthLink(commandLine);
    if (studioAuthLink) {
      options.onStudioAuthLink?.(studioAuthLink);
      return;
    }
    const studioBillingLink = findStudioBillingLink(commandLine);
    if (studioBillingLink) {
      options.onStudioBillingLink?.(studioBillingLink);
    }
  });

  app.on("window-all-closed", () => {
    if (!intentionalQuit) {
      info("app", "all task windows closed; tray app kept alive");
      console.log("All OpenPets task windows closed; keeping tray app running.");
    }
  });

  app.on("activate", () => {
    info("app", "activate event");
    console.log("OpenPets activate event received; not opening a dashboard window.");
  });

  app.on("before-quit", (event) => {
    if (cleanupFinished) return;
    event.preventDefault();
    if (cleanupStarted) return;
    cleanupStarted = true;
    intentionalQuit = true;
    info("app", "before quit cleanup begin", { hasDownloadedAppUpdate });
    if (!hasDownloadedAppUpdate) {
      scheduleHardExitFallback("before-quit");
    }
    const teardown = hasDownloadedAppUpdate
      ? runBoundedShutdownCleanup("before-quit-app-update")
      : runShutdownCleanup(installedLifecycleOptions);
    void teardown.finally(() => {
      cleanupFinished = true;
      app.quit();
    });
  });
}

export function setHasDownloadedAppUpdate(ready: boolean): void {
  hasDownloadedAppUpdate = ready;
  if (ready && hardExitTimer) {
    clearTimeout(hardExitTimer);
    hardExitTimer = null;
  }
}

/**
 * Complete async shutdown cleanup cleanly before `autoUpdater.quitAndInstall()`
 * so `before-quit` does not intercept the installer handoff or trigger `app.exit(0)`.
 */
export async function prepareForAppUpdateRestart(): Promise<void> {
  intentionalQuit = true;
  if (hardExitTimer) {
    clearTimeout(hardExitTimer);
    hardExitTimer = null;
  }
  if (cleanupFinished) {
    return;
  }
  cleanupStarted = true;
  info("app", "preparing teardown for app update restart");
  await runBoundedShutdownCleanup("app-update-restart");
  cleanupFinished = true;
}

async function runBoundedShutdownCleanup(reason: string): Promise<void> {
  let timeoutHandle: NodeJS.Timeout | null = null;
  await Promise.race([
    runShutdownCleanup(installedLifecycleOptions),
    new Promise<void>((resolve) => {
      timeoutHandle = setTimeout(() => {
        warn("app", "bounded shutdown cleanup timed out; proceeding with quit", { reason });
        resolve();
      }, appUpdateTeardownTimeoutMs);
    }),
  ]).finally(() => {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  });
}

export function quitOpenPets(): void {
  intentionalQuit = true;
  info("app", "quit requested", { hasDownloadedAppUpdate });
  if (!hasDownloadedAppUpdate) {
    scheduleHardExitFallback("quit-requested");
  }
  app.quit();
}

function runShutdownCleanup(options: AppLifecycleOptions): Promise<void> {
  if (cleanupPromise) {
    return cleanupPromise;
  }
  cleanupPromise = (async () => {
    options.stopPetDisplayCoordinator?.();
    stopUpdateCoordinator();
    shutdownAllGlobalShortcuts();
    await stopVoiceAssistantHost().catch(() => undefined);
    await stopPetAssistantHost().catch(() => undefined);
    await shutdownPluginVoice().catch(() => undefined);
    await options.stopManagerCheckIns?.().catch(() => undefined);
    await options.stopTeams?.().catch(() => undefined);
    await stopPluginService().catch(() => undefined);
    stopPluginEventSources();
    stopDeliverySystem();
    await stopRemoteControlService().catch(() => undefined);
    stopLocalIpcServer();
    stopLanController();
    closeAllLanVisitingPets();
    closeAllAgentPets();
    disposeCompanionCarriers();
    await cleanupAllMotionSnapshots().catch((error: unknown) => {
      warn("pet.window", "motion snapshot cleanup failed", { error: String(error) });
    });
    options.disposeHostPorts?.();
    flushPendingAppStateSync();
    await drainLogs();
  })();
  return cleanupPromise;
}

function scheduleHardExitFallback(reason: string): void {
  if (hardExitTimer) return;
  hardExitTimer = setTimeout(() => {
    info("app", "hard exit fallback", { reason });
    // A stuck disk must not keep the app alive, so the exit does not depend on the drain.
    const exit = () => app.exit(0);
    setTimeout(exit, forcedExitDrainMs);
    void drainLogs().then(exit);
  }, 2_000);
  hardExitTimer.unref?.();
}
