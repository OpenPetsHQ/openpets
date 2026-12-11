import React, { useEffect, useMemo, useRef, useState } from "react";

import type { CompanionRecord, CompanionSnapshot } from "../../../companion-state.js";
import type { PetActivitiesSnapshot } from "../../../pet-activities-types.js";
import type { PetAnimationCatalog, PetAnimationEntry, PetAnimationGroup } from "../../../pet-animation-catalog-types.js";
import { PetPreviewCard, installedPetSpritesheetUrl, logPetsEvent } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import { OutfitSchedule, outfitDisplayName } from "./OutfitSchedule.js";
import { PersonalityForm } from "./PersonalityForm.js";
import { MotionPreviewPlaybackContext, PetAnimationPreview, type LoadMotionClip, type MotionPreviewPlayback } from "./PetAnimationPreview.js";
import { petAnimationGroupOrder, petAnimationLabel, petAnimationWhen } from "./pet-animation-labels.js";
import { usePetActivities, type PetActivitiesApi } from "./use-pet-activities.js";
import { usePetWardrobe, type PetWardrobeApi, type PetWardrobeState } from "./use-pet-wardrobe.js";
import { defaultOutfitId } from "./wardrobe-state.js";
import type { ProviderControlCenterSnapshot } from "../settings/providers/types.js";
import { IconAdjustmentsHorizontal, IconCalendarEvent, IconCheck, IconChevronLeft, IconCrown, IconEye, IconLayoutGrid, IconMoodSmile, IconMovie, IconPaw, IconPencil, IconPlayerPause, IconPlayerPlay, IconShirt, IconTrash, IconWaveform, IconX } from "@tabler/icons-react";

type Translate = (key: string, vars?: Record<string, string | number>) => string;
type PetTab = "animations" | "personality" | "behavior" | "schedule";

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
  readonly getPetActivities: (petId: string) => Promise<PetActivitiesSnapshot | null>;
  readonly setPetActivityEnabled: (petId: string, activityId: string, enabled: boolean) => Promise<PetActivitiesSnapshot | null>;
  readonly playPetActivity: (petId: string, activityId: string) => Promise<PetActivitiesSnapshot | null>;
  readonly updatePersonality: (companionId: string, personality: Omit<CompanionRecord["personality"], "petName">) => Promise<CompanionSnapshot>;
  readonly getProviderProfiles?: () => Promise<ProviderControlCenterSnapshot>;
}

/**
 * One pet's page. A header names the pet; two equal panels show it live
 * (Preview) and what it wears (Outfit); tabs below hold everything it can do,
 * how it talks, how it behaves and its outfit schedule.
 */
export function PetDetailPage({
  pet,
  companion,
  isPrimary,
  busy,
  api,
  wardrobeApi,
  backLabel,
  onBack,
  onInstall,
  onRemove,
  onMakePrimary,
  onToggleVisible,
  onRename,
  onRoaming,
  onOpenAssistantProviders,
}: {
  readonly pet: PetDetailPet;
  readonly companion: CompanionRecord | null;
  readonly isPrimary: boolean;
  readonly busy: boolean;
  readonly api: PetDetailApi;
  readonly wardrobeApi: PetWardrobeApi;
  readonly backLabel: string;
  readonly onBack: () => void;
  readonly onInstall: () => void;
  readonly onRemove: () => void;
  readonly onMakePrimary: () => void;
  readonly onToggleVisible: () => void;
  readonly onRename: (displayName: string) => void;
  readonly onRoaming: (enabled: boolean) => void;
  readonly onOpenAssistantProviders?: () => void;
}) {
  const { t } = useI18n();
  const usable = Boolean(pet.installed && !pet.broken);
  const canRemove = Boolean(pet.installed && !pet.builtIn && !pet.protected);
  const isMotion = pet.format === "motion";
  const name = companion?.displayName ?? pet.displayName;

  const wardrobe = usePetWardrobe(usable ? pet.id : null, wardrobeApi);
  const outfitId = wardrobe.wardrobe?.wearing ?? wardrobe.wardrobe?.requested ?? defaultOutfitId;
  const catalog = usePetAnimationCatalog(usable ? pet.id : null, outfitId, api);
  const activitiesApi = useMemo<PetActivitiesApi>(() => ({
    load: api.getPetActivities,
    setEnabled: api.setPetActivityEnabled,
    play: api.playPetActivity,
  }), [api.getPetActivities, api.setPetActivityEnabled, api.playPetActivity]);

  const motionSpeed = useMotionPlaybackSpeed(usable && isMotion, api);
  const motionPlayback = useMemo<MotionPreviewPlayback>(
    () => ({ speed: motionSpeed.speed, loadClip: usable && isMotion ? api.getPetAnimationClip : null }),
    [motionSpeed.speed, usable, isMotion, api.getPetAnimationClip],
  );

  const [tab, setTab] = useState<PetTab>("animations");
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(name);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const entries = useMemo(
    () => (catalog.value?.entries ?? []).filter((entry) => entry.preview),
    [catalog.value],
  );
  const selectedEntry = entries.find((entry) => entry.id === selectedEntryId)
    ?? entries.find((entry) => entry.group === "idle")
    ?? entries[0]
    ?? null;

  useEffect(() => {
    setTab("animations");
    setSelectedEntryId(null);
    setRenaming(false);
    setConfirmingRemove(false);
  }, [pet.id]);

  useEffect(() => {
    setNameDraft(name);
  }, [name]);

  useEffect(() => {
    if (!usable || !api.getProviderProfiles) {
      setAiReady(null);
      return;
    }
    let cancelled = false;
    void api.getProviderProfiles()
      .then((snapshot) => {
        if (cancelled) return;
        const ready = snapshot.statuses.text.state === "ready"
          || snapshot.statuses.realtime.state === "ready";
        setAiReady(ready);
      })
      .catch(() => {
        if (!cancelled) setAiReady(null);
      });
    return () => {
      cancelled = true;
    };
  }, [usable, api.getProviderProfiles]);

  function startRenaming(): void {
    setNameDraft(name);
    setRenaming(true);
  }

  function cancelRenaming(): void {
    setNameDraft(name);
    setRenaming(false);
  }

  function commitRename(): void {
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === name) {
      cancelRenaming();
      return;
    }
    onRename(trimmed);
    setRenaming(false);
  }

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      event.preventDefault();
      onBack();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onBack]);

  // Classic outfits are whole atlases, so previews follow the outfit worn.
  const spritesheet = usable && !isMotion ? installedPetSpritesheetUrl(pet.id, outfitId) : pet.spritesheet;

  return (
    <MotionPreviewPlaybackContext.Provider value={motionPlayback}>
      <div className="cc-page cc-pet-page" role="region" aria-label={t("cc.pet.regionLabel", { name })}>
        <button type="button" className="cc-back" onClick={onBack}>
          <IconChevronLeft />
          {backLabel}
        </button>

        <header className="cc-pet-head">
          <span className="cc-pet-avatar" aria-hidden="true">
            <PetPreviewCard
              src={pet.spritesheet || pet.preview}
              label={name}
              spriteLayout={pet.spriteLayout}
              previewFormat={pet.previewFormat}
              previewWidth={pet.previewWidth}
              previewHeight={pet.previewHeight}
              size="mini"
            />
          </span>
          <div className="cc-pet-title">
            {usable && companion && renaming ? (
              <div className="cc-pet-name-edit">
                <input
                  className="cc-input cc-pet-name-input"
                  type="text"
                  maxLength={64}
                  spellCheck={false}
                  autoFocus
                  aria-label={t("cc.pet.behavior.name")}
                  value={nameDraft}
                  disabled={busy}
                  onChange={(event) => setNameDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      commitRename();
                    }
                    if (event.key === "Escape") {
                      event.preventDefault();
                      cancelRenaming();
                    }
                  }}
                />
                <button
                  type="button"
                  className="cc-pet-name-btn"
                  aria-label={t("common.save")}
                  title={t("common.save")}
                  disabled={busy || !nameDraft.trim()}
                  onClick={commitRename}
                >
                  <IconCheck />
                </button>
                <button
                  type="button"
                  className="cc-pet-name-btn"
                  aria-label={t("common.cancel")}
                  title={t("common.cancel")}
                  disabled={busy}
                  onClick={cancelRenaming}
                >
                  <IconX />
                </button>
              </div>
            ) : (
              <div className="cc-pet-name-row">
                <h1>{name}</h1>
                {usable && companion && (
                  <button
                    type="button"
                    className="cc-pet-name-btn"
                    aria-label={t("cc.pet.behavior.name")}
                    title={t("cc.pet.behavior.name")}
                    disabled={busy}
                    onClick={startRenaming}
                  >
                    <IconPencil />
                  </button>
                )}
              </div>
            )}
            <div className="cc-badges">
              {isPrimary && <span className="cc-badge cc-badge-accent"><IconCrown />{t("pets.badge.primary")}</span>}
              <span className={`cc-badge ${isMotion ? "cc-badge-motion" : ""}`}>{isMotion ? <IconWaveform /> : <IconLayoutGrid />}{isMotion ? t("pets.badge.motion") : t("pets.badge.classic")}</span>
              {companion && companion.displayName !== pet.displayName && <span className="cc-badge"><IconPaw />{pet.displayName}</span>}
              {pet.broken && <span className="cc-badge cc-badge-danger">{t("pets.badge.broken")}</span>}
            </div>
          </div>
          <span className="cc-spacer" />
          {usable && companion && !isPrimary && (
            <Button variant="secondary" size="compact" icon={<IconCrown />} disabled={busy} onClick={onMakePrimary}>
              {t("cc.pet.behavior.makePrimary")}
            </Button>
          )}
          {usable && companion && (
            <label className="cc-switch-label">
              <span>{t("cc.pet.onDesktop")}</span>
              <button
                type="button"
                className="cc-switch"
                role="switch"
                aria-checked={companion.visible}
                disabled={busy}
                onClick={onToggleVisible}
              />
            </label>
          )}
          {canRemove && (
            confirmingRemove ? (
              <div className="cc-inline">
                <Button
                  variant="danger"
                  size="compact"
                  disabled={busy}
                  onClick={() => {
                    setConfirmingRemove(false);
                    onRemove();
                  }}
                >
                  {t("cc.pet.behavior.removeConfirm", { name })}
                </Button>
                <Button variant="secondary" size="compact" disabled={busy} onClick={() => setConfirmingRemove(false)}>
                  {t("common.cancel")}
                </Button>
              </div>
            ) : (
              <button
                type="button"
                className="cc-pet-remove-btn"
                aria-label={t("cc.pet.behavior.removeName", { name })}
                title={t("cc.pet.behavior.removeName", { name })}
                disabled={busy}
                onClick={() => setConfirmingRemove(true)}
              >
                <IconTrash />
              </button>
            )
          )}
          {!pet.installed && pet.sourceKind === "catalog" && (
            <Button variant="primary" disabled={busy || Boolean(pet.requiresOpenPetsVersion)} onClick={onInstall}>
              {pet.requiresOpenPetsVersion
                ? t("pets.badge.needsUpdate", { version: pet.requiresOpenPetsVersion })
                : t("cc.pet.addAsCompanion")}
            </Button>
          )}
        </header>

        {pet.broken && <p className="cc-error" role="alert">{pet.brokenReason || t("cc.pet.brokenFallback")}</p>}

        <section className="cc-showcase">
          <PreviewPanel
            petName={name}
            pet={pet}
            usable={usable}
            entry={selectedEntry}
            spritesheet={spritesheet}
            loading={catalog.loading && !catalog.value}
            speed={isMotion ? motionSpeed : null}
            activitiesApi={activitiesApi}
            t={t}
          />
          {usable ? (
            <OutfitPanel
              petId={pet.id}
              petName={name}
              spriteLayout={pet.spriteLayout}
              state={wardrobe}
              onOpenSchedule={() => setTab("schedule")}
              t={t}
            />
          ) : (
            <AboutPanel pet={pet} t={t} />
          )}
        </section>

        {usable && (
          <>
            <nav className="cc-tabs cc-tabs-sticky" role="tablist" aria-label={t("cc.pet.sectionsLabel", { name })}>
              {petTabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  className={`cc-tab ${tab === item.id ? "active" : ""}`}
                  onClick={() => setTab(item.id)}
                >
                  {item.icon}
                  {t(item.labelKey)}
                </button>
              ))}
            </nav>

            <div className="cc-tab-panel" role="tabpanel">
              {tab === "animations" && (
                <AnimationLibrary
                  entries={entries}
                  loading={catalog.loading && !catalog.value}
                  error={catalog.error}
                  selectedId={selectedEntry?.id ?? null}
                  spritesheet={spritesheet}
                  spriteLayout={pet.spriteLayout}
                  onSelect={(entry) => {
                    setSelectedEntryId(entry.id);
                    logPetsEvent("animation-selected", { petId: pet.id, entryId: entry.id });
                  }}
                  t={t}
                />
              )}
              {tab === "personality" && companion && (
                <PersonalityForm
                  companion={companion}
                  isPrimary={isPrimary}
                  aiReady={aiReady}
                  busy={busy}
                  updatePersonality={api.updatePersonality}
                  onOpenAssistantProviders={onOpenAssistantProviders}
                  onMakePrimary={onMakePrimary}
                />
              )}
              {tab === "behavior" && companion && (
                <BehaviorTab
                  companion={companion}
                  isPrimary={isPrimary}
                  busy={busy}
                  canRemove={canRemove}
                  onRename={onRename}
                  onRoaming={onRoaming}
                  onMakePrimary={onMakePrimary}
                  onRemove={onRemove}
                />
              )}
              {tab === "schedule" && <OutfitSchedule petName={name} state={wardrobe} />}
            </div>
          </>
        )}
      </div>
    </MotionPreviewPlaybackContext.Provider>
  );
}

const petTabs: ReadonlyArray<{ readonly id: PetTab; readonly labelKey: string; readonly icon: React.ReactNode }> = [
  { id: "animations", labelKey: "cc.pet.tab.animations", icon: <IconMovie /> },
  { id: "personality", labelKey: "cc.pet.tab.personality", icon: <IconMoodSmile /> },
  { id: "behavior", labelKey: "cc.nav.settings", icon: <IconAdjustmentsHorizontal /> },
  { id: "schedule", labelKey: "cc.pet.tab.schedule", icon: <IconCalendarEvent /> },
];

interface MotionSpeedState {
  readonly speed: number;
  readonly options: MotionSpeedSettings["motionPlaybackSpeedOptions"];
  readonly saving: boolean;
  readonly setSpeed: (speed: number) => void;
}

function PreviewPanel({ petName, pet, usable, entry, spritesheet, loading, speed, activitiesApi, t }: {
  readonly petName: string;
  readonly pet: PetDetailPet;
  readonly usable: boolean;
  readonly entry: PetAnimationEntry | null;
  readonly spritesheet?: string;
  readonly loading: boolean;
  readonly speed: MotionSpeedState | null;
  readonly activitiesApi: PetActivitiesApi;
  readonly t: Translate;
}) {
  const [playing, setPlaying] = useState(true);
  const label = entry ? petAnimationLabel(entry, t) : petName;
  const heading = entry ? label : t("cc.pet.preview.title");
  const whenHint = entry ? petAnimationWhen(entry.subject, t) : undefined;
  const trickId = entry?.subject.kind === "trick" ? entry.subject.activityId : null;
  const hasSpeedControl = Boolean(speed && speed.options.length > 0);
  const canTogglePlay = Boolean(usable && entry?.preview && entry.preview.format !== "classic-sprite");

  useEffect(() => {
    setPlaying(true);
  }, [entry?.id]);

  return (
    <div className="cc-panel">
      <div className="cc-panel-head">
        {canTogglePlay ? (
          <button
            type="button"
            className="cc-panel-icon cc-panel-icon-btn"
            aria-pressed={!playing}
            aria-label={playing ? t("session.pause") : t("pets.anim.trick.play")}
            title={playing ? t("session.pause") : t("pets.anim.trick.play")}
            onClick={() => setPlaying((current) => !current)}
          >
            {playing ? <IconPlayerPause /> : <IconPlayerPlay />}
          </button>
        ) : (
          <span className="cc-panel-icon"><IconEye /></span>
        )}
        <h2 title={whenHint}>{heading}</h2>
        <span className="cc-spacer" />
        {usable && trickId && <TrickActions petId={pet.id} activityId={trickId} api={activitiesApi} />}
      </div>

      <div className="cc-stage">
        {usable && entry?.preview ? (
          <PetAnimationPreview
            key={entry.id}
            preview={entry.preview}
            label={label}
            spritesheet={spritesheet}
            spriteLayout={pet.spriteLayout}
            size="stage"
            playing={playing}
          />
        ) : loading ? (
          <span className="cc-muted">{t("cc.pet.preview.loading")}</span>
        ) : (
          <PetPreviewCard
            src={pet.spritesheet || pet.preview}
            label={petName}
            spriteLayout={pet.spriteLayout}
            previewFormat={pet.previewFormat}
            previewWidth={pet.previewWidth}
            previewHeight={pet.previewHeight}
            size="detail"
          />
        )}
      </div>

      <div className="cc-panel-foot">
        {hasSpeedControl && speed ? (
          <>
            <span className="cc-muted" title={t("cc.pet.preview.speedHint")}>
              {t("cc.pet.preview.speed")}
            </span>
            <span className="cc-spacer" />
            <div className="cc-segmented cc-segmented-small" role="radiogroup" aria-label={t("cc.pet.preview.speed")}>
              {speed.options.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={speed.speed === option.value}
                  className={speed.speed === option.value ? "active" : ""}
                  disabled={speed.saving}
                  title={t("cc.pet.preview.speedHint")}
                  onClick={() => {
                    if (option.value !== speed.speed) speed.setSpeed(option.value);
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </>
        ) : (
          <span className="cc-muted">{whenHint ?? pet.description}</span>
        )}
      </div>
    </div>
  );
}

/** Desktop playback and auto-play preference for a pet's own tricks. */
function TrickActions({ petId, activityId, api }: {
  readonly petId: string;
  readonly activityId: string;
  readonly api: PetActivitiesApi;
}) {
  const { t } = useI18n();
  const activities = usePetActivities(petId, api);
  const snapshot = activities.snapshot;
  const activity = snapshot?.activities.find((candidate) => candidate.id === activityId);
  if (!snapshot || !activity) return null;

  const busy = activities.pendingId !== null;
  const playing = snapshot.playingActivityId === activityId || activities.pendingId === activityId;
  let blockedReason: string | null = null;
  if (snapshot.windowId === null) {
    blockedReason = t("cc.pet.trick.notOnDesktop");
  } else {
    blockedReason = snapshot.availabilityReason ?? activity.availabilityReason ?? null;
  }

  return (
    <div className="cc-inline">
      <label className="cc-switch-label" title={t("cc.pet.trick.autoHint")}>
        <span>{t("cc.pet.trick.auto")}</span>
        <button
          type="button"
          className="cc-switch"
          role="switch"
          aria-checked={activity.enabled}
          disabled={busy}
          onClick={() => activities.toggle(activityId, activity.enabled)}
        />
      </label>
      <Button
        variant="primary"
        size="compact"
        icon={<IconPlayerPlay />}
        disabled={busy || blockedReason !== null}
        title={blockedReason ?? t("cc.pet.trick.playHint")}
        onClick={() => activities.play(activityId)}
      >
        {playing ? t("cc.pet.trick.playing") : t("cc.pet.trick.play")}
      </Button>
    </div>
  );
}

function OutfitPanel({ petId, petName, spriteLayout, state, onOpenSchedule, t }: {
  readonly petId: string;
  readonly petName: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly state: PetWardrobeState;
  readonly onOpenSchedule: () => void;
  readonly t: Translate;
}) {
  const wardrobe = state.wardrobe;
  const outfitIds = wardrobe ? [defaultOutfitId, ...wardrobe.outfits.map((outfit) => outfit.id)] : [defaultOutfitId];
  const wearing = wardrobe?.wearing ?? wardrobe?.requested ?? defaultOutfitId;
  const outfitName = (id: string): string => (wardrobe ? outfitDisplayName(wardrobe, id, t) : t("pets.wardrobe.defaultOutfit"));
  const hasFailedWindow = wardrobe?.rendered.some((rendered) => rendered.status === "failed" && rendered.requestedOutfitId === wardrobe.requested) ?? false;

  let summary = t("cc.pet.outfit.single", { name: petName });
  if (wardrobe && wardrobe.outfits.length > 0) {
    summary = wardrobe.choice === "auto"
      ? t("cc.pet.outfit.following", { outfit: outfitName(wardrobe.scheduled) })
      : t("cc.pet.outfit.wearing", { outfit: outfitName(wardrobe.choice) });
  }

  return (
    <div className="cc-panel">
      <div className="cc-panel-head">
        <span className="cc-panel-icon"><IconShirt /></span>
        <h2>{t("cc.pet.outfit.title")}</h2>
        <span className="cc-count">{outfitIds.length}</span>
        <span className="cc-spacer" />
        {wardrobe && wardrobe.outfits.length > 0 && (
          <Button variant="secondary" size="compact" icon={<IconCalendarEvent />} onClick={onOpenSchedule}>
            {t("cc.pet.outfit.schedule")}
          </Button>
        )}
      </div>

      <div className="cc-outfit-grid" role="radiogroup" aria-label={t("cc.pet.outfit.label", { name: petName })}>
        {outfitIds.map((id) => {
          const active = id === wearing;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              className={`cc-outfit ${active ? "active" : ""}`}
              disabled={!wardrobe || state.saving}
              onClick={() => {
                if (!wardrobe) return;
                if (active && wardrobe.choice !== "auto") return;
                void state.apply({ outfit: id });
              }}
            >
              <span className="cc-outfit-art">
                <PetPreviewCard
                  src={installedPetSpritesheetUrl(petId, id)}
                  label={outfitName(id)}
                  spriteLayout={spriteLayout}
                  previewFormat={wardrobe?.previewFormat}
                  previewWidth={wardrobe?.previewWidth}
                  previewHeight={wardrobe?.previewHeight}
                  size="mini"
                />
              </span>
              <span className="cc-outfit-name">{outfitName(id)}</span>
            </button>
          );
        })}
      </div>

      <div className="cc-panel-foot">
        <span className="cc-foot-note"><IconShirt /><span>{summary}</span></span>
        <span className="cc-spacer" />
        {hasFailedWindow && (
          <Button variant="secondary" size="compact" disabled={state.saving} onClick={() => void state.retry()}>
            {t("cc.pet.outfit.retry")}
          </Button>
        )}
        {state.getCatalogOutfits && (
          <Button variant="secondary" size="compact" disabled={state.saving} onClick={() => void state.getCatalogOutfits?.()}>
            {t("cc.pet.outfit.getNew")}
          </Button>
        )}
      </div>
      {state.error && <p className="cc-error" role="alert">{state.error}</p>}
    </div>
  );
}

/** Second panel for a pet that is not a companion yet: what it is. */
function AboutPanel({ pet, t }: { readonly pet: PetDetailPet; readonly t: Translate }) {
  return (
    <div className="cc-panel">
      <div className="cc-panel-head">
        <h2>{t("cc.pet.about.title")}</h2>
      </div>
      <p className="cc-body">{pet.description || t("cc.pet.about.empty")}</p>
    </div>
  );
}

function AnimationLibrary({ entries, loading, error, selectedId, spritesheet, spriteLayout, onSelect, t }: {
  readonly entries: readonly PetAnimationEntry[];
  readonly loading: boolean;
  readonly error: string;
  readonly selectedId: string | null;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly onSelect: (entry: PetAnimationEntry) => void;
  readonly t: Translate;
}) {
  const [group, setGroup] = useState<PetAnimationGroup | "all">("all");
  const groups = petAnimationGroupOrder.filter((candidate) => entries.some((entry) => entry.group === candidate));
  const ordered = groups.flatMap((candidate) => entries.filter((entry) => entry.group === candidate));
  const shown = group === "all" ? ordered : ordered.filter((entry) => entry.group === group);

  if (error) return <p className="cc-error" role="alert">{error}</p>;
  if (loading) return <p className="cc-muted">{t("cc.pet.animations.loading")}</p>;
  if (entries.length === 0) return <p className="cc-muted">{t("cc.pet.animations.empty")}</p>;

  return (
    <div className="cc-stack">
      <div className="cc-chip-row" role="tablist" aria-label={t("cc.pet.animations.groups")}>
        <button type="button" role="tab" aria-selected={group === "all"} className={`cc-chip ${group === "all" ? "active" : ""}`} onClick={() => setGroup("all")}>
          {t("pets.filter.all")} <span className="cc-chip-count">{entries.length}</span>
        </button>
        {groups.map((candidate) => (
          <button
            key={candidate}
            type="button"
            role="tab"
            aria-selected={group === candidate}
            className={`cc-chip ${group === candidate ? "active" : ""}`}
            onClick={() => setGroup(candidate)}
          >
            {t(`pets.anim.group.${candidate}`)}
            <span className="cc-chip-count">{entries.filter((entry) => entry.group === candidate).length}</span>
          </button>
        ))}
      </div>

      <div className="cc-anim-grid">
        {shown.map((entry) => (
          <AnimationTile
            key={entry.id}
            entry={entry}
            selected={entry.id === selectedId}
            spritesheet={spritesheet}
            spriteLayout={spriteLayout}
            onSelect={() => onSelect(entry)}
            t={t}
          />
        ))}
      </div>
    </div>
  );
}

function AnimationTile({ entry, selected, spritesheet, spriteLayout, onSelect, t }: {
  readonly entry: PetAnimationEntry;
  readonly selected: boolean;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly onSelect: () => void;
  readonly t: Translate;
}) {
  const [hovered, setHovered] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  if (!entry.preview) return null;
  const label = petAnimationLabel(entry, t);

  return (
    <button
      type="button"
      className={`cc-anim-tile ${selected ? "active" : ""}`}
      title={petAnimationWhen(entry.subject, t)}
      aria-pressed={selected}
      onClick={onSelect}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <span className="cc-anim-art">
        <PetAnimationPreview
          preview={entry.preview}
          label={label}
          spritesheet={spritesheet}
          spriteLayout={spriteLayout}
          size="tile"
          playing={hovered && !reducedMotion}
        />
      </span>
      <span className="cc-anim-name">{label}</span>
    </button>
  );
}

function BehaviorTab({ companion, isPrimary, busy, canRemove, onRename, onRoaming, onMakePrimary, onRemove }: {
  readonly companion: CompanionRecord;
  readonly isPrimary: boolean;
  readonly busy: boolean;
  readonly canRemove: boolean;
  readonly onRename: (displayName: string) => void;
  readonly onRoaming: (enabled: boolean) => void;
  readonly onMakePrimary: () => void;
  readonly onRemove: () => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(companion.displayName);

  useEffect(() => {
    setDraft(companion.displayName);
  }, [companion.id, companion.displayName]);

  const trimmed = draft.trim();
  const canSaveName = !busy && trimmed.length > 0 && trimmed !== companion.displayName;

  return (
    <div className="cc-stack">
      <section className="cc-group">
        <h3 className="cc-group-title">{t("cc.pet.behavior.identity")}</h3>
        <div className="cc-list">
          <div className="cc-row">
            <span className="cc-row-text">
              <strong>{t("cc.pet.behavior.name")}</strong>
              <small>{t("cc.pet.behavior.nameHint")}</small>
            </span>
            <div className="cc-inline">
              <input
                className="cc-input cc-row-input"
                type="text"
                maxLength={64}
                spellCheck={false}
                value={draft}
                disabled={busy}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && canSaveName) onRename(trimmed);
                  if (event.key === "Escape") setDraft(companion.displayName);
                }}
              />
              <Button variant="secondary" size="compact" disabled={!canSaveName} onClick={() => onRename(trimmed)}>
                {t("common.save")}
              </Button>
            </div>
          </div>
          <div className="cc-row">
            <span className="cc-row-text">
              <strong>{t("cc.pet.behavior.primary")}</strong>
              <small>{t("cc.pet.behavior.primaryHint")}</small>
            </span>
            {isPrimary ? (
              <span className="cc-badge cc-badge-accent">{t("pets.badge.primary")}</span>
            ) : (
              <Button variant="secondary" size="compact" disabled={busy} onClick={onMakePrimary}>
                {t("cc.pet.behavior.makePrimary")}
              </Button>
            )}
          </div>
        </div>
      </section>

      <section className="cc-group">
        <h3 className="cc-group-title">{t("cc.pet.behavior.desktop")}</h3>
        <div className="cc-list">
          <div className="cc-row">
            <span className="cc-row-text">
              <strong>{t("cc.pet.behavior.wander")}</strong>
              <small>{t("cc.pet.behavior.wanderHint")}</small>
            </span>
            <button
              type="button"
              className="cc-switch"
              role="switch"
              aria-checked={companion.roamingEnabled}
              aria-label={t("cc.pet.behavior.wander")}
              disabled={busy}
              onClick={() => onRoaming(!companion.roamingEnabled)}
            />
          </div>
        </div>
      </section>

      <section className="cc-group">
        <h3 className="cc-group-title">{t("cc.pet.behavior.remove")}</h3>
        <div className="cc-list">
          {canRemove ? (
            <div className="cc-row">
              <span className="cc-row-text">
                <strong>{t("cc.pet.behavior.removeName", { name: companion.displayName })}</strong>
                <small>{t("cc.pet.behavior.removeHint")}</small>
              </span>
              <Button variant="danger" size="compact" disabled={busy} onClick={onRemove}>
                {t("cc.pet.behavior.remove")}
              </Button>
            </div>
          ) : (
            <div className="cc-row">
              <span className="cc-row-text">
                <strong>{t("cc.pet.behavior.removeName", { name: companion.displayName })}</strong>
                <small>{t("cc.pet.behavior.removeBuiltInHint", { name: companion.displayName })}</small>
              </span>
            </div>
          )}
        </div>
      </section>
    </div>
  );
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
