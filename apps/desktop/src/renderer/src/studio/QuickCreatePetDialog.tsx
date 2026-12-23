import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconPhotoPlus,
  IconSparkles,
  IconTrash,
  IconX,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import {
  STUDIO_PROJECT_LIMITS,
  STUDIO_STYLE_IDS,
  type StagedStudioPhotoSummary,
  type StudioActionCosts,
  type StudioProjectSummary,
  type StudioStyleId,
} from "../../../studio/studio-billing-contract.js";
import { AccessibleDialog, ConfirmDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice, Segmented } from "../shell/page-kit.js";
import { studioArtUrl, studioStyleArtUrl } from "./studio-art.js";
import {
  studioCreateSourceIds,
  studioCreateSourceMeta,
  studioStyleLabelKeys,
  type StudioCreateSource,
} from "./studio-labels.js";

const suggestedNames = [
  "Mochi",
  "Bean",
  "Pip",
  "Biscuit",
  "Nori",
  "Tofu",
  "Maple",
  "Juniper",
  "Pebble",
  "Sprout",
] as const;

export function QuickCreatePetDialog({
  isOpen,
  api,
  balance,
  costs,
  onClose,
  onCreated,
  onOpenBuyCredits,
}: {
  readonly isOpen: boolean;
  readonly api: ControlCenterApi;
  readonly balance: number;
  readonly costs: StudioActionCosts;
  readonly onClose: () => void;
  readonly onCreated: (project: StudioProjectSummary) => void;
  readonly onOpenBuyCredits: (need: number) => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const descId = useId();
  const nameInputId = useId();
  const conceptInputId = useId();

  const [step, setStep] = useState<0 | 1>(0);
  const [source, setSource] = useState<StudioCreateSource>("photo");
  const [name, setName] = useState("");
  const [concept, setConcept] = useState("");
  const [style, setStyle] = useState<StudioStyleId>("auto");
  const [looks, setLooks] = useState(1);
  const [photos, setPhotos] = useState<readonly StagedStudioPhotoSummary[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bodyRef = useRef<HTMLDivElement>(null);
  const sourceRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const styleRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const photosRef = useRef<readonly StagedStudioPhotoSummary[]>([]);
  const isOpenRef = useRef(isOpen);
  const busyRef = useRef(busy);
  const onCloseRef = useRef(onClose);
  const mountedRef = useRef(true);
  photosRef.current = photos;
  isOpenRef.current = isOpen;
  busyRef.current = busy;
  onCloseRef.current = onClose;

  const usesPhotos = source === "photo" || source === "both";
  const usesWords = source === "idea" || source === "both";
  const maxLooks = Math.min(STUDIO_PROJECT_LIMITS.maxLooks, Math.max(1, costs.maxLooks));
  const step1Cost = looks * costs.look;
  const totalEstimate = step1Cost + costs.animate;
  const canAffordStep1 = balance >= step1Cost;
  const hasDraft = name.trim().length > 0 || concept.trim().length > 0 || photos.length > 0;

  const heroArt =
    step === 0
      ? studioArtUrl("step-describe.webp")
      : usesPhotos
        ? studioArtUrl("details-photo.webp")
        : studioArtUrl("details-idea.webp");

  const releaseAllPhotos = useCallback(() => {
    const current = photosRef.current;
    if (current.length > 0) {
      photosRef.current = [];
      void api.clearStudioProjectPhotos(current.map((photo) => photo.handle));
    }
    if (mountedRef.current) {
      setPhotos([]);
    }
  }, [api]);

  const scrollToTop = () => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setStep(0);
      setSource("photo");
      setName("");
      setConcept("");
      setStyle("auto");
      setLooks(1);
      setDragActive(false);
      setConfirmDiscardOpen(false);
      setError(null);
      setBusy(false);
      releaseAllPhotos();
    }
  }, [isOpen, releaseAllPhotos]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const current = photosRef.current;
      if (current.length > 0) {
        photosRef.current = [];
        void api.clearStudioProjectPhotos(current.map((photo) => photo.handle));
      }
    };
  }, [api]);

  const forceClose = useCallback(() => {
    if (busyRef.current) return;
    setConfirmDiscardOpen(false);
    releaseAllPhotos();
    setStep(0);
    setSource("photo");
    setName("");
    setConcept("");
    setStyle("auto");
    setLooks(1);
    setDragActive(false);
    setError(null);
    onCloseRef.current();
  }, [releaseAllPhotos]);

  const handleRequestClose = useCallback((): boolean => {
    if (busyRef.current) return false;
    if (hasDraft) {
      setConfirmDiscardOpen(true);
      return false;
    }
    return true;
  }, [hasDraft]);

  const handleCloseButton = useCallback(() => {
    if (handleRequestClose()) {
      forceClose();
    }
  }, [handleRequestClose, forceClose]);

  const handleSuggestName = () => {
    const currentTrimmed = name.trim();
    const candidates = suggestedNames.filter((candidate) => candidate !== currentTrimmed);
    const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? suggestedNames[0];
    setName(pick);
    setError(null);
  };

  const handleNextStep = () => {
    if (!name.trim()) {
      setError(t("cc.studio.create.needName"));
      return;
    }
    setError(null);
    setStep(1);
    scrollToTop();
  };

  const handleBackStep = () => {
    if (busy) return;
    setError(null);
    setStep(0);
    scrollToTop();
  };

  const handlePickPhotos = async () => {
    setError(null);
    const result = await api.pickStudioProjectPhotos();
    if (!result.ok) {
      if (mountedRef.current && isOpenRef.current) {
        setError(result.message);
      }
      return;
    }
    if (result.data.length === 0) {
      return;
    }
    if (!mountedRef.current || !isOpenRef.current) {
      void api.clearStudioProjectPhotos(result.data.map((photo) => photo.handle));
      return;
    }
    const existing = photosRef.current;
    const room = Math.max(0, STUDIO_PROJECT_LIMITS.maxPhotos - existing.length);
    const accepted = result.data.slice(0, room);
    const overflow = result.data.slice(room);
    if (overflow.length > 0) {
      void api.clearStudioProjectPhotos(overflow.map((photo) => photo.handle));
    }
    if (accepted.length > 0) {
      const next = [...existing, ...accepted];
      photosRef.current = next;
      setPhotos(next);
    }
  };

  const handleRemovePhoto = (handle: string) => {
    const next = photosRef.current.filter((item) => item.handle !== handle);
    photosRef.current = next;
    setPhotos(next);
    void api.clearStudioProjectPhotos([handle]);
  };

  const handleDropFiles = async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const dropped = Array.from(event.dataTransfer.files ?? []);
    if (dropped.length === 0) return;

    const imageFiles = dropped.filter((file) => file.type.startsWith("image/"));
    if (imageFiles.length < dropped.length) {
      setError(t("cc.studio.create.invalidPhotoType"));
    } else {
      setError(null);
    }

    const room = Math.max(0, STUDIO_PROJECT_LIMITS.maxPhotos - photosRef.current.length);
    const files = imageFiles.slice(0, room);
    for (const file of files) {
      const buffer = new Uint8Array(await file.arrayBuffer());
      if (!mountedRef.current || !isOpenRef.current) {
        return;
      }
      const staged = await api.stageStudioProjectPhoto(buffer, file.name);
      if (!staged.ok) {
        if (mountedRef.current && isOpenRef.current) {
          setError(staged.message);
        }
        break;
      }
      if (!mountedRef.current || !isOpenRef.current || photosRef.current.length >= STUDIO_PROJECT_LIMITS.maxPhotos) {
        void api.clearStudioProjectPhotos([staged.data.handle]);
        continue;
      }
      const next = [...photosRef.current, staged.data];
      photosRef.current = next;
      setPhotos(next);
    }
  };

  const handleSourceKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % studioCreateSourceIds.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + studioCreateSourceIds.length) % studioCreateSourceIds.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = studioCreateSourceIds.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = studioCreateSourceIds[nextIndex];
    if (target) {
      setSource(target);
      if (error) setError(null);
      sourceRefs.current[nextIndex]?.focus();
    }
  };

  const handleStyleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % STUDIO_STYLE_IDS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + STUDIO_STYLE_IDS.length) % STUDIO_STYLE_IDS.length;
    } else if (event.key === "ArrowDown") {
      nextIndex = (index + 4) % STUDIO_STYLE_IDS.length;
    } else if (event.key === "ArrowUp") {
      nextIndex = (index - 4 + STUDIO_STYLE_IDS.length) % STUDIO_STYLE_IDS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = STUDIO_STYLE_IDS.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = STUDIO_STYLE_IDS[nextIndex];
    if (target) {
      setStyle(target);
      styleRefs.current[nextIndex]?.focus();
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (step === 0) {
      handleNextStep();
      return;
    }
    if (busy) return;
    if (!name.trim()) {
      setStep(0);
      setError(t("cc.studio.create.needName"));
      return;
    }
    if (usesPhotos && photosRef.current.length === 0) {
      setError(t("cc.studio.create.needPhoto"));
      return;
    }
    if (source === "idea" && !concept.trim()) {
      setError(t("cc.studio.create.needConcept"));
      return;
    }
    if (!canAffordStep1) {
      onOpenBuyCredits(step1Cost);
      return;
    }
    if (!usesPhotos && photosRef.current.length > 0) {
      releaseAllPhotos();
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.createStudioProject({
        name: name.trim(),
        concept: usesWords ? concept.trim() : "",
        style,
        looks,
        photoHandles: usesPhotos ? photosRef.current.map((photo) => photo.handle) : [],
      });
      if (!result.ok) {
        if (result.kind === "insufficient_credits") {
          onOpenBuyCredits(step1Cost);
          return;
        }
        setError(result.message);
        return;
      }
      setStep(0);
      setSource("photo");
      setName("");
      setConcept("");
      setStyle("auto");
      setLooks(1);
      photosRef.current = [];
      setPhotos([]);
      onCreated(result.data);
    } catch (err) {
      setError(String((err as Error)?.message ?? err));
    } finally {
      setBusy(false);
    }
  };

  const looksOptions = Array.from({ length: maxLooks }, (_, idx) => {
    const count = idx + 1;
    return {
      value: String(count),
      label: t("cc.studio.create.looksOption", { count }),
    };
  });

  return (
    <>
      <AccessibleDialog
        isOpen={isOpen}
        onClose={forceClose}
        onRequestClose={handleRequestClose}
        titleId={titleId}
        descriptionId={descId}
        isBusy={busy}
        className="cc-studio-modal cc-studio-wizard-modal is-wide"
      >
        <div className="cc-studio-modal-header">
          <div className="cc-studio-modal-hero">
            <div className="cc-studio-modal-hero-art is-sm">
              <div className="cc-studio-glow" aria-hidden="true" />
              <img
                src={heroArt}
                alt=""
                width={64}
                height={51}
                draggable={false}
              />
            </div>
            <div className="cc-studio-modal-hero-copy">
              <h2 id={titleId}>{t("cc.studio.create.title")}</h2>
              <p id={descId} className="cc-studio-modal-intro">
                {t("cc.studio.create.subtitle")}
              </p>
            </div>
            <button
              type="button"
              className="cc-icon-button cc-studio-modal-close"
              aria-label={t("cc.credits.buy.close")}
              disabled={busy}
              onClick={handleCloseButton}
            >
              <IconX size={16} />
            </button>
          </div>

          <div className="cc-studio-stepper" aria-label={t("cc.studio.create.title")}>
            {step === 1 ? (
              <button
                type="button"
                className="cc-studio-stepper-item is-done is-clickable"
                disabled={busy}
                onClick={handleBackStep}
              >
                <span className="cc-studio-stepper-dot" aria-hidden="true">
                  <IconCheck size={12} />
                </span>
                {t("cc.studio.create.stepStart")}
              </button>
            ) : (
              <span className="cc-studio-stepper-item is-active" aria-current="step">
                <span className="cc-studio-stepper-dot" aria-hidden="true">1</span>
                {t("cc.studio.create.stepStart")}
              </span>
            )}
            <span className={`cc-studio-stepper-line ${step === 1 ? "is-done" : ""}`} aria-hidden="true" />
            <span className={`cc-studio-stepper-item ${step === 1 ? "is-active" : ""}`} aria-current={step === 1 ? "step" : undefined}>
              <span className="cc-studio-stepper-dot" aria-hidden="true">2</span>
              {t("cc.studio.create.stepDetails")}
            </span>
          </div>
        </div>

        <form className="cc-studio-wizard-form" onSubmit={(e) => void handleSubmit(e)}>
          <div ref={bodyRef} className="cc-studio-modal-body">
            {step === 0 ? (
              <>
                <div className="cc-studio-field">
                  <label htmlFor={nameInputId}>{t("cc.studio.create.nameLabel")}</label>
                  <div className="cc-studio-name-row">
                    <input
                      id={nameInputId}
                      type="text"
                      value={name}
                      maxLength={STUDIO_PROJECT_LIMITS.maxName}
                      placeholder={t("cc.studio.create.namePlaceholder")}
                      onChange={(e) => {
                        setName(e.target.value);
                        if (error) setError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleNextStep();
                        }
                      }}
                      disabled={busy}
                    />
                    <Button
                      variant="secondary"
                      size="compact"
                      icon={<IconSparkles size={14} />}
                      disabled={busy}
                      onClick={handleSuggestName}
                    >
                      {t("cc.studio.create.suggestName")}
                    </Button>
                  </div>
                </div>

                <div className="cc-studio-field">
                  <span>{t("cc.studio.create.sourceLabel")}</span>
                  <div
                    className="cc-studio-source-grid"
                    role="radiogroup"
                    aria-label={t("cc.studio.create.sourceLabel")}
                  >
                    {studioCreateSourceIds.map((option, index) => {
                      const meta = studioCreateSourceMeta[option];
                      const selected = source === option;
                      return (
                        <button
                          key={option}
                          ref={(node) => {
                            sourceRefs.current[index] = node;
                          }}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          tabIndex={selected ? 0 : -1}
                          className={`cc-studio-source-card ${selected ? "is-selected" : ""}`}
                          disabled={busy}
                          onClick={() => {
                            setSource(option);
                            if (error) setError(null);
                          }}
                          onKeyDown={(event) => handleSourceKeyDown(event, index)}
                        >
                          <span className="cc-studio-source-head">
                            <strong>{t(meta.titleKey)}</strong>
                            <span className="cc-studio-source-radio" aria-hidden="true">
                              {selected && <IconCheck size={11} />}
                            </span>
                          </span>
                          <small>{t(meta.bodyKey)}</small>
                          <span className={`cc-studio-source-art ${meta.tintClass}`}>
                            <img
                              src={studioArtUrl(meta.art)}
                              alt=""
                              width={96}
                              height={76}
                              draggable={false}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <>
                {usesPhotos && (
                  <div className="cc-studio-field">
                    <span>
                      {t("cc.studio.create.photosLabel", {
                        count: photos.length,
                        max: STUDIO_PROJECT_LIMITS.maxPhotos,
                      })}
                    </span>
                    <div
                      className={`cc-studio-dropzone ${dragActive ? "is-drag-active" : ""}`}
                      onDragEnter={(e) => {
                        e.preventDefault();
                        setDragActive(true);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragActive(true);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          setDragActive(false);
                        }
                      }}
                      onDrop={(e) => void handleDropFiles(e)}
                    >
                      <div className="cc-studio-photos-row">
                        {photos.map((photo) => (
                          <div key={photo.handle} className="cc-studio-photo-thumb">
                            <img src={photo.previewDataUrl} alt={photo.name} />
                            <button
                              type="button"
                              aria-label={t("cc.studio.create.removePhoto")}
                              title={t("cc.studio.create.removePhoto")}
                              onClick={() => handleRemovePhoto(photo.handle)}
                              disabled={busy}
                            >
                              <IconTrash size={12} />
                            </button>
                          </div>
                        ))}
                        {photos.length < STUDIO_PROJECT_LIMITS.maxPhotos && (
                          <Button
                            variant="secondary"
                            size="compact"
                            icon={<IconPhotoPlus size={15} />}
                            disabled={busy}
                            onClick={() => void handlePickPhotos()}
                          >
                            {t("cc.studio.create.addPhoto")}
                          </Button>
                        )}
                      </div>
                      <p className="cc-studio-dropzone-hint">
                        {t("cc.studio.create.dropPhotos", { max: STUDIO_PROJECT_LIMITS.maxPhotos })}
                      </p>
                    </div>
                  </div>
                )}

                {usesWords && (
                  <div className="cc-studio-field">
                    <div className="cc-studio-field-head">
                      <label htmlFor={conceptInputId}>
                        {source === "idea"
                          ? t("cc.studio.create.conceptLabel")
                          : t("cc.studio.create.conceptOptional")}
                      </label>
                      <span className="cc-studio-char-count">
                        {concept.length}/{STUDIO_PROJECT_LIMITS.maxConcept}
                      </span>
                    </div>
                    <textarea
                      id={conceptInputId}
                      rows={3}
                      value={concept}
                      maxLength={STUDIO_PROJECT_LIMITS.maxConcept}
                      placeholder={t("cc.studio.create.conceptPlaceholder")}
                      onChange={(e) => {
                        setConcept(e.target.value);
                        if (error) setError(null);
                      }}
                      disabled={busy}
                    />
                  </div>
                )}

                <div className="cc-studio-field">
                  <span>{t("cc.studio.create.styleLabel")}</span>
                  <div className="cc-studio-style-grid" role="radiogroup" aria-label={t("cc.studio.create.styleLabel")}>
                    {STUDIO_STYLE_IDS.map((styleId, index) => {
                      const selected = style === styleId;
                      return (
                        <button
                          key={styleId}
                          ref={(node) => {
                            styleRefs.current[index] = node;
                          }}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          tabIndex={selected ? 0 : -1}
                          className={`cc-studio-style-card ${selected ? "is-selected" : ""}`}
                          disabled={busy}
                          onClick={() => setStyle(styleId)}
                          onKeyDown={(event) => handleStyleKeyDown(event, index)}
                        >
                          <img
                            src={studioStyleArtUrl(styleId)}
                            alt=""
                            width={50}
                            height={50}
                            loading="lazy"
                            draggable={false}
                          />
                          <span>{t(studioStyleLabelKeys[styleId])}</span>
                          {selected && (
                            <span className="cc-studio-style-check" aria-hidden="true">
                              <IconCheck size={10} />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="cc-studio-looks-row">
                  <span>{t("cc.studio.create.looksLabel")}</span>
                  <Segmented
                    label={t("cc.studio.create.looksLabel")}
                    small
                    value={String(looks)}
                    options={looksOptions}
                    disabled={busy}
                    onChange={(next) => setLooks(Number(next) || 1)}
                  />
                </div>

                <div className="cc-studio-pricing-summary">
                  <div className="cc-studio-pricing-breakdown">
                    <span>
                      <img
                        src={studioArtUrl("coin.webp")}
                        alt=""
                        width={14}
                        height={14}
                        className="cc-coin-icon is-sm"
                        draggable={false}
                      />
                      <strong>{t("cc.studio.create.pricingLead", { step1: step1Cost, step2: costs.animate })}</strong>
                    </span>
                    <span className="cc-studio-pricing-total">
                      {t("cc.studio.signedOut.pillTotal", { total: totalEstimate })}
                    </span>
                  </div>
                  <p className="cc-studio-pricing-caption">
                    {t("cc.studio.create.pricingDetail", {
                      total: totalEstimate,
                      balance,
                    })}
                  </p>
                </div>
              </>
            )}

            {error && (
              <PageNotice tone="error" onDismiss={() => setError(null)}>
                <span>{error}</span>
              </PageNotice>
            )}
          </div>

          <div className="cc-studio-modal-footer">
            {step === 0 ? (
              <>
                <Button variant="secondary" disabled={busy} onClick={handleCloseButton}>
                  {t("cc.credits.buy.close")}
                </Button>
                <span className="cc-spacer" />
                <Button
                  variant="primary"
                  icon={<IconArrowRight size={15} />}
                  disabled={busy}
                  onClick={handleNextStep}
                >
                  {t("cc.studio.create.next")}
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="secondary"
                  icon={<IconArrowLeft size={14} />}
                  disabled={busy}
                  onClick={handleBackStep}
                >
                  {t("cc.studio.create.back")}
                </Button>
                <span className="cc-spacer" />
                {canAffordStep1 ? (
                  <Button
                    variant="primary"
                    type="submit"
                    icon={<IconSparkles size={15} />}
                    disabled={busy}
                  >
                    {busy
                      ? t("cc.studio.create.submitting")
                      : t("cc.studio.create.submit", { cost: step1Cost })}
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    icon={(
                      <img
                        src={studioArtUrl("coin.webp")}
                        alt=""
                        width={15}
                        height={15}
                        className="cc-coin-icon is-sm"
                        draggable={false}
                      />
                    )}
                    onClick={() => onOpenBuyCredits(step1Cost)}
                  >
                    {t("cc.credits.buy.shortTitle")}
                  </Button>
                )}
              </>
            )}
          </div>
        </form>
      </AccessibleDialog>

      <ConfirmDialog
        isOpen={confirmDiscardOpen}
        title={t("cc.studio.create.discardTitle")}
        message={t("cc.studio.create.discardBody")}
        confirmLabel={t("cc.studio.create.discardConfirm")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        onClose={() => setConfirmDiscardOpen(false)}
        onConfirm={forceClose}
      />
    </>
  );
}
