import React, { useEffect, useState, useRef } from "react";
import { useI18n } from "../i18n";
import type { CompanionSnapshot } from "../../../state/companion-state.js";
import { Button } from "../components/ui/Button.js";
import { WardrobeRequests } from "../pets/wardrobe-requests.js";
import { Select } from "../shell/page-kit.js";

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

  function choosePresenter(nextId: string | null) {
    const requests = requestsRef.current;
    const token = requests?.beginMutation();
    if (!requests || !token || !current) return;
    setSaving(true);
    void api.setPluginPresenter(pluginId, nextId)
      .then((nextCompanions: CompanionSnapshot) => {
        if (requests.ownsMutation(token) && pluginIdRef.current === pluginId) {
          setLoaded({ ...current, snapshot: nextCompanions });
          callbacksRef.current.onStatusMessage(t("plugins.toast.presenterUpdated"));
        }
      })
      .catch((err: unknown) => {
        if (requests.ownsMutation(token) && pluginIdRef.current === pluginId) {
          callbacksRef.current.onErrorMessage(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (requests.ownsMutation(token) && pluginIdRef.current === pluginId) {
          requests.finishMutation(token);
          setSaving(false);
        }
      });
  }

  const primaryOption = {
    value: "",
    label: t("plugins.inspector.presenterPrimaryFallback", { name: primaryCompanionName }),
  };
  const companionOptions = (companionsSnapshot?.companions ?? []).map((companion) => {
    const available = current?.installed.some((pet) => pet.id === companion.petId && !pet.broken) ?? false;
    let label = companion.displayName;
    if (companion.id === companionsSnapshot?.primaryCompanionId) label += ` (${t("pets.companions.primary")})`;
    if (!companion.visible) label += ` — ${t("pets.companions.hidden")}`;
    if (!available) label += ` — ${t("settings.voiceDevices.status.unavailable")}`;
    return { value: companion.id, label };
  });

  return (
    <div className="cc-field">
      <span className="cc-field-label">
        <strong>{t("plugins.inspector.presenter")}</strong>
        <small>{t("plugins.inspector.presenterHelp")}</small>
      </span>
      <div className="cc-inline">
        <Select
          label={t("plugins.inspector.presenter")}
          options={[primaryOption, ...companionOptions]}
          value={companionsSnapshot?.pluginPresenters[pluginId] ?? ""}
          disabled={disabled || saving || loading || !current}
          onChange={(value) => choosePresenter(value === "" ? null : value)}
        />
        {loadError && (
          <Button variant="secondary" size="compact" onClick={() => refreshRef.current()}>{t("common.retry")}</Button>
        )}
      </div>
      {loadError && <small className="cc-muted">{loadError}</small>}
    </div>
  );
}
