import React from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice, Segmented, SettingRow, SettingsGroup, Switch } from "../shell/page-kit.js";
import type {
  AppUpdateChannel,
  PetUpdateLaneSnapshot,
  PluginUpdateLaneSnapshot,
  PreferencePatch,
  SettingsState,
  UnifiedUpdateSnapshot,
  UpdateStatus,
} from "./settings-types.js";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

function formatUpdateStatus(status: UpdateStatus | null, t: Translate): string {
  if (!status) return t("settings.update.notLoaded");
  if (status.capability === "store-managed") return t("cc.settings.updates.storeManaged");
  if (status.state === "checking") return t("settings.update.checking");
  if (status.state === "downloading") {
    return t("cc.settings.updates.downloading", {
      version: status.latestVersion ?? t("common.latest"),
      percent: status.downloadPercent ?? 0,
    });
  }
  if (status.state === "downloaded") {
    return t("cc.settings.updates.readyToInstall", { version: status.latestVersion ?? t("common.latest") });
  }
  if (status.state === "installing") return t("cc.settings.updates.restarting");
  if (status.state === "available") {
    return status.error || t("settings.update.available", { version: status.latestVersion ?? t("common.latest") });
  }
  if (status.state === "current") return t("settings.update.current");
  if (status.state === "error") return status.error || t("settings.update.failed");
  return t("settings.update.version", { version: status.currentVersion });
}

function formatPluginUpdateStatus(lane: PluginUpdateLaneSnapshot, t: Translate): string {
  if (lane.state === "checking") return t("settings.update.checking");
  if (lane.state === "error") return lane.error || t("settings.update.failed");
  if (lane.pendingApprovalIds.length > 0) {
    return t("cc.settings.updates.pluginsPendingApproval", { count: lane.pendingApprovalIds.length });
  }
  if (lane.updatedCount > 0) {
    return t("cc.settings.updates.pluginsUpdated", { count: lane.updatedCount });
  }
  if (lane.availableIds.length > 0) {
    return t("cc.settings.updates.pluginsAvailable", { count: lane.availableIds.length });
  }
  return t("cc.settings.updates.autoPluginsDescription");
}

function formatPetUpdateStatus(lane: PetUpdateLaneSnapshot, t: Translate): string {
  if (lane.state === "checking") return t("settings.update.checking");
  if (lane.state === "error") return lane.error || t("settings.update.failed");
  if (lane.updatedCount > 0) {
    return t("cc.settings.updates.petsUpdated", { count: lane.updatedCount });
  }
  if (lane.availableIds.length > 0) {
    return t("cc.settings.updates.petsAvailable", { count: lane.availableIds.length });
  }
  return t("cc.settings.updates.autoPetsDescription");
}

/** App, plugin, and pet update settings group inside the General tab. */
export function SettingsUpdatesSection({
  api,
  preferences,
  updateStatus,
  unifiedUpdates,
  busy,
  locked,
  run,
  patchPreferences,
}: {
  readonly api: ControlCenterApi;
  readonly preferences: SettingsState["preferences"] | undefined;
  readonly updateStatus: UpdateStatus | null;
  readonly unifiedUpdates: UnifiedUpdateSnapshot | null;
  readonly busy: string;
  readonly locked: boolean;
  readonly run: (label: string, fn: () => Promise<void>) => Promise<void>;
  readonly patchPreferences: (patch: PreferencePatch, successKey: string) => void;
}) {
  const { t } = useI18n();
  const updateVersion = updateStatus?.latestVersion;
  const petFailures = unifiedUpdates?.pets.failures;

  return (
    <div className="cc-stack">
      <SettingsGroup title={t("cc.settings.group.updates")}>
        <SettingRow
          label={updateStatus ? t("cc.settings.updates.version", { version: updateStatus.currentVersion }) : "OpenPets"}
          description={formatUpdateStatus(updateStatus, t)}
          control={(
            <>
              {updateStatus?.state === "downloaded" && (
                <Button
                  variant="primary"
                  size="compact"
                  disabled={Boolean(busy)}
                  onClick={() => void run(t("cc.settings.updates.restarting"), () => api.restartToInstallUpdate())}
                >
                  {t("cc.settings.updates.restart")}
                </Button>
              )}
              {updateStatus?.state === "available" && updateStatus.capability === "in-place" && updateVersion && (
                <Button
                  variant="primary"
                  size="compact"
                  disabled={Boolean(busy)}
                  onClick={() => void run(t("cc.settings.updates.downloadingBusy"), async () => {
                    await api.downloadAppUpdate(updateVersion);
                  })}
                >
                  {t("cc.settings.updates.download")}
                </Button>
              )}
              {updateStatus?.state === "available" && updateStatus.capability !== "in-place" && (
                <Button
                  variant="primary"
                  size="compact"
                  disabled={Boolean(busy)}
                  onClick={() => void run(t("settings.busy.opening"), () => api.openUpdateReleasePage(updateStatus.latestVersion))}
                >
                  {t("cc.settings.updates.get")}
                </Button>
              )}
              <Button
                variant="secondary"
                size="compact"
                disabled={Boolean(busy) || updateStatus?.state === "checking" || unifiedUpdates?.checking}
                onClick={() => void run(t("settings.busy.checking"), async () => {
                  await api.checkAllUpdates();
                })}
              >
                {busy === t("settings.busy.checking") || unifiedUpdates?.checking
                  ? t("settings.general.checking")
                  : t("cc.settings.updates.check")}
              </Button>
            </>
          )}
        />
        <SettingRow
          label={t("cc.settings.updates.autoApp")}
          description={t("cc.settings.updates.autoAppDescription")}
          control={(
            <Switch
              label={t("cc.settings.updates.autoApp")}
              checked={preferences?.autoUpdateApp ?? true}
              disabled={locked}
              onChange={(autoUpdateApp) => patchPreferences({ autoUpdateApp }, "cc.settings.updates.saved")}
            />
          )}
        />
        {unifiedUpdates && (
          <>
            <SettingRow
              label={t("cc.settings.updates.pluginsTitle")}
              description={formatPluginUpdateStatus(unifiedUpdates.plugins, t)}
              control={(
                <Switch
                  label={t("cc.settings.updates.autoPlugins")}
                  checked={preferences?.autoUpdatePlugins ?? true}
                  disabled={locked}
                  onChange={(autoUpdatePlugins) => patchPreferences({ autoUpdatePlugins }, "cc.settings.updates.saved")}
                />
              )}
            />
            <SettingRow
              label={t("cc.settings.updates.petsTitle")}
              description={formatPetUpdateStatus(unifiedUpdates.pets, t)}
              control={(
                <>
                  {unifiedUpdates.pets.availableIds.length > 0 && (
                    <Button
                      variant="primary"
                      size="compact"
                      disabled={Boolean(busy) || unifiedUpdates.checking}
                      onClick={() => void run(t("cc.settings.updates.updatingPets"), async () => {
                        await api.applyPetUpdates();
                      })}
                    >
                      {t("cc.settings.updates.updatePets")}
                    </Button>
                  )}
                  <Switch
                    label={t("cc.settings.updates.autoPets")}
                    checked={preferences?.autoUpdatePets ?? true}
                    disabled={locked}
                    onChange={(autoUpdatePets) => patchPreferences({ autoUpdatePets }, "cc.settings.updates.saved")}
                  />
                </>
              )}
            />
          </>
        )}
        <SettingRow
          label={t("cc.settings.updates.channel")}
          description={t("cc.settings.updates.channelDescription")}
          control={(
            <Segmented<AppUpdateChannel>
              label={t("cc.settings.updates.channel")}
              options={[
                { value: "stable", label: t("cc.settings.updates.channelStable") },
                { value: "beta", label: t("cc.settings.updates.channelBeta") },
              ]}
              value={preferences?.appUpdateChannel ?? "stable"}
              disabled={locked}
              onChange={(appUpdateChannel) => patchPreferences({ appUpdateChannel }, "cc.settings.updates.saved")}
              small
            />
          )}
        />
      </SettingsGroup>

      {petFailures && petFailures.length > 0 && (
        <PageNotice tone="error">
          <ul className="cc-updates-failures">
            {petFailures.map(({ petId, reason }) => (
              <li key={petId}>{t("cc.settings.updates.petFailure", { petId, reason })}</li>
            ))}
          </ul>
        </PageNotice>
      )}
    </div>
  );
}
