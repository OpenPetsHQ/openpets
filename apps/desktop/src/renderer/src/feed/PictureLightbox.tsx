import React from "react";
import { IconX } from "@tabler/icons-react";

import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { useI18n } from "../i18n.js";

export interface LightboxPicture {
  readonly url: string;
  readonly alt: string;
}

/** A posted picture at full size. */
export function PictureLightbox({ picture, onClose }: {
  readonly picture: LightboxPicture | null;
  readonly onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <AccessibleDialog
      isOpen={picture !== null}
      onClose={onClose}
      ariaLabel={t("cc.feed.imagePreview")}
      className="cc-feed-lightbox-modal"
    >
      {picture && (
        <div className="cc-feed-lightbox-content">
          <button type="button" className="cc-feed-lightbox-close" aria-label={t("cc.feed.close")} onClick={onClose}>
            <IconX size={18} />
          </button>
          <img src={picture.url} alt={picture.alt} />
        </div>
      )}
    </AccessibleDialog>
  );
}
