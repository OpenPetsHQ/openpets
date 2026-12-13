import React, { useEffect, useState } from "react";

import { controlCenterApi } from "../control-center-api.js";
import { useI18n } from "../i18n";
import { PageNotice, SettingRow, SettingsGroup, Switch } from "../shell/page-kit.js";
import type { ProviderControlCenterSnapshot, ProviderGates, ProviderGatesPatch } from "../settings/providers/index.js";
import "./plugin-permissions.css";

const defaultQuietHours: ProviderGates["quietHours"] = { enabled: false, start: "22:00", end: "08:00" };

type GateToggle = {
  readonly key: "allowPluginAudio" | "allowPluginVoice" | "allowDynamicSpeech" | "allowMicrophone";
  readonly titleKey: string;
  readonly descriptionKey: string;
  readonly toastKey: string;
};

const capabilityToggles: readonly GateToggle[] = [
  {
    key: "allowPluginAudio",
    titleKey: "settings.plugins.audio.title",
    descriptionKey: "settings.plugins.audio.description",
    toastKey: "settings.toast.audioSaved",
  },
  {
    key: "allowPluginVoice",
    titleKey: "settings.plugins.voice.title",
    descriptionKey: "settings.plugins.voice.description",
    toastKey: "settings.toast.voiceSaved",
  },
  {
    key: "allowDynamicSpeech",
    titleKey: "settings.plugins.dynamicSpeech.title",
    descriptionKey: "settings.plugins.dynamicSpeech.description",
    toastKey: "settings.toast.dynamicSpeechSaved",
  },
  {
    key: "allowMicrophone",
    titleKey: "settings.plugins.microphone.title",
    descriptionKey: "settings.plugins.microphone.description",
    toastKey: "settings.toast.microphoneSaved",
  },
];

/**
 * Global gates for what every plugin may do (sound, voice, AI speech,
 * microphone) and the quiet-hours window. Loads and saves the provider gates
 * on its own, so the Plugins page only has to mount it.
 */
export function PluginPermissionsPanel() {
  const { t } = useI18n();
  const api = controlCenterApi();
  const [snapshot, setSnapshot] = useState<ProviderControlCenterSnapshot | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      void api.getProviderProfiles()
        .then((next) => {
          if (!cancelled) setSnapshot(next);
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(err instanceof Error ? err.message : String(err));
        });
    };
    load();
    const unsubProviders = api.onProvidersRefresh?.(load);
    return () => {
      cancelled = true;
      unsubProviders?.();
    };
  }, []);

  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(""), 2200);
    return () => window.clearTimeout(timeout);
  }, [message]);

  async function patchGates(patch: ProviderGatesPatch, successKey: string) {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      setSnapshot(await api.updateProviderGates(patch));
      setMessage(t(successKey));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  const gates = snapshot?.gates ?? null;
  const quietHours = gates?.quietHours ?? defaultQuietHours;
  const disabled = !gates || saving;

  function patchQuietHours(patch: Partial<ProviderGates["quietHours"]>) {
    void patchGates({ quietHours: { ...quietHours, ...patch } }, "settings.toast.quietHoursSaved");
  }

  return (
    <div className="cc-stack">
      {error && <PageNotice tone="error" onDismiss={() => setError("")}>{error}</PageNotice>}
      {message && <PageNotice tone="success">{message}</PageNotice>}

      <SettingsGroup
        title={t("cc.settings.pluginPermissions.title")}
        description={t("settings.plugins.description")}
      >
        {capabilityToggles.map((toggle) => {
          const title = t(toggle.titleKey);
          return (
            <SettingRow
              key={toggle.key}
              label={title}
              description={t(toggle.descriptionKey)}
              control={(
                <Switch
                  label={title}
                  checked={gates?.[toggle.key] ?? false}
                  disabled={disabled}
                  onChange={(checked) => void patchGates({ [toggle.key]: checked }, toggle.toastKey)}
                />
              )}
            />
          );
        })}
      </SettingsGroup>

      <SettingsGroup title={t("settings.plugins.quietHours.title")}>
        <SettingRow
          label={t("settings.plugins.quietHours.title")}
          description={t("settings.plugins.quietHours.description")}
          control={(
            <Switch
              label={t("settings.plugins.quietHours.title")}
              checked={quietHours.enabled}
              disabled={disabled}
              onChange={(enabled) => patchQuietHours({ enabled })}
            />
          )}
        />
        <SettingRow
          label={t("settings.plugins.quietWindow.title")}
          description={t("settings.plugins.quietWindow.description")}
          control={(
            <span className="cc-time-range">
              <input
                type="time"
                className="cc-input"
                aria-label={t("cc.settings.pluginPermissions.quietStart")}
                value={quietHours.start}
                disabled={disabled}
                onChange={(event) => patchQuietHours({ start: event.target.value })}
              />
              <span className="cc-muted">{t("common.to")}</span>
              <input
                type="time"
                className="cc-input"
                aria-label={t("cc.settings.pluginPermissions.quietEnd")}
                value={quietHours.end}
                disabled={disabled}
                onChange={(event) => patchQuietHours({ end: event.target.value })}
              />
            </span>
          )}
        />
      </SettingsGroup>
    </div>
  );
}
