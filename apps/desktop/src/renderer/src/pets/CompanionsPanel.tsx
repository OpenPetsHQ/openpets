import React, { useState, useEffect, useRef } from "react";
import type { CompanionPatch, CompanionSnapshot } from "../../../companion-state.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import { GlassCard } from "../components/ui/GlassCard";
import { Button } from "../components/ui/Button";
import { StatusPill } from "../components/ui/StatusPill";
import { builtInPetSpritesheetUrl, installedPetSpritesheetUrl, PetPreviewCard } from "../components/PetSprite";
import { useI18n } from "../i18n";
import { WardrobeRequests } from "./wardrobe-requests.js";

type InstalledPet = {
  id: string;
  displayName: string;
  builtIn: boolean;
  previewFormat?: "image" | "atlas";
  previewWidth?: number;
  previewHeight?: number;
  spriteLayout?: PetSpriteLayout;
};

type StateSnapshot = {
  pets: { installed: readonly InstalledPet[] };
};

type CompanionsApi = {
  getCompanions(): Promise<CompanionSnapshot>;
  setPrimaryCompanion(id: string): Promise<CompanionSnapshot>;
  updateCompanion(id: string, patch: CompanionPatch): Promise<CompanionSnapshot>;
  getPetsState(): Promise<StateSnapshot>;
  getFullscreenStatus(): Promise<FullscreenStatus>;
  onDashboardRefresh?(listener: () => void): () => void;
};

type FullscreenStatus = "clear" | "fullscreen" | "unknown" | "unsupported";

function roamingStatusLabelKey(status: FullscreenStatus) {
  if (status === "fullscreen") return "pets.companions.roamingPausedFullscreen" as const;
  if (status === "clear") return "pets.companions.roamingActive" as const;
  if (status === "unsupported") return "pets.companions.roamingNoFullscreenDetection" as const;
  return "pets.companions.roamingChecking" as const;
}

function roamingStatusTone(status: FullscreenStatus) {
  if (status === "fullscreen") return "yellow" as const;
  if (status === "clear") return "green" as const;
  return "slate" as const;
}

export function CompanionsPanel({ api }: { api: CompanionsApi }) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<CompanionSnapshot | null>(null);
  const [petsState, setPetsState] = useState<StateSnapshot | null>(null);
  const [fullscreenStatus, setFullscreenStatus] = useState<FullscreenStatus>("unknown");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const requestsRef = useRef<WardrobeRequests | null>(null);
  const refreshRef = useRef<() => void>(() => {});

  useEffect(() => {
    const requests = new WardrobeRequests();
    requestsRef.current = requests;
    const refresh = () => {
      const generation = requests.beginRead();
      if (generation === null) return;
      void Promise.all([
        api.getCompanions(),
        api.getPetsState(),
        api.getFullscreenStatus(),
      ])
        .then(([compSnap, petsSnap, fsStatus]) => {
          if (!requests.ownsRead(generation)) return;
          setSnapshot(compSnap);
          setPetsState(petsSnap);
          setFullscreenStatus(fsStatus);
          setError("");
        })
        .catch((err: unknown) => {
          if (requests.ownsRead(generation)) {
            setError(err instanceof Error ? err.message : String(err));
          }
        });
    };
    refreshRef.current = refresh;
    const unsubscribe = api.onDashboardRefresh?.(refresh);
    refresh();
    return () => {
      requests.invalidate();
      if (requestsRef.current === requests) requestsRef.current = null;
      unsubscribe?.();
    };
  }, [api]);

  const mutate = async (action: () => Promise<CompanionSnapshot>, onSuccess?: () => void): Promise<void> => {
    const requests = requestsRef.current;
    const token = requests?.beginMutation();
    if (!requests || !token) return;
    setBusy(true);
    setError("");
    try {
      const next = await action();
      if (!requests.ownsMutation(token)) return;
      setSnapshot(next);
      onSuccess?.();
    } catch (err: unknown) {
      if (requests.ownsMutation(token)) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (requests.ownsMutation(token)) {
        const refresh = requests.finishMutation(token);
        setBusy(false);
        if (refresh) refreshRef.current();
      }
    }
  };

  const handleSetPrimary = async (id: string) => {
    await mutate(() => api.setPrimaryCompanion(id));
  };

  const handleToggleVisible = async (id: string, currentVisible: boolean) => {
    await mutate(() => api.updateCompanion(id, { visible: !currentVisible }));
  };

  const handleToggleRoaming = async (id: string, currentRoaming: boolean) => {
    await mutate(() => api.updateCompanion(id, { roamingEnabled: !currentRoaming }));
  };

  const handleSaveRename = async (id: string) => {
    if (!editName.trim()) {
      setEditingId(null);
      return;
    }
    await mutate(
      () => api.updateCompanion(id, { displayName: editName.trim() }),
      () => setEditingId(null),
    );
  };

  if (!snapshot || !petsState) {
    return (
      <GlassCard className="flex flex-col items-center justify-center p-12 text-center">
        <p className="text-sm font-semibold text-slatecopy">{error || t("common.loading")}</p>
        {error && <Button variant="secondary" size="compact" onClick={() => refreshRef.current()}>{t("common.retry")}</Button>}
      </GlassCard>
    );
  }

  const installedMap = new Map(petsState.pets.installed.map((p) => [p.id, p]));
  const anyRoaming = snapshot.companions.some((companion) => companion.roamingEnabled && companion.visible);

  return (
    <div className="flex flex-col gap-6">
      {error && <div className="error">{error}</div>}

      <div className="flex flex-col gap-2">
        <p className="eyebrow">{t("pets.companions.eyebrow")}</p>
        <h2 className="text-xl font-bold font-monoDisplay text-navy">{t("pets.companions.title")}</h2>
        <p className="text-sm text-slatecopy">
          {t("pets.companions.description")}
        </p>
        {anyRoaming && (
          <div className="flex items-center gap-2 mt-1">
            <StatusPill tone={roamingStatusTone(fullscreenStatus)}>
              {t(roamingStatusLabelKey(fullscreenStatus))}
            </StatusPill>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-4">
        {snapshot.companions.map((companion) => {
          const pet = installedMap.get(companion.petId);
          const isPrimary = companion.id === snapshot.primaryCompanionId;
          const isEditing = editingId === companion.id;

          return (
            <GlassCard key={companion.id} className={`flex items-center justify-between gap-4 p-4 ${isPrimary ? "border-brand/60 bg-blue-50/40" : ""}`}>
              <div className="flex items-center gap-4 min-w-0 flex-1">
                <div className="w-12 h-12 shrink-0 rounded-2xl bg-blue-50/80 border border-blue-100 flex items-center justify-center overflow-hidden">
                  <PetPreviewCard
                    src={pet ? (pet.builtIn ? builtInPetSpritesheetUrl : installedPetSpritesheetUrl(pet.id)) : undefined}
                    label={companion.displayName}
                    spriteLayout={pet?.spriteLayout}
                    previewFormat={pet?.previewFormat}
                    previewWidth={pet?.previewWidth}
                    previewHeight={pet?.previewHeight}
                    size="mini"
                  />
                </div>

                <div className="flex flex-col gap-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {isEditing ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          className="settings-select py-1 px-2 text-sm font-bold w-48"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          autoFocus
                          maxLength={64}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleSaveRename(companion.id);
                            if (e.key === "Escape") setEditingId(null);
                          }}
                        />
                        <Button variant="primary" size="compact" disabled={busy} onClick={() => void handleSaveRename(companion.id)}>
                          {t("common.save")}
                        </Button>
                        <Button variant="secondary" size="compact" disabled={busy} onClick={() => setEditingId(null)}>
                          {t("common.cancel")}
                        </Button>
                      </div>
                    ) : (
                      <>
                        <h3 className="m-0 text-base font-bold text-navy truncate">{companion.displayName}</h3>
                        <button
                          type="button"
                          className="text-xs text-brand font-semibold hover:underline"
                          onClick={() => {
                            setEditingId(companion.id);
                            setEditName(companion.displayName);
                          }}
                        >
                          {t("pets.companions.rename")}
                        </button>
                      </>
                    )}
                    {isPrimary && <StatusPill tone="green">{t("pets.companions.primary")}</StatusPill>}
                    {companion.visible ? <StatusPill tone="blue">{t("pets.companions.visible")}</StatusPill> : <StatusPill tone="slate">{t("pets.companions.hidden")}</StatusPill>}
                  </div>
                  <p className="m-0 text-xs text-slatecopy truncate">
                    {pet?.displayName || companion.petId}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slatecopy cursor-pointer select-none">
                  <input
                    type="checkbox"
                    className="rounded border-slate-300 text-brand focus:ring-brand/50 w-4 h-4"
                    checked={companion.roamingEnabled}
                    disabled={busy}
                    onChange={() => void handleToggleRoaming(companion.id, companion.roamingEnabled)}
                  />
                  <span>{t("pets.companions.roaming")}</span>
                </label>

                <Button
                  variant="secondary"
                  size="compact"
                  disabled={busy}
                  onClick={() => void handleToggleVisible(companion.id, companion.visible)}
                >
                  {t(companion.visible ? "pets.companions.hide" : "pets.companions.show")}
                </Button>

                {!isPrimary && (
                  <Button
                    variant="primary"
                    size="compact"
                    disabled={busy}
                    onClick={() => void handleSetPrimary(companion.id)}
                  >
                    {t("pets.companions.makePrimary")}
                  </Button>
                )}
              </div>
            </GlassCard>
          );
        })}
      </div>
    </div>
  );
}
