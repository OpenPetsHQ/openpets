import React, { useEffect, useMemo, useRef, useState } from "react";

import type { CompanionRecord } from "../../../companion-state.js";
import type { PetActivitiesSnapshot } from "../../../pet-activities-types.js";
import type { PetAnimationCatalog, PetAnimationEntry } from "../../../pet-animation-catalog-types.js";
import { PetPreviewCard, installedPetSpritesheetUrl, logPetsEvent } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { StatusPill } from "../components/ui/StatusPill.js";
import { useI18n } from "../i18n.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import { MotionPreviewPlaybackContext, PetAnimationPreview, type LoadMotionClip, type MotionPreviewPlayback } from "./PetAnimationPreview.js";
import { petAnimationGroupOrder, petAnimationLabel, petAnimationName, petAnimationWhen } from "./pet-animation-labels.js";
import { usePetActivities, type PetActivitiesApi } from "./use-pet-activities.js";
import { defaultOutfitId, type PetWardrobeSnapshot } from "./wardrobe-state.js";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** The pet facts this page shows; a subset of the Pets view's entry. */
export interface PetDetailPet {
  readonly id: string;
  readonly displayName: string;
  readonly description?: string;
  readonly preview?: string;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly format?: "classic" | "motion";
  readonly previewFormat?: "image" | "atlas";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly sourceKind?: "installed" | "catalog" | "codex";
  readonly installed?: boolean;
  readonly builtIn?: boolean;
  readonly protected?: boolean;
  readonly broken?: boolean;
  readonly brokenReason?: string;
  readonly requiresOpenPetsVersion?: string;
}

/** The slice of Control Center settings the Motion speed control reads. */
export interface MotionSpeedSettings {
  readonly preferences: { readonly motionPlaybackSpeed: number };
  readonly motionPlaybackSpeedOptions: ReadonlyArray<{ readonly label: string; readonly value: number }>;
}

export interface PetDetailApi {
  readonly getPetAnimations: (petId: string, outfitId: string) => Promise<PetAnimationCatalog>;
  readonly getPetAnimationClip: LoadMotionClip;
  readonly getSettingsState: () => Promise<MotionSpeedSettings>;
  readonly updatePreferences: (patch: { readonly motionPlaybackSpeed: number }) => Promise<MotionSpeedSettings>;
  readonly getPetWardrobe: (petId: string) => Promise<PetWardrobeSnapshot | null>;
  readonly onPetWardrobeChanged?: (listener: (petId: string) => void) => () => void;
  readonly getPetActivities: (petId: string) => Promise<PetActivitiesSnapshot | null>;
  readonly setPetActivityEnabled: (petId: string, activityId: string, enabled: boolean) => Promise<PetActivitiesSnapshot | null>;
  readonly playPetActivity: (petId: string, activityId: string) => Promise<PetActivitiesSnapshot | null>;
}

/**
 * Full-page view of one pet: a live stage that plays whatever animation is
 * picked, who the pet is and where it lives, and everything it can do, grouped
 * by when it happens. Wardrobe editing is passed in as a slot.
 */
export function PetDetailPage({
  pet,
  companion,
  isPrimary,
  busy,
  api,
  wardrobe,
  onBack,
  onInstall,
  onRemove,
  onMakePrimary,
  onToggleVisible,
  onRename,
  onRoaming,
}: {
  readonly pet: PetDetailPet;
  readonly companion: CompanionRecord | null;
  readonly isPrimary: boolean;
  readonly busy: boolean;
  readonly api: PetDetailApi;
  readonly wardrobe: React.ReactNode;
  readonly onBack: () => void;
  readonly onInstall: () => void;
  readonly onRemove: () => void;
  readonly onMakePrimary: () => void;
  readonly onToggleVisible: () => void;
  readonly onRename: (displayName: string) => void;
  readonly onRoaming: (enabled: boolean) => void;
}) {
  const { t } = useI18n();
  const usable = Boolean(pet.installed && !pet.broken);
  const outfits = usePetOutfits(usable ? pet.id : null, api);
  const [outfitOverride, setOutfitOverride] = useState<string | null>(null);
  const outfitId = outfitOverride ?? outfits.wearing;
  const catalog = usePetAnimationCatalog(usable ? pet.id : null, outfitId, api);
  // The hero shows the pet idling in the outfit being previewed.
  const avatarEntry = catalog.value?.entries.find((entry) => entry.preview && entry.group === "idle") ?? null;
  const isMotion = pet.format === "motion";
  const motionSpeed = useMotionPlaybackSpeed(usable && isMotion, api);
  const motionPlayback = useMemo<MotionPreviewPlayback>(
    () => ({ speed: motionSpeed.speed, loadClip: usable && isMotion ? api.getPetAnimationClip : null }),
    [motionSpeed.speed, usable, isMotion, api.getPetAnimationClip],
  );

  useEffect(() => {
    setOutfitOverride(null);
  }, [pet.id]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      event.preventDefault();
      onBack();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onBack]);

  const name = companion?.displayName ?? pet.displayName;
  // Classic outfits are whole atlases; previews follow the outfit being shown.
  const spritesheet = usable && pet.format !== "motion" ? installedPetSpritesheetUrl(pet.id, outfitId) : pet.spritesheet;

  return (
    <MotionPreviewPlaybackContext.Provider value={motionPlayback}>
      <div className="pet-page" role="region" aria-label={t("pets.detail.ariaLabel", { name })}>
        <div className="pet-page-bar">
          <button type="button" className="pet-page-back" onClick={onBack}>
            <BackIcon />
            {t("pets.detail.back")}
          </button>
        </div>

        <section className="pet-hero">
          <div className="pet-stage">
            {avatarEntry?.preview ? (
              <PetAnimationPreview
                key={avatarEntry.id}
                preview={avatarEntry.preview}
                label={name}
                spritesheet={spritesheet}
                spriteLayout={pet.spriteLayout}
                size="stage"
                playing
              />
            ) : (
              <PetPreviewCard
                src={pet.spritesheet || pet.preview}
                label={name}
                spriteLayout={pet.spriteLayout}
                previewFormat={pet.previewFormat}
                previewWidth={pet.previewWidth}
                previewHeight={pet.previewHeight}
                size="detail"
              />
            )}
          </div>

          <div className="pet-hero-info">
            <p className="eyebrow">{pet.format === "motion" ? t("pets.detail.motionPet") : t("pets.detail.classicPet")}</p>
            <h2 className="pet-hero-name">{name}</h2>
            {companion && companion.displayName !== pet.displayName && (
              <p className="pet-hero-artwork">{t("pets.detail.artwork", { name: pet.displayName })}</p>
            )}
            {pet.description && <p className="pet-hero-desc">{pet.description}</p>}

            <div className="pet-hero-badges">
              {isPrimary && <StatusPill tone="green">{t("pets.badge.primary")}</StatusPill>}
              {usable && companion && (
                <StatusPill tone={companion.visible ? "blue" : "slate"}>
                  {companion.visible ? t("pets.detail.onDesktop") : t("pets.detail.hidden")}
                </StatusPill>
              )}
              {pet.broken && <StatusPill tone="red">{t("pets.badge.broken")}</StatusPill>}
            </div>
            {pet.broken && <p className="pet-hero-warning">{pet.brokenReason || t("pets.status.broken")}</p>}

            <div className="pet-hero-actions">
              {!pet.installed && pet.sourceKind === "catalog" && (
                <Button variant="primary" disabled={busy || Boolean(pet.requiresOpenPetsVersion)} onClick={onInstall}>
                  {pet.requiresOpenPetsVersion
                    ? t("pets.detail.needsUpdate", { version: pet.requiresOpenPetsVersion })
                    : t("pets.detail.installPet")}
                </Button>
              )}
              {usable && companion && (
                <Button variant={companion.visible ? "secondary" : "primary"} disabled={busy} onClick={onToggleVisible}>
                  {companion.visible ? t("pets.detail.hideFromDesktop") : t("pets.detail.showOnDesktop")}
                </Button>
              )}
              {usable && companion && !isPrimary && (
                <Button variant="secondary" disabled={busy} onClick={onMakePrimary}>
                  {t("pets.detail.makePrimary")}
                </Button>
              )}
            </div>
            {usable && companion && !isPrimary && <p className="pet-hero-hint">{t("pets.detail.primaryHint")}</p>}

            {usable && companion && (
              <div className="settings-group pet-hero-settings">
                <NameRow companion={companion} busy={busy} onRename={onRename} />
                <label className={`settings-row ${busy ? "opacity-60" : ""}`}>
                  <div className="settings-row-info">
                    <strong>{t("pets.detail.wander")}</strong>
                    <small>{t("pets.detail.wanderHint")}</small>
                  </div>
                  <input
                    className="settings-toggle"
                    type="checkbox"
                    checked={companion.roamingEnabled}
                    disabled={busy}
                    onChange={(event) => onRoaming(event.target.checked)}
                  />
                </label>
              </div>
            )}
          </div>
        </section>

        {usable && (outfits.list.length > 0 || (isMotion && motionSpeed.options.length > 0)) && (
          <div className="pet-preview-toolbar">
            {outfits.list.length > 0 && (
              <OutfitPreviewPicker
                outfits={outfits.list}
                outfitId={outfitId}
                wearingOutfitId={outfits.wearing}
                onChange={(next) => {
                  setOutfitOverride(next === outfits.wearing ? null : next);
                  logPetsEvent("animation-outfit-previewed", { petId: pet.id, outfitId: next });
                }}
              />
            )}
            {isMotion && motionSpeed.options.length > 0 && (
              <MotionSpeedControl
                value={motionSpeed.speed}
                options={motionSpeed.options}
                saving={motionSpeed.saving}
                onChange={motionSpeed.setSpeed}
              />
            )}
          </div>
        )}

        {usable && (
          <PetAnimationsSection
            petId={pet.id}
            petName={name}
            spritesheet={spritesheet}
            spriteLayout={pet.spriteLayout}
            catalog={catalog}
            outfitId={outfitId}
            wearingOutfitId={outfits.wearing}
            activitiesApi={{
              load: api.getPetActivities,
              setEnabled: api.setPetActivityEnabled,
              play: api.playPetActivity,
            }}
          />
        )}

        {usable && wardrobe}

        {pet.installed && !pet.builtIn && !pet.protected && (
          <section className="pet-section pet-danger">
            <div>
              <h3>{t("pets.detail.removeTitle")}</h3>
              <p>{t("pets.detail.removeHint", { name })}</p>
            </div>
            <Button variant="danger" size="compact" disabled={busy} onClick={onRemove}>{t("pets.detail.remove")}</Button>
          </section>
        )}
      </div>
    </MotionPreviewPlaybackContext.Provider>
  );
}

interface MotionSpeedState {
  readonly speed: number;
  readonly options: MotionSpeedSettings["motionPlaybackSpeedOptions"];
  readonly saving: boolean;
  readonly setSpeed: (speed: number) => void;
}

/**
 * The shared Motion playback speed preference. Changing it here updates the
 * stage immediately and every Motion pet on the desktop once the host saves it.
 */
function useMotionPlaybackSpeed(enabled: boolean, api: PetDetailApi): MotionSpeedState {
  const [settings, setSettings] = useState<MotionSpeedSettings | null>(null);
  const [pendingSpeed, setPendingSpeed] = useState<number | null>(null);
  const apiRef = useRef(api);
  apiRef.current = api;

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    apiRef.current.getSettingsState()
      .then((next) => {
        if (current) setSettings(next);
      })
      .catch((err: unknown) => {
        logPetsEvent("motion-speed-load-failed", { message: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      current = false;
    };
  }, [enabled]);

  const setSpeed = (speed: number): void => {
    setPendingSpeed(speed);
    apiRef.current.updatePreferences({ motionPlaybackSpeed: speed })
      .then((next) => {
        setSettings(next);
        logPetsEvent("motion-speed-saved", { speed: next.preferences.motionPlaybackSpeed });
      })
      .catch((err: unknown) => {
        logPetsEvent("motion-speed-save-failed", { speed, message: err instanceof Error ? err.message : String(err) });
      })
      .finally(() => setPendingSpeed(null));
  };

  return {
    speed: pendingSpeed ?? settings?.preferences.motionPlaybackSpeed ?? 1,
    options: settings?.motionPlaybackSpeedOptions ?? [],
    saving: pendingSpeed !== null,
    setSpeed,
  };
}

function MotionSpeedControl({ value, options, saving, onChange }: {
  readonly value: number;
  readonly options: MotionSpeedSettings["motionPlaybackSpeedOptions"];
  readonly saving: boolean;
  readonly onChange: (speed: number) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="pet-preview-control" title={t("pets.detail.speedHint")}>
      <span className="pet-preview-control-label" id="pet-preview-speed-label">{t("pets.detail.speed")}</span>
      <div className="pet-preview-control-options" role="radiogroup" aria-labelledby="pet-preview-speed-label">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            className={`filter pet-preview-speed ${value === option.value ? "active" : ""}`}
            disabled={saving}
            onClick={() => {
              if (option.value !== value) onChange(option.value);
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function NameRow({ companion, busy, onRename }: {
  readonly companion: CompanionRecord;
  readonly busy: boolean;
  readonly onRename: (displayName: string) => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(companion.displayName);

  useEffect(() => {
    setDraft(companion.displayName);
  }, [companion.id, companion.displayName]);

  const trimmed = draft.trim();
  const canSave = !busy && trimmed.length > 0 && trimmed !== companion.displayName;

  return (
    <div className="settings-row">
      <div className="settings-row-info">
        <strong>{t("pets.detail.name")}</strong>
        <small>{t("pets.detail.nameHint")}</small>
      </div>
      <div className="flex items-center gap-2">
        <input
          className="settings-select settings-text-input"
          type="text"
          maxLength={64}
          spellCheck={false}
          value={draft}
          disabled={busy}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && canSave) onRename(trimmed);
            if (event.key === "Escape") setDraft(companion.displayName);
          }}
        />
        <Button variant="secondary" size="compact" disabled={!canSave} onClick={() => onRename(trimmed)}>
          {t("common.save")}
        </Button>
      </div>
    </div>
  );
}

type CatalogState = {
  readonly value: PetAnimationCatalog | null;
  readonly loading: boolean;
  readonly error: string;
};

function usePetAnimationCatalog(petId: string | null, outfitId: string, api: PetDetailApi): CatalogState {
  const [state, setState] = useState<CatalogState>({ value: null, loading: false, error: "" });
  const apiRef = useRef(api);
  apiRef.current = api;

  useEffect(() => {
    if (!petId) {
      setState({ value: null, loading: false, error: "" });
      return;
    }
    let current = true;
    setState((previous) => ({
      value: previous.value?.petId === petId ? previous.value : null,
      loading: true,
      error: "",
    }));
    apiRef.current.getPetAnimations(petId, outfitId)
      .then((value) => {
        if (!current) return;
        setState({ value, loading: false, error: "" });
        logPetsEvent("animations-loaded", {
          petId,
          outfitId,
          entries: value.entries.length,
          shown: value.entries.filter((entry) => entry.preview).length,
        });
      })
      .catch((err: unknown) => {
        if (!current) return;
        setState({ value: null, loading: false, error: err instanceof Error ? err.message : String(err) });
        logPetsEvent("animations-failed", { petId, outfitId });
      });
    return () => {
      current = false;
    };
  }, [petId, outfitId]);

  return state;
}

type OutfitsState = {
  readonly list: readonly { readonly id: string; readonly displayName: string }[];
  readonly wearing: string;
};

/** The outfits a pet can preview and the one it currently wears. */
function usePetOutfits(petId: string | null, api: PetDetailApi): OutfitsState {
  const [wardrobe, setWardrobe] = useState<PetWardrobeSnapshot | null>(null);
  const apiRef = useRef(api);
  apiRef.current = api;

  useEffect(() => {
    setWardrobe(null);
    if (!petId) return;
    let current = true;
    const refresh = (): void => {
      apiRef.current.getPetWardrobe(petId)
        .then((next) => {
          if (current) setWardrobe(next);
        })
        .catch(() => {
          if (current) setWardrobe(null);
        });
    };
    refresh();
    const unsubscribe = apiRef.current.onPetWardrobeChanged?.((changedPetId) => {
      if (changedPetId === petId) refresh();
    });
    return () => {
      current = false;
      unsubscribe?.();
    };
  }, [petId]);

  return useMemo(() => {
    if (!wardrobe || wardrobe.petId !== petId || wardrobe.outfits.length === 0) {
      return { list: [], wearing: defaultOutfitId };
    }
    return {
      list: wardrobe.outfits,
      wearing: wardrobe.wearing ?? wardrobe.requested,
    };
  }, [wardrobe, petId]);
}

function PetAnimationsSection({
  petId,
  petName,
  spritesheet,
  spriteLayout,
  catalog,
  outfitId,
  wearingOutfitId,
  activitiesApi,
}: {
  readonly petId: string;
  readonly petName: string;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly catalog: CatalogState;
  readonly outfitId: string;
  readonly wearingOutfitId: string;
  readonly activitiesApi: PetActivitiesApi;
}) {
  const { t } = useI18n();
  const activities = usePetActivities(petId, activitiesApi);
  const entries = catalog.value?.entries ?? [];
  const missing = entries.filter((entry) => !entry.preview);

  return (
    <section className="pet-section" aria-label={t("pets.anim.title", { name: petName })}>
      <header className="pet-section-head">
        <div>
          <h3>{t("pets.anim.title", { name: petName })}</h3>
          <p>{t("pets.anim.subtitle")}</p>
        </div>
      </header>

      {catalog.error && <p className="pet-section-error" role="alert">{catalog.error}</p>}
      {!catalog.value && catalog.loading && <p className="pet-section-empty">{t("pets.anim.loading")}</p>}

      {petAnimationGroupOrder.map((group) => {
        const groupEntries = entries.filter((entry) => entry.group === group && entry.preview);
        if (groupEntries.length === 0) return null;
        return (
          <div key={group} className="pet-anim-group">
            <div className="pet-anim-group-head">
              <h4>{t(`pets.anim.group.${group}`)}</h4>
              <p>{t(`pets.anim.groupHint.${group}`)}</p>
            </div>
            <div className="pet-anim-tiles">
              {groupEntries.map((entry) => (
                <AnimationTile
                  key={entry.id}
                  entry={entry}
                  spritesheet={spritesheet}
                  spriteLayout={spriteLayout}
                  trick={entry.subject.kind === "trick"
                    ? <TrickControls
                        activityId={entry.subject.activityId}
                        snapshot={activities.snapshot}
                        pendingId={activities.pendingId}
                        outfitMatches={outfitId === wearingOutfitId}
                        onToggle={activities.toggle}
                        onPlay={activities.play}
                        t={t}
                      />
                    : null}
                />
              ))}
            </div>
          </div>
        );
      })}

      {activities.error && <p className="pet-section-error" role="alert">{activities.error}</p>}

      {missing.length > 0 && (
        <p className="pet-anim-missing-note">
          {t("pets.anim.missing", {
            name: petName,
            list: missing.map((entry) => petAnimationName(entry.subject, t)).join(", "),
          })}
        </p>
      )}
    </section>
  );
}

function AnimationTile({
  entry,
  spritesheet,
  spriteLayout,
  trick,
}: {
  readonly entry: PetAnimationEntry;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly trick: React.ReactNode;
}) {
  const { t } = useI18n();
  const tileRef = useRef<HTMLDivElement>(null);
  const visible = useInView(tileRef);
  const reducedMotion = usePrefersReducedMotion();
  if (!entry.preview) return null;
  const label = petAnimationLabel(entry, t);
  return (
    <div ref={tileRef} className="pet-anim-tile" title={petAnimationWhen(entry.subject, t)}>
      <div className="pet-anim-tile-body">
        <PetAnimationPreview
          preview={entry.preview}
          label={label}
          spritesheet={spritesheet}
          spriteLayout={spriteLayout}
          size="tile"
          playing={visible && !reducedMotion}
        />
        <span className="pet-anim-tile-label">{label}</span>
      </div>
      {trick}
    </div>
  );
}

/** Tiles only decode while on screen, so a long page does not play every clip at once. */
function useInView(ref: React.RefObject<HTMLElement | null>): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (records) => {
        const record = records[records.length - 1];
        if (record) setVisible(record.isIntersecting);
      },
      { rootMargin: "120px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return visible;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = (): void => setReduced(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

function OutfitPreviewPicker({ outfits, outfitId, wearingOutfitId, onChange }: {
  readonly outfits: OutfitsState["list"];
  readonly outfitId: string;
  readonly wearingOutfitId: string;
  readonly onChange: (outfitId: string) => void;
}) {
  const { t } = useI18n();
  const outfitName = (id: string): string => {
    if (id === defaultOutfitId) return t("pets.wardrobe.defaultOutfit");
    return outfits.find((outfit) => outfit.id === id)?.displayName ?? id;
  };
  return (
    <div className="pet-preview-control">
      <span className="pet-preview-control-label" id="pet-preview-outfit-label">{t("pets.anim.outfit")}</span>
      <div className="pet-preview-control-options" role="radiogroup" aria-labelledby="pet-preview-outfit-label">
        {[defaultOutfitId, ...outfits.map((outfit) => outfit.id)].map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={outfitId === id}
            className={`filter ${outfitId === id ? "active" : ""}`}
            onClick={() => onChange(id)}
            title={id === wearingOutfitId ? t("pets.anim.wearingNow") : undefined}
          >
            {outfitName(id)}
            {id === wearingOutfitId && <span className="pet-anim-wearing-dot" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
  );
}

function TrickControls({ activityId, snapshot, pendingId, outfitMatches, onToggle, onPlay, t }: {
  readonly activityId: string;
  readonly snapshot: PetActivitiesSnapshot | null | undefined;
  readonly pendingId: string | null;
  readonly outfitMatches: boolean;
  readonly onToggle: (activityId: string, currentEnabled: boolean) => void;
  readonly onPlay: (activityId: string) => void;
  readonly t: Translate;
}) {
  const activity = snapshot?.activities.find((candidate) => candidate.id === activityId);
  if (!snapshot || !activity) return null;
  const busy = pendingId !== null;
  const playing = snapshot.playingActivityId === activityId || pendingId === activityId;
  let playBlockedReason: string | null = null;
  if (snapshot.windowId === null) {
    playBlockedReason = t("pets.anim.trick.showFirst");
  } else if (!outfitMatches) {
    playBlockedReason = t("pets.anim.trick.otherOutfit");
  } else {
    playBlockedReason = snapshot.availabilityReason ?? activity.availabilityReason;
  }

  return (
    <div className="pet-anim-trick">
      <label className="pet-anim-trick-auto" title={t("pets.anim.trick.autoHint")}>
        <input
          className="settings-toggle"
          type="checkbox"
          checked={activity.enabled}
          disabled={busy}
          onChange={() => onToggle(activityId, activity.enabled)}
        />
        {t("pets.anim.trick.auto")}
      </label>
      <button
        type="button"
        className="pet-anim-trick-play"
        disabled={busy || playBlockedReason !== null}
        title={playBlockedReason ?? t("pets.anim.trick.playHint")}
        onClick={() => onPlay(activityId)}
      >
        <PlayIcon />
        {playing ? t("pets.anim.trick.playing") : t("pets.anim.trick.play")}
      </button>
    </div>
  );
}

function BackIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg className="h-3 w-3" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <polygon points="6 4 20 12 6 20 6 4" />
    </svg>
  );
}
