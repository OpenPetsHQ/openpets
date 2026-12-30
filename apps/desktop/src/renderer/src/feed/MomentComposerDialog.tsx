import React, { useEffect, useId, useRef, useState } from "react";
import { IconSend, IconX } from "@tabler/icons-react";

import type { StagedFeedImageSummary } from "../../../control-center/control-center-feed-ipc.js";
import type { PostBackdropId, PostPoseId } from "../../../studio/post-picture.js";
import {
  STUDIO_FEED_LIMITS,
  type FeedMoment,
  type StudioChallengeSummary,
  type StudioResult,
} from "../../../studio/studio-contract.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice, Select } from "../shell/page-kit.js";
import type { ComposerPetOption } from "./composer-pet-option.js";
import { isPhotoContest } from "./post-challenges.js";
import { postBackdropThumbnailUrl } from "./post-backdrop.js";
import { PostChallengeSelect } from "./PostChallengeSelect.js";
import { PostPickArt, PostPickPet } from "./PostPickArt.js";
import { PostPictureFields } from "./PostPictureFields.js";

/** Stand in for photos until there is one. */
const samplePhotoIds = ["lake", "dusk", "meadow"] as const satisfies readonly PostBackdropId[];

export function MomentComposerDialog({
  isOpen,
  suspended = false,
  petOptions,
  preTaggedPetId = null,
  challenges,
  initialChallengeSlug = null,
  onClose,
  onPickImages,
  onStageBytes,
  onUnstageImage,
  onCreateMoment,
  onRequireSignIn,
}: {
  readonly isOpen: boolean;
  readonly suspended?: boolean;
  readonly petOptions: readonly ComposerPetOption[];
  readonly preTaggedPetId?: string | null;
  /** The running challenges a post can enter. */
  readonly challenges: readonly StudioChallengeSummary[];
  /** Set when the person came here from a challenge; otherwise a post enters none. */
  readonly initialChallengeSlug?: string | null;
  readonly onClose: () => void;
  readonly onPickImages: (remaining: number) => Promise<StudioResult<readonly StagedFeedImageSummary[]>>;
  readonly onStageBytes: (bytes: Uint8Array, name: string) => Promise<StudioResult<StagedFeedImageSummary>>;
  readonly onUnstageImage: (handle: string) => Promise<void>;
  readonly onCreateMoment: (input: {
    readonly caption: string;
    readonly attachmentHandles: readonly string[];
    readonly petRef?: { readonly source: "catalog" | "community"; readonly id: string };
    readonly backdrop?: PostBackdropId;
    readonly pose?: PostPoseId;
    readonly challenge?: StudioChallengeSummary;
  }) => Promise<StudioResult<FeedMoment>>;
  readonly onRequireSignIn?: (reason: string) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();

  const [caption, setCaption] = useState("");
  const [attachments, setAttachments] = useState<readonly StagedFeedImageSummary[]>([]);
  const [selectedPetKey, setSelectedPetKey] = useState("");
  const [backdrop, setBackdrop] = useState<PostBackdropId | null>(null);
  const [pose, setPose] = useState<PostPoseId>("idle");
  const [challengeSlug, setChallengeSlug] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [staging, setStaging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const draftGenRef = useRef(0);
  const taggedPetIdRef = useRef<string | null>(null);
  const attachmentsRef = useRef<readonly StagedFeedImageSummary[]>([]);
  attachmentsRef.current = attachments;
  const onUnstageRef = useRef(onUnstageImage);
  onUnstageRef.current = onUnstageImage;

  useEffect(() => {
    draftGenRef.current += 1;
    if (!isOpen) {
      const leftover = attachmentsRef.current;
      if (leftover.length > 0) {
        for (const item of leftover) {
          void onUnstageRef.current(item.handle);
        }
      }
      setCaption("");
      setAttachments([]);
      setSelectedPetKey("");
      setBackdrop(null);
      setPose("idle");
      setChallengeSlug("");
      setSubmitting(false);
      setStaging(false);
      setError(null);
      setDragActive(false);
      return;
    }
    setChallengeSlug(initialChallengeSlug ?? "");
  }, [isOpen, initialChallengeSlug]);

  // The pet to tag can arrive after the dialog opened. It is picked once, so a later choice stays.
  useEffect(() => {
    if (!isOpen) {
      taggedPetIdRef.current = null;
      return;
    }
    if (!preTaggedPetId || taggedPetIdRef.current === preTaggedPetId) return;
    const match = petOptions.find((pet) => pet.id === preTaggedPetId);
    if (!match) return;
    taggedPetIdRef.current = preTaggedPetId;
    setSelectedPetKey(`${match.source}:${match.id}`);
  }, [isOpen, preTaggedPetId, petOptions]);

  useEffect(() => {
    return () => {
      draftGenRef.current += 1;
      for (const item of attachmentsRef.current) {
        void onUnstageRef.current(item.handle);
      }
      attachmentsRef.current = [];
    };
  }, []);

  const selectedChallenge = challenges.find((challenge) => challenge.slug === challengeSlug) ?? null;
  const inPhotoContest = selectedChallenge !== null && isPhotoContest(selectedChallenge);
  const maxPhotos = inPhotoContest ? 1 : STUDIO_FEED_LIMITS.maxImagesPerMoment;
  const remainingSlots = maxPhotos - attachments.length;
  // With room for one photo, picking again swaps it.
  const canSwapPhoto = inPhotoContest && attachments.length === 1;
  // The photo contest takes no pet. The choice is kept, in case another challenge is picked.
  const chosenPet = inPhotoContest
    ? null
    : petOptions.find((pet) => `${pet.source}:${pet.id}` === selectedPetKey) ?? null;
  // A photo takes the picture's place, and the pet becomes a tag under it.
  const picturedPet = attachments.length === 0 ? chosenPet : null;
  // The feed plays one fixed clip for a Motion pet, so only Classic pets have a pose to pick.
  const canPose = picturedPet !== null && picturedPet.picture.previewFormat !== "image";

  async function stageFileList(files: Iterable<File>): Promise<void> {
    if (remainingSlots <= 0 || staging || submitting) return;
    const draftGen = draftGenRef.current;
    setStaging(true);
    setError(null);
    let slotsLeft = remainingSlots;
    try {
      for (const file of files) {
        if (draftGen !== draftGenRef.current) break;
        if (slotsLeft <= 0) break;
        if (!file.type.startsWith("image/")) continue;
        if (file.size > STUDIO_FEED_LIMITS.maxUploadBytes) {
          setError(t("cc.feed.composer.imageTooLarge"));
          continue;
        }
        const buffer = await file.arrayBuffer();
        if (draftGen !== draftGenRef.current) break;
        const result = await onStageBytes(new Uint8Array(buffer), file.name || "screenshot.png");
        if (draftGen !== draftGenRef.current) {
          if (result.ok) {
            void onUnstageRef.current(result.data.handle);
          }
          break;
        }
        if (!result.ok) {
          setError(result.message);
          continue;
        }
        setAttachments((prev) => [...prev, result.data]);
        slotsLeft -= 1;
      }
    } finally {
      if (draftGen === draftGenRef.current) {
        setStaging(false);
      }
    }
  }

  async function handlePickClick(): Promise<void> {
    if ((remainingSlots <= 0 && !canSwapPhoto) || staging || submitting) return;
    const draftGen = draftGenRef.current;
    setStaging(true);
    setError(null);
    try {
      const result = await onPickImages(canSwapPhoto ? 1 : remainingSlots);
      if (draftGen !== draftGenRef.current) {
        if (result.ok) {
          for (const item of result.data) {
            void onUnstageRef.current(item.handle);
          }
        }
        return;
      }
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const [newPhoto] = result.data;
      if (canSwapPhoto && newPhoto) {
        const [oldPhoto] = attachments;
        setAttachments([newPhoto]);
        if (oldPhoto) void onUnstageImage(oldPhoto.handle);
      } else if (newPhoto) {
        setAttachments((prev) => [...prev, ...result.data].slice(0, maxPhotos));
      }
    } finally {
      if (draftGen === draftGenRef.current) {
        setStaging(false);
      }
    }
  }

  async function handleRemoveAttachment(handle: string): Promise<void> {
    setAttachments((prev) => prev.filter((item) => item.handle !== handle));
    await onUnstageImage(handle);
  }

  async function handlePaste(event: React.ClipboardEvent): Promise<void> {
    const items = event.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      event.preventDefault();
      await stageFileList(files);
    }
  }

  async function handleDrop(event: React.DragEvent): Promise<void> {
    event.preventDefault();
    setDragActive(false);
    const files = Array.from(event.dataTransfer?.files ?? []).filter((file) => file.type.startsWith("image/"));
    if (files.length > 0) {
      await stageFileList(files);
    }
  }

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!canPost) return;
    const trimmed = caption.trim();
    setSubmitting(true);
    setError(null);
    const result = await onCreateMoment({
      caption: trimmed,
      attachmentHandles: attachments.map((item) => item.handle),
      ...(chosenPet ? { petRef: { source: chosenPet.source, id: chosenPet.id } } : {}),
      ...(picturedPet && backdrop ? { backdrop } : {}),
      ...(canPose ? { pose } : {}),
      ...(selectedChallenge ? { challenge: selectedChallenge } : {}),
    });
    setSubmitting(false);
    if (!result.ok) {
      if (result.kind === "unauthorized" && onRequireSignIn) {
        onRequireSignIn(t("cc.feed.auth.reasonPost"));
        return;
      }
      setError(result.message);
      return;
    }
    setAttachments([]);
    attachmentsRef.current = [];
    onClose();
  }

  const hasContent = inPhotoContest
    ? attachments.length === 1
    : caption.trim().length > 0 || attachments.length > 0 || chosenPet !== null;
  const canPost = hasContent && !submitting && !staging;
  const captionRoom = STUDIO_FEED_LIMITS.captionMax - caption.length;
  let photoLabelKey = "cc.feed.composer.photos";
  if (inPhotoContest) {
    photoLabelKey = canSwapPhoto ? "cc.feed.challenges.changePhoto" : "cc.feed.challenges.pickPhoto";
  }
  let hintKey = "cc.feed.composer.pasteHint";
  if (inPhotoContest) {
    hintKey = "cc.feed.composer.challenge.photoOnly";
  } else if (selectedChallenge?.myEntry) {
    hintKey = "cc.feed.composer.challenge.replaces";
  } else if (attachments.length > 0) {
    hintKey = "cc.feed.composer.privacyTip";
  }
  const postLabel = selectedChallenge ? t("cc.feed.composer.challenge.post") : t("cc.feed.composer.post");

  return (
    <AccessibleDialog
      isOpen={isOpen && !suspended}
      onClose={onClose}
      titleId={titleId}
      isBusy={submitting}
      closeOnBackdropClick={caption.trim().length === 0 && attachments.length === 0 && backdrop === null}
      className="cc-feed-dialog cc-composer"
    >
      <div className="cc-composer-head">
        <h2 id={titleId} className="cc-feed-dialog-title">
          {t("cc.feed.composer.title")}
        </h2>
        <button
          type="button"
          className="cc-feed-icon-btn"
          aria-label={t("cc.feed.close")}
          disabled={submitting}
          onClick={onClose}
        >
          <IconX size={18} />
        </button>
      </div>

      <form
        className={`cc-composer-form ${dragActive ? "is-drag-active" : ""}`}
        onPaste={(event) => void handlePaste(event)}
        onDragOver={(event) => {
          event.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(event) => void handleDrop(event)}
        onSubmit={(event) => void handleSubmit(event)}
      >
        <div className="cc-composer-body">
          <textarea
            className="cc-composer-text"
            data-initial-focus
            maxLength={STUDIO_FEED_LIMITS.captionMax}
            value={caption}
            aria-label={t("cc.feed.composer.title")}
            placeholder={t(inPhotoContest ? "cc.feed.challenges.photoCaptionPlaceholder" : "cc.feed.composer.placeholder")}
            disabled={submitting}
            onChange={(event) => setCaption(event.target.value)}
          />

          {attachments.length > 0 && (
            <div className="cc-feed-composer-thumbs">
              {attachments.map((image) => (
                <div key={image.handle} className="cc-feed-composer-thumb">
                  <img src={image.previewDataUrl} alt={image.name} />
                  <button
                    type="button"
                    className="cc-feed-thumb-remove"
                    aria-label={t("cc.feed.composer.removeImage")}
                    disabled={submitting}
                    onClick={() => void handleRemoveAttachment(image.handle)}
                  >
                    <IconX size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {picturedPet && (
            <PostPictureFields
              pet={picturedPet}
              canPose={canPose}
              backdrop={backdrop}
              pose={pose}
              disabled={submitting}
              onBackdropChange={setBackdrop}
              onPoseChange={setPose}
            />
          )}

          {error && <PageNotice tone="error">{error}</PageNotice>}
        </div>

        <footer className="cc-composer-foot">
          <div className="cc-post-picks">
            <button
              type="button"
              className={`cc-post-pick ${attachments.length > 0 ? "is-picked" : ""}`}
              disabled={submitting || staging || (remainingSlots <= 0 && !canSwapPhoto)}
              onClick={() => void handlePickClick()}
            >
              <PostPickArt isPicked={attachments.length > 0}>
                {attachments.length > 0
                  ? attachments.map((image) => <img key={image.handle} src={image.previewDataUrl} alt="" />)
                  : samplePhotoIds.slice(0, maxPhotos).map((id) => <img key={id} src={postBackdropThumbnailUrl(id)} alt="" />)}
              </PostPickArt>
              <span className="cc-post-pick-label">{staging ? t("cc.feed.composer.attaching") : t(photoLabelKey)}</span>
            </button>

            {petOptions.length > 0 && !inPhotoContest && (
              <div className={`cc-post-pick-slot ${chosenPet ? "is-picked" : ""}`}>
                <Select<string>
                  label={t("cc.feed.composer.tagPet")}
                  placeholder={t("cc.feed.composer.pet")}
                  icon={
                    <PostPickArt isPicked={Boolean(chosenPet)}>
                      {(chosenPet ? [chosenPet] : petOptions.slice(0, 3)).map((pet) => (
                        <PostPickPet key={`${pet.source}:${pet.id}`} pet={pet} />
                      ))}
                    </PostPickArt>
                  }
                  value={selectedPetKey || null}
                  disabled={submitting}
                  options={[
                    { value: "", label: t("cc.feed.composer.noPetTag") },
                    ...petOptions.map((pet) => ({
                      value: `${pet.source}:${pet.id}`,
                      label: pet.displayName,
                      picture: <PostPickPet pet={pet} />,
                    })),
                  ]}
                  onChange={setSelectedPetKey}
                />
              </div>
            )}

            {challenges.length > 0 && (
              <div className={`cc-post-pick-slot ${selectedChallenge ? "is-picked" : ""}`}>
                <PostChallengeSelect
                  challenges={challenges}
                  selected={selectedChallenge}
                  disabled={submitting}
                  onChange={setChallengeSlug}
                />
              </div>
            )}
          </div>

          <div className="cc-composer-send">
            <p>{t(hintKey)}</p>
            {captionRoom <= 100 && <span className="cc-feed-char-count">{captionRoom}</span>}
            <Button
              type="submit"
              variant="primary"
              size="compact"
              icon={<IconSend size={14} />}
              disabled={!canPost}
            >
              {submitting ? t("cc.feed.composer.posting") : postLabel}
            </Button>
          </div>
        </footer>
      </form>
    </AccessibleDialog>
  );
}
