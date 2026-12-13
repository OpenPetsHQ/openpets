import React, { useEffect, useRef, useState } from "react";
import { IconAdjustmentsHorizontal, IconArrowDown, IconArrowUp, IconDeviceDesktop, IconMessageCircle, IconMicrophone, IconX } from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { controlCenterApi } from "../control-center-api.js";
import { useI18n } from "../i18n";
import {
  PageHeader,
  PageNotice,
  PageTabs,
  Segmented,
  Select,
  SettingRow,
  SettingsGroup,
  Switch,
  type ChoiceOption,
} from "../shell/page-kit.js";
import { AppLaunchersSection, VoiceDevicesSection, type VoiceDevicesSnapshot } from "./general/index.js";
import { ShortcutRecorder } from "./ShortcutRecorder.js";
import type {
  AppearanceTheme,
  AppUpdateChannel,
  LaunchAtLoginState,
  PetPoolCandidate,
  PetScaleOption,
  PetUpdateLaneSnapshot,
  PluginUpdateLaneSnapshot,
  PreferencePatch,
  SettingsState,
  UnifiedUpdateSnapshot,
  UpdateStatus,
} from "./settings-types.js";
import "./settings-page.css";

type Translate = (key: string, vars?: Record<string, string | number>) => string;
type SettingsTab = "general" | "desktop" | "voice";
type BubbleTheme = SettingsState["preferences"]["bubbleTheme"];

// Message keys for the speech bubble option labels, keyed by option value.
const bubbleScaleLabelKeys = new Map<number, string>([
  [0.85, "settings.general.bubbleScale.small"],
  [1, "settings.general.bubbleScale.normal"],
  [1.2, "settings.general.bubbleScale.large"],
  [1.4, "settings.general.bubbleScale.huge"],
]);
const bubbleDurationLabelKeys = new Map<number, string>([
  [0.6, "settings.general.bubbleDuration.short"],
  [1, "settings.general.bubbleDuration.normal"],
  [1.75, "settings.general.bubbleDuration.long"],
  [2.5, "settings.general.bubbleDuration.veryLong"],
]);

/** Short option lists read best as a segmented control; longer ones get a dropdown. */
const segmentedOptionLimit = 5;

/**
 * Settings: app-wide preferences in three tabs. General covers startup,
 * language, appearance and updates; Pets on desktop covers what applies to
 * every pet (size, motion, physics, bubbles, the pet pool); Voice devices
 * picks the microphone and speaker. Per-pet settings live on each pet's page;
 * plugin permissions live on Plugins, network connections on Agents.
 */
export function SettingsPage({ onAppearanceThemeChange, updateStatus }: {
  readonly onAppearanceThemeChange: (theme: AppearanceTheme) => void;
  readonly updateStatus: UpdateStatus | null;
}) {
  const { t, localePreference, availableLocales, reload: reloadI18n } = useI18n();
  const api = controlCenterApi();
  const [tab, setTab] = useState<SettingsTab>("general");
  const [settings, setSettings] = useState<SettingsState | null>(null);
  const [launchAtLogin, setLaunchAtLogin] = useState<LaunchAtLoginState | null>(null);
  const [unifiedUpdates, setUnifiedUpdates] = useState<UnifiedUpdateSnapshot | null>(null);
  const [moverActive, setMoverActive] = useState(false);
  const [voiceDevices, setVoiceDevices] = useState<VoiceDevicesSnapshot | null>(null);
  const [refreshingVoiceDevices, setRefreshingVoiceDevices] = useState(false);
  const [shortcutError, setShortcutError] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function reportError(err: unknown) {
    setError(err instanceof Error ? err.message : String(err));
  }

  async function refreshMoverState() {
    const plugins = await api.getPluginsSnapshot().catch(() => null);
    const active = (plugins?.plugins ?? []).some((plugin) => {
      return plugin.enabled && plugin.approvedPermissions.includes("pet:move");
    });
    setMoverActive(active);
  }

  async function loadSettings() {
    setError("");
    const [nextSettings, nextLaunch, nextVoiceDevices] = await Promise.all([
      api.getSettingsState(),
      api.getLaunchAtLogin(),
      api.getVoiceDevices().catch(() => null),
      refreshMoverState(),
    ]);
    setSettings(nextSettings);
    onAppearanceThemeChange(nextSettings.preferences.appearanceTheme);
    setLaunchAtLogin(nextLaunch);
    setVoiceDevices(nextVoiceDevices);
  }

  useEffect(() => {
    void loadSettings().catch(reportError);
    // Companion visibility or external settings updates (pet menu, CLI / AI Setup) reload cleanly.
    const unsubDashboard = api.onDashboardRefresh?.(() => {
      void loadSettings().catch(reportError);
    });
    const unsubSettings = api.onSettingsRefresh?.(() => {
      reloadI18n();
      void loadSettings().catch(reportError);
    });
    return () => {
      unsubDashboard?.();
      unsubSettings?.();
    };
  }, []);

  useEffect(() => api.onPluginsRefresh(() => {
    void refreshMoverState();
  }), []);

  useEffect(() => {
    let closed = false;
    let receivedUpdate = false;
    const unsubscribe = api.onUpdateSnapshotChanged((snapshot) => {
      receivedUpdate = true;
      setUnifiedUpdates(snapshot);
    });
    void api.getUnifiedUpdateSnapshot().then((snapshot) => {
      if (!closed && !receivedUpdate) {
        setUnifiedUpdates(snapshot);
      }
    }).catch((error: unknown) => {
      if (!closed) {
        reportError(error);
      }
    });
    return () => {
      closed = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(""), 2200);
    return () => window.clearTimeout(timeout);
  }, [message]);

  async function run(label: string, fn: () => Promise<void>) {
    try {
      setBusy(label);
      setError("");
      setMessage("");
      await fn();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy("");
    }
  }

  function patchPreferences(patch: PreferencePatch, successKey: string) {
    void run(t("settings.busy.saving"), async () => {
      const next = await api.updatePreferences(patch);
      setSettings(next);
      if ("appearanceTheme" in patch) onAppearanceThemeChange(next.preferences.appearanceTheme);
      setMessage(t(successKey));
    });
  }

  function savePetToggleShortcut(value: string) {
    setShortcutError("");
    void run(t("settings.busy.saving"), async () => {
      try {
        const next = await api.updatePreferences({ petToggleShortcut: value });
        setSettings(next);
        const saved = next.preferences.petToggleShortcut ?? "";
        const status = next.petToggleShortcutStatus;
        const registered = status?.status === "registered" && status.accelerator === value && !status.reason;
        const accepted = saved === value && (value === "" || registered);
        if (accepted) {
          setMessage(t("settings.toast.petToggleShortcutSaved"));
          return;
        }
        const reason = status?.reason ?? t("settings.general.petToggleShortcut.failed");
        setShortcutError(reason);
        setError(reason);
      } catch (err) {
        const reason = err instanceof Error ? err.message : t("settings.general.petToggleShortcut.failed");
        setShortcutError(reason);
        setError(reason);
      }
    });
  }

  function changeLocale(value: string) {
    void run(t("settings.busy.saving"), async () => {
      await api.updatePreferences({ locale: value });
      reloadI18n();
      setMessage(t("cc.settings.toast.saved"));
    });
  }

  function updatePetPoolOrder(ids: string[]) {
    void run(t("settings.busy.saving"), async () => {
      setSettings(await api.setPetPoolOrder(ids));
      setMessage(t("cc.settings.toast.saved"));
    });
  }

  function saveVoiceDevice(patch: { preferredInputDeviceId?: string | null; preferredOutputDeviceId?: string | null }, successKey: string) {
    void run(t("settings.voiceDevices.busy.saving"), async () => {
      setVoiceDevices(await api.saveVoiceDevicePreferences(patch));
      setMessage(t(successKey));
    });
  }

  async function refreshVoiceDevices() {
    setRefreshingVoiceDevices(true);
    try {
      setVoiceDevices(await api.refreshVoiceDevices());
      setMessage(t("settings.voiceDevices.toast.refreshed"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("settings.voiceDevices.toast.refreshFailed"));
    } finally {
      setRefreshingVoiceDevices(false);
    }
  }

  const locked = !settings || !!busy;

  function renderGeneral(): React.ReactNode {
    const updateVersion = updateStatus?.latestVersion;
    const preferences = settings?.preferences;
    const languageOptions: ChoiceOption<string>[] = [
      { value: "system", label: t("settings.language.system") },
      ...availableLocales
        .filter((option) => option.value !== "system")
        .map((option) => ({ value: option.value, label: option.label })),
    ];
    const appearanceOptions: ChoiceOption<AppearanceTheme>[] = [
      { value: "system", label: t("settings.appearance.system") },
      { value: "light", label: t("settings.appearance.light") },
      { value: "dark", label: t("settings.appearance.dark") },
    ];
    const launchTitle = t("settings.general.launchAtLogin.title");
    const showTitle = t("settings.general.showOnLaunch.title");

    return (
      <>
        <SettingsGroup title={t("cc.settings.group.app")}>
          <SettingRow
            label={launchTitle}
            description={launchAtLogin?.supported
              ? t("settings.general.launchAtLogin.supported")
              : t("settings.general.launchAtLogin.unsupported")}
            control={(
              <Switch
                label={launchTitle}
                checked={launchAtLogin?.enabled ?? false}
                disabled={!launchAtLogin?.supported || !!busy}
                onChange={(checked) => void run(t("settings.busy.saving"), async () => {
                  setLaunchAtLogin(await api.setLaunchAtLogin(checked));
                  setMessage(t("settings.toast.loginStartupSaved"));
                })}
              />
            )}
          />
          <SettingRow
            label={showTitle}
            description={t("settings.general.showOnLaunch.description")}
            control={(
              <Switch
                label={showTitle}
                checked={preferences?.openDefaultPetOnLaunch ?? false}
                disabled={locked}
                onChange={(checked) => patchPreferences({ openDefaultPetOnLaunch: checked }, "settings.toast.startupSaved")}
              />
            )}
          />
          <SettingRow
            label={t("settings.language.title")}
            description={t("settings.language.description")}
            control={(
              <Select
                label={t("settings.language.title")}
                options={languageOptions}
                value={localePreference}
                disabled={!!busy}
                onChange={changeLocale}
              />
            )}
          />
          <SettingRow
            label={t("settings.appearance.title")}
            description={t("settings.appearance.description")}
            control={(
              <Segmented
                label={t("settings.appearance.title")}
                options={appearanceOptions}
                value={preferences?.appearanceTheme ?? "system"}
                disabled={locked}
                onChange={(theme) => patchPreferences({ appearanceTheme: theme }, "settings.toast.appearanceSaved")}
              />
            )}
          />
        </SettingsGroup>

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
                    disabled={!!busy}
                    onClick={() => void run(t("cc.settings.updates.restarting"), () => api.restartToInstallUpdate())}
                  >
                    {t("cc.settings.updates.restart")}
                  </Button>
                )}
                {updateStatus?.state === "available" && updateStatus.capability === "in-place" && updateVersion && (
                  <Button
                    variant="primary"
                    size="compact"
                    disabled={!!busy}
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
                    disabled={!!busy}
                    onClick={() => void run(t("settings.busy.opening"), () => api.openUpdateReleasePage(updateStatus.latestVersion))}
                  >
                    {t("cc.settings.updates.get")}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={!!busy || updateStatus?.state === "checking" || unifiedUpdates?.checking}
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
                        disabled={!!busy || unifiedUpdates.checking}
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
              {unifiedUpdates.pets.failures && (
                <PageNotice tone="error">
                  <ul>
                    {unifiedUpdates.pets.failures.map(({ petId, reason }) => (
                      <li key={petId}>{t("cc.settings.updates.petFailure", { petId, reason })}</li>
                    ))}
                  </ul>
                </PageNotice>
              )}
            </>
          )}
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

        <AppLaunchersSection api={api} />
      </>
    );
  }

  function renderDesktop(): React.ReactNode {
    if (!settings) return null;
    const preferences = settings.preferences;
    const motionSpeedOptions = settings.motionPlaybackSpeedOptions.map((option) => ({
      value: option.value,
      label: option.label,
    }));
    const bubbleScaleOptions = labelledOptions(settings.bubbleScaleOptions, bubbleScaleLabelKeys, t);
    const bubbleDurationOptions = labelledOptions(settings.bubbleDurationScaleOptions, bubbleDurationLabelKeys, t);
    const bubbleThemeOptions: ChoiceOption<BubbleTheme>[] = [
      { value: "system", label: t("settings.general.bubbleTheme.system") },
      { value: "light", label: t("settings.general.bubbleTheme.light") },
      { value: "dark", label: t("settings.general.bubbleTheme.dark") },
    ];
    const toggleRow = (labelKey: string, description: string, checked: boolean, onChange: (next: boolean) => void, disabled = locked) => (
      <SettingRow
        label={t(labelKey)}
        description={description}
        control={<Switch label={t(labelKey)} checked={checked} disabled={disabled} onChange={onChange} />}
      />
    );
    const shortcutStatusReason = preferences.petToggleShortcut ? settings.petToggleShortcutStatus?.reason : undefined;

    return (
      <>
        <SettingsGroup title={t("cc.settings.group.size")}>
          <SettingRow
            label={t("settings.general.petScale.title")}
            description={t("settings.general.petScale.description")}
            control={(
              <ChoiceControl
                label={t("settings.general.petScale.title")}
                options={settings.petScaleOptions}
                value={preferences.petScale}
                disabled={locked}
                onChange={(petScale) => patchPreferences({ petScale }, "settings.toast.petScaleSaved")}
              />
            )}
          />
          <SettingRow
            label={t("settings.general.motionSpeed.title")}
            description={t("settings.general.motionSpeed.description")}
            control={(
              <ChoiceControl
                label={t("settings.general.motionSpeed.title")}
                options={motionSpeedOptions}
                value={preferences.motionPlaybackSpeed}
                disabled={locked}
                onChange={(motionPlaybackSpeed) => patchPreferences({ motionPlaybackSpeed }, "settings.toast.motionSpeedSaved")}
              />
            )}
          />
          <SettingRow
            label={t("settings.general.hudScale.title")}
            description={t("settings.general.hudScale.description")}
            control={(
              <ChoiceControl
                label={t("settings.general.hudScale.title")}
                options={settings.hudScaleOptions}
                value={preferences.hudScale}
                disabled={locked}
                onChange={(hudScale) => patchPreferences({ hudScale }, "settings.toast.hudScaleSaved")}
              />
            )}
          />
        </SettingsGroup>

        <SettingsGroup title={t("cc.settings.group.movement")}>
          {toggleRow(
            "settings.general.idleCursorGaze.title",
            t("settings.general.idleCursorGaze.description"),
            preferences.idleCursorGazeEnabled,
            (checked) => patchPreferences({ idleCursorGazeEnabled: checked }, "settings.toast.idleCursorGazeSaved"),
          )}
          {toggleRow(
            "settings.petConfinement.label",
            t("settings.petConfinement.description"),
            preferences.petConfinementEnabled,
            (checked) => patchPreferences({ petConfinementEnabled: checked }, "settings.toast.confinementSaved"),
          )}
          {toggleRow(
            "settings.petCrossDisplay.label",
            moverActive ? t("settings.petCrossDisplay.description") : t("settings.petCrossDisplay.helperNoMover"),
            preferences.petCrossDisplayEnabled,
            (checked) => patchPreferences({ petCrossDisplayEnabled: checked }, "settings.toast.crossDisplaySaved"),
            locked || !moverActive,
          )}
          {toggleRow(
            "settings.petGravity.label",
            t("settings.petGravity.description"),
            preferences.petGravityEnabled,
            (checked) => patchPreferences({ petGravityEnabled: checked }, "settings.toast.gravitySaved"),
          )}
          <SettingRow
            label={t("settings.petBounciness.label")}
            description={t("settings.petBounciness.description")}
            control={(
              <RangeControl
                label={t("settings.petBounciness.label")}
                value={preferences.petBounciness}
                disabled={locked}
                onCommit={(petBounciness) => patchPreferences({ petBounciness }, "settings.toast.physicsSaved")}
              />
            )}
          />
          <SettingRow
            label={t("settings.petFloorFriction.label")}
            description={t("settings.petFloorFriction.description")}
            control={(
              <RangeControl
                label={t("settings.petFloorFriction.label")}
                value={preferences.petFloorFriction}
                disabled={locked}
                onCommit={(petFloorFriction) => patchPreferences({ petFloorFriction }, "settings.toast.physicsSaved")}
              />
            )}
          />
        </SettingsGroup>

        <SettingsGroup title={t("cc.settings.group.bubbles")}>
          {toggleRow(
            "settings.general.speechBubbles.title",
            t("settings.general.speechBubbles.description"),
            preferences.speechBubblesEnabled,
            (checked) => patchPreferences({ speechBubblesEnabled: checked }, "settings.toast.speechBubblesSaved"),
          )}
          <SettingRow
            label={t("settings.general.bubbleScale.title")}
            description={t("settings.general.bubbleScale.description")}
            control={(
              <ChoiceControl
                label={t("settings.general.bubbleScale.title")}
                options={bubbleScaleOptions}
                value={preferences.bubbleScale}
                disabled={locked}
                onChange={(bubbleScale) => patchPreferences({ bubbleScale }, "settings.toast.bubbleScaleSaved")}
              />
            )}
          />
          <SettingRow
            label={t("settings.general.bubbleDuration.title")}
            description={t("settings.general.bubbleDuration.description")}
            control={(
              <ChoiceControl
                label={t("settings.general.bubbleDuration.title")}
                options={bubbleDurationOptions}
                value={preferences.bubbleDurationScale}
                disabled={locked}
                onChange={(bubbleDurationScale) => patchPreferences({ bubbleDurationScale }, "settings.toast.bubbleDurationSaved")}
              />
            )}
          />
          <SettingRow
            label={t("settings.general.bubbleTheme.title")}
            description={t("settings.general.bubbleTheme.description")}
            control={(
              <Segmented
                label={t("settings.general.bubbleTheme.title")}
                options={bubbleThemeOptions}
                value={preferences.bubbleTheme}
                disabled={locked}
                onChange={(bubbleTheme) => patchPreferences({ bubbleTheme }, "settings.toast.bubbleThemeSaved")}
              />
            )}
          />
          <SettingRow
            label={t("settings.general.bubbleTest.title")}
            description={t(preferences.speechBubblesEnabled
              ? "settings.general.bubbleTest.description"
              : "settings.general.bubbleTest.disabled")}
            control={(
              <Button
                variant="secondary"
                size="compact"
                icon={<IconMessageCircle />}
                disabled={locked || !preferences.speechBubblesEnabled}
                onClick={() => void run(t("settings.busy.showing"), async () => {
                  const result = await api.showTestSpeechBubble();
                  if (result.reason === "plugin-bubble") throw new Error(t("settings.general.bubbleTest.otherBubble"));
                  if (!result.shown) throw new Error(t("settings.general.bubbleTest.notShown"));
                })}
              >
                {t("settings.general.bubbleTest.button")}
              </Button>
            )}
          />
        </SettingsGroup>

        <SettingsGroup title={t("cc.settings.group.shortcuts")}>
          <SettingRow
            label={t("settings.general.petToggleShortcut.title")}
            description={t("settings.general.petToggleShortcut.description")}
            note={shortcutError
              ? { tone: "error", text: shortcutError }
              : shortcutStatusReason ? { tone: "warning", text: shortcutStatusReason } : null}
            control={(
              <ShortcutRecorder
                label={t("settings.general.petToggleShortcut.title")}
                accelerator={preferences.petToggleShortcut ?? ""}
                disabled={locked}
                clearable
                onCapture={savePetToggleShortcut}
                onClear={() => savePetToggleShortcut("")}
              />
            )}
          />
          <SettingRow
            label={t("cc.settings.resetPosition.title")}
            description={t("cc.settings.resetPosition.description")}
            control={(
              <Button
                variant="secondary"
                size="compact"
                disabled={!!busy}
                onClick={() => void run(t("settings.busy.resetting"), async () => {
                  setSettings(await api.resetDefaultPetPosition());
                  setMessage(t("settings.toast.positionReset"));
                })}
              >
                {t("cc.settings.resetPosition.action")}
              </Button>
            )}
          />
        </SettingsGroup>

        <SettingsGroup title={t("cc.settings.group.petPool")}>
          {toggleRow(
            "settings.petPool.label",
            t("settings.petPool.description"),
            preferences.petPoolEnabled,
            (checked) => patchPreferences({ petPoolEnabled: checked }, "settings.toast.petPoolSaved"),
          )}
          {preferences.petPoolEnabled && (
            <PetPoolOrderList
              order={preferences.petPoolOrder ?? []}
              candidates={settings.petPoolCandidates}
              disabled={locked}
              onChangeOrder={updatePetPoolOrder}
            />
          )}
        </SettingsGroup>
      </>
    );
  }

  function renderVoice(): React.ReactNode {
    return (
      <VoiceDevicesSection
        snapshot={voiceDevices}
        busy={busy}
        isRefreshing={refreshingVoiceDevices}
        onSelectInputDevice={(deviceId) => saveVoiceDevice({ preferredInputDeviceId: deviceId }, "settings.voiceDevices.toast.inputSaved")}
        onSelectOutputDevice={(deviceId) => saveVoiceDevice({ preferredOutputDeviceId: deviceId }, "settings.voiceDevices.toast.outputSaved")}
        onRefresh={() => void refreshVoiceDevices()}
      />
    );
  }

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
      {error && <PageNotice tone="error" onDismiss={() => setError("")}>{error}</PageNotice>}
      {message && <PageNotice tone="success">{message}</PageNotice>}
      <div className="cc-stack">
        {tab === "general" && renderGeneral()}
        {tab === "desktop" && renderDesktop()}
        {tab === "voice" && renderVoice()}
      </div>
    </div>
  );
}

function labelledOptions(options: readonly PetScaleOption[], labelKeys: ReadonlyMap<number, string>, t: Translate): PetScaleOption[] {
  return options.map((option) => {
    const key = labelKeys.get(option.value);
    return { value: option.value, label: key ? t(key) : option.label };
  });
}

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

/** A numeric choice: segmented for short lists, a dropdown for longer ones. */
function ChoiceControl({ label, options, value, disabled, onChange }: {
  readonly label: string;
  readonly options: readonly PetScaleOption[];
  readonly value: number;
  readonly disabled: boolean;
  readonly onChange: (value: number) => void;
}) {
  if (options.length <= segmentedOptionLimit) {
    return <Segmented label={label} options={options} value={value} disabled={disabled} onChange={onChange} small />;
  }
  return <Select label={label} options={options} value={value} disabled={disabled} onChange={onChange} />;
}

/**
 * A 0–1 slider that saves when the drag ends. Keyboard steps wait for a
 * pause, since saving disables the control and would drop focus after the
 * first arrow press.
 */
function RangeControl({ label, value, disabled, onCommit }: {
  readonly label: string;
  readonly value: number;
  readonly disabled: boolean;
  readonly onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(value);
  const pointerDown = useRef(false);
  const keyboardTimer = useRef<number | undefined>(undefined);
  const savedValue = useRef(value);

  // Re-sync once a save finishes so a failed save never leaves the slider showing an unused value.
  useEffect(() => {
    savedValue.current = value;
    if (!disabled) setDraft(value);
  }, [value, disabled]);
  useEffect(() => () => window.clearTimeout(keyboardTimer.current), []);

  function commit(next: number) {
    window.clearTimeout(keyboardTimer.current);
    if (next !== savedValue.current) onCommit(next);
  }

  function commitSoon(next: number) {
    window.clearTimeout(keyboardTimer.current);
    keyboardTimer.current = window.setTimeout(() => commit(next), 400);
  }

  return (
    <span className="cc-range">
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={draft}
        disabled={disabled}
        aria-label={label}
        style={{ "--cc-range-fill": `${Math.round(draft * 100)}%` } as React.CSSProperties}
        onPointerDown={() => {
          pointerDown.current = true;
        }}
        onPointerUp={(event) => {
          pointerDown.current = false;
          commit(Number(event.currentTarget.value));
        }}
        onPointerCancel={() => {
          pointerDown.current = false;
          setDraft(savedValue.current);
        }}
        onBlur={() => {
          pointerDown.current = false;
        }}
        onChange={(event) => {
          const next = Number(event.target.value);
          setDraft(next);
          if (!pointerDown.current) commitSoon(next);
        }}
      />
      <span className="cc-range-value">{Math.round(draft * 100)}%</span>
    </span>
  );
}

/** The ordered list of pets the pet pool rotates through, with add, move and remove. */
function PetPoolOrderList({ order, candidates, disabled, onChangeOrder }: {
  readonly order: readonly string[];
  readonly candidates: ReadonlyArray<PetPoolCandidate>;
  readonly disabled: boolean;
  readonly onChangeOrder: (order: string[]) => void;
}) {
  const { t } = useI18n();
  const available = candidates.filter((candidate) => !order.includes(candidate.id));
  const [addValue, setAddValue] = useState<string | null>(null);
  const nameFor = (id: string) => candidates.find((candidate) => candidate.id === id)?.displayName ?? id;
  const selectedToAdd = addValue && available.some((candidate) => candidate.id === addValue)
    ? addValue
    : available[0]?.id ?? null;

  function move(index: number, offset: -1 | 1) {
    const target = index + offset;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    const moving = next[index] as string;
    next[index] = next[target] as string;
    next[target] = moving;
    onChangeOrder(next);
  }

  function remove(index: number) {
    onChangeOrder([...order.slice(0, index), ...order.slice(index + 1)]);
  }

  function add() {
    if (!selectedToAdd) return;
    onChangeOrder([...order, selectedToAdd]);
    setAddValue(null);
  }

  function renderAddRow(): React.ReactNode {
    if (candidates.length === 0) {
      return <span className="cc-muted">{t("cc.settings.petPool.noCandidates")}</span>;
    }
    if (available.length === 0) {
      return <span className="cc-muted">{t("cc.settings.petPool.allAdded")}</span>;
    }
    return (
      <>
        <Select
          label={t("cc.settings.petPool.pick")}
          options={available.map((candidate) => ({ value: candidate.id, label: candidate.displayName }))}
          value={selectedToAdd}
          disabled={disabled}
          onChange={setAddValue}
        />
        <Button variant="secondary" size="compact" disabled={disabled} onClick={add}>
          {t("cc.settings.petPool.add")}
        </Button>
      </>
    );
  }

  return (
    <>
      {order.length === 0 && (
        <div className="cc-row cc-pool-empty">
          <span className="cc-muted">{t("cc.settings.petPool.empty")}</span>
        </div>
      )}
      {order.map((id, index) => (
        <div key={id} className="cc-row cc-pool-row">
          <span className="cc-pool-slot">{index + 1}</span>
          <strong className="cc-pool-name">{nameFor(id)}</strong>
          <span className="cc-spacer" />
          <button
            type="button"
            className="cc-icon-button"
            aria-label={t("cc.settings.petPool.moveUp")}
            disabled={disabled || index === 0}
            onClick={() => move(index, -1)}
          >
            <IconArrowUp />
          </button>
          <button
            type="button"
            className="cc-icon-button"
            aria-label={t("cc.settings.petPool.moveDown")}
            disabled={disabled || index === order.length - 1}
            onClick={() => move(index, 1)}
          >
            <IconArrowDown />
          </button>
          <button
            type="button"
            className="cc-icon-button"
            aria-label={t("cc.settings.petPool.remove")}
            disabled={disabled}
            onClick={() => remove(index)}
          >
            <IconX />
          </button>
        </div>
      ))}
      <div className="cc-row cc-pool-add">{renderAddRow()}</div>
    </>
  );
}
