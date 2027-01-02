import React from "react";
import {
  IconBrush,
  IconCheck,
  IconCoins,
  IconCrown,
  IconDownload,
  IconGift,
  IconCalendarHeart,
  IconHeart,
  IconHeartFilled,
  IconPaw,
  IconPencil,
  IconStar,
  IconStarFilled,
  IconTrash,
  IconX,
} from "@tabler/icons-react";

import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import type { CompanionRecord } from "../../../state/companion-state.js";
import { Button } from "../components/ui/Button.js";
import { FeaturedBadge } from "./FeaturedBadge.js";
import { RarityBadge, type MotionUnlockActionHandlers } from "./motion-rarity.js";
import {
  formatCompactCount,
  formatPackageSize,
  getInstallProgressForPet,
  shouldShowPackageSize,
} from "./pet-browser-helpers.js";
import type { PetDetailPet, PetDetailTranslate } from "./pet-detail-types.js";
import { PetFormatBadge } from "./PetFormatBadge.js";

/** Header for PetDetailPage: inline rename, badges, favorite toggle, desktop visibility, and install/remove actions. */
export function PetDetailHeader({
  pet,
  companion,
  name,
  usable,
  isPrimary,
  isMotion,
  petLocked,
  canRemove,
  busy,
  renaming,
  nameDraft,
  claimingTargetKey = null,
  installProgress,
  daysTogether,
  unlockHandlers,
  onNameDraftChange,
  onStartRenaming,
  onCancelRenaming,
  onCommitRename,
  onToggleFavorite,
  onToggleFeatured,
  onToggleVisible,
  onRequestRemove,
  onInstall,
  onRemix,
  t,
}: {
  readonly pet: PetDetailPet;
  readonly companion: CompanionRecord | null;
  readonly name: string;
  readonly usable: boolean;
  readonly isPrimary: boolean;
  readonly isMotion: boolean;
  readonly petLocked: boolean;
  readonly canRemove: boolean;
  readonly busy: boolean;
  readonly renaming: boolean;
  readonly nameDraft: string;
  readonly claimingTargetKey?: string | null;
  readonly installProgress?: PetInstallProgress | null;
  /** Days this pet was on the desktop with the user; 0 leaves the line out. */
  readonly daysTogether: number;
  readonly unlockHandlers?: MotionUnlockActionHandlers;
  readonly onNameDraftChange: (value: string) => void;
  readonly onStartRenaming: () => void;
  readonly onCancelRenaming: () => void;
  readonly onCommitRename: () => void;
  readonly onToggleFavorite?: (favorited: boolean) => void;
  /** Only the team gets this one. */
  readonly onToggleFeatured?: (featured: boolean) => void;
  readonly onToggleVisible: () => void;
  readonly onRequestRemove: () => void;
  readonly onInstall: () => void;
  /** Starts a new pet of the user's own from this one; left out when it cannot be remixed. */
  readonly onRemix?: () => void;
  readonly t: PetDetailTranslate;
}) {
  return (
    <header className="cc-pet-head">
      <div className="cc-pet-title">
        <div className="cc-pet-title-row">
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
                onChange={(event) => onNameDraftChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    onCommitRename();
                  }
                  if (event.key === "Escape") {
                    event.preventDefault();
                    onCancelRenaming();
                  }
                }}
              />
              <button
                type="button"
                className="cc-pet-name-btn"
                aria-label={t("common.save")}
                title={t("common.save")}
                disabled={busy || !nameDraft.trim()}
                onClick={onCommitRename}
              >
                <IconCheck />
              </button>
              <button
                type="button"
                className="cc-pet-name-btn"
                aria-label={t("common.cancel")}
                title={t("common.cancel")}
                disabled={busy}
                onClick={onCancelRenaming}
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
                  onClick={onStartRenaming}
                >
                  <IconPencil />
                </button>
              )}
            </div>
          )}
          <div className="cc-badges">
            {isPrimary && (
              <span className="cc-badge cc-badge-accent">
                <IconCrown />
                {t("pets.badge.primary")}
              </span>
            )}
            {pet.featured && <FeaturedBadge />}
            {isMotion && <RarityBadge rarity={pet.rarity} edition={pet.edition} showEdition />}
            {pet.broken && <span className="cc-badge cc-badge-danger">{t("pets.badge.broken")}</span>}
          </div>
        </div>
        <div className="cc-pet-meta">
          {companion && companion.displayName !== pet.displayName && (
            <span className="cc-pet-meta-item">
              <IconPaw />
              {pet.displayName}
            </span>
          )}
          <span className="cc-pet-meta-item"><PetFormatBadge isMotion={isMotion} is3d={pet.is3d} isPixel={pet.isPixel} /></span>
          {companion && daysTogether > 0 && (
            <span className="cc-pet-meta-item" title={t("cc.pet.togetherHint")}>
              <IconCalendarHeart />
              {t(daysTogether === 1 ? "cc.pet.togetherFirstDay" : "cc.pet.togetherDays", { count: daysTogether })}
            </span>
          )}
        </div>
      </div>
      <div className="cc-pet-head-actions">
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
        {onToggleFeatured && (
          <button
            type="button"
            className={`cc-heart-btn cc-heart-header-btn ${pet.featured ? "is-featured" : ""}`}
            aria-pressed={Boolean(pet.featured)}
            title={t(pet.featured ? "cc.featured.remove" : "cc.featured.add", { name })}
            onClick={() => onToggleFeatured(!pet.featured)}
          >
            {pet.featured ? <IconStarFilled aria-hidden="true" /> : <IconStar aria-hidden="true" />}
            <span>{t(pet.featured ? "pets.badge.featured" : "cc.featured.action")}</span>
          </button>
        )}
        {usable && companion && (
          <label className="cc-switch-label cc-pet-visibility">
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
        {onRemix && (
          <Button
            variant="remix"
            icon={<IconBrush />}
            title={t("cc.remix.hint", { name })}
            onClick={onRemix}
          >
            {t("cc.remix.action")}
          </Button>
        )}
        {canRemove && (
          <button
            type="button"
            className="cc-pet-remove-btn"
            aria-label={t("cc.pet.behavior.removeName", { name })}
            title={t("cc.pet.behavior.removeName", { name })}
            disabled={busy}
            onClick={onRequestRemove}
          >
            <IconTrash />
          </button>
        )}
        {!pet.installed && (pet.sourceKind === "catalog" || pet.sourceKind === "community") && (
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
            ) : pet.unlockState.status === "purchasable" && pet.unlockState.rule?.kind === "credit_unlock" && unlockHandlers?.onPurchaseWithCredits ? (
              <Button
                variant="primary"
                icon={<IconCoins />}
                disabled={busy || claimingTargetKey === pet.unlockState.targetKey}
                onClick={() =>
                  unlockHandlers.onPurchaseWithCredits?.(
                    pet.unlockState!.targetKey,
                    pet.unlockState!.rule?.kind === "credit_unlock" ? pet.unlockState!.rule.credits : 0,
                    pet.displayName,
                  )}
              >
                {t("cc.unlock.buyWithCredits", { credits: pet.unlockState.rule.credits })}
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
      </div>
    </header>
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
  readonly t: PetDetailTranslate;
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
