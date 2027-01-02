import React from "react";
import { IconArrowUpRight } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import { OPENPETS_SOCIAL_LINKS } from "../../../shared/social-links.js";
import { SocialBrandIcon } from "../components/SocialBrandIcon.js";
import { useI18n } from "../i18n.js";
import { Segmented, Select, SettingRow, SettingsGroup, Switch, type ChoiceOption } from "../shell/page-kit.js";
import { AppLaunchersSection } from "./general/index.js";
import { SettingsUpdatesSection } from "./SettingsUpdatesSection.js";
import type {
  AppearanceTheme,
  LaunchAtLoginState,
  PreferencePatch,
  SettingsState,
  UnifiedUpdateSnapshot,
  UpdateStatus,
} from "./settings-types.js";

/** General settings tab: App → App launchers → Updates. */
export function SettingsGeneralSection({
  api,
  settings,
  launchAtLogin,
  updateStatus,
  unifiedUpdates,
  appBusy,
  updatesBusy,
  appLocked,
  updatesLocked,
  runUpdates,
  onSetLaunchAtLogin,
  onChangeLocale,
  patchAppPreferences,
  patchUpdatePreferences,
}: {
  readonly api: ControlCenterApi;
  readonly settings: SettingsState | null;
  readonly launchAtLogin: LaunchAtLoginState | null;
  readonly updateStatus: UpdateStatus | null;
  readonly unifiedUpdates: UnifiedUpdateSnapshot | null;
  readonly appBusy: string;
  readonly updatesBusy: string;
  readonly appLocked: boolean;
  readonly updatesLocked: boolean;
  readonly runUpdates: (label: string, fn: () => Promise<void>) => Promise<void>;
  readonly onSetLaunchAtLogin: (checked: boolean) => void;
  readonly onChangeLocale: (locale: string) => void;
  readonly patchAppPreferences: (patch: PreferencePatch) => void;
  readonly patchUpdatePreferences: (patch: PreferencePatch) => void;
}) {
  const { t, localePreference, availableLocales } = useI18n();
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
              disabled={!launchAtLogin?.supported || Boolean(appBusy)}
              onChange={onSetLaunchAtLogin}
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
              disabled={appLocked}
              onChange={(checked) => patchAppPreferences({ openDefaultPetOnLaunch: checked })}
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
              disabled={Boolean(appBusy)}
              onChange={onChangeLocale}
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
              disabled={appLocked}
              small
              onChange={(theme) => patchAppPreferences({ appearanceTheme: theme })}
            />
          )}
        />
      </SettingsGroup>

      <AppLaunchersSection api={api} />

      <SettingsUpdatesSection
        api={api}
        preferences={preferences}
        updateStatus={updateStatus}
        unifiedUpdates={unifiedUpdates}
        busy={updatesBusy}
        locked={updatesLocked}
        run={runUpdates}
        patchPreferences={patchUpdatePreferences}
      />

      <SettingsGroup title={t("cc.settings.group.community")}>
        <div className="cc-social-grid" role="group" aria-label={t("cc.socials.label")}>
          {OPENPETS_SOCIAL_LINKS.map((link) => (
            <button
              key={link.id}
              type="button"
              className="cc-social-card"
              aria-label={t("cc.socials.open", { platform: link.label, handle: link.handle })}
              onClick={() => void api.openSocialLink(link.id)}
            >
              <span className="cc-social-card-icon">
                <SocialBrandIcon id={link.id} size={17} />
              </span>
              <span className="cc-social-card-meta">
                <strong>{link.label}</strong>
                <span>{link.handle}</span>
              </span>
              <IconArrowUpRight size={14} className="cc-social-card-arrow" aria-hidden="true" />
            </button>
          ))}
        </div>
      </SettingsGroup>
    </>
  );
}
