import React, { useId, useState } from "react";
import { IconPhotoPlus, IconX } from "@tabler/icons-react";

import {
  STUDIO_PROJECT_LIMITS,
  type StagedStudioPhotoSummary,
} from "../../../studio/studio-billing-contract.js";
import { useI18n } from "../i18n.js";
import { studioArtUrl } from "./studio-art.js";

/** Reference photos: one target to click or drop on, then the photos with room for more. */
export function PhotoField({ photos, disabled, onPick, onDropFiles, onRemove }: {
  readonly photos: readonly StagedStudioPhotoSummary[];
  readonly disabled: boolean;
  readonly onPick: () => void;
  readonly onDropFiles: (files: readonly File[]) => void;
  readonly onRemove: (handle: string) => void;
}) {
  const { t } = useI18n();
  const labelId = useId();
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

  return (
    <div className="cc-studio-field is-tall" role="group" aria-labelledby={labelId}>
      <span id={labelId}>
        {t("cc.feed.composer.photos")}
        <small>{t("cc.studio.create.optional")}</small>
      </span>
      {photos.length === 0 ? (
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
      ) : (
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
      )}
    </div>
  );
}
