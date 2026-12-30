import { screen } from "electron";

import { setAgentSetupTestReactionHandler } from "../integrations/agent-setup.js";
import { setCompanionPetEventPublisher } from "../pets/companion-carrier.js";
import {
  applyExternalPetSay,
  borrowCompanionForPet,
  refreshDefaultPetContent,
  refreshPinnedPetContent,
} from "../pets/companion-carriers.js";
import {
  bindPetCarrierSurface,
  getCarrierChatPanelHeight,
  getCarrierPanelState,
  setDefaultPetChatVoiceBridge,
} from "../pets/default-pet-chat.js";
import { setMotionWindowHooks } from "../pets/pet-motion-engine.js";
import { beginPetStroll } from "../pets/pet-stroll.js";
import { setRoamingPhysicsPreferencesPort } from "../pets/pet-roaming-controller.js";
import { setSessionOverlayAudioPolicy } from "../pets/pet-session-overlay.js";
import { isPetWindowThrown } from "../pets/pet-throw.js";
import { installPetContextMenu } from "../pets/pet-window-context-menu.js";
import { isPetWindowDragging } from "../pets/pet-window-interaction.js";
import { registerPetRefresher } from "../pets/pet-window-refresh.js";
import { refreshAgentPetContent } from "../pets/agent-pet-controller.js";
import {
  refreshAllLanVisitingPets,
  refreshLanVisitingPetsForPetId,
} from "../lan/lan-pet-controller.js";
import { setPetWindowContextMenuInstaller, setPetWindowSurfacePort } from "../pets/pet-window.js";
import { publishPluginPetEvent } from "../plugins/plugin-events-source.js";
import { maxUserSoundBytes, userSoundMimeByExtension } from "../plugins/plugin-user-sound-store.js";
import { registerShellUiPort } from "../shared/shell-ui-port.js";
import { getPluginPlatformSettings, isInQuietHours } from "../state/plugin-platform-settings.js";
import { getPetBounciness, getPetGravityEnabled } from "../state/preferences-state.js";
import { getAppStateSnapshot } from "../state/state-store.js";
import {
  broadcastCompanionsRefresh,
  broadcastDashboardRefresh,
  broadcastPetsRefresh,
  broadcastPluginRecordsRefresh,
  broadcastProvidersRefresh,
  openControlCenterWindow,
  openControlCenterWindowTarget,
} from "../control-center/control-center-window.js";
import {
  endVoiceAssistant,
  getVoiceAssistantSnapshot,
  interruptVoiceAssistant,
  muteVoiceAssistant,
  onVoiceAssistantEvent,
  retryVoiceAssistant,
  startVoiceAssistant,
  toggleVoiceAssistant,
  unmuteVoiceAssistant,
} from "../voice/voice-assistant-host.js";
import { dispatchPoolToggle } from "../ipc/local-ipc.js";
import { setPetPoolToggleHandler } from "./preferences-coordinator.js";
import { refreshTrayMenu } from "./tray.js";

/** Wire host-owned runtime ports and test hooks into decoupled domain modules. */
export function registerDesktopHostPorts(): () => void {
  const disposers: Array<() => void> = [];
  let activeAgentSetupTestBorrow: { readonly release: () => void; readonly timer: NodeJS.Timeout } | null = null;
  const clearAgentSetupTestBorrow = (): void => {
    if (!activeAgentSetupTestBorrow) return;
    const previous = activeAgentSetupTestBorrow;
    activeAgentSetupTestBorrow = null;
    clearTimeout(previous.timer);
    previous.release();
  };

  disposers.push(
    setMotionWindowHooks({
      isDragging: isPetWindowDragging,
      isThrown: isPetWindowThrown,
      screen,
      beginStroll: beginPetStroll,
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

  return () => {
    while (disposers.length > 0) {
      disposers.pop()?.();
    }
  };
}

/** Connect in-pet chat voice controls to the desktop voice assistant host. */
export function registerDefaultPetChatVoicePort(): () => void {
  return setDefaultPetChatVoiceBridge({
    getSnapshot: getVoiceAssistantSnapshot,
    start: startVoiceAssistant,
    toggle: toggleVoiceAssistant,
    retry: retryVoiceAssistant,
    mute: muteVoiceAssistant,
    unmute: unmuteVoiceAssistant,
    interrupt: interruptVoiceAssistant,
    end: endVoiceAssistant,
    onEvent: onVoiceAssistantEvent,
  });
}
