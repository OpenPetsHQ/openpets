import React, { useCallback, useEffect, useState } from "react";
import {
  IconMicrophone,
  IconMoon,
  IconRefresh,
  IconShieldExclamation,
  IconSpeakerphone,
  IconVolume,
  IconWaveform,
} from "@tabler/icons-react";

import { Button } from "../components/ui/Button.js";
import { controlCenterApi } from "../control-center-api.js";
import { useTransientToast } from "../hooks/useTransientToast.js";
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
  readonly sensitive: boolean;
  readonly icon: React.ReactNode;
};

const standardToggles: readonly GateToggle[] = [
  {
    key: "allowPluginAudio",
    titleKey: "settings.plugins.audio.title",
    descriptionKey: "settings.plugins.audio.description",
    toastKey: "settings.toast.audioSaved",
    sensitive: false,
    icon: <IconVolume size={18} />,
  },
  {
    key: "allowPluginVoice",
    titleKey: "settings.plugins.voice.title",
    descriptionKey: "settings.plugins.voice.description",
    toastKey: "settings.toast.voiceSaved",
    sensitive: false,
    icon: <IconSpeakerphone size={18} />,
  },
];

const sensitiveToggles: readonly GateToggle[] = [
  {
    key: "allowDynamicSpeech",
    titleKey: "settings.plugins.dynamicSpeech.title",
    descriptionKey: "settings.plugins.dynamicSpeech.description",
    toastKey: "settings.toast.dynamicSpeechSaved",
    sensitive: true,
    icon: <IconWaveform size={18} />,
  },
  {
    key: "allowMicrophone",
    titleKey: "settings.plugins.microphone.title",
    descriptionKey: "settings.plugins.microphone.description",
    toastKey: "settings.toast.microphoneSaved",
    sensitive: true,
    icon: <IconMicrophone size={18} />,
  },
];

/**
 * Global gates for what every plugin may do (Standard vs Sensitive) and the
 * quiet-hours schedule.
 */
export function PluginPermissionsPanel({
  activePermissionUsage,
  onStatusMessage,
  onErrorMessage,
}: {
  readonly activePermissionUsage?: { readonly dynamicSpeech: number; readonly microphone: number };
  readonly onStatusMessage?: (message: string) => void;
  readonly onErrorMessage?: (error: string) => void;
}) {
  const { t } = useI18n();
  const api = controlCenterApi();
  const [snapshot, setSnapshot] = useState<ProviderControlCenterSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const { toast: localMessage, showToast: showLocalMessage, clearToast: clearLocalMessage } = useTransientToast(2200);
  const [localError, setLocalError] = useState("");

  const reportMessage = (msg: string) => {
    if (onStatusMessage) {
      onStatusMessage(msg);
    } else {
      showLocalMessage(msg);
    }
  };

  const reportError = (err: string) => {
    setLocalError(err);
    onErrorMessage?.(err);
  };

  const load = useCallback(() => {
    setLoading(true);
    setLocalError("");
    void api.getProviderProfiles()
      .then((next) => {
        setSnapshot(next);
      })
      .catch((err: unknown) => {
        reportError(err instanceof Error ? err.message : String(err));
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

  async function patchGates(patch: ProviderGatesPatch, successKey: string) {
    setSaving(true);
    setLocalError("");
    clearLocalMessage();
    try {
      setSnapshot(await api.updateProviderGates(patch));
      reportMessage(t(successKey));
    } catch (err) {
      reportError(err instanceof Error ? err.message : String(err));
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

  function usageCountFor(key: GateToggle["key"]): number {
    if (!activePermissionUsage) return 0;
    if (key === "allowDynamicSpeech") return activePermissionUsage.dynamicSpeech;
    if (key === "allowMicrophone") return activePermissionUsage.microphone;
    return 0;
  }

  if (loading && !snapshot) {
    return (
      <div className="cc-stack" aria-busy="true">
        <div className="cc-list">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="cc-row cc-plugin-skeleton-row" />
          ))}
        </div>
      </div>
    );
  }

  if (!snapshot && localError) {
    return (
      <PageNotice tone="error">
        <span>{localError}</span>
        <span className="cc-spacer" />
        <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} onClick={load}>
          {t("common.retry")}
        </Button>
      </PageNotice>
    );
  }

  const quietSummary = quietHours.enabled
    ? t("cc.plugins.permissions.quietActive", { start: quietHours.start, end: quietHours.end })
    : t("cc.plugins.permissions.quietOff");

  return (
    <div className="cc-stack">
      {!onErrorMessage && localError && (
        <PageNotice tone="error" onDismiss={() => setLocalError("")}>{localError}</PageNotice>
      )}
      {!onStatusMessage && localMessage && (
        <PageNotice tone="success">{localMessage}</PageNotice>
      )}

      <SettingsGroup
        title={t("cc.settings.pluginPermissions.title")}
        description={t("settings.plugins.description")}
      >
        <div className="cc-perm-subhead">{t("cc.plugins.permissions.standardGroup")}</div>
        {standardToggles.map((toggle) => {
          const title = t(toggle.titleKey);
          return (
            <SettingRow
              key={toggle.key}
              icon={<span className="cc-perm-icon is-standard">{toggle.icon}</span>}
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

        <div className="cc-perm-subhead is-sensitive">
          <IconShieldExclamation size={13} aria-hidden="true" />
          {t("cc.plugins.permissions.sensitiveGroup")}
        </div>
        {sensitiveToggles.map((toggle) => {
          const title = t(toggle.titleKey);
          const activeCount = usageCountFor(toggle.key);
          return (
            <SettingRow
              key={toggle.key}
              icon={<span className="cc-perm-icon is-sensitive">{toggle.icon}</span>}
              label={(
                <span className="cc-perm-label-row">
                  <span>{title}</span>
                  <span className="cc-perm-sensitive-pill">{t("cc.plugins.permissions.sensitiveBadge")}</span>
                  {activeCount > 0 && (
                    <span className="cc-perm-usage-pill">
                      {t("cc.plugins.permissions.usedByCount", { count: activeCount })}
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
                  onChange={(checked) => void patchGates({ [toggle.key]: checked }, toggle.toastKey)}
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
