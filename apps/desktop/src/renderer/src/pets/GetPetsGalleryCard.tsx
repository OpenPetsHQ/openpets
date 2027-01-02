import React, { useState } from "react";
import {
  IconCheck,
  IconChevronRight,
  IconCoins,
  IconDownload,
  IconGift,
  IconHeart,
  IconHeartFilled,
  IconLock,
  IconRosetteDiscountCheckFilled,
  IconShirt,
  IconStar,
  IconStarFilled,
} from "@tabler/icons-react";

import type { CatalogPetInsights } from "../../../pets/pet-insights-snapshot.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import type { PersistedPetRating } from "../../../pets/pet-rating-contract.js";
import { PawScore } from "../components/PawScore.js";
import { classicPetStill, PetPreviewCard, safePetImage } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n";
import { RarityBadge, rarityCardClass } from "./motion-rarity.js";
import {
  formatCompactCount,
  formatPackageSize,
  getInstallProgressForPet,
  isMadeByOpenPets,
  petAuthorName,
  shouldShowPackageSize,
} from "./pet-browser-helpers.js";
import type { GetPetsCardPet } from "./GetPetsPage.js";
import { FeaturedBadge } from "./FeaturedBadge.js";
import { PetFormatBadge, petFormatLook } from "./PetFormatBadge.js";
import { petTone } from "./pet-tone.js";

/** Uniform gallery card for both Motion and Classic pets on the Get pets index. */
export function GalleryCard({
  pet,
  busy,
  reducedMotion = false,
  isInstalling = false,
  installProgress,
  ratingsLoaded,
  claimingTargetKey = null,
  onOpen,
  onInstall,
  onClaim,
  onToggleFavorite,
  onToggleFeatured,
}: {
  readonly pet: GetPetsCardPet;
  readonly busy: boolean;
  readonly reducedMotion?: boolean;
  readonly isInstalling?: boolean;
  readonly installProgress: PetInstallProgress | null;
  /** False while offline, when nobody knows whether a pet has ratings. */
  readonly ratingsLoaded: boolean;
  readonly claimingTargetKey?: string | null;
  readonly onOpen: () => void;
  readonly onInstall: () => void;
  readonly onClaim?: (targetKey: string) => void;
  readonly onToggleFavorite: () => void;
  /** Only the team gets this one. */
  readonly onToggleFeatured?: () => void;
}) {
  const { t } = useI18n();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const isMotion = pet.format === "motion";
  const formatClass = isMotion ? "is-motion" : "is-classic";
  const formatLabel = t(petFormatLook({ isMotion, is3d: pet.is3d, isPixel: pet.isPixel }).labelKey);
  const animating = (hovered || focused) && !reducedMotion;
  const favorited = Boolean(pet.favorited);
  const progress = getInstallProgressForPet(installProgress, pet.id);
  const sizeLabel = shouldShowPackageSize(pet) ? formatPackageSize(pet.zipBytes) : null;
  const locked = Boolean(isMotion && pet.unlockState && !pet.unlockState.unlocked);
  const offered = pet.sourceKind === "catalog" || pet.sourceKind === "community";
  const canInstall = offered && !pet.installed && !locked && !pet.requiresOpenPetsVersion;
  const hasWardrobe = isMotion
    ? Boolean(pet.motionCapabilities?.outfitsCount && pet.motionCapabilities.outfitsCount > 1)
    : Boolean(pet.wardrobeZip || pet.capabilities?.outfits);
  const previewSrc = isMotion
    ? safePetImage(pet.preview) || safePetImage(pet.previewClip)
    : pet.spritesheet || pet.preview;
  const rarityClass = isMotion ? rarityCardClass(pet.rarity) : "";
  const cardClassName = ["cc-card", "cc-gallery-card", formatClass, rarityClass, pet.featured ? "is-featured" : ""]
    .filter(Boolean)
    .join(" ");
  const featureLabel = t(pet.featured ? "cc.featured.remove" : "cc.featured.add", { name: pet.displayName });

  return (
    <article
      className={cardClassName}
      data-pet-tone={petTone(pet)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        className={`cc-heart-btn cc-heart-icon-only cc-card-corner-heart ${favorited ? "is-hearted" : ""}`}
        aria-pressed={favorited}
        aria-label={t(favorited ? "cc.getPets.heart.remove" : "cc.getPets.heart.add", { name: pet.displayName })}
        title={t(favorited ? "cc.getPets.heart.remove" : "cc.getPets.heart.add", { name: pet.displayName })}
        onClick={onToggleFavorite}
      >
        {favorited ? <IconHeartFilled aria-hidden="true" /> : <IconHeart aria-hidden="true" />}
      </button>

      {onToggleFeatured && (
        <button
          type="button"
          className={`cc-heart-btn cc-heart-icon-only cc-card-corner-star ${pet.featured ? "is-featured" : ""}`}
          aria-pressed={Boolean(pet.featured)}
          aria-label={featureLabel}
          title={featureLabel}
          onClick={onToggleFeatured}
        >
          {pet.featured ? <IconStarFilled aria-hidden="true" /> : <IconStar aria-hidden="true" />}
        </button>
      )}

      <button
        type="button"
        className="cc-card-open"
        aria-label={`${t("pets.aria.view", { name: pet.displayName })} (${formatLabel})`}
        onClick={onOpen}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        <span className={`cc-card-art cc-pet-backdrop ${formatClass}`}>
          <PetFormatBadge isMotion={isMotion} is3d={pet.is3d} isPixel={pet.isPixel} />
          {pet.featured && <FeaturedBadge />}
          {hasWardrobe && (
            <span className="cc-card-corner-badge" title={t("cc.getPets.card.wardrobe")}>
              <IconShirt aria-hidden="true" />
            </span>
          )}
          <PetPreviewCard
            src={previewSrc}
            stillSrc={isMotion ? undefined : classicPetStill(pet)}
            deferSheet
            animatedSrc={isMotion ? pet.previewClip : undefined}
            label={pet.displayName}
            spriteLayout={isMotion ? undefined : pet.spriteLayout}
            previewFormat={isMotion ? "image" : pet.previewFormat}
            previewWidth={pet.previewWidth}
            previewHeight={pet.previewHeight}
            playing={animating}
            size="thumb"
          />
        </span>
        <span className="cc-card-title">
          <span className="cc-card-name">{pet.displayName}</span>
          {isMotion && <RarityBadge rarity={pet.rarity} compact />}
        </span>
        <CardAuthor name={petAuthorName(pet)} official={isMadeByOpenPets(pet)} sizeLabel={sizeLabel} />
        <CardRating stats={pet.stats} userRating={pet.userRating} loaded={ratingsLoaded} />
      </button>

      <CardInstallFooter
        pet={pet}
        canInstall={canInstall}
        locked={locked}
        busy={busy}
        isInstalling={isInstalling}
        claiming={Boolean(locked && pet.unlockState && claimingTargetKey === pet.unlockState.targetKey)}
        progress={progress}
        onOpen={onOpen}
        onInstall={onInstall}
        onClaim={onClaim}
      />
    </article>
  );
}

/** Who made the pet, with OpenPets' own pets marked as official. */
function CardAuthor({ name, official, sizeLabel }: {
  readonly name: string | null;
  readonly official: boolean;
  readonly sizeLabel: string | null;
}) {
  const { t } = useI18n();
  return (
    <span className="cc-card-byline">
      <span className="cc-card-author">
        {name ? t("cc.getPets.card.by", { name }) : t("cc.getPets.card.community")}
      </span>
      {official && <IconRosetteDiscountCheckFilled aria-hidden="true" />}
      {sizeLabel && <span className="cc-card-size">{sizeLabel}</span>}
    </span>
  );
}

/** Community paws, else the user's own rating, else five empty paws. */
function CardRating({ stats, userRating, loaded }: {
  readonly stats?: CatalogPetInsights | null;
  readonly userRating?: PersistedPetRating | null;
  readonly loaded: boolean;
}) {
  const { t } = useI18n();
  const average = stats?.ratingAverage ?? null;
  const count = stats?.ratingCount ?? 0;

  if (average !== null && count > 0) {
    const score = average.toFixed(1);
    return (
      <span
        className="cc-card-rating"
        title={t("cc.getPets.stats.paws", { average: score, count: count.toLocaleString() })}
      >
        <PawScore value={average} label={t("cc.pet.rating.meterValue", { average: score })} />
        <strong>{score}</strong>
        <span>({formatCompactCount(count)})</span>
      </span>
    );
  }
  if (userRating) {
    return (
      <span className="cc-card-rating">
        <PawScore value={userRating.paws} label={t("cc.getPets.stats.yourPaws", { paws: userRating.paws })} />
        <span>{t("cc.pet.rating.yourRating")}</span>
      </span>
    );
  }
  return (
    <span className="cc-card-rating">
      <PawScore value={0} />
      {loaded && <span>{t("cc.pet.rating.noRatings")}</span>}
    </span>
  );
}

function CardInstallFooter({
  pet,
  canInstall,
  locked,
  busy,
  isInstalling,
  claiming,
  progress,
  onOpen,
  onInstall,
  onClaim,
}: {
  readonly pet: GetPetsCardPet;
  readonly canInstall: boolean;
  readonly locked: boolean;
  readonly busy: boolean;
  readonly isInstalling: boolean;
  readonly claiming: boolean;
  readonly progress: ReturnType<typeof getInstallProgressForPet>;
  readonly onOpen: () => void;
  readonly onInstall: () => void;
  readonly onClaim?: (targetKey: string) => void;
}) {
  const { t } = useI18n();
  const hasDownloads = Boolean(pet.stats && pet.stats.downloads > 0);
  const hasHearts = Boolean(pet.stats && pet.stats.hearts > 0);

  if (progress.active || isInstalling) {
    let label = t("cc.getPets.card.installing");
    if (progress.active) {
      if (progress.phase === "verifying") {
        label = t("cc.getPets.install.verifying");
      } else if (progress.phase === "extracting") {
        label = t("cc.getPets.install.extracting");
      } else if (progress.percent !== undefined) {
        label = t("cc.getPets.install.downloadingProgress", { percent: progress.percent });
      } else {
        label = t("cc.getPets.install.downloading");
      }
    }

    return (
      <div className="cc-card-foot cc-card-foot-progress">
        <span className="cc-progress-label">{label}</span>
        <div className="cc-progress-track" aria-hidden="true">
          <div
            className={`cc-progress-fill ${!progress.active || progress.percent === undefined ? "is-indeterminate" : ""}`}
            style={progress.active && progress.percent !== undefined ? { width: `${progress.percent}%` } : undefined}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="cc-card-foot">
      {hasDownloads && pet.stats && (
        <span
          className="cc-card-stat"
          title={t("cc.getPets.stats.downloads", { count: pet.stats.downloads.toLocaleString() })}
        >
          <IconDownload aria-hidden="true" />
          <span>{formatCompactCount(pet.stats.downloads)}</span>
        </span>
      )}
      {hasHearts && pet.stats && (
        <span className="cc-card-stat">
          <IconHeart aria-hidden="true" />
          <span>{formatCompactCount(pet.stats.hearts)}</span>
        </span>
      )}
      <span className="cc-spacer" />
      {pet.installed ? (
        <span className="cc-foot-note">
          <IconCheck aria-hidden="true" />
          <span>{t("cc.getPets.card.added")}</span>
        </span>
      ) : pet.requiresOpenPetsVersion ? (
        <span
          className="cc-foot-note is-warning"
          title={t("pets.badge.needsUpdate", { version: pet.requiresOpenPetsVersion })}
        >
          <span>{t("pets.badge.needsUpdate", { version: pet.requiresOpenPetsVersion })}</span>
        </span>
      ) : locked && pet.unlockState ? (
        pet.unlockState.status === "claimable" && onClaim ? (
          <Button
            variant="primary"
            size="compact"
            icon={<IconGift />}
            disabled={busy || claiming}
            onClick={() => onClaim(pet.unlockState!.targetKey)}
          >
            {claiming ? t("cc.unlock.claiming") : t("cc.unlock.claim")}
          </Button>
        ) : pet.unlockState.status === "purchasable" && pet.unlockState.rule?.kind === "credit_unlock" ? (
          <Button
            variant="secondary"
            size="compact"
            icon={<IconCoins />}
            ariaLabel={t("cc.getPets.card.unlockDetails", { name: pet.displayName })}
            title={t("cc.getPets.card.unlockDetails", { name: pet.displayName })}
            onClick={onOpen}
          >
            {t("cc.unlock.creditPriceShort", { credits: pet.unlockState.rule.credits })}
            <IconChevronRight className="cc-card-cta-chevron" aria-hidden="true" />
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="compact"
            icon={<IconLock />}
            ariaLabel={t("cc.getPets.card.unlockDetails", { name: pet.displayName })}
            title={t("cc.getPets.card.unlockDetails", { name: pet.displayName })}
            onClick={onOpen}
          >
            {pet.unlockState.progress
              ? `${pet.unlockState.progress.current}/${pet.unlockState.progress.target}`
              : t("cc.unlock.locked")}
            <IconChevronRight className="cc-card-cta-chevron" aria-hidden="true" />
          </Button>
        )
      ) : canInstall ? (
        <Button
          variant="secondary"
          size="compact"
          icon={<IconDownload />}
          disabled={busy}
          ariaLabel={t("pets.aria.install", { name: pet.displayName })}
          onClick={onInstall}
        >
          {t("cc.getPets.card.add")}
        </Button>
      ) : null}
    </div>
  );
}
