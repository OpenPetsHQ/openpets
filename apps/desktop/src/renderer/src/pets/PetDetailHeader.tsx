import React from "react";
import {
  IconCheck,
  IconCirclePlay,
  IconCoins,
  IconCrown,
  IconDownload,
  IconGift,
  IconHeart,
  IconHeartFilled,
  IconLayoutGrid,
  IconPaw,
  IconPencil,
  IconTrash,
  IconX,
} from "@tabler/icons-react";

import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import type { CompanionRecord } from "../../../state/companion-state.js";
import { PetPreviewCard } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { RarityBadge, type MotionUnlockActionHandlers } from "./motion-rarity.js";
import {
  formatCompactCount,
  formatPackageSize,
  getInstallProgressForPet,
  shouldShowPackageSize,
  petAuthorName,
} from "./pet-browser-helpers.js";
import { PetCreatorCredit } from "./PetCreatorCredit.js";
import type { PetDetailPet, PetDetailTranslate } from "./pet-detail-types.js";
import { PetRatingButton } from "./PetRatingButton.js";
import type { RatePet } from "./PetRatingPanel.js";
import type { PetWardrobeSnapshot } from "./wardrobe-state.js";

/** Hero header for PetDetailPage: avatar, inline rename, badges, rating, favorite toggle, desktop visibility, and install/remove actions. */
export function PetDetailHeader({
  pet,
  companion,
  name,
  avatarSrc,
  wardrobe,
  usable,
  isPrimary,
  isMotion,
  petLocked,
  canRemoveInHeader,
  provenanceLine,
  busy,
  renaming,
  nameDraft,
  confirmingRemove,
  claimingTargetKey = null,
  installProgress,
  unlockHandlers,
  onNameDraftChange,
  onStartRenaming,
  onCancelRenaming,
  onCommitRename,
  onToggleFavorite,
  onOpenCreator,
  onRate,
  onToggleVisible,
  onSetConfirmingRemove,
  onRemove,
  onInstall,
  t,
}: {
  readonly pet: PetDetailPet;
  readonly companion: CompanionRecord | null;
  readonly name: string;
  readonly avatarSrc: string | undefined;
  readonly wardrobe: PetWardrobeSnapshot | null | undefined;
  readonly usable: boolean;
  readonly isPrimary: boolean;
  readonly isMotion: boolean;
  readonly petLocked: boolean;
  readonly canRemoveInHeader: boolean;
  readonly provenanceLine: string | null;
  readonly busy: boolean;
  readonly renaming: boolean;
  readonly nameDraft: string;
  readonly confirmingRemove: boolean;
  readonly claimingTargetKey?: string | null;
  readonly installProgress?: PetInstallProgress | null;
  readonly unlockHandlers?: MotionUnlockActionHandlers;
  readonly onNameDraftChange: (value: string) => void;
  readonly onStartRenaming: () => void;
  readonly onCancelRenaming: () => void;
  readonly onCommitRename: () => void;
  readonly onToggleFavorite?: (favorited: boolean) => void;
  readonly onOpenCreator?: (creatorId: string) => void;
  /** Only for pets that can be rated from here; gallery pets are rated in their About panel. */
  readonly onRate?: RatePet;
  readonly onToggleVisible: () => void;
  readonly onSetConfirmingRemove: (value: boolean) => void;
  readonly onRemove: () => void;
  readonly onInstall: () => void;
  readonly t: PetDetailTranslate;
}) {
  return (
    <header className="cc-pet-head">
      <span className="cc-pet-avatar" aria-hidden="true">
        <PetPreviewCard
          src={avatarSrc}
          label={name}
          spriteLayout={pet.spriteLayout}
          previewFormat={usable ? (wardrobe?.previewFormat ?? (isMotion ? "image" : pet.previewFormat)) : (isMotion ? "image" : pet.previewFormat)}
          previewWidth={usable ? (wardrobe?.previewWidth ?? pet.previewWidth) : pet.previewWidth}
          previewHeight={usable ? (wardrobe?.previewHeight ?? pet.previewHeight) : pet.previewHeight}
          size="mini"
        />
      </span>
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
          <span className={`cc-pet-meta-item ${isMotion ? "is-motion" : ""}`}>
            {isMotion ? <IconCirclePlay /> : <IconLayoutGrid />}
            {isMotion ? t("pets.badge.motion") : t("pets.badge.classic")}
          </span>
          {usable && provenanceLine && (
            <span className="cc-pet-meta-item">{provenanceLine}</span>
          )}
          {usable && petAuthorName(pet) && (
            <span className="cc-pet-meta-item">
              <PetCreatorCredit pet={pet} compact onOpenCreator={onOpenCreator} t={t} />
            </span>
          )}
        </div>
      </div>
      <span className="cc-spacer" />
      {onRate && <PetRatingButton pet={pet} petName={name} onRate={onRate} t={t} />}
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
      {canRemoveInHeader && (
        confirmingRemove ? (
          <div className="cc-inline">
            <Button
              variant="danger"
              size="compact"
              disabled={busy}
              onClick={() => {
                onSetConfirmingRemove(false);
                onRemove();
              }}
            >
              {t("cc.pet.behavior.removeConfirm", { name })}
            </Button>
            <Button variant="secondary" size="compact" disabled={busy} onClick={() => onSetConfirmingRemove(false)}>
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
            onClick={() => onSetConfirmingRemove(true)}
          >
            <IconTrash />
          </button>
        )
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
