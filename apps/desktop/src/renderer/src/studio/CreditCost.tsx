import React from "react";

import { useI18n } from "../i18n.js";
import { studioArtUrl } from "./studio-art.js";

/** What something costs, as a coin and a number: short enough for buttons, in every language. */
export function CreditCost({ amount }: { readonly amount: number }) {
  const { t } = useI18n();
  return (
    <span className="cc-credit-cost" role="img" aria-label={t("cc.credits.pill", { count: amount })}>
      <img src={studioArtUrl("coin.webp")} alt="" width={14} height={14} draggable={false} />
      {amount}
    </span>
  );
}
