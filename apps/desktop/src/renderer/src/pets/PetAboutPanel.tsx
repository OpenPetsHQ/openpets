import React from "react";
import {
  IconBallTennis,
  IconDownload,
  IconExternalLink,
  IconEye,
  IconHeart,
  IconShirt,
  IconSparkles,
} from "@tabler/icons-react";

import type { PetRatingTagId } from "../../../pets/pet-rating-contract.js";
import { UnlockRequirementCallout, type MotionUnlockActionHandlers } from "./motion-rarity.js";
import { formatPackageSize, petAuthorName, shouldShowPackageSize } from "./pet-browser-helpers.js";
import type { PetDetailPet, PetDetailTranslate } from "./pet-detail-types.js";
import { PetRatingPanel } from "./PetRatingPanel.js";

/** Second panel for a pet that is not a companion yet: description, stats, ratings, creator, size, and capabilities. */
export function AboutPanel({
  pet,
  claimingTargetKey = null,
  unlockHandlers,
  provenanceLine,
  onOpenCreator,
  onRatePet,
  t,
}: {
  readonly pet: PetDetailPet;
  readonly claimingTargetKey?: string | null;
  readonly unlockHandlers?: MotionUnlockActionHandlers;
  readonly provenanceLine?: string | null;
  readonly onOpenCreator?: (creatorId: string) => void;
  readonly onRatePet?: (paws: number | null, tags: readonly PetRatingTagId[]) => void;
  readonly t: PetDetailTranslate;
}) {
  const sizeLabel = shouldShowPackageSize(pet) ? formatPackageSize(pet.zipBytes) : null;
  const stats = pet.stats ?? null;
  const authorName = petAuthorName(pet);
  const creatorId = stats?.creator?.id;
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

        {onRatePet && (
          <PetRatingPanel
            petName={pet.displayName}
            stats={stats}
            userRating={pet.userRating}
            onRate={onRatePet}
            t={t}
          />
        )}
      </div>

      {authorName && (
        <div className="cc-panel-foot">
          {creatorId && onOpenCreator ? (
            <button
              type="button"
              className="cc-link-button"
              onClick={() => onOpenCreator(creatorId)}
            >
              {t("cc.pet.about.creator", { name: authorName })}
              <IconExternalLink aria-hidden="true" />
            </button>
          ) : (
            <span className="cc-muted">
              {t("cc.pet.about.creator", { name: authorName })}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
