import { useCallback, useEffect, useState } from "react";

import { controlCenterApi } from "../control-center-api.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import { showToast } from "../shell/toasts.js";
import { useAppSettings } from "./AppSettingsContext.js";
import type { VoiceDevicesSnapshot } from "./general/index.js";
import type { LaunchAtLoginState, PreferencePatch, UnifiedUpdateSnapshot } from "./settings-types.js";

export type SettingsBusyScope = "app" | "updates" | "desktop" | "voice";

/**
 * Coordinates Settings page state, auxiliary host fetches (launch at login,
 * voice devices, plugin mover availability, unified update snapshot), and
 * per-section guarded mutations with stale-response protection.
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
  const [voiceDevicesError, setVoiceDevicesError] = useState<string | null>(null);
  const [refreshingVoiceDevices, setRefreshingVoiceDevices] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [shortcutError, setShortcutError] = useState("");
  const [busyByScope, setBusyByScope] = useState<Record<SettingsBusyScope, string>>({
    app: "",
    updates: "",
    desktop: "",
    voice: "",
  });
  const [error, setError] = useState("");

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
    const [launchResult, voiceResult] = await Promise.allSettled([
      api.getLaunchAtLogin(),
      api.getVoiceDevices(),
      refreshMoverState(),
    ]);
    if (!auxRequests.isCurrent(reqId)) return;
    if (launchResult.status === "fulfilled") {
      setLaunchAtLogin(launchResult.value);
    }
    if (voiceResult.status === "fulfilled") {
      setVoiceDevices(voiceResult.value);
      setVoiceDevicesError(null);
    } else {
      setVoiceDevices(null);
      const reason = voiceResult.reason;
      setVoiceDevicesError(reason instanceof Error ? reason.message : t("settings.voiceDevices.toast.refreshFailed"));
    }
  }, [api, auxRequests, refreshMoverState, t]);

  const loadAllSettings = useCallback(async () => {
    setInitialLoading(true);
    setError("");
    try {
      await Promise.all([
        refreshSettings(),
        loadAuxiliarySettings(),
      ]);
    } finally {
      if (auxRequests.isMounted()) {
        setInitialLoading(false);
      }
    }
  }, [refreshSettings, loadAuxiliarySettings, auxRequests]);

  useEffect(() => {
    void loadAllSettings().catch((err: unknown) => {
      if (auxRequests.isMounted()) reportError(err);
    });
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

  const runScoped = useCallback(async (
    scope: SettingsBusyScope,
    label: string,
    fn: () => Promise<void>,
  ) => {
    try {
      setBusyByScope((current) => ({ ...current, [scope]: label }));
      setError("");
      await fn();
    } catch (err) {
      if (auxRequests.isMounted()) reportError(err);
    } finally {
      if (auxRequests.isMounted()) {
        setBusyByScope((current) => ({ ...current, [scope]: "" }));
      }
    }
  }, [auxRequests, reportError]);

  const patchPreferences = useCallback((
    scope: SettingsBusyScope,
    patch: PreferencePatch,
  ) => {
    void runScoped(scope, t("settings.busy.saving"), async () => {
      const next = await api.updatePreferences(patch);
      if (!auxRequests.isMounted()) return;
      applySettingsSnapshot(next);
    });
  }, [api, applySettingsSnapshot, auxRequests, runScoped, t]);

  const savePetToggleShortcut = useCallback((value: string) => {
    setShortcutError("");
    void runScoped("desktop", t("settings.busy.saving"), async () => {
      try {
        const next = await api.updatePreferences({ petToggleShortcut: value });
        if (!auxRequests.isMounted()) return;
        applySettingsSnapshot(next);
        const saved = next.preferences.petToggleShortcut ?? "";
        const status = next.petToggleShortcutStatus;
        const registered = status?.status === "registered" && status.accelerator === value && !status.reason;
        const accepted = saved === value && (value === "" || registered);
        if (accepted) {
          return;
        }
        const reason = status?.reason ?? t("settings.general.petToggleShortcut.failed");
        setShortcutError(reason);
      } catch (err) {
        if (!auxRequests.isMounted()) return;
        const reason = err instanceof Error ? err.message : t("settings.general.petToggleShortcut.failed");
        setShortcutError(reason);
      }
    });
  }, [api, applySettingsSnapshot, auxRequests, runScoped, t]);

  const changeLocale = useCallback((value: string) => {
    void runScoped("app", t("settings.busy.saving"), async () => {
      const next = await api.updatePreferences({ locale: value });
      if (!auxRequests.isMounted()) return;
      applySettingsSnapshot(next);
      reloadI18n();
    });
  }, [api, applySettingsSnapshot, auxRequests, reloadI18n, runScoped, t]);

  const updatePetPoolOrder = useCallback((ids: string[]) => {
    void runScoped("desktop", t("settings.busy.saving"), async () => {
      const next = await api.setPetPoolOrder(ids);
      if (!auxRequests.isMounted()) return;
      applySettingsSnapshot(next);
    });
  }, [api, applySettingsSnapshot, auxRequests, runScoped, t]);

  const saveVoiceDevice = useCallback((
    patch: { preferredInputDeviceId?: string | null; preferredOutputDeviceId?: string | null },
  ) => {
    void runScoped("voice", t("settings.voiceDevices.busy.saving"), async () => {
      const next = await api.saveVoiceDevicePreferences(patch);
      if (!auxRequests.isMounted()) return;
      setVoiceDevices(next);
      setVoiceDevicesError(null);
    });
  }, [api, auxRequests, runScoped, t]);

  const refreshVoiceDevices = useCallback(async () => {
    const reqId = voiceRequests.begin();
    setRefreshingVoiceDevices(true);
    setVoiceDevicesError(null);
    try {
      const next = await api.refreshVoiceDevices();
      if (!voiceRequests.isCurrent(reqId)) return;
      setVoiceDevices(next);
      setVoiceDevicesError(null);
      showToast(t("settings.voiceDevices.toast.refreshed"));
    } catch (err) {
      if (voiceRequests.isCurrent(reqId)) {
        const reason = err instanceof Error ? err.message : t("settings.voiceDevices.toast.refreshFailed");
        setVoiceDevicesError(reason);
      }
    } finally {
      if (voiceRequests.isMounted()) {
        setRefreshingVoiceDevices(false);
      }
    }
  }, [api, t, voiceRequests]);

  const setLaunchAtLoginPreference = useCallback((checked: boolean) => {
    void runScoped("app", t("settings.busy.saving"), async () => {
      const next = await api.setLaunchAtLogin(checked);
      if (!auxRequests.isMounted()) return;
      setLaunchAtLogin(next);
    });
  }, [api, auxRequests, runScoped, t]);

  return {
    api,
    settings,
    initialLoading,
    applySettingsSnapshot,
    launchAtLogin,
    unifiedUpdates,
    moverActive,
    voiceDevices,
    voiceDevicesError,
    refreshingVoiceDevices,
    shortcutError,
    busyByScope,
    error,
    clearError: () => setError(""),
    reloadAll: () => void loadAllSettings().catch((err: unknown) => {
      if (auxRequests.isMounted()) reportError(err);
    }),
    runScoped,
    patchPreferences,
    savePetToggleShortcut,
    changeLocale,
    updatePetPoolOrder,
    saveVoiceDevice,
    refreshVoiceDevices,
    setLaunchAtLogin: setLaunchAtLoginPreference,
  };
}
