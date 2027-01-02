import React from "react";

import { useI18n } from "../i18n.js";

const looks = {
  classic: { className: "is-classic", labelKey: "pets.badge.classic" },
  motion: { className: "is-motion", labelKey: "pets.badge.motion" },
  "3d": { className: "is-3d", labelKey: "pets.badge.3d" },
  pixel: { className: "is-pixel", labelKey: "pets.badge.pixel" },
} as const;

interface PetFormatFacts {
  readonly isMotion: boolean;
  readonly is3d?: boolean;
  readonly isPixel?: boolean;
}

/** The sticker and its name for one kind of pet. */
export function petFormatLook({ isMotion, is3d, isPixel }: PetFormatFacts): (typeof looks)[keyof typeof looks] {
  if (is3d) return looks["3d"];
  if (isPixel) return looks.pixel;
  if (isMotion) return looks.motion;
  return looks.classic;
}

/**
 * Tells the kinds of pets apart. It is a small sticker rather than a pill, so it
 * never looks clickable: Motion leans forward with racing stripes, Classic has
 * corners cut out of pixels, 3D is a block you could pick up, and Pixel loses a
 * few squares at its end. On a card it is tucked into the picture's corner.
 */
export function PetFormatBadge(facts: PetFormatFacts) {
  const { t } = useI18n();
  const look = petFormatLook(facts);
  return (
    <span className={`cc-format-badge ${look.className}`}>
      <span>{t(look.labelKey)}</span>
    </span>
  );
}
