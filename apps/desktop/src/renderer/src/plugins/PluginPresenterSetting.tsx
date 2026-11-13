import React, { useEffect, useState, useRef } from "react";
import { useI18n } from "../i18n";
import type { CompanionSnapshot } from "../../../companion-state.js";
import { Button } from "../components/ui/Button.js";
import { WardrobeRequests } from "../pets/wardrobe-requests.js";

type PresenterApi = {
  getCompanions(): Promise<CompanionSnapshot>;
  getPetsState(): Promise<{ pets: { installed: readonly { id: string; broken?: boolean }[] } }>;
  setPluginPresenter(pluginId: string, id: string | null): Promise<CompanionSnapshot>;
};

export function PluginPresenterSetting({
  pluginId,
  api,
  disabled,
  onStatusMessage,
  onErrorMessage,
}: {
  pluginId: string;
  api: PresenterApi;
  disabled: boolean;
  onStatusMessage: (message: string) => void;
  onErrorMessage: (message: string) => void;
}) {
  const { t } = useI18n();
  const [loaded, setLoaded] = useState<{ pluginId: string; snapshot: CompanionSnapshot; installed: readonly { id: string; broken?: boolean }[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const requestsRef = useRef<WardrobeRequests | null>(null);
  const refreshRef = useRef<() => void>(() => {});
  const pluginIdRef = useRef(pluginId);
  pluginIdRef.current = pluginId;
  const callbacksRef = useRef({ onStatusMessage, onErrorMessage });
  callbacksRef.current = { onStatusMessage, onErrorMessage };

  useEffect(() => {
    const requests = new WardrobeRequests();
    requestsRef.current = requests;
    setLoaded(null);
    setSaving(false);
    const refresh = () => {
      const generation = requests.beginRead();
      if (generation === null) return;
      setLoading(true);
      setLoadError("");
      void Promise.all([api.getCompanions(), api.getPetsState()])
        .then(([snapshot, pets]) => {
          if (!requests.ownsRead(generation) || pluginIdRef.current !== pluginId) return;
          setLoaded({ pluginId, snapshot, installed: pets.pets.installed });
        })
        .catch((err: unknown) => {
          if (!requests.ownsRead(generation) || pluginIdRef.current !== pluginId) return;
          setLoaded(null);
          setLoadError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (requests.ownsRead(generation) && pluginIdRef.current === pluginId) setLoading(false);
        });
    };
    refreshRef.current = refresh;
    refresh();
    return () => {
      requests.invalidate();
      if (requestsRef.current === requests) requestsRef.current = null;
    };
  }, [api, pluginId]);

  const current = loaded?.pluginId === pluginId ? loaded : null;
  const companionsSnapshot = current?.snapshot;
  const primaryCompanion = companionsSnapshot?.companions.find((c: { id: string }) => c.id === companionsSnapshot.primaryCompanionId);
  const primaryCompanionName = primaryCompanion?.displayName ?? t("pets.companions.eyebrow");

  return (
    <details className="plugin-advanced-details">
      <summary className="cursor-pointer font-semibold text-xs text-slate-600 dark:text-slate-300 py-2">
        {t("plugins.inspector.advanced")}
      </summary>
      <div className="pt-2 pb-3 flex flex-col gap-3 border-t border-slate-200 dark:border-slate-800 mt-2">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-slate-700 dark:text-slate-200">
            {t("plugins.inspector.presenter")}
          </label>
          <select
            className="w-full text-xs bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1.5 text-slate-800 dark:text-slate-100"
            disabled={disabled || saving || loading || !current}
            value={companionsSnapshot?.pluginPresenters[pluginId] ?? ""}
            onChange={(event: React.ChangeEvent<HTMLSelectElement>) => {
              const val = event.target.value;
              const nextId = val === "" ? null : val;
              const requests = requestsRef.current;
              const token = requests?.beginMutation();
              if (!requests || !token || !current) return;
              setSaving(true);
              void api.setPluginPresenter(pluginId, nextId).then((nextComp: CompanionSnapshot) => {
                if (requests.ownsMutation(token) && pluginIdRef.current === pluginId) {
                  setLoaded({ ...current, snapshot: nextComp });
                  callbacksRef.current.onStatusMessage(t("plugins.toast.presenterUpdated"));
                }
              }).catch((err: unknown) => {
                if (requests.ownsMutation(token) && pluginIdRef.current === pluginId) {
                  callbacksRef.current.onErrorMessage(err instanceof Error ? err.message : String(err));
                }
              }).finally(() => {
                if (requests.ownsMutation(token) && pluginIdRef.current === pluginId) {
                  requests.finishMutation(token);
                  setSaving(false);
                }
              });
            }}
          >
            <option value="">
              {t("plugins.inspector.presenterPrimaryFallback", { name: primaryCompanionName })}
            </option>
            {companionsSnapshot?.companions.map((companion) => (
              <option key={companion.id} value={companion.id}>
                {companion.displayName} {companion.id === companionsSnapshot.primaryCompanionId ? `(${t("pets.companions.primary")})` : ""}
                {!companion.visible ? ` — ${t("pets.companions.hidden")}` : ""}
                {!current?.installed.some((pet) => pet.id === companion.petId && !pet.broken) ? ` — ${t("settings.voiceDevices.status.unavailable")}` : ""}
              </option>
            ))}
          </select>
          <small className="text-[11px] text-slate-500 dark:text-slate-400 leading-normal">
            {t("plugins.inspector.presenterHelp")}
          </small>
          {loadError && <>
            <small className="text-[11px] text-slate-500 dark:text-slate-400 leading-normal">{loadError}</small>
            <Button variant="secondary" size="compact" onClick={() => refreshRef.current()}>{t("common.retry")}</Button>
          </>}
        </div>
      </div>
    </details>
  );
}
