import React from "react";

import { useI18n } from "../i18n.js";

const looks = {
  classic: { className: "is-classic", labelKey: "pets.badge.classic" },
  motion: { className: "is-motion", labelKey: "pets.badge.motion" },
  "3d": { className: "is-3d", labelKey: "pets.badge.3d" },
} as const;

/** The sticker and its name for one kind of pet. */
export function petFormatLook(isMotion: boolean, is3d = false): (typeof looks)[keyof typeof looks] {
  if (is3d) return looks["3d"];
  if (isMotion) return looks.motion;
  return looks.classic;
}

/**
 * Tells the kinds of pets apart. It is a small sticker rather than a pill, so it
 * never looks clickable: Motion leans forward with racing stripes, Classic has
 * corners cut out of pixels, and 3D is a block you could pick up. On a card it
 * is tucked into the picture's corner.
 */
export function PetFormatBadge({ isMotion, is3d = false }: {
  readonly isMotion: boolean;
  readonly is3d?: boolean;
}) {
  const { t } = useI18n();
  const look = petFormatLook(isMotion, is3d);
  return (
    <span className={`cc-format-badge ${look.className}`}>
      <span>{t(look.labelKey)}</span>
    </span>
  );
}
