import React, { useEffect, useId, useRef, useState } from "react";
import { IconPaw, IconPhotoPlus, IconSend, IconX } from "@tabler/icons-react";

import type { StagedFeedImageSummary } from "../../../control-center/control-center-feed-ipc.js";
import { STUDIO_FEED_LIMITS, type FeedMoment, type StudioResult } from "../../../studio/studio-contract.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import type { PetSpriteLayout } from "../pet-preview-state.js";
import { PageNotice, Select } from "../shell/page-kit.js";
import { resolveChallengeArt } from "./challenge-art.js";

export interface ComposerPetOption {
  readonly id: string;
  readonly displayName: string;
  readonly source: "catalog" | "community";
  readonly picture: ComposerPetPicture;
}

/** What `PetPreviewCard` needs to draw an installed pet. */
export interface ComposerPetPicture {
  readonly src: string;
  readonly spriteLayout?: PetSpriteLayout;
  readonly previewFormat?: "image" | "atlas";
  readonly previewWidth?: number;
  readonly previewHeight?: number;
}

export function MomentComposerDialog({
  isOpen,
  suspended = false,
  petOptions,
  preTaggedPetId = null,
  activeMomentChallenge = null,
  defaultEnterChallengeSlug = null,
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
  readonly activeMomentChallenge?: { readonly slug: string; readonly title: string } | null;
  readonly defaultEnterChallengeSlug?: string | null;
  readonly onClose: () => void;
  readonly onPickImages: (remaining: number) => Promise<StudioResult<readonly StagedFeedImageSummary[]>>;
  readonly onStageBytes: (bytes: Uint8Array, name: string) => Promise<StudioResult<StagedFeedImageSummary>>;
  readonly onUnstageImage: (handle: string) => Promise<void>;
  readonly onCreateMoment: (input: {
    readonly caption: string;
    readonly attachmentHandles: readonly string[];
    readonly petRef?: { readonly source: "catalog" | "community"; readonly id: string };
    readonly enterChallengeSlug?: string;
  }) => Promise<StudioResult<{ readonly moment: FeedMoment; readonly shareUrl: string }>>;
  readonly onRequireSignIn?: (reason: string) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();

  const [caption, setCaption] = useState("");
  const [attachments, setAttachments] = useState<readonly StagedFeedImageSummary[]>([]);
  const [selectedPetKey, setSelectedPetKey] = useState("");
  const [enterChallenge, setEnterChallenge] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [staging, setStaging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const draftGenRef = useRef(0);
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
      setEnterChallenge(false);
      setSubmitting(false);
      setStaging(false);
      setError(null);
      setDragActive(false);
      return;
    }
    if (preTaggedPetId) {
      const match = petOptions.find((pet) => pet.id === preTaggedPetId);
      if (match) {
        setSelectedPetKey(`${match.source}:${match.id}`);
      }
    }
    if (defaultEnterChallengeSlug) {
      setEnterChallenge(true);
    }
  }, [isOpen, preTaggedPetId, defaultEnterChallengeSlug, petOptions]);

  useEffect(() => {
    return () => {
      draftGenRef.current += 1;
      for (const item of attachmentsRef.current) {
        void onUnstageRef.current(item.handle);
      }
      attachmentsRef.current = [];
    };
  }, []);

  const remainingSlots = STUDIO_FEED_LIMITS.maxImagesPerMoment - attachments.length;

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
    if (remainingSlots <= 0 || staging || submitting) return;
    const draftGen = draftGenRef.current;
    setStaging(true);
    setError(null);
    try {
      const result = await onPickImages(remainingSlots);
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
      if (result.data.length > 0) {
        setAttachments((prev) => [...prev, ...result.data].slice(0, STUDIO_FEED_LIMITS.maxImagesPerMoment));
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
    if (submitting || staging) return;
    const trimmed = caption.trim();
    const chosenPet = petOptions.find((pet) => `${pet.source}:${pet.id}` === selectedPetKey);
    if (!trimmed && attachments.length === 0 && !chosenPet) {
      setError(t("cc.feed.composer.emptyError"));
      return;
    }

    setSubmitting(true);
    setError(null);
    const targetChallengeSlug = enterChallenge
      ? (defaultEnterChallengeSlug || activeMomentChallenge?.slug || undefined)
      : undefined;
    const result = await onCreateMoment({
      caption: trimmed,
      attachmentHandles: attachments.map((item) => item.handle),
      ...(chosenPet ? { petRef: { source: chosenPet.source, id: chosenPet.id } } : {}),
      ...(targetChallengeSlug ? { enterChallengeSlug: targetChallengeSlug } : {}),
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

  const canPost = !submitting && !staging && (caption.trim().length > 0 || attachments.length > 0 || Boolean(selectedPetKey));

  return (
    <AccessibleDialog
      isOpen={isOpen && !suspended}
      onClose={onClose}
      titleId={titleId}
      isBusy={submitting}
      closeOnBackdropClick={caption.trim().length === 0 && attachments.length === 0}
      className="cc-feed-dialog cc-feed-composer-modal"
    >
      <div className="cc-feed-dialog-header">
        <div>
          <h2 id={titleId} className="cc-feed-dialog-title">
            {t("cc.feed.composer.title")}
          </h2>
          <p className="cc-feed-dialog-subtitle">{t("cc.feed.composer.subtitle")}</p>
        </div>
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
        className={`cc-feed-dialog-body cc-feed-composer-form ${dragActive ? "is-drag-active" : ""}`}
        onPaste={(event) => void handlePaste(event)}
        onDragOver={(event) => {
          event.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(event) => void handleDrop(event)}
        onSubmit={(event) => void handleSubmit(event)}
      >
        {error && <PageNotice tone="error">{error}</PageNotice>}

        <textarea
          className="cc-feed-composer-textarea"
          rows={4}
          data-initial-focus
          maxLength={STUDIO_FEED_LIMITS.captionMax}
          value={caption}
          aria-label={t("cc.feed.composer.title")}
          placeholder={t("cc.feed.composer.placeholder")}
          disabled={submitting}
          onChange={(event) => setCaption(event.target.value)}
        />

        <div className="cc-feed-composer-meta">
          <span className="cc-feed-muted">{t("cc.feed.composer.pasteHint")}</span>
          <span className="cc-feed-char-count">
            {caption.length}/{STUDIO_FEED_LIMITS.captionMax}
          </span>
        </div>

        <p className="cc-feed-composer-privacy-tip">{t("cc.feed.composer.privacyTip")}</p>

        {activeMomentChallenge && (
          <label className={`cc-feed-challenge-toggle ${resolveChallengeArt(activeMomentChallenge).toneClass}`}>
            <input
              type="checkbox"
              checked={enterChallenge}
              disabled={submitting}
              onChange={(event) => setEnterChallenge(event.target.checked)}
            />
            <img src={resolveChallengeArt(activeMomentChallenge).imageUrl} alt="" />
            <span>{t("cc.feed.composer.enterChallengeToggle", { title: activeMomentChallenge.title })}</span>
          </label>
        )}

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

        <div className="cc-feed-composer-toolbar">
          <Button
            type="button"
            variant="secondary"
            size="compact"
            icon={<IconPhotoPlus size={15} />}
            disabled={submitting || staging || remainingSlots <= 0}
            onClick={() => void handlePickClick()}
          >
            {staging
              ? t("cc.feed.composer.attaching")
              : t("cc.feed.composer.addPhotos", { remaining: String(remainingSlots) })}
          </Button>

          {petOptions.length > 0 && (
            <Select<string>
              label={t("cc.feed.composer.tagPet")}
              icon={<IconPaw size={14} />}
              value={selectedPetKey}
              disabled={submitting}
              options={[
                { value: "", label: t("cc.feed.composer.noPetTag") },
                ...petOptions.map((pet) => ({
                  value: `${pet.source}:${pet.id}`,
                  label: pet.displayName,
                })),
              ]}
              onChange={setSelectedPetKey}
            />
          )}
        </div>

        <footer className="cc-feed-composer-footer">
          <span />
          <div className="cc-feed-composer-submit-row">
            <Button type="button" variant="secondary" size="compact" disabled={submitting} onClick={onClose}>
              {t("cc.feed.cancel")}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="compact"
              icon={<IconSend size={14} />}
              disabled={!canPost}
            >
              {submitting ? t("cc.feed.composer.posting") : t("cc.feed.composer.post")}
            </Button>
          </div>
        </footer>
      </form>
    </AccessibleDialog>
  );
}
