import { useCallback, useEffect, useState } from "react";

import { controlCenterApi } from "../control-center-api.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import { useTransientToast } from "../hooks/useTransientToast.js";
import { useAppSettings } from "./AppSettingsContext.js";
import type { VoiceDevicesSnapshot } from "./general/index.js";
import type { LaunchAtLoginState, PreferencePatch, UnifiedUpdateSnapshot } from "./settings-types.js";

/**
 * Coordinates Settings page state, auxiliary host fetches (launch at login,
 * voice devices, plugin mover availability, unified update snapshot), and
 * guarded mutations with stale-response protection.
 */
export function useSettingsStore(t: (key: string, vars?: Record<string, string | number>) => string) {
  const {
    settings,
    settingsRevision,
    reloadI18n,
    refreshSettings,
    applySettingsSnapshot,
  } = useAppSettings();
  const api = controlCenterApi();

  const [launchAtLogin, setLaunchAtLogin] = useState<LaunchAtLoginState | null>(null);
  const [unifiedUpdates, setUnifiedUpdates] = useState<UnifiedUpdateSnapshot | null>(null);
  const [moverActive, setMoverActive] = useState(false);
  const [voiceDevices, setVoiceDevices] = useState<VoiceDevicesSnapshot | null>(null);
  const [refreshingVoiceDevices, setRefreshingVoiceDevices] = useState(false);
  const [shortcutError, setShortcutError] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const { toast: message, showToast: showMessage, clearToast: clearMessage } = useTransientToast(2200);

  const moverRequests = useLatestRequest();
  const auxRequests = useLatestRequest();
  const voiceRequests = useLatestRequest();

  const reportError = useCallback((err: unknown) => {
    setError(err instanceof Error ? err.message : String(err));
  }, []);

  const refreshMoverState = useCallback(async () => {
    const reqId = moverRequests.begin();
    const plugins = await api.getPluginsSnapshot().catch(() => null);
    if (!moverRequests.isCurrent(reqId)) return;
    const active = (plugins?.plugins ?? []).some((plugin) => {
      return plugin.enabled && plugin.approvedPermissions.includes("pet:move");
    });
    setMoverActive(active);
  }, [api, moverRequests]);

  const loadAuxiliarySettings = useCallback(async () => {
    const reqId = auxRequests.begin();
    const [nextLaunch, nextVoiceDevices] = await Promise.all([
      api.getLaunchAtLogin(),
      api.getVoiceDevices().catch(() => null),
      refreshMoverState(),
    ]);
    if (!auxRequests.isCurrent(reqId)) return;
    setLaunchAtLogin(nextLaunch);
    setVoiceDevices(nextVoiceDevices);
  }, [api, auxRequests, refreshMoverState]);

  const loadAllSettings = useCallback(async () => {
    setError("");
    await Promise.all([
      refreshSettings(),
      loadAuxiliarySettings(),
    ]);
  }, [refreshSettings, loadAuxiliarySettings]);

  useEffect(() => {
    void loadAllSettings().catch((err: unknown) => {
      if (auxRequests.isMounted()) reportError(err);
    });
    // Companion visibility or external settings updates (pet menu, CLI / AI Setup) reload cleanly.
    const unsubDashboard = api.onDashboardRefresh?.(() => {
      void loadAllSettings().catch((err: unknown) => {
        if (auxRequests.isMounted()) reportError(err);
      });
    });
    return () => {
      unsubDashboard?.();
    };
  }, [api, loadAllSettings, auxRequests, reportError]);

  useEffect(() => {
    if (settingsRevision === 0) return;
    void loadAuxiliarySettings().catch((err: unknown) => {
      if (auxRequests.isMounted()) reportError(err);
    });
  }, [settingsRevision, loadAuxiliarySettings, auxRequests, reportError]);

  useEffect(() => api.onPluginsRefresh(() => {
    void refreshMoverState();
  }), [api, refreshMoverState]);

  useEffect(() => {
    let closed = false;
    let receivedUpdate = false;
    const unsubscribe = api.onUpdateSnapshotChanged((snapshot) => {
      if (closed) return;
      receivedUpdate = true;
      setUnifiedUpdates(snapshot);
    });
    void api.getUnifiedUpdateSnapshot().then((snapshot) => {
      if (!closed && !receivedUpdate) {
        setUnifiedUpdates(snapshot);
      }
    }).catch((err: unknown) => {
      if (!closed) {
        reportError(err);
      }
    });
    return () => {
      closed = true;
      unsubscribe();
    };
  }, [api, reportError]);

  const run = useCallback(async (label: string, fn: () => Promise<void>) => {
    try {
      setBusy(label);
      setError("");
      clearMessage();
      await fn();
    } catch (err) {
      if (auxRequests.isMounted()) reportError(err);
    } finally {
      if (auxRequests.isMounted()) setBusy("");
    }
  }, [auxRequests, clearMessage, reportError]);

  const patchPreferences = useCallback((patch: PreferencePatch, successKey: string) => {
    void run(t("settings.busy.saving"), async () => {
      const next = await api.updatePreferences(patch);
      if (!auxRequests.isMounted()) return;
      applySettingsSnapshot(next);
      showMessage(t(successKey));
    });
  }, [api, applySettingsSnapshot, auxRequests, run, showMessage, t]);

  const savePetToggleShortcut = useCallback((value: string) => {
    setShortcutError("");
    void run(t("settings.busy.saving"), async () => {
      try {
        const next = await api.updatePreferences({ petToggleShortcut: value });
        if (!auxRequests.isMounted()) return;
        applySettingsSnapshot(next);
        const saved = next.preferences.petToggleShortcut ?? "";
        const status = next.petToggleShortcutStatus;
        const registered = status?.status === "registered" && status.accelerator === value && !status.reason;
        const accepted = saved === value && (value === "" || registered);
        if (accepted) {
          showMessage(t("settings.toast.petToggleShortcutSaved"));
          return;
        }
        const reason = status?.reason ?? t("settings.general.petToggleShortcut.failed");
        setShortcutError(reason);
        setError(reason);
      } catch (err) {
        if (!auxRequests.isMounted()) return;
        const reason = err instanceof Error ? err.message : t("settings.general.petToggleShortcut.failed");
        setShortcutError(reason);
        setError(reason);
      }
    });
  }, [api, applySettingsSnapshot, auxRequests, run, showMessage, t]);

  const changeLocale = useCallback((value: string) => {
    void run(t("settings.busy.saving"), async () => {
      const next = await api.updatePreferences({ locale: value });
      if (!auxRequests.isMounted()) return;
      applySettingsSnapshot(next);
      reloadI18n();
      showMessage(t("cc.settings.toast.saved"));
    });
  }, [api, applySettingsSnapshot, auxRequests, reloadI18n, run, showMessage, t]);

  const updatePetPoolOrder = useCallback((ids: string[]) => {
    void run(t("settings.busy.saving"), async () => {
      const next = await api.setPetPoolOrder(ids);
      if (!auxRequests.isMounted()) return;
      applySettingsSnapshot(next);
      showMessage(t("cc.settings.toast.saved"));
    });
  }, [api, applySettingsSnapshot, auxRequests, run, showMessage, t]);

  const saveVoiceDevice = useCallback((
    patch: { preferredInputDeviceId?: string | null; preferredOutputDeviceId?: string | null },
    successKey: string,
  ) => {
    void run(t("settings.voiceDevices.busy.saving"), async () => {
      const next = await api.saveVoiceDevicePreferences(patch);
      if (!auxRequests.isMounted()) return;
      setVoiceDevices(next);
      showMessage(t(successKey));
    });
  }, [api, auxRequests, run, showMessage, t]);

  const refreshVoiceDevices = useCallback(async () => {
    const reqId = voiceRequests.begin();
    setRefreshingVoiceDevices(true);
    try {
      const next = await api.refreshVoiceDevices();
      if (!voiceRequests.isCurrent(reqId)) return;
      setVoiceDevices(next);
      showMessage(t("settings.voiceDevices.toast.refreshed"));
    } catch (err) {
      if (voiceRequests.isCurrent(reqId)) {
        setError(err instanceof Error ? err.message : t("settings.voiceDevices.toast.refreshFailed"));
      }
    } finally {
      if (voiceRequests.isMounted()) {
        setRefreshingVoiceDevices(false);
      }
    }
  }, [api, showMessage, t, voiceRequests]);

  const setLaunchAtLoginPreference = useCallback((checked: boolean) => {
    void run(t("settings.busy.saving"), async () => {
      const next = await api.setLaunchAtLogin(checked);
      if (!auxRequests.isMounted()) return;
      setLaunchAtLogin(next);
      showMessage(t("settings.toast.loginStartupSaved"));
    });
  }, [api, auxRequests, run, showMessage, t]);

  return {
    api,
    settings,
    applySettingsSnapshot,
    launchAtLogin,
    unifiedUpdates,
    moverActive,
    voiceDevices,
    refreshingVoiceDevices,
    shortcutError,
    busy,
    message,
    error,
    clearError: () => setError(""),
    showMessage,
    run,
    patchPreferences,
    savePetToggleShortcut,
    changeLocale,
    updatePetPoolOrder,
    saveVoiceDevice,
    refreshVoiceDevices,
    setLaunchAtLogin: setLaunchAtLoginPreference,
  };
}
