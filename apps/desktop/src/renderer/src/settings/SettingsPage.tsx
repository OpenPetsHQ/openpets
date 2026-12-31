import React from "react";
import { IconAdjustmentsHorizontal, IconDeviceDesktop, IconMicrophone } from "@tabler/icons-react";

import { RowSkeletons } from "../components/ui/Loading.js";
import { useReloadState } from "../hooks/useReloadState.js";
import { useI18n } from "../i18n";
import { LoadFailed, PageHeader, PageTabs } from "../shell/page-kit.js";
import { showToast, useErrorToast } from "../shell/toasts.js";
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
  const [tab, setTab] = useReloadState<SettingsTab>("settings-tab", "general");
  const store = useSettingsStore(t);

  const appBusy = store.busyByScope.app;
  const updatesBusy = store.busyByScope.updates;
  const desktopBusy = store.busyByScope.desktop;
  const voiceBusy = store.busyByScope.voice;

  // The desktop tab has nothing to show without settings, so it says what went wrong itself.
  const tabShowsError = tab === "desktop" && !store.settings;
  useErrorToast(tabShowsError ? null : store.error, { onDismiss: store.clearError });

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
                patchAppPreferences={(patch) => store.patchPreferences("app", patch)}
                patchUpdatePreferences={(patch) => store.patchPreferences("updates", patch)}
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
                  patchPreferences={(patch) => store.patchPreferences("desktop", patch)}
                  onSaveShortcut={store.savePetToggleShortcut}
                  onResetPosition={() => void store.runScoped("desktop", t("settings.busy.resetting"), async () => {
                    store.applySettingsSnapshot(await store.api.resetDefaultPetPosition());
                    showToast(t("settings.toast.positionReset"));
                  })}
                  onUpdatePetPoolOrder={store.updatePetPoolOrder}
                />
              ) : store.initialLoading ? (
                <div className="cc-list"><RowSkeletons count={5} /></div>
              ) : (
                <LoadFailed title={t("cc.settings.loadFailed")} message={store.error} onRetry={store.reloadAll} />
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
                onSelectInputDevice={(deviceId) => store.saveVoiceDevice({ preferredInputDeviceId: deviceId })}
                onSelectOutputDevice={(deviceId) => store.saveVoiceDevice({ preferredOutputDeviceId: deviceId })}
                onRefresh={() => void store.refreshVoiceDevices()}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
