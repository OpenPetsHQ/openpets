import React, { useEffect, useMemo, useRef, useState } from "react";
import { IconAdjustmentsHorizontal, IconChevronLeft, IconCirclePlay, IconEyeglass, IconMoodSmile, IconShirt } from "@tabler/icons-react";

import type { CatalogMotionPreviewClip } from "@open-pets/pet-format/catalog-validation";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import type { BubbleLook } from "../../../state/bubble-look-core.js";
import type { CompanionRecord } from "../../../state/companion-state.js";
import { logPetsEvent, safePetImage } from "../components/PetSprite.js";
import { installedPetSpritesheetUrl } from "../pet-preview-state.js";
import { ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { useEscapeBack } from "../hooks/useEscapeBack.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import { useUsageProgress } from "../hooks/useUsageProgress.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";
import { useErrorToast } from "../shell/toasts.js";
import { listOutfitsToAdd } from "../studio/pet-makeover.js";
import { describeUnlockProvenance, type MotionUnlockActionHandlers } from "./motion-rarity.js";
import { OutfitScheduleDialog } from "./OutfitScheduleDialog.js";
import { PersonalityForm } from "./PersonalityForm.js";
import { AboutPanel } from "./PetAboutPanel.js";
import { orderPetAnimations } from "./pet-animation-labels.js";
import { AnimationLibrary, ExploreAnimationsSection } from "./PetAnimationsTab.js";
import { AccessoriesTab } from "./PetAccessoriesTab.js";
import { BehaviorTab } from "./PetBehaviorTab.js";
import { PetDetailHeader } from "./PetDetailHeader.js";
import type { RatePet } from "./PetRatingPanel.js";
import { OutfitsTab } from "./PetOutfitsTab.js";
import { PreviewPanel } from "./PetPreviewPanel.js";
import { petTone } from "./pet-tone.js";
import { MotionPreviewPlaybackContext, type MotionPreviewPlayback } from "./PetAnimationPreview.js";
import {
  catalogClassicExploreAnimations,
  type ExploreClassicAnimation,
  type PetCreatorLink,
} from "./pet-browser-helpers.js";
import type {
  MotionSpeedSettings,
  PetDetailApi,
  PetDetailPet,
  PetStudioActions,
  PetTab,
} from "./pet-detail-types.js";
import { useMotionPlaybackSpeed, usePetAnimationCatalog } from "./use-pet-animations.js";
import { usePetModel } from "./use-pet-model.js";
import { usePetActivities, type PetActivitiesApi } from "./use-pet-activities.js";
import { usePetWardrobe, type PetWardrobeApi } from "./use-pet-wardrobe.js";
import { resolvePreviewScene } from "./preview-scene.js";
import type { CustomSceneControls } from "./ScenePicker.js";
import { defaultOutfitId } from "./wardrobe-state.js";

export type { MotionSpeedSettings, PetDetailApi, PetDetailPet } from "./pet-detail-types.js";

const petTabs: ReadonlyArray<{ readonly id: PetTab; readonly labelKey: string; readonly icon: React.ReactNode }> = [
  { id: "animations", labelKey: "cc.pet.tab.animations", icon: <IconCirclePlay /> },
  { id: "outfits", labelKey: "cc.pet.outfit.title", icon: <IconShirt /> },
  { id: "accessories", labelKey: "accessories.title", icon: <IconEyeglass /> },
  { id: "personality", labelKey: "cc.pet.tab.personality", icon: <IconMoodSmile /> },
  { id: "behavior", labelKey: "cc.pet.tab.behavior", icon: <IconAdjustmentsHorizontal /> },
];

/**
 * One pet's page, the same before and after installing: a header, the preview
 * with the About panel beside it, and the animations below. Installing only adds
 * to it: desktop visibility in the header, scenes on the preview, and the
 * Outfits (for pets that have any, or can get one in Studio), Personality and
 * Behavior tabs.
 */
export function PetDetailPage({
  pet,
  companion,
  isPrimary,
  busy,
  api,
  wardrobeApi,
  backLabel,
  requestedTab = null,
  onRequestedTabOpened,
  onBack,
  onInstall,
  canRemove,
  onRemove,
  onMakePrimary,
  onToggleVisible,
  onRename,
  onRoaming,
  customScenes,
  onChooseScene,
  onBubbleLook,
  onOpenAssistantProviders,
  onOpenCreator,
  onToggleFavorite,
  onToggleFeatured,
  onRatePet,
  installProgress,
  studio,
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
  /** The tab a link asked for, until the page has opened it. */
  readonly requestedTab?: PetTab | null;
  readonly onRequestedTabOpened?: () => void;
  readonly onBack: () => void;
  readonly onInstall: () => void;
  /** False for team pets and the only pet that works. */
  readonly canRemove: boolean;
  readonly onRemove: () => void;
  readonly onMakePrimary: () => void;
  readonly onToggleVisible: () => void;
  readonly onRename: (displayName: string) => void;
  readonly onRoaming: (enabled: boolean) => void;
  readonly customScenes: CustomSceneControls;
  readonly onChooseScene: (sceneId: string) => void;
  readonly onBubbleLook: (look: BubbleLook | null) => void;
  readonly onOpenAssistantProviders?: () => void;
  readonly onOpenCreator?: (creator: PetCreatorLink) => void;
  readonly onToggleFavorite?: (favorited: boolean) => void;
  /** Only the team gets this one. */
  readonly onToggleFeatured?: (featured: boolean) => void;
  readonly onRatePet?: RatePet;
  readonly installProgress?: PetInstallProgress | null;
  readonly studio: PetStudioActions;
  readonly claimingTargetKey?: string | null;
  readonly unlockHandlers?: MotionUnlockActionHandlers;
}) {
  const { t, locale } = useI18n();
  const usable = Boolean(pet.installed && !pet.broken);
  const isMotion = pet.format === "motion";
  const petLocked = Boolean(isMotion && !pet.installed && pet.unlockState && !pet.unlockState.unlocked);
  const provenanceLine = isMotion
    ? describeUnlockProvenance(pet.unlockState?.provenance, pet.edition, locale, t)
    : null;
  const name = companion?.displayName ?? pet.displayName;
  const usage = useUsageProgress(api, usable);

  const wardrobe = usePetWardrobe(usable ? pet.id : null, wardrobeApi);
  // The saved outfit until the wardrobe answers, so the pet never flashes its default clothes.
  const outfitId = wardrobe.wardrobe?.wearing ?? wardrobe.wardrobe?.requested ?? pet.outfitId ?? defaultOutfitId;
  const catalog = usePetAnimationCatalog(usable ? pet.id : null, pet.changedAt, outfitId, api);
  const activitiesApi = useMemo<PetActivitiesApi>(() => ({
    load: api.getPetActivities,
    setEnabled: api.setPetActivityEnabled,
    play: api.playPetActivity,
  }), [api.getPetActivities, api.setPetActivityEnabled, api.playPetActivity]);

  const model = usePetModel(usable && pet.is3d ? pet.id : null, pet.changedAt, api);
  const [tryingOn, setTryingOn] = useState<string | null>(null);

  const scene = resolvePreviewScene({
    savedSceneId: companion?.previewScene,
    customSceneIds: customScenes.ids,
    petId: pet.id,
    isMotion,
  });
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
  const aiStatusRequests = useLatestRequest();

  const entries = useMemo(
    () => orderPetAnimations((catalog.value?.entries ?? []).filter((entry) => entry.preview)),
    [catalog.value],
  );
  const hasTricks = useMemo(
    () => entries.some((entry) => entry.subject.kind === "trick"),
    [entries],
  );
  const activities = usePetActivities(usable && hasTricks ? pet.id : null, activitiesApi);
  // The schedule dialog covers the corner, so it shows a wardrobe error itself.
  useErrorToast(scheduleOpen ? null : wardrobe.error);
  useErrorToast(activities.error);
  useErrorToast(model.error);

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

  let animationIds: readonly string[];
  let shownAnimationId: string | null;
  if (usable) {
    animationIds = entries.map((entry) => entry.id);
    shownAnimationId = selectedEntry?.id ?? null;
  } else if (isMotion) {
    animationIds = exploreMotionClips.map((clip) => clip.id);
    shownAnimationId = selectedExploreMotion?.id ?? null;
  } else {
    animationIds = pet.spritesheet ? catalogClassicExploreAnimations.map((item) => item.id) : [];
    shownAnimationId = selectedExploreClassic.id;
  }

  function stepAnimation(direction: -1 | 1): void {
    const shownIndex = shownAnimationId ? animationIds.indexOf(shownAnimationId) : -1;
    const nextIndex = (shownIndex + direction + animationIds.length) % animationIds.length;
    const nextId = animationIds[nextIndex];
    if (!nextId) return;
    if (usable) {
      setSelectedEntryId(nextId);
    } else {
      setExploreAnimId(nextId);
    }
  }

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

  // Runs after the reset above, so a link to a tab wins over the first tab.
  useEffect(() => {
    if (!requestedTab) return;
    setTab(requestedTab);
    onRequestedTabOpened?.();
  }, [requestedTab, onRequestedTabOpened]);

  useEffect(() => {
    setPreviewPlaying(true);
  }, [selectedEntry?.id, exploreAnimId]);

  useEffect(() => {
    setNameDraft(name);
  }, [name]);

  // Every companion change arrives as a fresh copy, so compare values: picking a
  // scene or renaming the pet must not throw away unsaved personality edits.
  const savedPersonality = companion?.personality;
  useEffect(() => {
    setPersonalityDraft(savedPersonality);
  }, [
    companion?.id,
    savedPersonality?.tone,
    savedPersonality?.style,
    savedPersonality?.ownerAddress,
    savedPersonality?.responseLength,
  ]);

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
      aiStatusRequests.invalidate();
      setAiReady(null);
      return;
    }
    const requestId = aiStatusRequests.begin();
    void api.getProviderProfiles()
      .then((snapshot) => {
        if (!aiStatusRequests.isCurrent(requestId)) return;
        const ready = snapshot.statuses.text.state === "ready"
          || snapshot.statuses.realtime.state === "ready";
        setAiReady(ready);
      })
      .catch(() => {
        if (aiStatusRequests.isCurrent(requestId)) {
          setAiReady(null);
        }
      });
    return () => {
      aiStatusRequests.invalidate();
    };
  }, [usable, api.getProviderProfiles, aiStatusRequests]);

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

  useEscapeBack(onBack, { disabled: scheduleOpen });

  // Classic outfits are whole atlases, so previews follow the outfit worn.
  const spritesheet = usable && !isMotion ? installedPetSpritesheetUrl(pet.id, outfitId) : pet.spritesheet;
  const stillSrc = usable ? installedPetSpritesheetUrl(pet.id, outfitId) : undefined;
  // Installed pets already know whether they have outfits, so the tab does not wait for the wardrobe.
  const hasOutfits = Boolean(
    pet.capabilities?.outfits
    || wardrobe.wardrobe?.outfits.length
    || wardrobe.getCatalogOutfits,
  );
  const wornOutfits = wardrobe.wardrobe?.outfits ?? [];
  const outfitsToAdd = listOutfitsToAdd(studio.makeover.project, new Set(wornOutfits.map((outfit) => outfit.id)));
  // Without any, the tab is where a first outfit is made. A pet that cannot get one has no such tab.
  const showsOutfits = hasOutfits || outfitsToAdd.length > 0 || studio.onNewOutfit !== null;
  const accessoryCount = model.model?.facts.accessories.length ?? 0;
  const outfitCount = wornOutfits.length + outfitsToAdd.length;
  // "0" would be wrong while the wardrobe loads, or when the catalog has outfits to download.
  const isOutfitCountKnown = outfitCount > 0 || (wardrobe.wardrobe !== undefined && !wardrobe.getCatalogOutfits);
  const tabCounts: Partial<Record<PetTab, number>> = {
    animations: entries.length > 0 ? entries.length : undefined,
    outfits: isOutfitCountKnown ? outfitCount : undefined,
    accessories: accessoryCount > 0 ? accessoryCount : undefined,
  };
  const visibleTabs = petTabs.filter((item) => {
    if (item.id === "outfits") return showsOutfits;
    if (item.id === "accessories") return accessoryCount > 0;
    return true;
  });
  const shownTab = visibleTabs.some((item) => item.id === tab) ? tab : "animations";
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
  // Someone's own Studio pet has no public numbers until it is shared, so there is nothing to rate yet.
  const isPublished = pet.communityId
    ? pet.stats
    : pet.builtIn || pet.sourceKind === "catalog" || pet.zip || pet.installedZip || pet.stats;
  const supportsRating = Boolean(onRatePet && isPublished);

  return (
    <MotionPreviewPlaybackContext.Provider value={motionPlayback}>
      <div className="cc-page cc-pet-page" data-pet-tone={petTone(pet)} role="region" aria-label={t("cc.pet.regionLabel", { name })}>
        <button type="button" className="cc-back" onClick={onBack}>
          <IconChevronLeft />
          {backLabel}
        </button>

        <PetDetailHeader
          pet={pet}
          companion={companion}
          name={name}
          usable={usable}
          isPrimary={isPrimary}
          isMotion={isMotion}
          petLocked={petLocked}
          canRemove={canRemove}
          busy={busy}
          renaming={renaming}
          nameDraft={nameDraft}
          claimingTargetKey={claimingTargetKey}
          installProgress={installProgress}
          daysTogether={usage?.petDays[pet.id] ?? 0}
          unlockHandlers={unlockHandlers}
          onNameDraftChange={setNameDraft}
          onStartRenaming={startRenaming}
          onCancelRenaming={cancelRenaming}
          onCommitRename={commitRename}
          onToggleFavorite={onToggleFavorite}
          onToggleFeatured={onToggleFeatured}
          onToggleVisible={onToggleVisible}
          onRequestRemove={() => setConfirmingRemove(true)}
          onInstall={onInstall}
          onRemix={studio.onRemix ?? undefined}
          t={t}
        />

        <ConfirmDialog
          isOpen={confirmingRemove}
          title={t("cc.pet.behavior.removeConfirm", { name })}
          message={t("cc.pet.behavior.removeHint")}
          confirmLabel={t("cc.pet.behavior.remove")}
          cancelLabel={t("common.cancel")}
          busy={busy}
          onClose={() => setConfirmingRemove(false)}
          onConfirm={() => {
            setConfirmingRemove(false);
            onRemove();
          }}
        />

        {pet.broken && (
          <PageNotice tone="error">{pet.brokenReason || t("cc.pet.brokenFallback")}</PageNotice>
        )}

        <section className="cc-showcase">
          <div ref={previewContainerRef} className="cc-showcase-slot">
            <PreviewPanel
              petName={name}
              pet={pet}
              usable={usable}
              entry={selectedEntry}
              exploreClassic={selectedExploreClassic}
              exploreMotion={selectedExploreMotion}
              spritesheet={spritesheet}
              stillSrc={stillSrc}
              playing={previewPlaying && previewVisible}
              pausedByUser={!previewPlaying}
              onTogglePlaying={() => setPreviewPlaying((current) => !current)}
              onStep={animationIds.length > 1 ? stepAnimation : null}
              activities={activities}
              model={model.model}
              tryingOn={tryingOn}
              motionSpeed={motionSpeed}
              visible={previewVisible}
              scene={scene}
              customScenes={customScenes}
              onChooseScene={onChooseScene}
              t={t}
            />
          </div>
          <AboutPanel
            pet={pet}
            petName={name}
            claimingTargetKey={claimingTargetKey}
            unlockHandlers={unlockHandlers}
            provenanceLine={provenanceLine}
            onOpenCreator={onOpenCreator}
            onRatePet={supportsRating ? onRatePet : undefined}
            t={t}
          />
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
                {visibleTabs.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={shownTab === item.id}
                    className={`cc-tab ${shownTab === item.id ? "active" : ""}`}
                    onClick={() => setTab(item.id)}
                  >
                    {item.icon}
                    {t(item.labelKey)}
                    {tabCounts[item.id] !== undefined && (
                      <span className="cc-tab-count">{tabCounts[item.id]}</span>
                    )}
                    {item.id === "personality" && personalityDirty && shownTab !== "personality" && (
                      <span className="cc-tab-dot" aria-label={t("cc.personality.unsaved")} title={t("cc.personality.unsaved")} />
                    )}
                  </button>
                ))}
              </nav>
            </div>

            <div className="cc-tab-panel" role="tabpanel">
              {shownTab === "animations" && (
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
              {shownTab === "outfits" && (
                <OutfitsTab
                  pet={pet}
                  petName={name}
                  state={wardrobe}
                  studio={studio}
                  claimingTargetKey={claimingTargetKey}
                  unlockHandlers={unlockHandlers}
                  onOpenSchedule={() => setScheduleOpen(true)}
                  t={t}
                />
              )}
              {shownTab === "accessories" && (
                <AccessoriesTab petName={name} state={model} onTryOn={setTryingOn} t={t} />
              )}
              {shownTab === "personality" && companion && (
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
              {shownTab === "behavior" && companion && (
                <BehaviorTab
                  companion={companion}
                  isPrimary={isPrimary}
                  busy={busy}
                  onRoaming={onRoaming}
                  onBubbleLook={onBubbleLook}
                  onMakePrimary={onMakePrimary}
                />
              )}
            </div>

            <OutfitScheduleDialog
              isOpen={scheduleOpen}
              onClose={() => setScheduleOpen(false)}
              pet={pet}
              petName={name}
              state={wardrobe}
            />
          </>
        )}
      </div>
    </MotionPreviewPlaybackContext.Provider>
  );
}
