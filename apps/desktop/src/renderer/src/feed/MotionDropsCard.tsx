import React from "react";
import {
  IconArrowRight,
  IconCheck,
  IconDownload,
  IconHeartFilled,
  IconKeyframes,
  IconLink,
} from "@tabler/icons-react";

import type { PetInstallProgress } from "../../../pet-installation.js";
import { PetPreviewCard } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import type { GetPetsCardPet } from "../pets/GetPetsPage.js";
import {
  formatCompactCount,
  formatPackageSize,
  getInstallProgressForPet,
  shouldShowPackageSize,
} from "../pets/pet-browser-helpers.js";

export function MotionDropsCard({
  pets,
  busy,
  installProgress,
  onInstallPet,
  onOpenPet,
  onCopyShareLink,
  onBrowseAll,
}: {
  readonly pets: readonly GetPetsCardPet[];
  readonly busy: boolean;
  readonly installProgress: PetInstallProgress | null;
  readonly onInstallPet: (petId: string) => void;
  readonly onOpenPet: (petId: string) => void;
  readonly onCopyShareLink: (petId: string) => void;
  readonly onBrowseAll: () => void;
}) {
  const { t } = useI18n();
  if (pets.length === 0) {
    return null;
  }

  return (
    <section className="cc-feed-motion-card" aria-label={t("cc.feed.motionDrops.title")}>
      <header className="cc-feed-motion-header">
        <div>
          <span className="cc-feed-eyebrow is-motion">
            <IconKeyframes size={13} aria-hidden="true" />
            {t("cc.feed.motionDrops.badge")}
          </span>
          <h3>{t("cc.feed.motionDrops.title")}</h3>
        </div>
        <button type="button" className="cc-feed-link-btn" onClick={onBrowseAll}>
          {t("cc.feed.motionDrops.browseAll")}
          <IconArrowRight size={14} aria-hidden="true" />
        </button>
      </header>

      <div className="cc-feed-motion-grid">
        {pets.slice(0, 4).map((pet) => {
          const progress = getInstallProgressForPet(installProgress, pet.id);
          const installing = progress !== null;
          const sizeLabel = shouldShowPackageSize(pet) ? formatPackageSize(pet.zipBytes) : null;
          const previewSrc = pet.previewClip ?? pet.preview ?? pet.spritesheet;
          return (
            <article key={pet.id} className="cc-feed-motion-item">
              <button
                type="button"
                className="cc-feed-motion-preview"
                onClick={() => onOpenPet(pet.id)}
                aria-label={pet.displayName}
              >
                <PetPreviewCard
                  src={previewSrc}
                  label={pet.displayName}
                  previewFormat={pet.previewFormat ?? "image"}
                  previewWidth={pet.previewWidth}
                  previewHeight={pet.previewHeight}
                  spriteLayout={pet.spriteLayout}
                  size="detail"
                />
              </button>

              <div className="cc-feed-motion-info">
                <div className="cc-feed-motion-title-row">
                  <strong className="cc-feed-motion-name">{pet.displayName}</strong>
                  {sizeLabel && <span className="cc-feed-pill-subtle">{sizeLabel}</span>}
                </div>
                {pet.stats && (
                  <div className="cc-feed-stat-row">
                    <span>
                      <IconDownload size={12} aria-hidden="true" />
                      {formatCompactCount(pet.stats.downloads)}
                    </span>
                    <span>
                      <IconHeartFilled size={12} aria-hidden="true" />
                      {formatCompactCount(pet.stats.hearts)}
                    </span>
                  </div>
                )}
              </div>

              <div className="cc-feed-motion-actions">
                {pet.installed ? (
                  <Button
                    variant="secondary"
                    size="compact"
                    icon={<IconCheck size={14} />}
                    onClick={() => onOpenPet(pet.id)}
                  >
                    {t("cc.feed.installed")}
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="compact"
                    icon={<IconDownload size={14} />}
                    disabled={busy || installing}
                    onClick={() => onInstallPet(pet.id)}
                  >
                    {installing ? `${Math.round((progress.percent ?? 0))}%` : t("cc.feed.install")}
                  </Button>
                )}
                <button
                  type="button"
                  className="cc-feed-icon-btn"
                  aria-label={t("cc.feed.copyShareLink")}
                  title={t("cc.feed.copyShareLink")}
                  onClick={() => onCopyShareLink(pet.id)}
                >
                  <IconLink size={15} />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
