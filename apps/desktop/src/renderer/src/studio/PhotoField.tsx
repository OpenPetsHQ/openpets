import React, { useState } from "react";
import { IconPhotoPlus, IconX } from "@tabler/icons-react";

import {
  STUDIO_PROJECT_LIMITS,
  type StagedStudioPhotoSummary,
} from "../../../studio/studio-billing-contract.js";
import { useI18n } from "../i18n.js";
import { studioArtUrl } from "./studio-art.js";

/** Reference photos: one big target to click or drop on, then the photos with room for more. */
export function PhotoField({ photos, disabled, onPick, onDropFiles, onRemove }: {
  readonly photos: readonly StagedStudioPhotoSummary[];
  readonly disabled: boolean;
  readonly onPick: () => void;
  readonly onDropFiles: (files: readonly File[]) => void;
  readonly onRemove: (handle: string) => void;
}) {
  const { t } = useI18n();
  const [dragging, setDragging] = useState(false);

  const dropHandlers = {
    onDragOver: (event: React.DragEvent) => {
      event.preventDefault();
      setDragging(!disabled);
    },
    onDragLeave: (event: React.DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
        setDragging(false);
      }
    },
    onDrop: (event: React.DragEvent) => {
      event.preventDefault();
      setDragging(false);
      if (!disabled) {
        onDropFiles(Array.from(event.dataTransfer.files));
      }
    },
  };

  if (photos.length === 0) {
    return (
      <button
        type="button"
        className={`cc-studio-drop ${dragging ? "is-dragging" : ""}`}
        disabled={disabled}
        onClick={onPick}
        {...dropHandlers}
      >
        <img src={studioArtUrl("source-photo.webp")} alt="" width={78} height={64} draggable={false} />
        <strong>{t("cc.studio.create.addPhoto")}</strong>
        <span>{t("cc.studio.create.dropPhotos", { max: STUDIO_PROJECT_LIMITS.maxPhotos })}</span>
      </button>
    );
  }

  return (
    <div className={`cc-studio-photos ${dragging ? "is-dragging" : ""}`} {...dropHandlers}>
      {photos.map((photo) => (
        <div key={photo.handle} className="cc-studio-photo">
          <img src={photo.previewDataUrl} alt={photo.name} />
          <button
            type="button"
            aria-label={t("cc.studio.create.removePhoto")}
            title={t("cc.studio.create.removePhoto")}
            disabled={disabled}
            onClick={() => onRemove(photo.handle)}
          >
            <IconX size={13} />
          </button>
        </div>
      ))}
      {photos.length < STUDIO_PROJECT_LIMITS.maxPhotos && (
        <button
          type="button"
          className="cc-studio-photo is-add"
          aria-label={t("cc.studio.create.addPhoto")}
          title={t("cc.studio.create.addPhoto")}
          disabled={disabled}
          onClick={onPick}
        >
          <IconPhotoPlus size={22} />
        </button>
      )}
    </div>
  );
}
