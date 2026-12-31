import React from "react";
import { IconChevronDown, IconChevronLeft } from "@tabler/icons-react";

import type { PetInstallProgress } from "../../../pets/pet-installation.js";
import { PetPreviewCard, safePetImage } from "../components/PetSprite.js";
import { Button } from "../components/ui/Button.js";
import { PetCardSkeletons } from "../components/ui/Loading.js";
import { ProfileAvatar, ProfileCover, ProfileIdentity, ProfileStats, type ProfileStat } from "../feed/ProfileBanner.js";
import "../feed/profile.css";
import { useEscapeBack } from "../hooks/useEscapeBack.js";
import { useI18n } from "../i18n.js";
import { GalleryCard } from "./GetPetsGalleryCard.js";
import type { GetPetsCardPet } from "./GetPetsPage.js";
import { formatCompactCount } from "./pet-browser-helpers.js";
import { usePrefersReducedMotion } from "./use-pet-animations.js";

/** The cover has room for this many of the maker's pets. */
const COVER_PET_COUNT = 2;

function CoverPet({ pet }: { readonly pet: GetPetsCardPet }) {
  const isMotion = pet.format === "motion";
  const src = isMotion
    ? safePetImage(pet.preview) || safePetImage(pet.previewClip)
    : pet.spritesheet || pet.preview;

  return (
    <span className="cc-profile-stand-pet cc-profile-pet-picture">
      <PetPreviewCard
        src={src}
        label={pet.displayName}
        spriteLayout={isMotion ? undefined : pet.spriteLayout}
        previewFormat={isMotion ? "image" : pet.previewFormat}
        previewWidth={pet.previewWidth}
        previewHeight={pet.previewHeight}
      />
    </span>
  );
}

/** The page of someone who made gallery pets but has no Community profile: who they are and all their pets. */
export function PetMakerPage({
  name,
  pets,
  loading,
  limit,
  busy,
  installingPetId,
  installProgress,
  insightsAvailable,
  claimingTargetKey,
  backLabel,
  onBack,
  onLoadMore,
  onOpen,
  onInstall,
  onClaim,
  onToggleFavorite,
  onToggleFeatured,
}: {
  readonly name: string;
  /** Everything they made, best first. */
  readonly pets: readonly GetPetsCardPet[];
  /** More of their pets may still arrive, so the totals wait. */
  readonly loading: boolean;
  /** How many pets to show before "Load more". */
  readonly limit: number;
  readonly busy: boolean;
  readonly installingPetId: string | null;
  readonly installProgress: PetInstallProgress | null;
  readonly insightsAvailable: boolean;
  readonly claimingTargetKey: string | null;
  readonly backLabel: string;
  readonly onBack: () => void;
  readonly onLoadMore: () => void;
  readonly onOpen: (petId: string) => void;
  readonly onInstall: (petId: string) => void;
  readonly onClaim: (targetKey: string) => void;
  readonly onToggleFavorite: (petId: string, favorited: boolean) => void;
  /** Only the team gets this one. */
  readonly onToggleFeatured?: (petId: string, featured: boolean) => void;
}): React.ReactElement {
  const { t } = useI18n();
  const reducedMotion = usePrefersReducedMotion();
  useEscapeBack(onBack);

  const downloads = pets.reduce((total, pet) => total + (pet.stats?.downloads ?? 0), 0);
  const hearts = pets.reduce((total, pet) => total + (pet.stats?.hearts ?? 0), 0);
  const countOf = (count: number) => (loading ? "–" : formatCompactCount(count));
  const stats: ProfileStat[] = [
    { kind: "pets", label: t("cc.feed.profile.tabPets"), value: countOf(pets.length) },
  ];
  if (insightsAvailable) {
    stats.push(
      { kind: "downloads", label: t("cc.pet.about.statsDownloads"), value: countOf(downloads) },
      { kind: "hearts", label: t("cc.pet.about.statsHearts"), value: countOf(hearts) },
    );
  }

  return (
    <div className="cc-page">
      <button type="button" className="cc-back" onClick={onBack}>
        <IconChevronLeft aria-hidden="true" />
        {backLabel}
      </button>

      <section className="cc-profile-hero">
        <ProfileCover imageUrl={undefined}>
          {pets.slice(0, COVER_PET_COUNT).map((pet) => <CoverPet key={pet.id} pet={pet} />)}
        </ProfileCover>
        <div className="cc-profile-hero-body">
          <ProfileIdentity
            avatar={<ProfileAvatar imageUrl={undefined} isPhoto={false} name={name} />}
            name={name}
          />
          <ProfileStats stats={stats} />
        </div>
      </section>

      {loading && pets.length === 0 ? (
        <PetCardSkeletons count={5} className="cc-gallery-grid" label={name} />
      ) : (
        <div className="cc-gallery-grid">
          {pets.slice(0, limit).map((pet) => (
            <GalleryCard
              key={pet.id}
              pet={pet}
              busy={busy}
              reducedMotion={reducedMotion}
              isInstalling={installingPetId === pet.id}
              installProgress={installProgress}
              ratingsLoaded={insightsAvailable}
              claimingTargetKey={claimingTargetKey}
              onOpen={() => onOpen(pet.id)}
              onInstall={() => onInstall(pet.id)}
              onClaim={pet.format === "motion" ? onClaim : undefined}
              onToggleFavorite={() => onToggleFavorite(pet.id, !pet.favorited)}
              onToggleFeatured={onToggleFeatured && (() => onToggleFeatured(pet.id, !pet.featured))}
            />
          ))}
        </div>
      )}

      {pets.length > limit && (
        <div className="cc-pager">
          <Button variant="secondary" icon={<IconChevronDown />} onClick={onLoadMore}>
            {t("cc.getPets.loadMore")}
          </Button>
        </div>
      )}
    </div>
  );
}
