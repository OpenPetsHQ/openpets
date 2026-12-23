import React, { useEffect, useState } from "react";
import {
  IconAppWindow,
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconFolderOpen,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";

import { reconcileAppLauncherDraftNames } from "../../../../app-launcher/app-launcher-draft-names.js";
import type { AppLauncherSnapshotEntry } from "../../../../app-launcher/app-launcher-types.js";
import type { ControlCenterApi } from "../../../../ipc/control-center-ipc-contract.js";
import { Button } from "../../components/ui/Button.js";
import { useI18n } from "../../i18n.js";
import { PageNotice, SettingsGroup } from "../../shell/page-kit.js";

export type AppLauncherControlCenterApi = Pick<
  ControlCenterApi,
  | "getAppLaunchers"
  | "addAppLauncher"
  | "renameAppLauncher"
  | "changeAppLauncherTarget"
  | "moveAppLauncher"
  | "removeAppLauncher"
>;

const MAX_APP_LAUNCHERS = 20;

/**
 * Local app launchers shown in the pet's right-click menu. Strictly path-free
 * in the renderer: only display name, iconDataUrl, and availability are shown.
 */
export function AppLaunchersSection({ api }: { readonly api: AppLauncherControlCenterApi }) {
  const { t } = useI18n();
  const [entries, setEntries] = useState<readonly AppLauncherSnapshotEntry[]>([]);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [draftNames, setDraftNames] = useState<Record<string, string>>({});
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void api.getAppLaunchers()
      .then((next) => {
        if (active) setEntries(next);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error && err.message ? err.message : t("settings.launchers.error"));
        }
      });
    return () => {
      active = false;
    };
  }, [api, t]);

  // Dismiss inline remove confirmation on Escape or outside click.
  useEffect(() => {
    if (!confirmRemoveId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConfirmRemoveId(null);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest(`[data-launcher-id="${CSS.escape(confirmRemoveId)}"]`)) {
        setConfirmRemoveId(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [confirmRemoveId]);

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
    } catch (err: unknown) {
      const detail = err instanceof Error && err.message.trim() ? err.message.trim() : "";
      setError(detail || t("settings.launchers.error"));
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function handleAddSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (busy || entries.length >= MAX_APP_LAUNCHERS || !newName.trim()) return;
    const next = await run(() => api.addAppLauncher(newName));
    if (next && next.length > entries.length) {
      setNewName("");
      setShowAddForm(false);
    }
  }

  const atLimit = entries.length >= MAX_APP_LAUNCHERS;
  const formVisible = (showAddForm || entries.length === 0) && !atLimit;

  return (
    <div className="cc-stack">
      <SettingsGroup
        title={(
          <>
            {t("settings.launchers.title")}{" "}
            <span className="cc-count">{entries.length}/{MAX_APP_LAUNCHERS}</span>
          </>
        )}
        description={t("settings.launchers.description")}
        actions={!formVisible && !atLimit ? (
          <Button
            variant="secondary"
            size="compact"
            icon={<IconPlus size={14} />}
            disabled={busy}
            onClick={() => setShowAddForm(true)}
          >
            {t("settings.launchers.addShort")}
          </Button>
        ) : undefined}
      >
        {formVisible && (
          <form className="cc-row cc-launcher-add-form" onSubmit={(event) => void handleAddSubmit(event)}>
            <div className="cc-launcher-add-inputs">
              <label htmlFor="app-launcher-new-name" className="cc-launcher-sr-only">
                {t("settings.launchers.displayName")}
              </label>
              <input
                id="app-launcher-new-name"
                className="cc-input"
                value={newName}
                maxLength={80}
                aria-describedby="app-launcher-types"
                placeholder={t("settings.launchers.displayNamePlaceholder")}
                disabled={busy}
                autoFocus={showAddForm}
                onChange={(event) => setNewName(event.target.value)}
              />
              <Button
                variant="primary"
                size="compact"
                type="submit"
                disabled={busy || !newName.trim()}
              >
                {t("settings.launchers.add")}
              </Button>
              {showAddForm && entries.length > 0 && (
                <Button
                  variant="secondary"
                  size="compact"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setShowAddForm(false);
                    setNewName("");
                  }}
                >
                  {t("common.cancel")}
                </Button>
              )}
            </div>
            <small id="app-launcher-types" className="cc-muted">
              {t("settings.launchers.supportedTypes")}
            </small>
          </form>
        )}

        {atLimit && (
          <div className="cc-row cc-launcher-cap-row">
            <small className="cc-muted">
              {t("settings.launchers.limitReached", { max: MAX_APP_LAUNCHERS })}
            </small>
          </div>
        )}

        {entries.length === 0 ? (
          <div className="cc-row cc-pool-empty">
            <span className="cc-muted">{t("settings.launchers.empty")}</span>
          </div>
        ) : entries.map((entry, index) => {
          const draftName = draftNames[entry.id] ?? entry.name;
          const nameChanged = draftName.trim() !== entry.name;
          const isConfirmingRemove = confirmRemoveId === entry.id;
          const fieldId = `app-launcher-name-${entry.id}`;

          return (
            <div key={entry.id} className="cc-row cc-launcher-row" data-launcher-id={entry.id}>
              <span className="cc-launcher-icon" aria-hidden="true">
                {entry.iconDataUrl ? (
                  <img src={entry.iconDataUrl} alt="" draggable={false} />
                ) : (
                  <IconAppWindow size={16} />
                )}
              </span>

              <form
                className="cc-launcher-name-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!busy && nameChanged && draftName.trim()) {
                    void run(() => api.renameAppLauncher(entry.id, draftName), entry.id);
                  }
                }}
              >
                <label htmlFor={fieldId} className="cc-launcher-sr-only">{entry.name}</label>
                <input
                  id={fieldId}
                  className="cc-input cc-launcher-name-input"
                  value={draftName}
                  maxLength={80}
                  disabled={busy}
                  aria-describedby={`${fieldId}-availability`}
                  onChange={(event) => setDraftNames((current) => ({ ...current, [entry.id]: event.target.value }))}
                />
                {nameChanged && draftName.trim() && (
                  <Button
                    variant="secondary"
                    size="compact"
                    type="submit"
                    icon={<IconCheck size={13} />}
                    disabled={busy}
                    title={t("settings.launchers.save")}
                  >
                    {t("common.save")}
                  </Button>
                )}
              </form>

              <span
                id={`${fieldId}-availability`}
                className={`cc-status ${entry.available ? "cc-status-green" : "cc-status-orange"}`}
                title={entry.available ? t("settings.launchers.available") : t("settings.launchers.unavailable")}
              >
                {entry.available ? t("settings.launchers.statusAvailable") : t("settings.launchers.statusUnavailable")}
              </span>

              <div className="cc-launcher-actions">
                {!entry.available ? (
                  <Button
                    variant="secondary"
                    size="compact"
                    icon={<IconFolderOpen size={13} />}
                    disabled={busy}
                    onClick={() => void run(() => api.changeAppLauncherTarget(entry.id))}
                  >
                    {t("settings.launchers.replace")}
                  </Button>
                ) : (
                  <button
                    type="button"
                    className="cc-icon-button"
                    aria-label={`${t("settings.launchers.choose")} — ${entry.name}`}
                    title={t("settings.launchers.choose")}
                    disabled={busy}
                    onClick={() => void run(() => api.changeAppLauncherTarget(entry.id))}
                  >
                    <IconFolderOpen size={15} />
                  </button>
                )}

                <button
                  type="button"
                  className="cc-icon-button"
                  aria-label={`${t("settings.launchers.moveUp")} — ${entry.name}`}
                  title={t("settings.launchers.moveUp")}
                  disabled={busy || index === 0}
                  onClick={() => void run(() => api.moveAppLauncher(entry.id, -1))}
                >
                  <IconArrowUp size={15} />
                </button>
                <button
                  type="button"
                  className="cc-icon-button"
                  aria-label={`${t("settings.launchers.moveDown")} — ${entry.name}`}
                  title={t("settings.launchers.moveDown")}
                  disabled={busy || index === entries.length - 1}
                  onClick={() => void run(() => api.moveAppLauncher(entry.id, 1))}
                >
                  <IconArrowDown size={15} />
                </button>

                {isConfirmingRemove ? (
                  <span className="cc-launcher-confirm">
                    <Button
                      variant="danger"
                      size="compact"
                      disabled={busy}
                      onClick={() => {
                        setConfirmRemoveId(null);
                        void run(() => api.removeAppLauncher(entry.id));
                      }}
                    >
                      {t("settings.launchers.remove")}
                    </Button>
                    <Button
                      variant="secondary"
                      size="compact"
                      disabled={busy}
                      onClick={() => setConfirmRemoveId(null)}
                    >
                      {t("common.cancel")}
                    </Button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="cc-icon-button"
                    aria-label={`${t("settings.launchers.remove")} — ${entry.name}`}
                    title={t("settings.launchers.remove")}
                    disabled={busy}
                    onClick={() => setConfirmRemoveId(entry.id)}
                  >
                    <IconTrash size={15} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </SettingsGroup>

      {error && (
        <PageNotice tone="error" onDismiss={() => setError("")}>
          {error}
        </PageNotice>
      )}
    </div>
  );
}
