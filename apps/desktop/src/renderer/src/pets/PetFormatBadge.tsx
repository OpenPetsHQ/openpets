import React from "react";

import { useI18n } from "../i18n.js";

/**
 * Tells Motion pets from Classic ones. It is a small sticker rather than a pill,
 * so it never looks clickable: Motion leans forward with racing stripes, Classic
 * has corners cut out of pixels. On a card it is tucked into the picture's corner.
 */
export function PetFormatBadge({ isMotion }: { readonly isMotion: boolean }) {
  const { t } = useI18n();
  return (
    <span className={`cc-format-badge ${isMotion ? "is-motion" : "is-classic"}`}>
      <span>{t(isMotion ? "pets.badge.motion" : "pets.badge.classic")}</span>
    </span>
  );
}
