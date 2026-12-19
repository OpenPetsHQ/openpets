import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { IconCoins, IconPhotoPlus, IconSparkles, IconTrash, IconX } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import {
  STUDIO_PROJECT_LIMITS,
  STUDIO_STYLE_IDS,
  type StagedStudioPhotoSummary,
  type StudioActionCosts,
  type StudioProjectSummary,
  type StudioStyleId,
} from "../../../studio/studio-billing-contract.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { studioStyleLabelKeys } from "./studio-labels.js";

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

  const [name, setName] = useState("");
  const [concept, setConcept] = useState("");
  const [style, setStyle] = useState<StudioStyleId>("auto");
  const [looks, setLooks] = useState(1);
  const [photos, setPhotos] = useState<readonly StagedStudioPhotoSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const photosRef = useRef<readonly StagedStudioPhotoSummary[]>([]);
  const isOpenRef = useRef(isOpen);
  const busyRef = useRef(busy);
  const onCloseRef = useRef(onClose);
  const mountedRef = useRef(true);
  photosRef.current = photos;
  isOpenRef.current = isOpen;
  busyRef.current = busy;
  onCloseRef.current = onClose;

  const maxLooks = Math.min(STUDIO_PROJECT_LIMITS.maxLooks, Math.max(1, costs.maxLooks));
  const step1Cost = looks * costs.look;
  const totalEstimate = step1Cost + costs.animate;
  const canAffordStep1 = balance >= step1Cost;
  const canSubmit = name.trim().length > 0 && (concept.trim().length > 0 || photos.length > 0);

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

  useEffect(() => {
    if (!isOpen) {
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

  const handleClose = useCallback(() => {
    if (busyRef.current) return;
    releaseAllPhotos();
    onCloseRef.current();
  }, [releaseAllPhotos]);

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
    const files = Array.from(event.dataTransfer.files ?? []).slice(
      0,
      Math.max(0, STUDIO_PROJECT_LIMITS.maxPhotos - photosRef.current.length),
    );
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

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit || busy) return;
    if (!canAffordStep1) {
      onOpenBuyCredits(step1Cost);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.createStudioProject({
        name: name.trim(),
        concept: concept.trim(),
        style,
        looks,
        photoHandles: photos.map((photo) => photo.handle),
      });
      if (!result.ok) {
        if (result.kind === "insufficient_credits") {
          onOpenBuyCredits(step1Cost);
          return;
        }
        setError(result.message);
        return;
      }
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

  return (
    <AccessibleDialog
      isOpen={isOpen}
      onClose={handleClose}
      titleId={titleId}
      descriptionId={descId}
      isBusy={busy}
      className="cc-studio-modal is-wide"
    >
      <div className="cc-studio-modal-head">
        <div className="cc-studio-modal-title-row">
          <IconSparkles size={20} aria-hidden="true" />
          <h2 id={titleId}>{t("cc.studio.create.title")}</h2>
        </div>
        <button
          type="button"
          className="cc-icon-button"
          aria-label={t("cc.credits.buy.close")}
          disabled={busy}
          onClick={handleClose}
        >
          <IconX size={16} />
        </button>
      </div>

      <p id={descId} className="cc-studio-modal-intro">
        {t("cc.studio.create.subtitle")}
      </p>

      <form className="cc-studio-form" onSubmit={(e) => void handleSubmit(e)}>
        <label className="cc-studio-field">
          <span>{t("cc.studio.create.nameLabel")}</span>
          <input
            type="text"
            value={name}
            maxLength={STUDIO_PROJECT_LIMITS.maxName}
            placeholder={t("cc.studio.create.namePlaceholder")}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
          />
        </label>

        <label className="cc-studio-field">
          <span>{t("cc.studio.create.conceptLabel")}</span>
          <textarea
            rows={3}
            value={concept}
            maxLength={STUDIO_PROJECT_LIMITS.maxConcept}
            placeholder={t("cc.studio.create.conceptPlaceholder")}
            onChange={(e) => setConcept(e.target.value)}
            disabled={busy}
          />
        </label>

        <div className="cc-studio-field">
          <span>{t("cc.studio.create.styleLabel")}</span>
          <div className="cc-studio-style-chips">
            {STUDIO_STYLE_IDS.map((styleId) => (
              <button
                key={styleId}
                type="button"
                className={`cc-chip ${style === styleId ? "is-active" : ""}`}
                disabled={busy}
                onClick={() => setStyle(styleId)}
              >
                {t(studioStyleLabelKeys[styleId])}
              </button>
            ))}
          </div>
        </div>

        <div
          className="cc-studio-field"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => void handleDropFiles(e)}
        >
          <span>
            {t("cc.studio.create.photosLabel", {
              count: photos.length,
              max: STUDIO_PROJECT_LIMITS.maxPhotos,
            })}
          </span>
          <div className="cc-studio-photos-row">
            {photos.map((photo) => (
              <div key={photo.handle} className="cc-studio-photo-thumb">
                <img src={photo.previewDataUrl} alt={photo.name} />
                <button
                  type="button"
                  aria-label={t("cc.studio.create.removePhoto")}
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
        </div>

        <div className="cc-studio-field">
          <span>{t("cc.studio.create.looksLabel")}</span>
          <div className="cc-studio-style-chips">
            {Array.from({ length: maxLooks }, (_, idx) => idx + 1).map((count) => (
              <button
                key={count}
                type="button"
                className={`cc-chip ${looks === count ? "is-active" : ""}`}
                disabled={busy}
                onClick={() => setLooks(count)}
              >
                {t("cc.studio.create.looksOption", { count })}
              </button>
            ))}
          </div>
        </div>

        <div className="cc-studio-pricing-box">
          <IconCoins size={16} aria-hidden="true" />
          <div>
            <strong>
              {t("cc.studio.create.pricingLead", {
                step1: step1Cost,
                step2: costs.animate,
              })}
            </strong>
            <span>
              {t("cc.studio.create.pricingDetail", {
                total: totalEstimate,
                balance,
              })}
            </span>
          </div>
        </div>

        {error && (
          <div className="cc-studio-callout is-error" role="alert">
            <span>{error}</span>
          </div>
        )}

        <div className="cc-studio-modal-actions">
          <span className="cc-spacer" />
          <Button variant="secondary" disabled={busy} onClick={handleClose}>
            {t("cc.credits.buy.close")}
          </Button>
          {canAffordStep1 ? (
            <Button
              variant="primary"
              type="submit"
              icon={<IconSparkles size={15} />}
              disabled={!canSubmit || busy}
            >
              {busy
                ? t("cc.studio.create.submitting")
                : t("cc.studio.create.submit", { cost: step1Cost })}
            </Button>
          ) : (
            <Button
              variant="primary"
              icon={<IconCoins size={15} />}
              onClick={() => onOpenBuyCredits(step1Cost)}
            >
              {t("cc.credits.buy.shortTitle")}
            </Button>
          )}
        </div>
      </form>
    </AccessibleDialog>
  );
}
