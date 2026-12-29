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
  IconPawFilled,
  IconShirt,
} from "@tabler/icons-react";

import type { CatalogPetInsights } from "../../../pets/pet-catalog-insights.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import type { PersistedPetRating } from "../../../pets/pet-rating-contract.js";
import { classicPetStill, PetPreviewCard, safePetImage } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n";
import { RarityBadge, rarityCardClass } from "./motion-rarity.js";
import {
  formatCompactCount,
  formatPackageSize,
  getInstallProgressForPet,
  shouldShowCardPawRating,
  shouldShowPackageSize,
} from "./pet-browser-helpers.js";
import type { GetPetsCardPet } from "./GetPetsPage.js";

/** Uniform gallery card for both Motion and Classic pets on the Get pets index. */
export function GalleryCard({
  pet,
  busy,
  reducedMotion = false,
  isInstalling = false,
  installProgress,
  claimingTargetKey = null,
  onOpen,
  onInstall,
  onClaim,
  onToggleFavorite,
}: {
  readonly pet: GetPetsCardPet;
  readonly busy: boolean;
  readonly reducedMotion?: boolean;
  readonly isInstalling?: boolean;
  readonly installProgress: PetInstallProgress | null;
  readonly claimingTargetKey?: string | null;
  readonly onOpen: () => void;
  readonly onInstall: () => void;
  readonly onClaim?: (targetKey: string) => void;
  readonly onToggleFavorite: () => void;
}) {
  const { t } = useI18n();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const isMotion = pet.format === "motion";
  const formatClass = isMotion ? "is-motion" : "is-classic";
  const formatLabel = t(isMotion ? "pets.badge.motion" : "pets.badge.classic");
  const animating = (hovered || focused) && !reducedMotion;
  const favorited = Boolean(pet.favorited);
  const progress = getInstallProgressForPet(installProgress, pet.id);
  const sizeLabel = shouldShowPackageSize(pet) ? formatPackageSize(pet.zipBytes) : null;
  const locked = Boolean(isMotion && pet.unlockState && !pet.unlockState.unlocked);
  const canInstall = !pet.installed && !locked && pet.sourceKind === "catalog" && !pet.requiresOpenPetsVersion;
  const hasWardrobe = isMotion
    ? Boolean(pet.motionCapabilities?.outfitsCount && pet.motionCapabilities.outfitsCount > 1)
    : Boolean(pet.wardrobeZip);
  const previewSrc = isMotion
    ? safePetImage(pet.preview) || safePetImage(pet.previewClip)
    : pet.spritesheet || pet.preview;
  const rarityClass = isMotion ? rarityCardClass(pet.rarity) : "";
  const showRarityCorner = Boolean(isMotion && pet.rarity && pet.rarity !== "common");
  const cardClassName = ["cc-card", "cc-gallery-card", formatClass, rarityClass].filter(Boolean).join(" ");

  return (
    <article
      className={cardClassName}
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

      <button
        type="button"
        className="cc-card-open"
        aria-label={`${t("pets.aria.view", { name: pet.displayName })} (${formatLabel})`}
        onClick={onOpen}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        <span className={`cc-card-art ${formatClass}`}>
          {showRarityCorner && (
            <span className="cc-card-rarity-corner">
              <RarityBadge rarity={pet.rarity} compact />
            </span>
          )}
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
        <span className="cc-card-name">{pet.displayName}</span>
        {pet.stats?.creator && (
          <span className="cc-card-creator">{pet.stats.creator.name}</span>
        )}
        <CardStatsRow stats={pet.stats} userRating={pet.userRating} sizeLabel={sizeLabel} />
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

/** Paw score, hearts, and package-size strip shown on gallery cards; downloads anchor the footer. */
function CardStatsRow({
  stats,
  userRating,
  sizeLabel,
}: {
  readonly stats?: CatalogPetInsights | null;
  readonly userRating?: PersistedPetRating | null;
  readonly sizeLabel: string | null;
}) {
  const { t } = useI18n();
  const hasPublicRating = shouldShowCardPawRating(stats);
  const hasPersonalRating = !hasPublicRating && Boolean(userRating && userRating.paws > 0);
  const hasHearts = Boolean(stats && stats.hearts > 0);
  if (!hasPublicRating && !hasPersonalRating && !hasHearts && !sizeLabel) {
    return null;
  }

  return (
    <span className="cc-card-stats">
      {hasPublicRating && stats && typeof stats.ratingAverage === "number" && (
        <span
          className="cc-card-stat cc-card-stat-paws"
          title={t("cc.getPets.stats.paws", {
            average: stats.ratingAverage.toFixed(1),
            count: (stats.ratingCount ?? 0).toLocaleString(),
          })}
        >
          <IconPawFilled aria-hidden="true" />
          {stats.ratingAverage.toFixed(1)}
        </span>
      )}
      {hasPersonalRating && userRating && (
        <span
          className="cc-card-stat cc-card-stat-paws is-mine"
          title={t("cc.getPets.stats.yourPaws", { paws: userRating.paws })}
        >
          <IconPawFilled aria-hidden="true" />
          {userRating.paws}.0
        </span>
      )}
      {hasHearts && stats && (
        <span className="cc-card-stat">
          <IconHeartFilled aria-hidden="true" />
          {formatCompactCount(stats.hearts)}
        </span>
      )}
      {sizeLabel && (
        <span className="cc-card-stat">
          {sizeLabel}
        </span>
      )}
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
          className="cc-card-stat cc-card-foot-downloads"
          title={t("cc.getPets.stats.downloads", { count: pet.stats.downloads.toLocaleString() })}
        >
          <IconDownload aria-hidden="true" />
          <span>{formatCompactCount(pet.stats.downloads)}</span>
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
