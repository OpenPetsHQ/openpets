import React, { useEffect, useId, useState } from "react";
import { IconCamera, IconCheck, IconPhotoPlus, IconPlus, IconQuote, IconTrophy, IconX } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StagedFeedImageSummary } from "../../../control-center/control-center-feed-ipc.js";
import {
  STUDIO_FEED_LIMITS,
  type FeedCommunityPet,
  type FeedMoment,
  type StudioChallengeSummary,
} from "../../../studio/studio-contract.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { PageNotice } from "../shell/page-kit.js";
import { resolveChallengeArt } from "./challenge-art.js";
import { prizeText } from "./ChallengePoster.js";
import { SharedPetPicture } from "./EntryTile.js";
import { MomentPetPicture } from "./MomentPetPicture.js";

function MomentPicture({ moment }: { readonly moment: FeedMoment }) {
  const photoUrl = safeStudioMediaUrl(moment.images[0]?.url);
  if (photoUrl) {
    return <img src={photoUrl} alt="" loading="lazy" />;
  }
  const [taggedPet] = moment.pets;
  return taggedPet
    ? <MomentPetPicture pet={taggedPet} size="detail" />
    : <IconQuote size={30} aria-hidden="true" />;
}

export function ChallengeEnterDialog({
  isOpen,
  api,
  challenge,
  myUsername,
  onClose,
  onEntered,
  onCreatePet,
  onOpenPostAndEnter,
  onRequireSignIn,
}: {
  readonly isOpen: boolean;
  readonly api: ControlCenterApi;
  readonly challenge: StudioChallengeSummary | null;
  readonly myUsername: string | null;
  readonly onClose: () => void;
  readonly onEntered: (slug: string, message: string) => void;
  readonly onCreatePet: () => void;
  readonly onOpenPostAndEnter: (slug: string, title: string) => void;
  readonly onRequireSignIn: (reason: string) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();

  const [photo, setPhoto] = useState<StagedFeedImageSummary | null>(null);
  const [caption, setCaption] = useState("");
  const [ownMoments, setOwnMoments] = useState<readonly FeedMoment[]>([]);
  const [ownPets, setOwnPets] = useState<readonly FeedCommunityPet[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPhoto = challenge?.category === "photo";
  const allowsMoment = Boolean(challenge?.entryKinds.includes("moment"));
  const allowsPet = Boolean(challenge?.entryKinds.includes("pet"));

  useEffect(() => {
    if (!isOpen || !challenge) {
      if (photo) {
        void api.unstageFeedImage?.(photo.handle);
      }
      setPhoto(null);
      setCaption("");
      setSelectedId("");
      setError(null);
      return;
    }
    if (!myUsername || isPhoto) return;
    let active = true;
    setLoadingOptions(true);
    void (async () => {
      const [momentsRes, profileRes] = await Promise.all([
        allowsMoment && api.getCreatorMoments
          ? api.getCreatorMoments(myUsername)
          : Promise.resolve(null),
        allowsPet && api.getCreatorProfile
          ? api.getCreatorProfile(myUsername)
          : Promise.resolve(null),
      ]);
      if (!active) return;
      setLoadingOptions(false);
      if (momentsRes?.ok) {
        setOwnMoments(momentsRes.data.moments);
        if (momentsRes.data.moments[0]) {
          setSelectedId(`moment:${momentsRes.data.moments[0].id}`);
        }
      }
      if (profileRes?.ok) {
        setOwnPets(profileRes.data.pets);
        if (!momentsRes?.ok && profileRes.data.pets[0]) {
          setSelectedId(`pet:${profileRes.data.pets[0].id}`);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [isOpen, challenge?.slug, myUsername, isPhoto, allowsMoment, allowsPet]);

  async function handlePickPhoto(): Promise<void> {
    if (!api.pickFeedImages || submitting) return;
    setError(null);
    const result = await api.pickFeedImages(1);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    const next = result.data[0];
    if (!next) return;
    if (photo) {
      void api.unstageFeedImage?.(photo.handle);
    }
    setPhoto(next);
  }

  async function handleSubmitPhoto(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!challenge || !photo || !api.postFeedChallengePhoto || submitting) return;
    setSubmitting(true);
    setError(null);
    const result = await api.postFeedChallengePhoto(challenge.slug, photo.handle, caption.trim());
    setSubmitting(false);
    if (!result.ok) {
      if (result.kind === "unauthorized") {
        onRequireSignIn(t("cc.feed.auth.reasonPost"));
        return;
      }
      setError(result.message);
      return;
    }
    setPhoto(null);
    onEntered(challenge.slug, t("cc.feed.challenges.enteredToast"));
    onClose();
  }

  async function handleEnterExisting(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!challenge || !selectedId || !api.enterFeedChallenge || submitting) return;
    const sep = selectedId.indexOf(":");
    const kind = selectedId.slice(0, sep);
    const id = selectedId.slice(sep + 1);
    if ((kind !== "moment" && kind !== "pet") || !id) return;
    setSubmitting(true);
    setError(null);
    const result = await api.enterFeedChallenge(challenge.slug, kind, id);
    setSubmitting(false);
    if (!result.ok) {
      if (result.kind === "unauthorized") {
        onRequireSignIn(t("cc.feed.auth.reasonPost"));
        return;
      }
      setError(result.message);
      return;
    }
    onEntered(challenge.slug, t("cc.feed.challenges.enteredToast"));
    onClose();
  }

  if (!challenge) return null;

  const existingOptions = [
    ...(allowsMoment
      ? ownMoments.map((moment) => ({
          value: `moment:${moment.id}`,
          label: moment.caption.trim() || t("cc.feed.challenges.untitledMoment"),
          picture: <MomentPicture moment={moment} />,
        }))
      : []),
    ...(allowsPet
      ? ownPets.map((pet) => ({
          value: `pet:${pet.id}`,
          label: pet.name,
          picture: <SharedPetPicture pet={pet} />,
        }))
      : []),
  ];
  const art = resolveChallengeArt(challenge);
  const prize = prizeText(challenge, t);

  return (
    <AccessibleDialog
      isOpen={isOpen}
      onClose={onClose}
      titleId={titleId}
      isBusy={submitting}
      className="cc-feed-dialog cc-feed-composer-modal"
    >
      <div className={`cc-enter-head ${art.toneClass}`}>
        <div>
          <h2 id={titleId}>{t("cc.feed.challenges.enterTitle", { title: challenge.title })}</h2>
          {prize
            ? <p>{t("cc.feed.challenges.youWin")} <strong>{prize}</strong></p>
            : <p>{challenge.tagline || t("cc.feed.challenges.enterSubtitle")}</p>}
        </div>
        <img src={art.imageUrl} alt="" className={`is-${art.kind}`} />
        <button type="button" className="cc-feed-icon-btn" aria-label={t("cc.feed.close")} onClick={onClose}>
          <IconX size={18} />
        </button>
      </div>

      {isPhoto ? (
        <form className="cc-feed-dialog-body cc-feed-composer-form" onSubmit={(event) => void handleSubmitPhoto(event)}>
          {photo ? (
            <div className="cc-photo-contest-preview">
              <img src={photo.previewDataUrl} alt={photo.name} />
              <Button type="button" variant="secondary" size="compact" onClick={() => void handlePickPhoto()}>
                {t("cc.feed.challenges.changePhoto")}
              </Button>
            </div>
          ) : (
            <button type="button" className="cc-photo-contest-drop" onClick={() => void handlePickPhoto()}>
              <IconPhotoPlus size={24} aria-hidden="true" />
              <strong>{t("cc.feed.challenges.pickPhoto")}</strong>
              <span>{t("cc.feed.challenges.photoPrivacyHint")}</span>
            </button>
          )}

          <textarea
            className="cc-feed-composer-textarea"
            rows={3}
            maxLength={STUDIO_FEED_LIMITS.captionMax}
            value={caption}
            aria-label={t("cc.feed.challenges.photoCaptionPlaceholder")}
            placeholder={t("cc.feed.challenges.photoCaptionPlaceholder")}
            disabled={submitting}
            onChange={(event) => setCaption(event.target.value)}
          />

          {error && <PageNotice tone="error">{error}</PageNotice>}

          <footer className="cc-feed-composer-footer">
            <span className="cc-feed-muted">{t("cc.feed.challenges.photoPrizeNote")}</span>
            <div className="cc-feed-composer-submit-row">
              <Button type="button" variant="secondary" size="compact" onClick={onClose}>
                {t("cc.feed.cancel")}
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="compact"
                icon={<IconCamera size={14} />}
                disabled={!photo || submitting}
              >
                {submitting ? t("cc.feed.composer.posting") : t("cc.feed.challenges.submitEntry")}
              </Button>
            </div>
          </footer>
        </form>
      ) : (
        <form className="cc-feed-dialog-body cc-feed-composer-form" onSubmit={(event) => void handleEnterExisting(event)}>
          {loadingOptions ? (
            <p className="cc-feed-muted">{t("cc.feed.loading")}</p>
          ) : allowsMoment || existingOptions.length > 0 ? (
            <div className="cc-enter-choices" role="radiogroup" aria-label={t("cc.feed.challenges.enterSubtitle")}>
              {allowsMoment && (
                <button
                  type="button"
                  className="cc-enter-choice is-new"
                  onClick={() => {
                    onClose();
                    onOpenPostAndEnter(challenge.slug, challenge.title);
                  }}
                >
                  <span className="cc-enter-choice-art"><IconPlus size={30} aria-hidden="true" /></span>
                  <strong>{t("cc.feed.challenges.postNewMomentAndEnter")}</strong>
                </button>
              )}
              {existingOptions.map((option) => (
                <label key={option.value} className="cc-enter-choice">
                  <input
                    type="radio"
                    name="challenge-entry"
                    value={option.value}
                    checked={selectedId === option.value}
                    onChange={() => setSelectedId(option.value)}
                  />
                  <span className="cc-enter-choice-art">{option.picture}</span>
                  <strong>{option.label}</strong>
                  <span className="cc-enter-choice-check" aria-hidden="true"><IconCheck size={14} /></span>
                </label>
              ))}
            </div>
          ) : allowsPet && !allowsMoment ? (
            <div className="cc-challenges-empty">
              <IconTrophy size={22} aria-hidden="true" />
              <p>{t("cc.feed.challenges.noSharedPetsYet")}</p>
              <Button
                type="button"
                variant="secondary"
                size="compact"
                icon={<IconPlus size={14} />}
                onClick={() => {
                  onClose();
                  onCreatePet();
                }}
              >
                {t("cc.feed.createInStudio")}
              </Button>
            </div>
          ) : null}

          {error && <PageNotice tone="error">{error}</PageNotice>}

          <footer className="cc-feed-composer-footer">
            <span />
            <div className="cc-feed-composer-submit-row">
              <Button type="button" variant="secondary" size="compact" onClick={onClose}>
                {t("cc.feed.cancel")}
              </Button>
              {existingOptions.length > 0 && (
                <Button type="submit" variant="primary" size="compact" disabled={!selectedId || submitting}>
                  {submitting ? t("cc.feed.composer.posting") : t("cc.feed.challenges.submitEntry")}
                </Button>
              )}
            </div>
          </footer>
        </form>
      )}
    </AccessibleDialog>
  );
}
