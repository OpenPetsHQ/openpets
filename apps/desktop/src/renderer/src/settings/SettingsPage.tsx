import React, { useState } from "react";
import { IconAdjustmentsHorizontal, IconDeviceDesktop, IconMicrophone } from "@tabler/icons-react";

import { useI18n } from "../i18n";
import { PageHeader, PageNotice, PageTabs } from "../shell/page-kit.js";
import { VoiceDevicesSection } from "./general/index.js";
import { SettingsGeneralSection } from "./SettingsGeneralSection.js";
import { SettingsPetBehaviorSection } from "./SettingsPetBehaviorSection.js";
import type { UpdateStatus } from "./settings-types.js";
import { useSettingsStore } from "./use-settings-store.js";
import "./settings-page.css";

type SettingsTab = "general" | "desktop" | "voice";

/**
 * Settings: app-wide preferences in three tabs. General covers startup,
 * language, appearance and updates; Pets on desktop covers what applies to
 * every pet (size, motion, physics, bubbles, the pet pool); Voice devices
 * picks the microphone and speaker. Per-pet settings live on each pet's page;
 * plugin permissions live on Plugins, network connections on Agents.
 */
export function SettingsPage({ updateStatus }: {
  readonly updateStatus: UpdateStatus | null;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<SettingsTab>("general");
  const store = useSettingsStore(t);
  const locked = !store.settings || !!store.busy;

  return (
    <div className="cc-page cc-settings-page">
      <PageHeader title={t("cc.settings.title")} description={t("cc.settings.description")} art="settings" />
      <PageTabs
        label={t("cc.settings.tabs.label")}
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "general", label: t("cc.settings.tabs.general"), icon: <IconAdjustmentsHorizontal /> },
          { id: "desktop", label: t("cc.settings.tabs.desktop"), icon: <IconDeviceDesktop /> },
          { id: "voice", label: t("cc.settings.tabs.voice"), icon: <IconMicrophone /> },
        ]}
      />
      {store.error && <PageNotice tone="error" onDismiss={store.clearError}>{store.error}</PageNotice>}
      {store.message && <PageNotice tone="success">{store.message}</PageNotice>}
      <div className="cc-stack">
        {tab === "general" && (
          <SettingsGeneralSection
            api={store.api}
            settings={store.settings}
            launchAtLogin={store.launchAtLogin}
            updateStatus={updateStatus}
            unifiedUpdates={store.unifiedUpdates}
            busy={store.busy}
            locked={locked}
            run={store.run}
            onSetLaunchAtLogin={store.setLaunchAtLogin}
            onChangeLocale={store.changeLocale}
            patchPreferences={store.patchPreferences}
          />
        )}
        {tab === "desktop" && store.settings && (
          <SettingsPetBehaviorSection
            api={store.api}
            settings={store.settings}
            moverActive={store.moverActive}
            shortcutError={store.shortcutError}
            busy={store.busy}
            locked={locked}
            run={store.run}
            patchPreferences={store.patchPreferences}
            onSaveShortcut={store.savePetToggleShortcut}
            onResetPosition={() => void store.run(t("settings.busy.resetting"), async () => {
              store.applySettingsSnapshot(await store.api.resetDefaultPetPosition());
              store.showMessage(t("settings.toast.positionReset"));
            })}
            onUpdatePetPoolOrder={store.updatePetPoolOrder}
          />
        )}
        {tab === "voice" && (
          <VoiceDevicesSection
            snapshot={store.voiceDevices}
            busy={store.busy}
            isRefreshing={store.refreshingVoiceDevices}
            onSelectInputDevice={(deviceId) => store.saveVoiceDevice({ preferredInputDeviceId: deviceId }, "settings.voiceDevices.toast.inputSaved")}
            onSelectOutputDevice={(deviceId) => store.saveVoiceDevice({ preferredOutputDeviceId: deviceId }, "settings.voiceDevices.toast.outputSaved")}
            onRefresh={() => void store.refreshVoiceDevices()}
          />
        )}
      </div>
    </div>
  );
}
