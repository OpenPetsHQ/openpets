import React from "react";
import { IconRefresh } from "@tabler/icons-react";

import { Button } from "../../components/ui/Button.js";
import { useI18n } from "../../i18n.js";
import { PageNotice, Select, SettingRow, SettingsGroup, type ChoiceOption } from "../../shell/page-kit.js";
import type { VoiceDeviceDescription, VoiceDevicesSnapshot } from "./types.js";

export type VoiceDevicesSectionProps = {
  readonly snapshot: VoiceDevicesSnapshot | null;
  readonly loadError?: string | null;
  readonly busy?: string;
  readonly isRefreshing?: boolean;
  readonly onSelectInputDevice: (deviceId: string | null) => void;
  readonly onSelectOutputDevice: (deviceId: string | null) => void;
  readonly onRefresh: () => void;
};

/** Empty string stands for "follow the system default" in the device pickers. */
const systemDefaultValue = "";

/**
 * Microphone and speaker preferences for voice features. Matches the clean
 * text-led row weight of General and Pets on desktop, surfacing warnings in a
 * PageNotice rather than raw orange inline lines.
 */
export function VoiceDevicesSection({
  snapshot,
  loadError = null,
  busy,
  isRefreshing = false,
  onSelectInputDevice,
  onSelectOutputDevice,
  onRefresh,
}: VoiceDevicesSectionProps) {
  const { t } = useI18n();
  const isBusy = Boolean(busy) || isRefreshing;

  function deviceOptions(
    devices: readonly VoiceDeviceDescription[],
    preferredId: string | null,
    fallbackName: string,
  ): ChoiceOption<string>[] {
    const options: ChoiceOption<string>[] = [
      { value: systemDefaultValue, label: t("settings.voiceDevices.systemDefaultOption") },
    ];
    devices.forEach((device, index) => {
      const label = device.label.trim() ? device.label : `${fallbackName} ${index + 1}`;
      options.push({ value: device.deviceId, label });
    });
    const preferredMissing = preferredId !== null && !devices.some((device) => device.deviceId === preferredId);
    if (preferredMissing) {
      const compactId = preferredId.length > 24 ? `${preferredId.slice(0, 22)}…` : preferredId;
      options.push({
        value: preferredId,
        label: `${compactId} (${t("settings.voiceDevices.disconnectedOption")})`,
      });
    }
    return options;
  }

  const warnings: string[] = [];
  if (snapshot) {
    if (snapshot.inputResolution === "preferred-unavailable") {
      warnings.push(t("settings.voiceDevices.inputDisconnectedNotice"));
    } else if (snapshot.input.status === "requires-permission") {
      warnings.push(t("settings.voiceDevices.inputPermissionNotice"));
    } else if (snapshot.input.status === "unavailable" && snapshot.input.devices.length === 0) {
      warnings.push(t("settings.voiceDevices.inputEmpty"));
    }

    if (snapshot.outputSelectionStatus === "unsupported") {
      warnings.push(t("settings.voiceDevices.outputUnsupportedBody"));
    } else if (snapshot.outputSelectionStatus === "unavailable") {
      warnings.push(t("settings.voiceDevices.outputCapabilityUnavailableBody"));
    } else if (snapshot.outputResolution === "preferred-unavailable") {
      warnings.push(t("settings.voiceDevices.outputDisconnectedNotice"));
    } else if (snapshot.output.status === "unavailable" && snapshot.output.devices.length === 0) {
      warnings.push(t("settings.voiceDevices.outputEnumerationUnavailable"));
    }
  }

  function renderInputControl(): React.ReactNode {
    if (!snapshot) {
      const key = isRefreshing ? "settings.voiceDevices.status.loading" : "settings.voiceDevices.status.unavailable";
      return <span className="cc-muted">{t(key)}</span>;
    }
    const noDevices = snapshot.input.devices.length === 0 && snapshot.preferredInputDeviceId === null;
    return (
      <Select
        label={t("settings.voiceDevices.inputLabel")}
        options={deviceOptions(snapshot.input.devices, snapshot.preferredInputDeviceId, t("settings.voiceDevices.microphone"))}
        value={snapshot.preferredInputDeviceId ?? systemDefaultValue}
        disabled={isBusy || noDevices}
        onChange={(value) => onSelectInputDevice(value || null)}
      />
    );
  }

  function renderOutputControl(): React.ReactNode {
    if (!snapshot) {
      const key = isRefreshing ? "settings.voiceDevices.status.loading" : "settings.voiceDevices.status.unavailable";
      return <span className="cc-muted">{t(key)}</span>;
    }
    if (snapshot.outputSelectionStatus !== "supported") {
      return <span className="cc-muted">{t("settings.voiceDevices.status.osDefaultOnly")}</span>;
    }
    const noDevices = snapshot.output.devices.length === 0 && snapshot.preferredOutputDeviceId === null;
    return (
      <Select
        label={t("settings.voiceDevices.outputLabel")}
        options={deviceOptions(snapshot.output.devices, snapshot.preferredOutputDeviceId, t("settings.voiceDevices.speaker"))}
        value={snapshot.preferredOutputDeviceId ?? systemDefaultValue}
        disabled={isBusy || noDevices}
        onChange={(value) => onSelectOutputDevice(value || null)}
      />
    );
  }

  return (
    <div className="cc-stack">
      {loadError && (
        <PageNotice tone="error">
          <span className="cc-banner-inline">
            <span>{loadError}</span>
            <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} disabled={isBusy} onClick={onRefresh}>
              {t("common.retry")}
            </Button>
          </span>
        </PageNotice>
      )}

      {warnings.length > 0 && (
        <PageNotice tone="warning">
          <div className="cc-voice-warning-box">
            <div className="cc-voice-warning-lines">
              {warnings.map((line) => (
                <span key={line}>{line}</span>
              ))}
              <small className="cc-muted">{t("settings.voiceDevices.osGuidance")}</small>
            </div>
            <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} disabled={isBusy} onClick={onRefresh}>
              {isRefreshing ? t("settings.voiceDevices.refreshing") : t("settings.voiceDevices.refresh")}
            </Button>
          </div>
        </PageNotice>
      )}

      <SettingsGroup
        title={t("settings.voiceDevices.title")}
        description={t("settings.voiceDevices.subtitle")}
        actions={(
          <Button variant="secondary" size="compact" icon={<IconRefresh size={14} />} disabled={isBusy} onClick={onRefresh}>
            {isRefreshing ? t("settings.voiceDevices.refreshing") : t("settings.voiceDevices.refresh")}
          </Button>
        )}
      >
        <SettingRow
          label={t("settings.voiceDevices.inputTitle")}
          description={t("settings.voiceDevices.inputNote")}
          control={renderInputControl()}
        />
        <SettingRow
          label={t("settings.voiceDevices.outputTitle")}
          description={t("settings.voiceDevices.outputNote")}
          control={renderOutputControl()}
        />
      </SettingsGroup>
    </div>
  );
}
