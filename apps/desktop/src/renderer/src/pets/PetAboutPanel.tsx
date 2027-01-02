import React from "react";
import {
  IconBallTennis,
  IconDownload,
  IconEye,
  IconHeart,
  IconHeartFilled,
  IconPawFilled,
  IconShirt,
  IconSparkles,
} from "@tabler/icons-react";

import type { CatalogPetInsights } from "../../../pets/pet-insights-snapshot.js";
import { UnlockRequirementCallout, type MotionUnlockActionHandlers } from "./motion-rarity.js";
import { formatCompactCount, formatPackageSize, shouldShowPackageSize, type PetCreatorLink } from "./pet-browser-helpers.js";
import { PetCreatorCredit } from "./PetCreatorCredit.js";
import type { PetDetailPet, PetDetailTranslate } from "./pet-detail-types.js";
import { PetRatingPanel, type RatePet } from "./PetRatingPanel.js";

/** Beside the preview of every pet, installed or not: creator, description, stats, rating, size, and capabilities. */
export function AboutPanel({
  pet,
  petName,
  claimingTargetKey = null,
  unlockHandlers,
  provenanceLine,
  onOpenCreator,
  onRatePet,
  t,
}: {
  readonly pet: PetDetailPet;
  /** What the user calls the pet, which can differ from its published name. */
  readonly petName: string;
  readonly claimingTargetKey?: string | null;
  readonly unlockHandlers?: MotionUnlockActionHandlers;
  readonly provenanceLine?: string | null;
  readonly onOpenCreator?: (creator: PetCreatorLink) => void;
  readonly onRatePet?: RatePet;
  readonly t: PetDetailTranslate;
}) {
  const sizeLabel = shouldShowPackageSize(pet) ? formatPackageSize(pet.zipBytes) : null;
  const stats = pet.stats ?? null;
  const caps = pet.motionCapabilities;
  const lockedState = !pet.installed && pet.format === "motion" && pet.unlockState && !pet.unlockState.unlocked
    ? pet.unlockState
    : null;

  const features: Array<{ readonly key: string; readonly icon: React.ReactNode; readonly label: string }> = [];
  if (caps?.outfitsCount && caps.outfitsCount > 1) {
    features.push({
      key: "outfits",
      icon: <IconShirt />,
      label: t("cc.getPets.cap.outfits", { count: caps.outfitsCount }),
    });
  } else if (pet.wardrobeZip || pet.capabilities?.outfits) {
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
      label: caps.tricksCount === 1 ? t("cc.getPets.cap.oneTrick") : t("cc.getPets.cap.tricks", { count: caps.tricksCount }),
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
        {sizeLabel && <span className="cc-about-size">{sizeLabel}</span>}
      </div>

      <div className="cc-about-body">
        <PetCreatorCredit pet={pet} onOpenCreator={onOpenCreator} t={t} />
        {lockedState && unlockHandlers && (
          <UnlockRequirementCallout
            state={lockedState}
            claiming={claimingTargetKey === lockedState.targetKey}
            handlers={unlockHandlers}
          />
        )}
        {provenanceLine && !lockedState && (
          <span className="cc-provenance-line">{provenanceLine}</span>
        )}
        <p className="cc-body">{pet.description || t("cc.pet.about.empty")}</p>

        <div className="cc-about-stats">
          <CommunityScore stats={stats} ownPaws={pet.userRating?.paws ?? null} t={t} />
          <CountStat
            kind="downloads"
            icon={<IconDownload aria-hidden="true" />}
            // The pet that comes with the app is never downloaded, so a zero would only look sad.
            count={pet.builtIn ? undefined : stats?.downloads}
            label={t("cc.pet.about.statsDownloads")}
          />
          <CountStat
            kind="hearts"
            icon={<IconHeartFilled aria-hidden="true" />}
            count={stats?.hearts}
            label={t("cc.pet.about.statsHearts")}
          />
          <CountStat
            kind="views"
            icon={<IconEye aria-hidden="true" />}
            count={stats?.views}
            label={t("cc.pet.about.statsViews")}
          />
        </div>

        {features.length > 0 && (
          <div className="cc-about-section">
            <span className="cc-about-label">{t("cc.pet.about.features")}</span>
            <div className="cc-cap-row">
              {features.map((item) => (
                <span key={item.key} className="cc-cap">
                  {item.icon}
                  {item.label}
                </span>
              ))}
            </div>
          </div>
        )}

        {onRatePet && (
          <PetRatingPanel
            petName={petName}
            userRating={pet.userRating}
            onRate={onRatePet}
            t={t}
          />
        )}
      </div>
    </div>
  );
}

function AboutStat({ kind, icon, value, label, title, isEmpty = false }: {
  readonly kind: "score" | "downloads" | "hearts" | "views";
  readonly icon: React.ReactNode;
  readonly value: string;
  readonly label: string;
  readonly title: string;
  /** Nothing to show off yet, so the number stays quiet. */
  readonly isEmpty?: boolean;
}) {
  return (
    <span className={`cc-about-stat is-${kind} ${isEmpty ? "is-empty" : ""}`} title={title}>
      <span className="cc-about-stat-label">{label}</span>
      <span className="cc-about-stat-value">
        {icon}
        <strong>{value}</strong>
      </span>
    </span>
  );
}

function CountStat({ kind, icon, count, label }: {
  readonly kind: "downloads" | "hearts" | "views";
  readonly icon: React.ReactNode;
  /** Undefined when the pet has no public numbers, or they could not be loaded. */
  readonly count: number | undefined;
  readonly label: string;
}) {
  if (count === undefined) {
    return <AboutStat kind={kind} icon={icon} value="–" label={label} title={label} isEmpty />;
  }
  return (
    <AboutStat
      kind={kind}
      icon={icon}
      value={formatCompactCount(count)}
      label={label}
      title={`${label}: ${count.toLocaleString()}`}
      isEmpty={count === 0}
    />
  );
}

/**
 * What everyone gave, as one number, so it never looks like the paws people click to rate.
 * The user's own rating counts from the first moment, before Studio has added it up.
 */
function CommunityScore({ stats, ownPaws, t }: {
  readonly stats: CatalogPetInsights | null;
  readonly ownPaws: number | null;
  readonly t: PetDetailTranslate;
}) {
  const icon = <IconPawFilled aria-hidden="true" />;
  const isOnlyRating = ownPaws !== null && !stats?.ratingCount;
  const average = isOnlyRating ? ownPaws : stats?.ratingAverage ?? null;
  const count = isOnlyRating ? 1 : stats?.ratingCount ?? 0;
  if (average === null || count === 0) {
    const label = t("cc.pet.rating.noRatings");
    return <AboutStat kind="score" icon={icon} value="–" label={label} title={label} isEmpty />;
  }
  const score = average.toFixed(1);
  return (
    <AboutStat
      kind="score"
      icon={icon}
      value={score}
      label={t(count === 1 ? "cc.pet.rating.countOne" : "cc.pet.rating.countMany", { count: count.toLocaleString() })}
      title={t("cc.pet.rating.meterValue", { average: score })}
    />
  );
}
