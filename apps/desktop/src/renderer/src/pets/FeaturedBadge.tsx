import React from "react";
import { IconStarFilled } from "@tabler/icons-react";

import { useI18n } from "../i18n.js";

/** A small gold ribbon for the pets the OpenPets team picked. On a card it sits in the corner of the picture. */
export function FeaturedBadge() {
  const { t } = useI18n();
  return (
    <span className="cc-featured-badge" title={t("pets.badge.featuredHint")}>
      <IconStarFilled aria-hidden="true" />
      {t("pets.badge.featured")}
    </span>
  );
}
