import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import { I18nProvider, type I18nSnapshot } from "../i18n";
import type { AppearanceTheme, SettingsState } from "./settings-types.js";

function resolveAppearanceTheme(theme: AppearanceTheme): "light" | "dark" {
  if (theme === "dark" || theme === "light") return theme;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyAppearanceTheme(theme: AppearanceTheme): void {
  const resolved = resolveAppearanceTheme(theme);
  document.documentElement.dataset.appearanceTheme = theme;
  document.body.classList.toggle("theme-dark", resolved === "dark");
  document.body.classList.toggle("theme-light", resolved === "light");
  document.body.style.colorScheme = resolved;
}

export interface AppSettingsContextValue {
  readonly settings: SettingsState | null;
  readonly appearanceTheme: AppearanceTheme;
  readonly settingsRevision: number;
  reloadI18n(): void;
  refreshSettings(): Promise<SettingsState>;
  applySettingsSnapshot(next: SettingsState): void;
  updateAppearanceTheme(theme: AppearanceTheme): void;
}

const AppSettingsContext = createContext<AppSettingsContextValue | null>(null);

/**
 * Single owner of Control Center i18n snapshot, settings snapshot, appearance
 * theme application, and `onSettingsRefresh` IPC subscription.
 */
export function AppSettingsProvider({
  api,
  children,
}: {
  readonly api: ControlCenterApi;
  readonly children: React.ReactNode;
}) {
  const [i18n, setI18n] = useState<I18nSnapshot | null>(null);
  const [settings, setSettings] = useState<SettingsState | null>(null);
  const [appearanceTheme, setAppearanceTheme] = useState<AppearanceTheme>("system");
  const [settingsRevision, setSettingsRevision] = useState(0);
  const mountedRef = useRef(true);

  const reloadI18n = useCallback(() => {
    void api.getI18n()
      .then((snapshot) => {
        if (!mountedRef.current) return;
        setI18n(snapshot);
        document.documentElement.lang = snapshot.locale;
      })
      .catch(() => undefined);
  }, [api]);

  const applySettingsSnapshot = useCallback((next: SettingsState) => {
    setSettings(next);
    const nextTheme = next.preferences.appearanceTheme;
    setAppearanceTheme(nextTheme);
    applyAppearanceTheme(nextTheme);
  }, []);

  const refreshSettings = useCallback(async (): Promise<SettingsState> => {
    const next = await api.getSettingsState();
    if (mountedRef.current) {
      applySettingsSnapshot(next);
    }
    return next;
  }, [api, applySettingsSnapshot]);

  const updateAppearanceTheme = useCallback((theme: AppearanceTheme) => {
    setAppearanceTheme(theme);
    applyAppearanceTheme(theme);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    reloadI18n();
    void refreshSettings().catch(() => undefined);
    const unsubscribe = api.onSettingsRefresh(() => {
      reloadI18n();
      void api.getSettingsState()
        .then((snapshot) => {
          if (!mountedRef.current) return;
          applySettingsSnapshot(snapshot);
          setSettingsRevision((revision) => revision + 1);
        })
        .catch(() => undefined);
    });
    return () => {
      mountedRef.current = false;
      unsubscribe();
    };
  }, [api, reloadI18n, refreshSettings, applySettingsSnapshot]);

  useEffect(() => {
    applyAppearanceTheme(appearanceTheme);
    if (appearanceTheme !== "system") return;
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!media) return;
    const handleChange = () => applyAppearanceTheme("system");
    media.addEventListener("change", handleChange);
    return () => media.removeEventListener("change", handleChange);
  }, [appearanceTheme]);

  const value = useMemo<AppSettingsContextValue>(() => ({
    settings,
    appearanceTheme,
    settingsRevision,
    reloadI18n,
    refreshSettings,
    applySettingsSnapshot,
    updateAppearanceTheme,
  }), [
    settings,
    appearanceTheme,
    settingsRevision,
    reloadI18n,
    refreshSettings,
    applySettingsSnapshot,
    updateAppearanceTheme,
  ]);

  return (
    <I18nProvider snapshot={i18n} onReload={reloadI18n}>
      <AppSettingsContext.Provider value={value}>
        {children}
      </AppSettingsContext.Provider>
    </I18nProvider>
  );
}

export function useAppSettings(): AppSettingsContextValue {
  const ctx = useContext(AppSettingsContext);
  if (!ctx) {
    throw new Error("useAppSettings must be used within AppSettingsProvider.");
  }
  return ctx;
}
