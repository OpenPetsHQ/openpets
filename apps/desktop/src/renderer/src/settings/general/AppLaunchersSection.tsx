import React, { useEffect, useState } from "react";

import { reconcileAppLauncherDraftNames } from "../../../../app-launcher/app-launcher-draft-names.js";
import type { AppLauncherSnapshotEntry } from "../../../../app-launcher/app-launcher-types.js";
import { useI18n } from "../../i18n.js";
import { Button } from "../../components/ui/Button.js";
import { PageNotice, SettingRow, SettingsGroup } from "../../shell/page-kit.js";

export interface AppLauncherControlCenterApi {
  getAppLaunchers(): Promise<readonly AppLauncherSnapshotEntry[]>;
  addAppLauncher(name: string): Promise<readonly AppLauncherSnapshotEntry[]>;
  renameAppLauncher(id: string, name: string): Promise<readonly AppLauncherSnapshotEntry[]>;
  changeAppLauncherTarget(id: string): Promise<readonly AppLauncherSnapshotEntry[]>;
  moveAppLauncher(id: string, direction: -1 | 1): Promise<readonly AppLauncherSnapshotEntry[]>;
  removeAppLauncher(id: string): Promise<readonly AppLauncherSnapshotEntry[]>;
}

export function AppLaunchersSection({ api }: { readonly api: AppLauncherControlCenterApi }) {
  const { t } = useI18n();
  const [entries, setEntries] = useState<readonly AppLauncherSnapshotEntry[]>([]);
  const [newName, setNewName] = useState("");
  const [draftNames, setDraftNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void api.getAppLaunchers().then((next) => {
      if (active) setEntries(next);
    }).catch(() => {
      if (active) setError(t("settings.launchers.error"));
    });
    return () => { active = false; };
  }, [api, t]);

  async function run(
    operation: () => Promise<readonly AppLauncherSnapshotEntry[]>,
    savedEntryId?: string,
  ): Promise<readonly AppLauncherSnapshotEntry[] | undefined> {
    setBusy(true);
    setError("");
    try {
      const next = await operation();
      setEntries(next);
      setDraftNames((current) => reconcileAppLauncherDraftNames(current, next, savedEntryId));
      return next;
    } catch {
      setError(t("settings.launchers.error"));
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function addLauncher(): Promise<void> {
    const next = await run(() => api.addAppLauncher(newName));
    if (next && next.length > entries.length) setNewName("");
  }

  return (
    <SettingsGroup title={t("settings.launchers.title")} description={t("settings.launchers.description")}>
      <SettingRow
        block
        label={<label htmlFor="app-launcher-new-name">{t("settings.launchers.displayName")}</label>}
        description={<span id="app-launcher-types">{t("settings.launchers.supportedTypes")}</span>}
        control={(
          <div className="flex w-full max-w-xl flex-wrap items-center gap-2">
            <input
              id="app-launcher-new-name"
              className="cc-input min-w-0 flex-1"
              value={newName}
              maxLength={80}
              aria-describedby="app-launcher-types"
              placeholder={t("settings.launchers.displayNamePlaceholder")}
              disabled={busy || entries.length >= 20}
              onChange={(event) => setNewName(event.target.value)}
            />
            <Button
              variant="primary"
              size="compact"
              disabled={busy || entries.length >= 20 || !newName.trim()}
              onClick={() => void addLauncher()}
            >
              {t("settings.launchers.add")}
            </Button>
          </div>
        )}
      />

      {entries.length === 0 ? (
        <SettingRow label={t("settings.launchers.empty")} />
      ) : entries.map((entry, index) => {
        const draftName = draftNames[entry.id] ?? entry.name;
        const nameChanged = draftName.trim() !== entry.name;
        const fieldId = `app-launcher-name-${entry.id}`;
        return (
          <SettingRow
            key={entry.id}
            block
            label={<label htmlFor={fieldId}>{entry.name}</label>}
            description={(
              <span id={`${fieldId}-availability`}>
                {entry.available ? t("settings.launchers.available") : t("settings.launchers.unavailable")}
              </span>
            )}
            control={(
              <div className="flex flex-wrap items-center gap-2">
                {entry.iconDataUrl && <img className="h-8 w-8 shrink-0 object-contain" src={entry.iconDataUrl} alt="" />}
                <input
                  id={fieldId}
                  className="cc-input max-w-full"
                  value={draftName}
                  maxLength={80}
                  disabled={busy}
                  aria-describedby={`${fieldId}-availability`}
                  onChange={(event) => setDraftNames((current) => ({ ...current, [entry.id]: event.target.value }))}
                />
                <Button
                  variant="secondary"
                  size="compact"
                  ariaLabel={`${t("settings.launchers.moveUp")} — ${entry.name}`}
                  disabled={busy || index === 0}
                  onClick={() => void run(() => api.moveAppLauncher(entry.id, -1))}
                >
                  {t("settings.launchers.moveUp")}
                </Button>
                <Button
                  variant="secondary"
                  size="compact"
                  ariaLabel={`${t("settings.launchers.moveDown")} — ${entry.name}`}
                  disabled={busy || index === entries.length - 1}
                  onClick={() => void run(() => api.moveAppLauncher(entry.id, 1))}
                >
                  {t("settings.launchers.moveDown")}
                </Button>
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={busy}
                  onClick={() => void run(() => api.changeAppLauncherTarget(entry.id))}
                >
                  {t("settings.launchers.choose")}
                </Button>
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={busy || !nameChanged || !draftName.trim()}
                  onClick={() => void run(() => api.renameAppLauncher(entry.id, draftName), entry.id)}
                >
                  {t("settings.launchers.save")}
                </Button>
                <Button
                  variant="danger"
                  size="compact"
                  disabled={busy}
                  onClick={() => void run(() => api.removeAppLauncher(entry.id))}
                >
                  {t("settings.launchers.remove")}
                </Button>
              </div>
            )}
          />
        );
      })}

      {error && <PageNotice tone="error">{error}</PageNotice>}
    </SettingsGroup>
  );
}
