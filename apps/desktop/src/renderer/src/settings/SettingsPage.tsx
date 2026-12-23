import React, { useState } from "react";
import { IconAdjustmentsHorizontal, IconDeviceDesktop, IconMicrophone, IconRefresh } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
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
 * Settings: app-wide preferences in three tabs inside a bounded 880px rail.
 */
export function SettingsPage({ updateStatus }: {
  readonly updateStatus: UpdateStatus | null;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<SettingsTab>("general");
  const store = useSettingsStore(t);

  const appBusy = store.busyByScope.app;
  const updatesBusy = store.busyByScope.updates;
  const desktopBusy = store.busyByScope.desktop;
  const voiceBusy = store.busyByScope.voice;

  return (
    <div className="cc-page cc-settings-page">
      <div className="cc-bounded">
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
            <div role="tabpanel" aria-label={t("cc.settings.tabs.general")} className="cc-stack">
              <SettingsGeneralSection
                api={store.api}
                settings={store.settings}
                launchAtLogin={store.launchAtLogin}
                updateStatus={updateStatus}
                unifiedUpdates={store.unifiedUpdates}
                appBusy={appBusy}
                updatesBusy={updatesBusy}
                appLocked={!store.settings || Boolean(appBusy)}
                updatesLocked={!store.settings || Boolean(updatesBusy)}
                runUpdates={(label, fn) => store.runScoped("updates", label, fn)}
                onSetLaunchAtLogin={store.setLaunchAtLogin}
                onChangeLocale={store.changeLocale}
                patchAppPreferences={(patch, key) => store.patchPreferences("app", patch, key)}
                patchUpdatePreferences={(patch, key) => store.patchPreferences("updates", patch, key)}
              />
            </div>
          )}

          {tab === "desktop" && (
            <div role="tabpanel" aria-label={t("cc.settings.tabs.desktop")} className="cc-stack">
              {store.settings ? (
                <SettingsPetBehaviorSection
                  api={store.api}
                  settings={store.settings}
                  moverActive={store.moverActive}
                  shortcutError={store.shortcutError}
                  busy={desktopBusy}
                  locked={Boolean(desktopBusy)}
                  run={(label, fn) => store.runScoped("desktop", label, fn)}
                  patchPreferences={(patch, key) => store.patchPreferences("desktop", patch, key)}
                  onSaveShortcut={store.savePetToggleShortcut}
                  onResetPosition={() => void store.runScoped("desktop", t("settings.busy.resetting"), async () => {
                    store.applySettingsSnapshot(await store.api.resetDefaultPetPosition());
                    store.showMessage(t("settings.toast.positionReset"));
                  })}
                  onUpdatePetPoolOrder={store.updatePetPoolOrder}
                />
              ) : store.initialLoading ? (
                <div className="cc-settings-skeleton" aria-busy="true">
                  <span className="cc-skeleton cc-settings-skel-line" />
                  <span className="cc-skeleton cc-settings-skel-line short" />
                  <span className="cc-skeleton cc-settings-skel-line" />
                </div>
              ) : (
                <PageNotice tone="error">
                  <span className="cc-banner-inline">
                    <span>{store.error || t("cc.settings.loadFailed")}</span>
                    <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} onClick={store.reloadAll}>
                      {t("common.retry")}
                    </Button>
                  </span>
                </PageNotice>
              )}
            </div>
          )}

          {tab === "voice" && (
            <div role="tabpanel" aria-label={t("cc.settings.tabs.voice")} className="cc-stack">
              <VoiceDevicesSection
                snapshot={store.voiceDevices}
                loadError={store.voiceDevicesError}
                busy={voiceBusy}
                isRefreshing={store.refreshingVoiceDevices}
                onSelectInputDevice={(deviceId) => store.saveVoiceDevice({ preferredInputDeviceId: deviceId }, "settings.voiceDevices.toast.inputSaved")}
                onSelectOutputDevice={(deviceId) => store.saveVoiceDevice({ preferredOutputDeviceId: deviceId }, "settings.voiceDevices.toast.outputSaved")}
                onRefresh={() => void store.refreshVoiceDevices()}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
