import { IconHeartHandshake } from "@tabler/icons-react";

import { useI18n } from "../../i18n.js";
import { SettingRow, SettingsGroup, Switch } from "../../shell/page-kit.js";

export type ManagerCheckInPauseControlsProps = {
  readonly isPaused: boolean;
  readonly isBusy: boolean;
  readonly onTogglePause: (paused: boolean) => void;
};

export function ManagerCheckInPauseControls({
  isPaused,
  isBusy,
  onTogglePause,
}: ManagerCheckInPauseControlsProps) {
  const { t } = useI18n();

  return (
    <SettingsGroup title={t("teams.checkIn.title")} description={t("teams.checkIn.description")}>
      <SettingRow
        icon={<IconHeartHandshake size={18} />}
        label={t("teams.checkIn.pause.title")}
        description={
          isPaused
            ? t("teams.checkIn.pause.pausedDescription")
            : t("teams.checkIn.pause.activeDescription")
        }
        control={(
          <Switch
            checked={!isPaused}
            label={t("teams.checkIn.pause.title")}
            disabled={isBusy}
            onChange={(active) => onTogglePause(!active)}
          />
        )}
      />
    </SettingsGroup>
  );
}
