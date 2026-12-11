import React from "react";
import { IconDeviceSpeaker, IconMicrophone, IconRefresh } from "@tabler/icons-react";

import { useI18n } from "../../i18n.js";
import { Select, SettingRow, SettingsGroup, type ChoiceOption } from "../../shell/page-kit.js";
import type { VoiceDeviceDescription, VoiceDevicesSnapshot } from "./types.js";

export type VoiceDevicesSectionProps = {
  readonly snapshot: VoiceDevicesSnapshot | null;
  readonly busy?: string;
  readonly isRefreshing?: boolean;
  readonly onSelectInputDevice: (deviceId: string | null) => void;
  readonly onSelectOutputDevice: (deviceId: string | null) => void;
  readonly onRefresh: () => void;
};

/** Empty string stands for "follow the system default" in the device pickers. */
const systemDefaultValue = "";

type RowNote = { readonly tone: "warning" | "error"; readonly text: string } | null;

/**
 * Microphone and speaker preferences for voice features. Each device is one
 * row with a picker; notices about permissions or a disconnected preferred
 * device sit under the row's description.
 */
export function VoiceDevicesSection({
  snapshot,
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
      options.push({
        value: preferredId,
        label: `${preferredId} (${t("settings.voiceDevices.disconnectedOption")})`,
      });
    }
    return options;
  }

  function inputNote(): RowNote {
    if (!snapshot) return null;
    if (snapshot.inputResolution === "preferred-unavailable") {
      return { tone: "warning", text: t("settings.voiceDevices.inputDisconnectedNotice") };
    }
    if (snapshot.input.status === "requires-permission") {
      return { tone: "warning", text: t("settings.voiceDevices.inputPermissionNotice") };
    }
    if (snapshot.input.status === "unavailable" && snapshot.input.devices.length === 0) {
      return { tone: "warning", text: t("settings.voiceDevices.inputEmpty") };
    }
    return null;
  }

  function outputNote(): RowNote {
    if (!snapshot) return null;
    if (snapshot.outputSelectionStatus === "unsupported") {
      return { tone: "warning", text: t("settings.voiceDevices.outputUnsupportedBody") };
    }
    if (snapshot.outputSelectionStatus === "unavailable") {
      return { tone: "warning", text: t("settings.voiceDevices.outputCapabilityUnavailableBody") };
    }
    if (snapshot.outputResolution === "preferred-unavailable") {
      return { tone: "warning", text: t("settings.voiceDevices.outputDisconnectedNotice") };
    }
    if (snapshot.output.status === "unavailable" && snapshot.output.devices.length === 0) {
      return { tone: "warning", text: t("settings.voiceDevices.outputEnumerationUnavailable") };
    }
    return null;
  }

  function renderInputControl(): React.ReactNode {
    if (!snapshot) {
      const key = isRefreshing ? "settings.voiceDevices.status.loading" : "settings.voiceDevices.status.unavailable";
      return <span className="cc-muted">{t(key)}</span>;
    }
    return (
      <Select
        label={t("settings.voiceDevices.inputLabel")}
        options={deviceOptions(snapshot.input.devices, snapshot.preferredInputDeviceId, t("settings.voiceDevices.microphone"))}
        value={snapshot.preferredInputDeviceId ?? systemDefaultValue}
        disabled={isBusy}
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
    return (
      <Select
        label={t("settings.voiceDevices.outputLabel")}
        options={deviceOptions(snapshot.output.devices, snapshot.preferredOutputDeviceId, t("settings.voiceDevices.speaker"))}
        value={snapshot.preferredOutputDeviceId ?? systemDefaultValue}
        disabled={isBusy}
        onChange={(value) => onSelectOutputDevice(value || null)}
      />
    );
  }

  const refreshButton = (
    <button type="button" className="cc-link-button" disabled={isBusy} onClick={onRefresh}>
      <IconRefresh aria-hidden="true" />
      {isRefreshing ? t("settings.voiceDevices.refreshing") : t("settings.voiceDevices.refresh")}
    </button>
  );

  return (
    <SettingsGroup
      title={t("settings.voiceDevices.title")}
      description={t("settings.voiceDevices.subtitle")}
      actions={refreshButton}
    >
      <SettingRow
        icon={<IconMicrophone />}
        label={t("settings.voiceDevices.inputTitle")}
        description={t("settings.voiceDevices.inputNote")}
        note={inputNote()}
        control={renderInputControl()}
      />
      <SettingRow
        icon={<IconDeviceSpeaker />}
        label={t("settings.voiceDevices.outputTitle")}
        description={t("settings.voiceDevices.outputNote")}
        note={outputNote()}
        control={renderOutputControl()}
      />
    </SettingsGroup>
  );
}
