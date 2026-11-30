import { Menu, Tray, type MenuItemConstructorOptions } from "electron";

import { getAppStateSnapshot, getCompanionSnapshot } from "./app-state.js";
import { createTrayIcon } from "./assets.js";
import { hideDefaultPet, isDefaultPetVisible, setDefaultPetPaused, showDefaultPet } from "./default-pet-controller.js";
import { t } from "./i18n/index.js";
import { quitOpenPets } from "./lifecycle.js";
import { info, openLogsFolder, warn } from "./logger.js";
import { shellState, togglePaused } from "./state.js";
import { getUpdateStatus, openUpdateReleasePage } from "./update-checker.js";
import { getPluginVoiceOperation, subscribePluginVoiceOperation } from "./plugin-voice.js";
import { createVoiceAssistantTalkMenuLabel, createVoiceMenuItems } from "./tray-voice-menu.js";
import { openControlCenterWindow } from "./windows.js";
import { getVoiceAssistantSnapshot, onVoiceAssistantEvent } from "./voice-assistant-host.js";
import { openExternalUrl } from "./external-url-opener.js";

let tray: Tray | null = null;
let voiceOperationSubscriptionInstalled = false;
let voiceAssistantSubscriptionInstalled = false;

export function createAppTray(): Tray {
  if (tray) {
    return tray;
  }

  tray = new Tray(createTrayIcon());
  tray.setToolTip("OpenPets");
  if (!voiceOperationSubscriptionInstalled) {
    voiceOperationSubscriptionInstalled = true;
    subscribePluginVoiceOperation(() => refreshTrayMenu());
  }
  if (!voiceAssistantSubscriptionInstalled) {
    voiceAssistantSubscriptionInstalled = true;
    onVoiceAssistantEvent(() => refreshTrayMenu());
  }
  refreshTrayMenu();
  info("tray", "created");
  console.log("OpenPets tray created.");

  return tray;
}

export function refreshTrayMenu(): void {
  if (!tray) {
    return;
  }

  const state = getAppStateSnapshot();
  const companions = getCompanionSnapshot();
  const primary = companions.companions.find((companion) => companion.id === companions.primaryCompanionId);
  const primaryName = primary?.displayName ?? t("common.builtInPet");
  const voiceStatus = getVoiceAssistantSnapshot().status;
  // Talk is opt-in like the pet's Talk button; an active session can always be ended.
  const talkItems: MenuItemConstructorOptions[] = state.preferences.showTalkButton || voiceStatus !== "ended"
    ? [{
        label: createVoiceAssistantTalkMenuLabel(voiceStatus),
        click: () => {
          void import("./voice-assistant-host.js").then(({ toggleVoiceAssistant }) => toggleVoiceAssistant()).catch((error: unknown) => warn("tray", "Talk toggle failed", { reason: error instanceof Error ? error.message : String(error) }));
        },
      }]
    : [];

  const menu = Menu.buildFromTemplate([
    {
      label: "OpenPets",
      enabled: false,
    },
    ...createUpdateMenuItems(),
    { type: "separator" },
    ...talkItems,
    ...createVoiceMenuItems(getPluginVoiceOperation()),
    {
      label: t("tray.primaryPet", { name: primaryName }),
      click: () => openControlCenterWindow("pets"),
    },
    {
      label: isDefaultPetVisible() ? t("tray.hidePet", { name: primaryName }) : t("tray.showPet", { name: primaryName }),
      click: () => {
        if (isDefaultPetVisible()) {
          hideDefaultPet();
        } else {
          showDefaultPet();
        }

        refreshTrayMenu();
      },
    },
    {
      label: shellState.paused ? t("tray.resumeAllPets") : t("tray.pauseAllPets"),
      click: () => {
        const paused = togglePaused();
        setDefaultPetPaused(paused);
        info("tray", "pause toggled", { paused });
        console.log(paused ? "OpenPets paused." : "OpenPets resumed.");
        refreshTrayMenu();
      },
    },
    { type: "separator" },
    {
      label: t("tray.controlCenter"),
      click: () => openControlCenterWindow(),
    },
    {
      label: t("tray.integrations"),
      click: () => openControlCenterWindow("integrations"),
    },
    {
      label: t("tray.plugins"),
      click: () => openControlCenterWindow("plugins"),
    },
    {
      label: t("tray.settings"),
      click: () => openControlCenterWindow("settings"),
    },
    { type: "separator" },
    {
      label: t("tray.website"),
      click: () => {
        void openExternalUrl("https://openpets.dev/").catch((error: unknown) => {
          warn("tray", "website open failed", { reason: error instanceof Error ? error.message : String(error) });
        });
      },
    },
    {
      label: t("tray.openLogsFolder"),
      click: () => { void openLogsFolder(); },
    },
    { type: "separator" },
    {
      label: t("tray.quit"),
      click: () => quitOpenPets(),
    },
  ]);

  tray.setContextMenu(menu);
}

function createUpdateMenuItems(): MenuItemConstructorOptions[] {
  const status = getUpdateStatus();
  if (status.state !== "available") return [];
  return [
    {
      label: t("tray.updateAvailable", { version: status.latestVersion ?? t("common.latest") }),
      click: () => {
        void openUpdateReleasePage().catch((error: unknown) => {
          warn("tray", "release page open failed", { reason: error instanceof Error ? error.message : String(error) });
        });
      },
    },
  ];
}
