import React, { useCallback, useEffect, useState } from "react";
import {
  IconMicrophone,
  IconMoon,
  IconSpeakerphone,
  IconVolume,
} from "@tabler/icons-react";

import { RowSkeletons } from "../components/ui/Loading.js";
import { controlCenterApi } from "../control-center-api.js";
import { useI18n } from "../i18n";
import { LoadFailed, SettingRow, SettingsGroup, Switch } from "../shell/page-kit.js";
import type { ProviderControlCenterSnapshot, ProviderGates, ProviderGatesPatch } from "../settings/providers/index.js";
import "./plugin-permissions.css";

const defaultQuietHours: ProviderGates["quietHours"] = { enabled: false, start: "22:00", end: "08:00" };

type GateToggle = {
  readonly key: "allowPluginAudio" | "allowPluginVoice" | "allowMicrophone";
  readonly titleKey: string;
  readonly descriptionKey: string;
  readonly icon: React.ReactNode;
};

const gateToggles: readonly GateToggle[] = [
  {
    key: "allowPluginAudio",
    titleKey: "settings.plugins.audio.title",
    descriptionKey: "settings.plugins.audio.description",
    icon: <IconVolume size={18} />,
  },
  {
    key: "allowPluginVoice",
    titleKey: "settings.plugins.voice.title",
    descriptionKey: "settings.plugins.voice.description",
    icon: <IconSpeakerphone size={18} />,
  },
  {
    key: "allowMicrophone",
    titleKey: "settings.plugins.microphone.title",
    descriptionKey: "settings.plugins.microphone.description",
    icon: <IconMicrophone size={18} />,
  },
];

/**
 * Global sound, voice, and microphone switches for every plugin, plus the
 * quiet-hours schedule.
 */
export function PluginPermissionsPanel({
  microphonePluginCount = 0,
  onError,
}: {
  readonly microphonePluginCount?: number;
  readonly onError: (error: string) => void;
}) {
  const { t } = useI18n();
  const api = controlCenterApi();
  const [snapshot, setSnapshot] = useState<ProviderControlCenterSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    setLoadError("");
    void api.getProviderProfiles()
      .then((next) => {
        setSnapshot(next);
      })
      .catch((err: unknown) => {
        setLoadError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        setLoading(false);
      });
  }, [api]);

  useEffect(() => {
    load();
    const unsubProviders = api.onProvidersRefresh?.(load);
    return () => {
      unsubProviders?.();
    };
  }, [api, load]);

  async function patchGates(patch: ProviderGatesPatch) {
    setSaving(true);
    onError("");
    try {
      setSnapshot(await api.updateProviderGates(patch));
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  const gates = snapshot?.gates ?? null;
  const quietHours = gates?.quietHours ?? defaultQuietHours;
  const disabled = !gates || saving;

  function patchQuietHours(patch: Partial<ProviderGates["quietHours"]>) {
    void patchGates({ quietHours: { ...quietHours, ...patch } });
  }

  if (loading && !snapshot) {
    return (
      <div className="cc-list"><RowSkeletons count={4} /></div>
    );
  }

  if (!snapshot) {
    return <LoadFailed message={loadError} onRetry={load} />;
  }

  const quietSummary = quietHours.enabled
    ? t("cc.plugins.permissions.quietActive", { start: quietHours.start, end: quietHours.end })
    : t("cc.plugins.permissions.quietOff");

  return (
    <div className="cc-stack">
      <SettingsGroup
        title={t("cc.settings.pluginPermissions.title")}
        description={t("settings.plugins.description")}
      >
        {gateToggles.map((toggle) => {
          const title = t(toggle.titleKey);
          const showUsage = toggle.key === "allowMicrophone" && microphonePluginCount > 0;
          return (
            <SettingRow
              key={toggle.key}
              icon={<span className="cc-perm-icon">{toggle.icon}</span>}
              label={(
                <span className="cc-perm-label-row">
                  <span>{title}</span>
                  {showUsage && (
                    <span className="cc-perm-usage-pill">
                      {t("cc.plugins.permissions.usedByCount", { count: microphonePluginCount })}
                    </span>
                  )}
                </span>
              )}
              description={t(toggle.descriptionKey)}
              control={(
                <Switch
                  label={title}
                  checked={gates?.[toggle.key] ?? false}
                  disabled={disabled}
                  onChange={(checked) => void patchGates({ [toggle.key]: checked })}
                />
              )}
            />
          );
        })}
      </SettingsGroup>

      <SettingsGroup
        title={t("settings.plugins.quietHours.title")}
        description={t("settings.plugins.quietHours.description")}
        actions={(
          <div className="cc-quiet-header-controls">
            <span className={`cc-quiet-summary ${quietHours.enabled ? "is-on" : ""}`}>
              <IconMoon size={13} aria-hidden="true" />
              {quietSummary}
            </span>
            <Switch
              label={t("settings.plugins.quietHours.title")}
              checked={quietHours.enabled}
              disabled={disabled}
              onChange={(enabled) => patchQuietHours({ enabled })}
            />
          </div>
        )}
      >
        <div className={quietHours.enabled ? "" : "cc-row-muted"}>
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
                  disabled={disabled || !quietHours.enabled}
                  onChange={(event) => patchQuietHours({ start: event.target.value })}
                />
                <span className="cc-muted">{t("common.to")}</span>
                <input
                  type="time"
                  className="cc-input"
                  aria-label={t("cc.settings.pluginPermissions.quietEnd")}
                  value={quietHours.end}
                  disabled={disabled || !quietHours.enabled}
                  onChange={(event) => patchQuietHours({ end: event.target.value })}
                />
              </span>
            )}
          />
        </div>
      </SettingsGroup>
    </div>
  );
}
