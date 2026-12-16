import React, { useEffect, useMemo, useRef, useState } from "react";

import type {
  CatalogMotionCapabilities,
  CatalogMotionPreviewClip,
  CatalogPetRarity,
} from "@open-pets/pet-format/catalog-validation";
import type { MotionUnlockState } from "@open-pets/pet-format/motion-unlocks";
import type { CompanionRecord, CompanionSnapshot } from "../../../state/companion-state.js";
import type { CatalogPetInsights } from "../../../pets/pet-catalog-insights.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import type { PetActivitiesSnapshot } from "../../../pets/pet-activities-types.js";
import type { PetAnimationCatalog, PetAnimationEntry, PetAnimationGroup } from "../../../pets/pet-animation-catalog-types.js";
import { PetPreviewCard, installedPetSpritesheetUrl, logPetsEvent, safePetImage } from "../components/PetSprite.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import { OutfitSchedule, outfitDisplayName } from "./OutfitSchedule.js";
import { PersonalityForm } from "./PersonalityForm.js";
import {
  catalogClassicExploreAnimations,
  formatCompactCount,
  formatPackageSize,
  getInstallProgressForPet,
  shouldShowPackageSize,
  type ExploreAnimationGroup,
  type ExploreClassicAnimation,
} from "./pet-browser-helpers.js";
import { MotionPreviewPlaybackContext, PetAnimationPreview, type LoadMotionClip, type MotionPreviewPlayback } from "./PetAnimationPreview.js";
import { petAnimationGroupOrder, petAnimationLabel, petAnimationWhen } from "./pet-animation-labels.js";
import { usePetActivities, type PetActivitiesApi, type PetActivitiesState } from "./use-pet-activities.js";
import { usePetWardrobe, type PetWardrobeApi, type PetWardrobeState } from "./use-pet-wardrobe.js";
import { defaultOutfitId } from "./wardrobe-state.js";
import {
  describeUnlockProvenance,
  RarityBadge,
  UnlockRequirementCallout,
  type MotionUnlockActionHandlers,
} from "./motion-rarity.js";
import type { ProviderControlCenterSnapshot } from "../settings/providers/types.js";
import { IconAdjustmentsHorizontal, IconBallTennis, IconCalendarEvent, IconCheck, IconChevronLeft, IconCrown, IconDownload, IconExternalLink, IconEye, IconGift, IconHeart, IconHeartFilled, IconKeyframes, IconLayoutGrid, IconLock, IconMoodSmile, IconMovie, IconPaw, IconPencil, IconPlayerPause, IconPlayerPlay, IconShirt, IconSparkles, IconTrash, IconX } from "@tabler/icons-react";

type Translate = (key: string, vars?: Record<string, string | number>) => string;
type PetTab = "animations" | "personality" | "behavior";

/** The pet facts this page shows; a subset of the Pets view's entry. */
export interface PetDetailPet {
  readonly id: string;
  readonly displayName: string;
  readonly description?: string;
  readonly preview?: string;
  readonly previewClip?: string;
  readonly previewClips?: readonly CatalogMotionPreviewClip[];
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly format?: "classic" | "motion";
  readonly previewFormat?: "image" | "atlas";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly zipBytes?: number;
  readonly wardrobeZip?: string;
  readonly motionCapabilities?: CatalogMotionCapabilities;
  readonly rarity?: CatalogPetRarity;
  readonly edition?: string;
  readonly unlockState?: MotionUnlockState;
  readonly stats?: CatalogPetInsights | null;
  readonly favorited?: boolean;
  readonly sourceKind?: "installed" | "catalog" | "codex";
  readonly installed?: boolean;
  readonly builtIn?: boolean;
  readonly protected?: boolean;
  readonly broken?: boolean;
  readonly brokenReason?: string;
  readonly requiresOpenPetsVersion?: string;
}

/** The slice of Control Center settings read to match Motion preview speed. */
export interface MotionSpeedSettings {
  readonly preferences: { readonly motionPlaybackSpeed: number };
  readonly motionPlaybackSpeedOptions?: ReadonlyArray<{ readonly label: string; readonly value: number }>;
}

export interface PetDetailApi {
  readonly getPetAnimations: (petId: string, outfitId: string) => Promise<PetAnimationCatalog>;
  readonly getPetAnimationClip: LoadMotionClip;
  readonly getSettingsState: () => Promise<MotionSpeedSettings>;
  readonly updatePreferences?: (patch: { readonly motionPlaybackSpeed: number }) => Promise<MotionSpeedSettings>;
  readonly getPetActivities: (petId: string) => Promise<PetActivitiesSnapshot | null>;
  readonly setPetActivityEnabled: (petId: string, activityId: string, enabled: boolean) => Promise<PetActivitiesSnapshot | null>;
  readonly playPetActivity: (petId: string, activityId: string) => Promise<PetActivitiesSnapshot | null>;
  readonly updatePersonality: (companionId: string, personality: Omit<CompanionRecord["personality"], "petName">) => Promise<CompanionSnapshot>;
  readonly getProviderProfiles?: () => Promise<ProviderControlCenterSnapshot>;
}

/**
 * One pet's page. A header names the pet and toggles desktop visibility; top
 * panels show live Preview and Outfit (with schedule dialog for multi-outfit
 * pets); three tabs below hold Animations, Personality, and Behavior.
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
  onOpenCreator,
  onToggleFavorite,
  installProgress,
  claimingTargetKey = null,
  unlockHandlers,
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
  readonly onOpenCreator?: (creatorId: string) => void;
  readonly onToggleFavorite?: (favorited: boolean) => void;
  readonly installProgress?: PetInstallProgress | null;
  readonly claimingTargetKey?: string | null;
  readonly unlockHandlers?: MotionUnlockActionHandlers;
}) {
  const { t, locale } = useI18n();
  const usable = Boolean(pet.installed && !pet.broken);
  const canRemove = Boolean(pet.installed && !pet.builtIn && !pet.protected);
  const isMotion = pet.format === "motion";
  const petLocked = Boolean(isMotion && !pet.installed && pet.unlockState && !pet.unlockState.unlocked);
  const provenanceLine = isMotion
    ? describeUnlockProvenance(pet.unlockState?.provenance, pet.edition, locale, t)
    : null;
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
    () => ({ speed: motionSpeed, loadClip: usable && isMotion ? api.getPetAnimationClip : null }),
    [motionSpeed, usable, isMotion, api.getPetAnimationClip],
  );

  const [tab, setTab] = useState<PetTab>("animations");
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [exploreAnimId, setExploreAnimId] = useState<string>("idle");
  const [previewPlaying, setPreviewPlaying] = useState(true);
  const [previewVisible, setPreviewVisible] = useState(true);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(name);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [personalityDraft, setPersonalityDraft] = useState<CompanionRecord["personality"] | undefined>(
    () => companion?.personality,
  );
  const previewContainerRef = useRef<HTMLDivElement>(null);

  const entries = useMemo(
    () => (catalog.value?.entries ?? []).filter((entry) => entry.preview),
    [catalog.value],
  );
  const hasTricks = useMemo(
    () => entries.some((entry) => entry.subject.kind === "trick"),
    [entries],
  );
  const activities = usePetActivities(usable && hasTricks ? pet.id : null, activitiesApi);

  const selectedEntry = entries.find((entry) => entry.id === selectedEntryId)
    ?? entries.find((entry) => entry.group === "idle")
    ?? entries[0]
    ?? null;

  const exploreMotionClips = useMemo<readonly CatalogMotionPreviewClip[]>(() => {
    if (usable || !isMotion) return [];
    if (pet.previewClips && pet.previewClips.length > 0) {
      return pet.previewClips.filter((clip) => Boolean(safePetImage(clip.url)));
    }
    const fallbackUrl = safePetImage(pet.previewClip);
    if (!fallbackUrl) return [];
    return [{ id: "idle", label: t("cc.pet.explore.anim.idle"), group: "idle", url: fallbackUrl }];
  }, [usable, isMotion, pet.previewClips, pet.previewClip, t]);

  const selectedExploreClassic: ExploreClassicAnimation = catalogClassicExploreAnimations.find(
    (item) => item.id === exploreAnimId,
  ) ?? catalogClassicExploreAnimations[0];

  const selectedExploreMotion: CatalogMotionPreviewClip | null = exploreMotionClips.find(
    (clip) => clip.id === exploreAnimId,
  ) ?? exploreMotionClips[0] ?? null;

  useEffect(() => {
    setTab("animations");
    setSelectedEntryId(null);
    setExploreAnimId("idle");
    setPreviewPlaying(true);
    setPreviewVisible(true);
    setScheduleOpen(false);
    setRenaming(false);
    setConfirmingRemove(false);
  }, [pet.id]);

  useEffect(() => {
    setPreviewPlaying(true);
  }, [selectedEntry?.id, exploreAnimId]);

  useEffect(() => {
    setNameDraft(name);
  }, [name]);

  useEffect(() => {
    setPersonalityDraft(companion?.personality);
  }, [companion?.id, companion?.personality]);

  useEffect(() => {
    const node = previewContainerRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setPreviewVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (observed) => {
        const entry = observed[0];
        if (entry) setPreviewVisible(entry.isIntersecting);
      },
      { threshold: 0.15 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [pet.id, usable]);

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
      if (event.key !== "Escape" || event.defaultPrevented || scheduleOpen) return;
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      event.preventDefault();
      onBack();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onBack, scheduleOpen]);

  // Classic outfits are whole atlases, so previews follow the outfit worn.
  const spritesheet = usable && !isMotion ? installedPetSpritesheetUrl(pet.id, outfitId) : pet.spritesheet;
  const avatarSrc = usable ? installedPetSpritesheetUrl(pet.id, outfitId) : (pet.spritesheet || pet.preview);
  const hasFailedOutfitWindow = wardrobe.wardrobe?.rendered.some(
    (rendered) => rendered.status === "failed" && rendered.requestedOutfitId === wardrobe.wardrobe?.requested,
  ) ?? false;
  const showOutfitPanel = usable && (
    wardrobe.wardrobe === undefined
    || wardrobe.wardrobe === null
    || wardrobe.wardrobe.outfits.length > 0
    || Boolean(wardrobe.getCatalogOutfits)
    || hasFailedOutfitWindow
  );
  const showStickyMiniPreview = Boolean(
    usable && tab === "animations" && !previewVisible && selectedEntry?.preview,
  );
  const personalityDirty = Boolean(
    companion
    && personalityDraft
    && (
      personalityDraft.tone !== companion.personality.tone
      || personalityDraft.style !== companion.personality.style
      || personalityDraft.ownerAddress !== companion.personality.ownerAddress
      || personalityDraft.responseLength !== companion.personality.responseLength
    ),
  );
  const canRemoveInHeader = Boolean(pet.broken && canRemove);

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
              src={avatarSrc}
              label={name}
              spriteLayout={pet.spriteLayout}
              previewFormat={usable ? (wardrobe.wardrobe?.previewFormat ?? (isMotion ? "image" : pet.previewFormat)) : (isMotion ? "image" : pet.previewFormat)}
              previewWidth={usable ? (wardrobe.wardrobe?.previewWidth ?? pet.previewWidth) : pet.previewWidth}
              previewHeight={usable ? (wardrobe.wardrobe?.previewHeight ?? pet.previewHeight) : pet.previewHeight}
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
              <span className={`cc-badge ${isMotion ? "cc-badge-motion" : ""}`}>{isMotion ? <IconKeyframes /> : <IconLayoutGrid />}{isMotion ? t("pets.badge.motion") : t("pets.badge.classic")}</span>
              {isMotion && <RarityBadge rarity={pet.rarity} edition={pet.edition} showEdition />}
              {companion && companion.displayName !== pet.displayName && <span className="cc-badge"><IconPaw />{pet.displayName}</span>}
              {pet.broken && <span className="cc-badge cc-badge-danger">{t("pets.badge.broken")}</span>}
            </div>
            {usable && provenanceLine && (
              <span className="cc-provenance-line">{provenanceLine}</span>
            )}
          </div>
          <span className="cc-spacer" />
          {onToggleFavorite && (
            <button
              type="button"
              className={`cc-heart-btn cc-heart-header-btn ${pet.favorited ? "is-hearted" : ""}`}
              aria-pressed={Boolean(pet.favorited)}
              aria-label={t(pet.favorited ? "cc.getPets.heart.remove" : "cc.getPets.heart.add", { name })}
              title={t(pet.favorited ? "cc.getPets.heart.remove" : "cc.getPets.heart.add", { name })}
              onClick={() => onToggleFavorite(!pet.favorited)}
            >
              {pet.favorited ? <IconHeartFilled aria-hidden="true" /> : <IconHeart aria-hidden="true" />}
              <span>
                {typeof pet.stats?.hearts === "number" && (pet.stats.hearts > 0 || pet.favorited)
                  ? formatCompactCount(pet.stats.hearts)
                  : t(pet.favorited ? "cc.getPets.heart.favorited" : "cc.getPets.heart.label")}
              </span>
            </button>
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
          {canRemoveInHeader && (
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
            petLocked && pet.unlockState ? (
              pet.unlockState.status === "claimable" && unlockHandlers?.onClaim ? (
                <Button
                  variant="primary"
                  icon={<IconGift />}
                  disabled={busy || claimingTargetKey === pet.unlockState.targetKey}
                  onClick={() => unlockHandlers.onClaim?.(pet.unlockState!.targetKey)}
                >
                  {claimingTargetKey === pet.unlockState.targetKey ? t("cc.unlock.claiming") : t("cc.unlock.claim")}
                </Button>
              ) : null
            ) : (
              <CatalogInstallButton
                pet={pet}
                busy={busy}
                installProgress={installProgress ?? null}
                onInstall={onInstall}
                t={t}
              />
            )
          )}
        </header>

        {pet.broken && <p className="cc-error" role="alert">{pet.brokenReason || t("cc.pet.brokenFallback")}</p>}

        <section className={`cc-showcase ${usable && !showOutfitPanel ? "is-single" : ""}`}>
          <div ref={previewContainerRef} className="cc-showcase-slot">
            <PreviewPanel
              petName={name}
              pet={pet}
              usable={usable}
              entry={selectedEntry}
              exploreClassic={selectedExploreClassic}
              exploreMotion={selectedExploreMotion}
              spritesheet={spritesheet}
              loading={catalog.loading && !catalog.value}
              playing={previewPlaying && !showStickyMiniPreview}
              pausedByUser={!previewPlaying}
              onTogglePlaying={() => setPreviewPlaying((current) => !current)}
              activities={activities}
              t={t}
            />
          </div>
          {usable ? (
            showOutfitPanel && (
              <OutfitPanel
                petId={pet.id}
                petName={name}
                spriteLayout={pet.spriteLayout}
                previewFormat={isMotion ? "image" : pet.previewFormat}
                previewWidth={pet.previewWidth}
                previewHeight={pet.previewHeight}
                state={wardrobe}
                claimingTargetKey={claimingTargetKey}
                unlockHandlers={unlockHandlers}
                onOpenSchedule={() => setScheduleOpen(true)}
                t={t}
              />
            )
          ) : (
            <AboutPanel
              pet={pet}
              claimingTargetKey={claimingTargetKey}
              unlockHandlers={unlockHandlers}
              provenanceLine={provenanceLine}
              onOpenCreator={onOpenCreator}
              t={t}
            />
          )}
        </section>

        {!usable && (
          <ExploreAnimationsSection
            pet={pet}
            petName={name}
            isMotion={isMotion}
            motionClips={exploreMotionClips}
            selectedId={isMotion ? (selectedExploreMotion?.id ?? null) : selectedExploreClassic.id}
            onSelect={(id) => setExploreAnimId(id)}
            t={t}
          />
        )}

        {usable && (
          <>
            <div className="cc-sticky-dock">
              <nav className="cc-tabs" role="tablist" aria-label={t("cc.pet.sectionsLabel", { name })}>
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
                    {item.id === "personality" && personalityDirty && tab !== "personality" && (
                      <span className="cc-tab-dot" aria-label={t("cc.personality.unsaved")} title={t("cc.personality.unsaved")} />
                    )}
                  </button>
                ))}
              </nav>

              {showStickyMiniPreview && selectedEntry && (
                <StickyPreviewBar
                  entry={selectedEntry}
                  spritesheet={spritesheet}
                  spriteLayout={pet.spriteLayout}
                  playing={previewPlaying}
                  onTogglePlaying={() => setPreviewPlaying((current) => !current)}
                  onScrollToStage={() => previewContainerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })}
                  activities={activities}
                  t={t}
                />
              )}
            </div>

            <div className="cc-tab-panel" role="tabpanel">
              {tab === "animations" && (
                <AnimationLibrary
                  petName={name}
                  entries={entries}
                  loading={catalog.loading && !catalog.value}
                  error={catalog.error}
                  selectedId={selectedEntry?.id ?? null}
                  spritesheet={spritesheet}
                  spriteLayout={pet.spriteLayout}
                  activities={activities}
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
                  draft={personalityDraft}
                  onDraftChange={setPersonalityDraft}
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
                  onRoaming={onRoaming}
                  onMakePrimary={onMakePrimary}
                  onRemove={onRemove}
                />
              )}
            </div>

            <AccessibleDialog
              isOpen={scheduleOpen}
              onClose={() => setScheduleOpen(false)}
              titleId="outfit-schedule-title"
              className="cc-dialog cc-dialog-wide"
            >
              <div className="cc-dialog-head">
                <h2 id="outfit-schedule-title">{t("cc.pet.tab.schedule")}</h2>
                <span className="cc-spacer" />
                <button
                  type="button"
                  className="cc-icon-button"
                  aria-label={t("common.close")}
                  onClick={() => setScheduleOpen(false)}
                >
                  <IconX />
                </button>
              </div>
              <OutfitSchedule petName={name} state={wardrobe} />
            </AccessibleDialog>
          </>
        )}
      </div>
    </MotionPreviewPlaybackContext.Provider>
  );
}

const petTabs: ReadonlyArray<{ readonly id: PetTab; readonly labelKey: string; readonly icon: React.ReactNode }> = [
  { id: "animations", labelKey: "cc.pet.tab.animations", icon: <IconMovie /> },
  { id: "personality", labelKey: "cc.pet.tab.personality", icon: <IconMoodSmile /> },
  { id: "behavior", labelKey: "cc.pet.tab.behavior", icon: <IconAdjustmentsHorizontal /> },
];

function PreviewPanel({
  petName,
  pet,
  usable,
  entry,
  exploreClassic,
  exploreMotion,
  spritesheet,
  loading,
  playing,
  pausedByUser,
  onTogglePlaying,
  activities,
  t,
}: {
  readonly petName: string;
  readonly pet: PetDetailPet;
  readonly usable: boolean;
  readonly entry: PetAnimationEntry | null;
  readonly exploreClassic: ExploreClassicAnimation;
  readonly exploreMotion: CatalogMotionPreviewClip | null;
  readonly spritesheet?: string;
  readonly loading: boolean;
  readonly playing: boolean;
  readonly pausedByUser: boolean;
  readonly onTogglePlaying: () => void;
  readonly activities: PetActivitiesState;
  readonly t: Translate;
}) {
  const isExploreClassic = !usable && pet.format !== "motion" && Boolean(pet.spritesheet);
  const catalogMotionClip = !usable && pet.format === "motion"
    ? safePetImage(exploreMotion?.url ?? pet.previewClip)
    : undefined;
  const catalogMotionThumb = !usable && pet.format === "motion" ? safePetImage(pet.preview) : undefined;

  const label = entry
    ? petAnimationLabel(entry, t)
    : isExploreClassic
      ? t(exploreClassic.labelKey)
      : exploreMotion
        ? exploreMotion.label
        : petName;
  const heading = entry || isExploreClassic || exploreMotion ? label : t("cc.pet.preview.title");
  const whenHint = entry
    ? petAnimationWhen(entry.subject, t)
    : isExploreClassic
      ? t(exploreClassic.whenKey)
      : catalogMotionClip
        ? t("cc.pet.about.previewClip")
        : undefined;
  const trickId = entry?.subject.kind === "trick" ? entry.subject.activityId : null;
  const canTogglePlay = Boolean(
    (usable && entry?.preview && entry.preview.format !== "classic-sprite")
    || isExploreClassic
    || (catalogMotionClip && catalogMotionThumb),
  );
  const catalogPreviewSrc = catalogMotionClip
    ? (pausedByUser && catalogMotionThumb ? catalogMotionThumb : catalogMotionClip)
    : (pet.spritesheet || pet.preview);

  return (
    <div className="cc-panel">
      <div className="cc-panel-head">
        {canTogglePlay ? (
          <button
            type="button"
            className="cc-panel-icon cc-panel-icon-btn"
            aria-pressed={pausedByUser}
            aria-label={pausedByUser ? t("pets.anim.trick.play") : t("session.pause")}
            title={pausedByUser ? t("pets.anim.trick.play") : t("session.pause")}
            onClick={onTogglePlaying}
          >
            {pausedByUser ? <IconPlayerPlay /> : <IconPlayerPause />}
          </button>
        ) : (
          <span className="cc-panel-icon"><IconEye /></span>
        )}
        <h2 title={whenHint}>{heading}</h2>
        <span className="cc-spacer" />
        {usable && trickId && <TrickPlayButton activityId={trickId} activities={activities} />}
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
            src={catalogPreviewSrc}
            label={label}
            spriteLayout={pet.spriteLayout}
            previewFormat={pet.format === "motion" ? "image" : pet.previewFormat}
            previewWidth={pet.previewWidth}
            previewHeight={pet.previewHeight}
            state={isExploreClassic ? exploreClassic.state : "idle"}
            playing={playing}
            size="detail"
          />
        )}
      </div>

      <div className="cc-panel-foot">
        {usable && trickId ? (
          <TrickAutoToggle activityId={trickId} activities={activities} />
        ) : (
          <span className="cc-muted">
            {whenHint ?? (catalogMotionClip ? t("cc.pet.about.previewClip") : pet.description)}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Compact live preview pinned beside the sticky tabs once the main stage
 * scrolls out of view during animation browsing.
 */
function StickyPreviewBar({
  entry,
  spritesheet,
  spriteLayout,
  playing,
  onTogglePlaying,
  onScrollToStage,
  activities,
  t,
}: {
  readonly entry: PetAnimationEntry;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly playing: boolean;
  readonly onTogglePlaying: () => void;
  readonly onScrollToStage: () => void;
  readonly activities: PetActivitiesState;
  readonly t: Translate;
}) {
  if (!entry.preview) return null;
  const label = petAnimationLabel(entry, t);
  const whenHint = petAnimationWhen(entry.subject, t);
  const trickId = entry.subject.kind === "trick" ? entry.subject.activityId : null;
  const canTogglePlay = entry.preview.format !== "classic-sprite";

  return (
    <div className="cc-mini-preview">
      <button
        type="button"
        className="cc-mini-preview-jump"
        title={t("cc.pet.preview.jumpToStage")}
        onClick={onScrollToStage}
      >
        <span className="cc-mini-preview-art">
          <PetAnimationPreview
            key={entry.id}
            preview={entry.preview}
            label={label}
            spritesheet={spritesheet}
            spriteLayout={spriteLayout}
            size="tile"
            playing={playing}
          />
        </span>
        <span className="cc-mini-preview-meta">
          <strong>{label}</strong>
          {whenHint && <small>{whenHint}</small>}
        </span>
      </button>
      <div className="cc-mini-preview-actions">
        {canTogglePlay && (
          <button
            type="button"
            className="cc-panel-icon cc-panel-icon-btn"
            aria-pressed={!playing}
            aria-label={playing ? t("session.pause") : t("pets.anim.trick.play")}
            title={playing ? t("session.pause") : t("pets.anim.trick.play")}
            onClick={onTogglePlaying}
          >
            {playing ? <IconPlayerPause /> : <IconPlayerPlay />}
          </button>
        )}
        {trickId && <TrickPlayButton activityId={trickId} activities={activities} />}
      </div>
    </div>
  );
}

/** One-click desktop playback button for a pet's trick. */
function TrickPlayButton({ activityId, activities }: {
  readonly activityId: string;
  readonly activities: PetActivitiesState;
}) {
  const { t } = useI18n();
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
  );
}

/** Footer auto-play toggle for the currently previewed trick. */
function TrickAutoToggle({ activityId, activities }: {
  readonly activityId: string;
  readonly activities: PetActivitiesState;
}) {
  const { t } = useI18n();
  const snapshot = activities.snapshot;
  const activity = snapshot?.activities.find((candidate) => candidate.id === activityId);
  if (!snapshot || !activity) {
    return <span className="cc-muted">{t("cc.pet.trick.autoHint")}</span>;
  }

  const busy = activities.pendingId !== null;

  return (
    <>
      <span className="cc-muted" title={t("cc.pet.trick.autoHint")}>
        {t("cc.pet.trick.autoHint")}
      </span>
      <span className="cc-spacer" />
      <label className="cc-switch-label" title={t("cc.pet.trick.autoHint")}>
        <span>{t("cc.pet.trick.autoShort")}</span>
        <button
          type="button"
          className="cc-switch"
          role="switch"
          aria-checked={activity.enabled}
          disabled={busy}
          onClick={() => activities.toggle(activityId, activity.enabled)}
        />
      </label>
    </>
  );
}

function OutfitPanel({
  petId,
  petName,
  spriteLayout,
  previewFormat,
  previewWidth,
  previewHeight,
  state,
  claimingTargetKey = null,
  unlockHandlers,
  onOpenSchedule,
  t,
}: {
  readonly petId: string;
  readonly petName: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly previewFormat?: "image" | "atlas";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
  readonly state: PetWardrobeState;
  readonly claimingTargetKey?: string | null;
  readonly unlockHandlers?: MotionUnlockActionHandlers;
  readonly onOpenSchedule: () => void;
  readonly t: Translate;
}) {
  const [inspectedLockedId, setInspectedLockedId] = useState<string | null>(null);
  const wardrobe = state.wardrobe;
  const outfitById = useMemo(
    () => new Map((wardrobe?.outfits ?? []).map((outfit) => [outfit.id, outfit])),
    [wardrobe?.outfits],
  );
  const outfitIds = wardrobe ? [defaultOutfitId, ...wardrobe.outfits.map((outfit) => outfit.id)] : [defaultOutfitId];
  const wearing = wardrobe?.wearing ?? wardrobe?.requested ?? defaultOutfitId;
  const outfitName = (id: string): string => (wardrobe ? outfitDisplayName(wardrobe, id, t) : t("pets.wardrobe.defaultOutfit"));
  const hasFailedWindow = wardrobe?.rendered.some((rendered) => rendered.status === "failed" && rendered.requestedOutfitId === wardrobe.requested) ?? false;
  const scheduleActive = wardrobe?.choice === "auto";
  const inspectedOutfit = inspectedLockedId ? outfitById.get(inspectedLockedId) : undefined;
  const inspectedUnlockState = inspectedOutfit?.unlockState && !inspectedOutfit.unlockState.unlocked
    ? inspectedOutfit.unlockState
    : null;

  useEffect(() => {
    if (inspectedLockedId && !inspectedUnlockState) {
      setInspectedLockedId(null);
    }
  }, [inspectedLockedId, inspectedUnlockState]);

  let summary = t("cc.pet.outfit.single", { name: petName });
  if (wardrobe && wardrobe.outfits.length > 0) {
    summary = scheduleActive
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
          <Button
            variant="secondary"
            size="compact"
            icon={<IconCalendarEvent />}
            onClick={onOpenSchedule}
          >
            {t("cc.pet.outfit.schedule")}
            {scheduleActive && <span className="cc-btn-dot" aria-hidden="true" />}
          </Button>
        )}
      </div>

      <div className="cc-outfit-grid" role="radiogroup" aria-label={t("cc.pet.outfit.label", { name: petName })}>
        {outfitIds.map((id) => {
          const active = id === wearing;
          const outfitMeta = outfitById.get(id);
          const locked = Boolean(outfitMeta?.unlockState && !outfitMeta.unlockState.unlocked);
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              className={`cc-outfit ${active ? "active" : ""} ${locked ? "is-locked" : ""}`}
              disabled={!wardrobe || state.saving}
              onClick={() => {
                if (!wardrobe) return;
                if (locked) {
                  setInspectedLockedId((current) => (current === id ? null : id));
                  return;
                }
                setInspectedLockedId(null);
                if (active && wardrobe.choice !== "auto") return;
                void state.apply({ outfit: id });
              }}
            >
              {locked && (
                <span className="cc-outfit-lock-badge" title={t("cc.unlock.locked")} aria-hidden="true">
                  <IconLock size={12} />
                </span>
              )}
              <span className="cc-outfit-art">
                <PetPreviewCard
                  src={installedPetSpritesheetUrl(petId, id)}
                  label={outfitName(id)}
                  spriteLayout={spriteLayout}
                  previewFormat={wardrobe?.previewFormat ?? previewFormat}
                  previewWidth={wardrobe?.previewWidth ?? previewWidth}
                  previewHeight={wardrobe?.previewHeight ?? previewHeight}
                  size="mini"
                />
              </span>
              <span className="cc-outfit-name">{outfitName(id)}</span>
              {outfitMeta && ((outfitMeta.rarity && outfitMeta.rarity !== "common") || outfitMeta.edition) && (
                <span className="cc-outfit-badges">
                  <RarityBadge rarity={outfitMeta.rarity} edition={outfitMeta.edition} showEdition compact />
                </span>
              )}
            </button>
          );
        })}
      </div>

      {inspectedOutfit && inspectedUnlockState && unlockHandlers && (
        <UnlockRequirementCallout
          state={inspectedUnlockState}
          title={inspectedOutfit.displayName}
          claiming={claimingTargetKey === inspectedUnlockState.targetKey}
          handlers={unlockHandlers}
        />
      )}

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

function CatalogInstallButton({
  pet,
  busy,
  installProgress,
  onInstall,
  t,
}: {
  readonly pet: PetDetailPet;
  readonly busy: boolean;
  readonly installProgress: PetInstallProgress | null;
  readonly onInstall: () => void;
  readonly t: Translate;
}) {
  const progress = getInstallProgressForPet(installProgress, pet.id);
  const sizeLabel = shouldShowPackageSize(pet) ? formatPackageSize(pet.zipBytes) : null;

  let label = sizeLabel
    ? t("cc.pet.addAsCompanionSize", { size: sizeLabel })
    : t("cc.pet.addAsCompanion");

  if (pet.requiresOpenPetsVersion) {
    label = t("pets.badge.needsUpdate", { version: pet.requiresOpenPetsVersion });
  } else if (progress.active) {
    if (progress.phase === "verifying") {
      label = t("cc.getPets.install.verifying");
    } else if (progress.phase === "extracting") {
      label = t("cc.getPets.install.extracting");
    } else if (progress.receivedLabel && progress.totalLabel) {
      label = t("cc.getPets.install.downloadingBytes", {
        received: progress.receivedLabel,
        total: progress.totalLabel,
      });
    } else if (progress.percent !== undefined) {
      label = t("cc.getPets.install.downloadingProgress", { percent: progress.percent });
    } else {
      label = t("cc.getPets.install.downloading");
    }
  }

  return (
    <Button
      variant="primary"
      icon={<IconDownload />}
      disabled={busy || progress.active || Boolean(pet.requiresOpenPetsVersion)}
      onClick={onInstall}
    >
      {label}
    </Button>
  );
}

/** Second panel for a pet that is not a companion yet: description, stats, creator, size, and capabilities. */
function AboutPanel({
  pet,
  claimingTargetKey = null,
  unlockHandlers,
  provenanceLine,
  onOpenCreator,
  t,
}: {
  readonly pet: PetDetailPet;
  readonly claimingTargetKey?: string | null;
  readonly unlockHandlers?: MotionUnlockActionHandlers;
  readonly provenanceLine?: string | null;
  readonly onOpenCreator?: (creatorId: string) => void;
  readonly t: Translate;
}) {
  const sizeLabel = shouldShowPackageSize(pet) ? formatPackageSize(pet.zipBytes) : null;
  const stats = pet.stats ?? null;
  const caps = pet.motionCapabilities;

  const features: Array<{ readonly key: string; readonly icon: React.ReactNode; readonly label: string }> = [];
  if (caps?.outfitsCount && caps.outfitsCount > 1) {
    features.push({
      key: "outfits",
      icon: <IconShirt />,
      label: t("cc.getPets.cap.outfits", { count: caps.outfitsCount }),
    });
  } else if (pet.wardrobeZip) {
    features.push({
      key: "wardrobe",
      icon: <IconShirt />,
      label: t("cc.getPets.card.wardrobe"),
    });
  }
  if (caps?.fetch) {
    features.push({
      key: "fetch",
      icon: <IconBallTennis />,
      label: t("cc.getPets.cap.fetch"),
    });
  }
  if (caps?.tricksCount && caps.tricksCount > 0) {
    features.push({
      key: "tricks",
      icon: <IconSparkles />,
      label: t("cc.getPets.cap.tricks", { count: caps.tricksCount }),
    });
  }
  if (caps?.care) {
    features.push({
      key: "care",
      icon: <IconHeart />,
      label: t("cc.getPets.cap.care"),
    });
  }
  if (pet.format !== "motion" && pet.spriteLayout?.version === 2) {
    features.push({
      key: "gaze",
      icon: <IconEye />,
      label: t("cc.pet.about.cursorGaze"),
    });
  }

  return (
    <div className="cc-panel cc-about-panel">
      <div className="cc-panel-head">
        <h2>{t("cc.pet.about.title")}</h2>
        <span className="cc-spacer" />
        {sizeLabel && <span className="cc-size-pill">{sizeLabel}</span>}
      </div>

      <div className="cc-about-body">
        {pet.format === "motion" && pet.unlockState && !pet.unlockState.unlocked && unlockHandlers && (
          <UnlockRequirementCallout
            state={pet.unlockState}
            claiming={claimingTargetKey === pet.unlockState.targetKey}
            handlers={unlockHandlers}
          />
        )}
        {provenanceLine && (!pet.unlockState || pet.unlockState.unlocked) && (
          <span className="cc-provenance-line">{provenanceLine}</span>
        )}
        <p className="cc-body">{pet.description || t("cc.pet.about.empty")}</p>

        {stats && (
          <div className="cc-stat-grid">
            <div className="cc-stat-tile">
              <span className="cc-stat-value">
                <IconDownload aria-hidden="true" />
                {stats.downloads.toLocaleString()}
              </span>
              <span className="cc-stat-label">{t("cc.pet.about.statsDownloads")}</span>
            </div>
            <div className="cc-stat-tile">
              <span className="cc-stat-value">
                <IconHeart aria-hidden="true" />
                {stats.hearts.toLocaleString()}
              </span>
              <span className="cc-stat-label">{t("cc.pet.about.statsHearts")}</span>
            </div>
            <div className="cc-stat-tile">
              <span className="cc-stat-value">
                <IconEye aria-hidden="true" />
                {stats.views.toLocaleString()}
              </span>
              <span className="cc-stat-label">{t("cc.pet.about.statsViews")}</span>
            </div>
          </div>
        )}

        {features.length > 0 && (
          <div className="cc-about-section">
            <span className="cc-about-label">{t("cc.pet.about.features")}</span>
            <div className="cc-cap-row">
              {features.map((item) => (
                <span key={item.key} className="cc-cap-pill">
                  {item.icon}
                  {item.label}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {stats?.creator && (
        <div className="cc-panel-foot">
          {onOpenCreator ? (
            <button
              type="button"
              className="cc-link-button"
              onClick={() => onOpenCreator(stats.creator!.id)}
            >
              {t("cc.pet.about.creator", { name: stats.creator.name })}
              <IconExternalLink aria-hidden="true" />
            </button>
          ) : (
            <span className="cc-muted">
              {t("cc.pet.about.creator", { name: stats.creator.name })}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

const exploreGroupOrder: readonly ExploreAnimationGroup[] = ["idle", "movement", "reactions", "busy"];

/**
 * Interactive animations gallery for uninstalled catalog pets so people can
 * test-drive a pet's idle, walking, reactions, and Motion preview clips before installing.
 */
function ExploreAnimationsSection({
  pet,
  petName,
  isMotion,
  motionClips,
  selectedId,
  onSelect,
  t,
}: {
  readonly pet: PetDetailPet;
  readonly petName: string;
  readonly isMotion: boolean;
  readonly motionClips: readonly CatalogMotionPreviewClip[];
  readonly selectedId: string | null;
  readonly onSelect: (id: string) => void;
  readonly t: Translate;
}) {
  const [group, setGroup] = useState<ExploreAnimationGroup | "all">("all");
  const [hoveredClipId, setHoveredClipId] = useState<string | null>(null);

  if (isMotion) {
    if (motionClips.length <= 1) {
      return null;
    }
    const thumbSrc = safePetImage(pet.preview);

    return (
      <section className="cc-group cc-explore-anims" aria-labelledby="explore-anims-title">
        <div className="cc-group-head">
          <h2 className="cc-group-title" id="explore-anims-title">
            <IconMovie className="cc-title-icon motion" aria-hidden="true" />
            {t("cc.pet.explore.animationsTitle")}
            <span className="cc-count">{motionClips.length}</span>
          </h2>
          <span className="cc-muted cc-group-subtitle">
            {t("cc.pet.explore.animationsHint", { name: petName })}
          </span>
        </div>

        <div className="cc-anim-grid">
          {motionClips.map((clip) => {
            const active = clip.id === selectedId;
            const animateTile = active || hoveredClipId === clip.id;
            const tileSrc = animateTile ? clip.url : (thumbSrc ?? clip.url);
            return (
              <button
                key={clip.id}
                type="button"
                className={`cc-anim-tile ${active ? "active" : ""}`}
                aria-pressed={active}
                onMouseEnter={() => setHoveredClipId(clip.id)}
                onMouseLeave={() => setHoveredClipId((current) => (current === clip.id ? null : current))}
                onClick={() => onSelect(clip.id)}
              >
                <span className="cc-anim-art">
                  <PetPreviewCard
                    src={tileSrc}
                    label={clip.label}
                    previewFormat="image"
                    previewWidth={pet.previewWidth}
                    previewHeight={pet.previewHeight}
                    size="mini"
                  />
                </span>
                <span className="cc-anim-name">{clip.label}</span>
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  const spritesheetSrc = safePetImage(pet.spritesheet);
  if (!spritesheetSrc) {
    return null;
  }

  const shown = group === "all"
    ? catalogClassicExploreAnimations
    : catalogClassicExploreAnimations.filter((item) => item.group === group);

  return (
    <section className="cc-group cc-explore-anims" aria-labelledby="explore-anims-title">
      <div className="cc-group-head">
        <h2 className="cc-group-title" id="explore-anims-title">
          <IconMovie className="cc-title-icon" aria-hidden="true" />
          {t("cc.pet.explore.animationsTitle")}
          <span className="cc-count">{catalogClassicExploreAnimations.length}</span>
        </h2>
        <span className="cc-muted cc-group-subtitle">
          {t("cc.pet.explore.animationsHint", { name: petName })}
        </span>
      </div>

      <div className="cc-chip-row" role="tablist" aria-label={t("cc.pet.animations.groups")}>
        <button
          type="button"
          role="tab"
          aria-selected={group === "all"}
          className={`cc-chip ${group === "all" ? "active" : ""}`}
          onClick={() => setGroup("all")}
        >
          {t("pets.filter.all")}
          <span className="cc-chip-count">{catalogClassicExploreAnimations.length}</span>
        </button>
        {exploreGroupOrder.map((candidate) => (
          <button
            key={candidate}
            type="button"
            role="tab"
            aria-selected={group === candidate}
            className={`cc-chip ${group === candidate ? "active" : ""}`}
            onClick={() => setGroup(candidate)}
          >
            {t(`pets.anim.group.${candidate}`)}
            <span className="cc-chip-count">
              {catalogClassicExploreAnimations.filter((item) => item.group === candidate).length}
            </span>
          </button>
        ))}
      </div>

      <div className="cc-anim-grid">
        {shown.map((item) => {
          const active = item.id === selectedId;
          const label = t(item.labelKey);
          return (
            <button
              key={item.id}
              type="button"
              className={`cc-anim-tile ${active ? "active" : ""}`}
              aria-pressed={active}
              title={t(item.whenKey)}
              onClick={() => onSelect(item.id)}
            >
              <span className="cc-anim-art">
                <PetPreviewCard
                  src={spritesheetSrc}
                  label={label}
                  spriteLayout={pet.spriteLayout}
                  previewFormat="atlas"
                  state={item.state}
                  size="mini"
                />
              </span>
              <span className="cc-anim-name">{label}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function AnimationLibrary({
  petName,
  entries,
  loading,
  error,
  selectedId,
  spritesheet,
  spriteLayout,
  activities,
  onSelect,
  t,
}: {
  readonly petName: string;
  readonly entries: readonly PetAnimationEntry[];
  readonly loading: boolean;
  readonly error: string;
  readonly selectedId: string | null;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly activities: PetActivitiesState;
  readonly onSelect: (entry: PetAnimationEntry) => void;
  readonly t: Translate;
}) {
  const [group, setGroup] = useState<PetAnimationGroup | "all">("all");
  const trickEntries = entries.filter((entry) => entry.subject.kind === "trick");
  const regularEntries = entries.filter((entry) => entry.subject.kind !== "trick");
  const groups = petAnimationGroupOrder.filter(
    (candidate) => candidate !== "tricks" && regularEntries.some((entry) => entry.group === candidate),
  );
  const ordered = groups.flatMap((candidate) => regularEntries.filter((entry) => entry.group === candidate));
  const shown = group === "all" ? ordered : ordered.filter((entry) => entry.group === group);

  if (error) return <p className="cc-error" role="alert">{error}</p>;
  if (loading) return <p className="cc-muted">{t("cc.pet.animations.loading")}</p>;
  if (entries.length === 0) return <p className="cc-muted">{t("cc.pet.animations.empty")}</p>;

  return (
    <div className="cc-stack">
      {regularEntries.length > 0 && (
        <section className="cc-group">
          <div className="cc-chip-row" role="tablist" aria-label={t("cc.pet.animations.groups")}>
            <button
              type="button"
              role="tab"
              aria-selected={group === "all"}
              className={`cc-chip ${group === "all" ? "active" : ""}`}
              onClick={() => setGroup("all")}
            >
              {t("pets.filter.all")} <span className="cc-chip-count">{regularEntries.length}</span>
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
                <span className="cc-chip-count">{regularEntries.filter((entry) => entry.group === candidate).length}</span>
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
        </section>
      )}

      {trickEntries.length > 0 && (
        <section className="cc-group">
          <div className="cc-group-head">
            <h3 className="cc-group-title">
              <IconSparkles className="cc-inline-icon" />
              {t("cc.pet.tricks.title", { name: petName })}
              <span className="cc-count">{trickEntries.length}</span>
            </h3>
          </div>
          <p className="cc-muted cc-section-lead">{t("cc.pet.tricks.subtitle", { name: petName })}</p>
          <div className="cc-anim-grid">
            {trickEntries.map((entry) => (
              <TrickCard
                key={entry.id}
                entry={entry}
                selected={entry.id === selectedId}
                spritesheet={spritesheet}
                spriteLayout={spriteLayout}
                activities={activities}
                onSelect={() => onSelect(entry)}
                t={t}
              />
            ))}
          </div>
          {activities.error && <p className="cc-error" role="alert">{activities.error}</p>}
        </section>
      )}
    </div>
  );
}

/** Visual trick card: hover-animated preview, stage selection, 1-click desktop play, and auto toggle. */
function TrickCard({
  entry,
  selected,
  spritesheet,
  spriteLayout,
  activities,
  onSelect,
  t,
}: {
  readonly entry: PetAnimationEntry;
  readonly selected: boolean;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly activities: PetActivitiesState;
  readonly onSelect: () => void;
  readonly t: Translate;
}) {
  const [hovered, setHovered] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  if (!entry.preview || entry.subject.kind !== "trick") return null;

  const trickId = entry.subject.activityId;
  const label = petAnimationLabel(entry, t);
  const snapshot = activities.snapshot;
  const activity = snapshot?.activities.find((candidate) => candidate.id === trickId) ?? null;
  const busy = activities.pendingId !== null;
  const playing = Boolean(
    snapshot && (snapshot.playingActivityId === trickId || activities.pendingId === trickId),
  );
  let blockedReason: string | null = null;
  if (!snapshot || !activity) {
    blockedReason = t("cc.pet.preview.loading");
  } else if (snapshot.windowId === null) {
    blockedReason = t("cc.pet.trick.notOnDesktop");
  } else {
    blockedReason = snapshot.availabilityReason ?? activity.availabilityReason ?? null;
  }

  return (
    <article
      className={`cc-trick-card ${selected ? "active" : ""}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        className="cc-trick-open"
        aria-pressed={selected}
        title={petAnimationWhen(entry.subject, t)}
        onClick={onSelect}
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
          {activity?.enabled && !playing && (
            <span className="cc-anim-badge is-auto" title={t("cc.pet.trick.autoBadge")} aria-label={t("cc.pet.trick.autoBadge")}>
              <IconSparkles />
            </span>
          )}
          {playing && (
            <span className="cc-anim-badge is-playing" title={t("cc.pet.trick.playing")} aria-label={t("cc.pet.trick.playing")}>
              <IconPlayerPlay />
            </span>
          )}
        </span>
        <span className="cc-anim-name">{label}</span>
      </button>

      <div className="cc-trick-foot">
        <label className="cc-trick-auto" title={t("cc.pet.trick.autoHint")}>
          <button
            type="button"
            className="cc-switch"
            role="switch"
            aria-checked={Boolean(activity?.enabled)}
            aria-label={`${label}: ${t("cc.pet.trick.auto")}`}
            disabled={!activity || busy}
            onClick={() => {
              if (activity) activities.toggle(trickId, activity.enabled);
            }}
          />
          <span>{t("cc.pet.trick.autoShort")}</span>
        </label>
        <button
          type="button"
          className={`cc-trick-play-btn ${playing ? "is-playing" : ""}`}
          disabled={busy || blockedReason !== null}
          aria-label={playing ? t("cc.pet.trick.playing") : `${t("cc.pet.trick.play")}: ${label}`}
          title={blockedReason ?? (playing ? t("cc.pet.trick.playing") : t("cc.pet.trick.playHint"))}
          onClick={() => activities.play(trickId)}
        >
          <IconPlayerPlay />
        </button>
      </div>
    </article>
  );
}

function AnimationTile({
  entry,
  selected,
  spritesheet,
  spriteLayout,
  onSelect,
  t,
}: {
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

function BehaviorTab({
  companion,
  isPrimary,
  busy,
  canRemove,
  onRoaming,
  onMakePrimary,
  onRemove,
}: {
  readonly companion: CompanionRecord;
  readonly isPrimary: boolean;
  readonly busy: boolean;
  readonly canRemove: boolean;
  readonly onRoaming: (enabled: boolean) => void;
  readonly onMakePrimary: () => void;
  readonly onRemove: () => void;
}) {
  const { t } = useI18n();
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  useEffect(() => {
    setConfirmingRemove(false);
  }, [companion.id]);

  return (
    <div className="cc-stack">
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
          <div className="cc-row">
            <span className="cc-row-text">
              <strong>{t("cc.pet.behavior.primary")}</strong>
              <small>{t("cc.pet.behavior.primaryHint")}</small>
            </span>
            {isPrimary ? (
              <span className="cc-badge cc-badge-accent"><IconCrown />{t("pets.badge.primary")}</span>
            ) : (
              <Button variant="secondary" size="compact" icon={<IconCrown />} disabled={busy} onClick={onMakePrimary}>
                {t("cc.pet.behavior.makePrimary")}
              </Button>
            )}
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
              {confirmingRemove ? (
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
                    {t("cc.pet.behavior.removeConfirm", { name: companion.displayName })}
                  </Button>
                  <Button
                    variant="secondary"
                    size="compact"
                    disabled={busy}
                    onClick={() => setConfirmingRemove(false)}
                  >
                    {t("common.cancel")}
                  </Button>
                </div>
              ) : (
                <Button variant="danger" size="compact" disabled={busy} onClick={() => setConfirmingRemove(true)}>
                  {t("cc.pet.behavior.remove")}
                </Button>
              )}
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
 * Reads the global Motion playback speed preference so the stage preview
 * matches the desktop playback cadence (configured in Settings → Pets on desktop).
 */
function useMotionPlaybackSpeed(enabled: boolean, api: PetDetailApi): number {
  const [speed, setSpeed] = useState(1);
  const apiRef = useRef(api);
  apiRef.current = api;

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    apiRef.current.getSettingsState()
      .then((next) => {
        if (current) setSpeed(next.preferences.motionPlaybackSpeed);
      })
      .catch((err: unknown) => {
        logPetsEvent("motion-speed-load-failed", { message: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      current = false;
    };
  }, [enabled]);

  return speed;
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
