import React from "react";
import {
  IconDownload,
  IconCoins,
  IconGift,
  IconHeart,
  IconHeartFilled,
  IconLock,
  IconPawFilled,
  IconShirt,
  IconCheck,
} from "@tabler/icons-react";

import type { CatalogPetInsights } from "../../../pets/pet-catalog-insights.js";
import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import type { PersistedPetRating } from "../../../pets/pet-rating-contract.js";
import { PetPreviewCard, safePetImage } from "../components/PetSprite.js";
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
  installProgress,
  claimingTargetKey = null,
  onOpen,
  onInstall,
  onClaim,
  onToggleFavorite,
}: {
  readonly pet: GetPetsCardPet;
  readonly busy: boolean;
  readonly installProgress: PetInstallProgress | null;
  readonly claimingTargetKey?: string | null;
  readonly onOpen: () => void;
  readonly onInstall: () => void;
  readonly onClaim?: (targetKey: string) => void;
  readonly onToggleFavorite: () => void;
}) {
  const { t } = useI18n();
  const isMotion = pet.format === "motion";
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

  return (
    <article className={`cc-card cc-gallery-card ${rarityClass}`}>
      <button
        type="button"
        className="cc-card-open"
        aria-label={t("pets.aria.view", { name: pet.displayName })}
        onClick={onOpen}
      >
        <span className={`cc-card-art ${isMotion ? "is-motion" : ""}`}>
          {isMotion && pet.rarity && pet.rarity !== "common" && (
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
            label={pet.displayName}
            spriteLayout={isMotion ? undefined : pet.spriteLayout}
            previewFormat={isMotion ? "image" : pet.previewFormat}
            previewWidth={pet.previewWidth}
            previewHeight={pet.previewHeight}
            playing={false}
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
        claiming={Boolean(locked && pet.unlockState && claimingTargetKey === pet.unlockState.targetKey)}
        progress={progress}
        onOpen={onOpen}
        onInstall={onInstall}
        onClaim={onClaim}
        onToggleFavorite={onToggleFavorite}
      />
    </article>
  );
}

/** Paw score, downloads, and package-size strip shown on gallery cards; hearts live in the interactive footer button. */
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
  const hasDownloads = Boolean(stats && stats.downloads > 0);
  if (!hasPublicRating && !hasPersonalRating && !hasDownloads && !sizeLabel) {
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
      {hasDownloads && stats && (
        <span className="cc-card-stat" title={t("cc.getPets.stats.downloads", { count: stats.downloads.toLocaleString() })}>
          <IconDownload aria-hidden="true" />
          {formatCompactCount(stats.downloads)}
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
  claiming,
  progress,
  onOpen,
  onInstall,
  onClaim,
  onToggleFavorite,
}: {
  readonly pet: GetPetsCardPet;
  readonly canInstall: boolean;
  readonly locked: boolean;
  readonly busy: boolean;
  readonly claiming: boolean;
  readonly progress: ReturnType<typeof getInstallProgressForPet>;
  readonly onOpen: () => void;
  readonly onInstall: () => void;
  readonly onClaim?: (targetKey: string) => void;
  readonly onToggleFavorite: () => void;
}) {
  const { t } = useI18n();
  const heartCount = pet.stats?.hearts;
  const favorited = Boolean(pet.favorited);

  if (progress.active) {
    let label = t("cc.getPets.install.downloading");
    if (progress.phase === "verifying") {
      label = t("cc.getPets.install.verifying");
    } else if (progress.phase === "extracting") {
      label = t("cc.getPets.install.extracting");
    } else if (progress.percent !== undefined) {
      label = t("cc.getPets.install.downloadingProgress", { percent: progress.percent });
    }

    return (
      <div className="cc-card-foot cc-card-foot-progress">
        <span className="cc-progress-label">{label}</span>
        <div className="cc-progress-track" aria-hidden="true">
          <div
            className={`cc-progress-fill ${progress.percent === undefined ? "is-indeterminate" : ""}`}
            style={progress.percent !== undefined ? { width: `${progress.percent}%` } : undefined}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="cc-card-foot">
      <button
        type="button"
        className={`cc-heart-btn ${favorited ? "is-hearted" : ""}`}
        aria-pressed={favorited}
        aria-label={t(favorited ? "cc.getPets.heart.remove" : "cc.getPets.heart.add", { name: pet.displayName })}
        title={t(favorited ? "cc.getPets.heart.remove" : "cc.getPets.heart.add", { name: pet.displayName })}
        onClick={onToggleFavorite}
      >
        {favorited ? <IconHeartFilled aria-hidden="true" /> : <IconHeart aria-hidden="true" />}
        {typeof heartCount === "number" && (heartCount > 0 || favorited) && (
          <span>{formatCompactCount(heartCount)}</span>
        )}
      </button>
      <span className="cc-spacer" />
      {pet.installed ? (
        <span className="cc-foot-note">
          <IconCheck />
          {t("cc.getPets.card.added")}
        </span>
      ) : pet.requiresOpenPetsVersion ? (
        <span className="cc-foot-note">
          {t("pets.badge.needsUpdate", { version: pet.requiresOpenPetsVersion })}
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
            onClick={onOpen}
          >
            {t("cc.unlock.creditPriceShort", { credits: pet.unlockState.rule.credits })}
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="compact"
            icon={<IconLock />}
            onClick={onOpen}
          >
            {pet.unlockState.progress
              ? `${pet.unlockState.progress.current}/${pet.unlockState.progress.target}`
              : t("cc.unlock.locked")}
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
