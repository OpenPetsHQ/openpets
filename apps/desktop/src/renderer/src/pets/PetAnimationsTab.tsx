import React, { useId, useState } from "react";
import { IconCirclePlay, IconPlayerPlay, IconSparkles } from "@tabler/icons-react";

import type { CatalogMotionPreviewClip } from "@open-pets/pet-format/catalog-validation";
import type { PetAnimationEntry, PetAnimationGroup } from "../../../pets/pet-animation-catalog-types.js";
import { PetPreviewCard, safePetImage, type SpriteFrameState } from "../components/PetSprite.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import { petAnimationGroupOrder, petAnimationLabel, petAnimationWhen } from "./pet-animation-labels.js";
import { catalogClassicExploreAnimations, type ExploreAnimationGroup } from "./pet-browser-helpers.js";
import type { PetDetailPet, PetDetailTranslate } from "./pet-detail-types.js";
import { PetAnimationPreview } from "./PetAnimationPreview.js";
import { usePrefersReducedMotion } from "./use-pet-animations.js";
import type { PetActivitiesState } from "./use-pet-activities.js";
import { TileSkeletons } from "../components/ui/Loading.js";
import { LoadFailed } from "../shell/page-kit.js";

const exploreGroupOrder: readonly ExploreAnimationGroup[] = ["idle", "movement", "reactions", "busy"];

/**
 * Interactive animations gallery for uninstalled catalog pets so people can
 * test-drive a pet's idle, walking, reactions, and Motion preview clips before installing.
 */
export function ExploreAnimationsSection({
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
  readonly t: PetDetailTranslate;
}) {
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
            <IconCirclePlay className="cc-title-icon motion" aria-hidden="true" />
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

  return (
    <ClassicAnimationsSection
      title={t("cc.pet.explore.animationsTitle")}
      hint={t("cc.pet.explore.animationsHint", { name: petName })}
      tiles={catalogClassicExploreAnimations.map((item) => ({
        id: item.id,
        group: item.group,
        state: item.state,
        label: t(item.labelKey),
        hint: t(item.whenKey),
      }))}
      spritesheet={spritesheetSrc}
      spriteLayout={pet.spriteLayout}
      selectedId={selectedId}
      onSelect={onSelect}
      t={t}
    />
  );
}

export interface ClassicAnimationTile {
  readonly id: string;
  readonly state: SpriteFrameState;
  readonly label: string;
  readonly hint?: string;
  /** Shown while the animation itself cannot be. */
  readonly placeholder?: React.ReactNode;
  readonly badge?: React.ReactNode;
}

interface GroupedAnimationTile extends ClassicAnimationTile {
  readonly group: ExploreAnimationGroup;
}

/** The animations of a Classic sheet as tiles to pick from. Pet pages and Studio share it. */
export function ClassicAnimationGrid({ tiles, spritesheet, spriteLayout, selectedId, onSelect }: {
  readonly tiles: readonly ClassicAnimationTile[];
  readonly spritesheet: string | undefined;
  readonly spriteLayout?: PetSpriteLayout;
  readonly selectedId: string | null;
  readonly onSelect: (id: string) => void;
}) {
  return (
    <div className="cc-anim-grid">
      {tiles.map((tile) => {
        const active = tile.id === selectedId;
        return (
          <button
            key={tile.id}
            type="button"
            className={`cc-anim-tile ${active ? "active" : ""}`}
            aria-pressed={active}
            title={tile.hint}
            onClick={() => onSelect(tile.id)}
          >
            <span className="cc-anim-art">
              {tile.placeholder ?? (
                <PetPreviewCard
                  src={spritesheet}
                  label={tile.label}
                  spriteLayout={spriteLayout}
                  previewFormat="atlas"
                  state={tile.state}
                  size="mini"
                />
              )}
              {tile.badge}
            </span>
            <span className="cc-anim-name">{tile.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The tiles of an installed Classic pet, by occasion. */
function ClassicAnimationsSection({
  title,
  hint,
  tiles,
  spritesheet,
  spriteLayout,
  selectedId,
  onSelect,
  t,
}: {
  readonly title: string;
  readonly hint?: string;
  readonly tiles: readonly GroupedAnimationTile[];
  readonly spritesheet: string | undefined;
  readonly spriteLayout?: PetSpriteLayout;
  readonly selectedId: string | null;
  readonly onSelect: (id: string) => void;
  readonly t: PetDetailTranslate;
}) {
  const [group, setGroup] = useState<ExploreAnimationGroup | "all">("all");
  const titleId = useId();
  const shown = group === "all" ? tiles : tiles.filter((tile) => tile.group === group);

  return (
    <section className="cc-group cc-explore-anims" aria-labelledby={titleId}>
      <div className="cc-group-head">
        <h2 className="cc-group-title" id={titleId}>
          <IconCirclePlay className="cc-title-icon" aria-hidden="true" />
          {title}
          <span className="cc-count">{tiles.length}</span>
        </h2>
        {hint && <span className="cc-muted cc-group-subtitle">{hint}</span>}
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
          <span className="cc-chip-count">{tiles.length}</span>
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
          </button>
        ))}
      </div>

      <ClassicAnimationGrid
        tiles={shown}
        spritesheet={spritesheet}
        spriteLayout={spriteLayout}
        selectedId={selectedId}
        onSelect={onSelect}
      />
    </section>
  );
}

/** Installed pet Animations tab: grouped clips and interactive trick cards. */
export function AnimationLibrary({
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
  /** In display order; see `orderPetAnimations`. */
  readonly entries: readonly PetAnimationEntry[];
  readonly loading: boolean;
  readonly error: string;
  readonly selectedId: string | null;
  readonly spritesheet?: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly activities: PetActivitiesState;
  readonly onSelect: (entry: PetAnimationEntry) => void;
  readonly t: PetDetailTranslate;
}) {
  const [group, setGroup] = useState<PetAnimationGroup | "all">("all");
  const trickEntries = entries.filter((entry) => entry.subject.kind === "trick");
  const regularEntries = entries.filter((entry) => entry.subject.kind !== "trick");
  const groups = petAnimationGroupOrder.filter(
    (candidate) => candidate !== "tricks" && regularEntries.some((entry) => entry.group === candidate),
  );
  const shown = group === "all" ? regularEntries : regularEntries.filter((entry) => entry.group === group);

  if (error) return <LoadFailed message={error} />;
  if (loading) return <TileSkeletons count={6} className="cc-anim-grid" label={t("cc.pet.animations.loading")} />;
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
              {t("pets.filter.all")}
              <span className="cc-chip-count">{regularEntries.length}</span>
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
  readonly t: PetDetailTranslate;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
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
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        <span className="cc-anim-art">
          <PetAnimationPreview
            preview={entry.preview}
            label={label}
            spritesheet={spritesheet}
            spriteLayout={spriteLayout}
            size="tile"
            playing={(hovered || focused) && !reducedMotion}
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
  readonly t: PetDetailTranslate;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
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
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <span className="cc-anim-art">
        <PetAnimationPreview
          preview={entry.preview}
          label={label}
          spritesheet={spritesheet}
          spriteLayout={spriteLayout}
          size="tile"
          playing={(hovered || focused) && !reducedMotion}
        />
      </span>
      <span className="cc-anim-name">{label}</span>
    </button>
  );
}
