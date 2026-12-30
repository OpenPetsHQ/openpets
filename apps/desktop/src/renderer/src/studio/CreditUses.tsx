import React from "react";

import type { StudioActionCosts } from "../../../studio/studio-billing-contract.js";
import { useI18n } from "../i18n.js";
import { CreditCost } from "./CreditCost.js";

/** What credits pay for in Studio, and that the app needs none. */
export function CreditUses({ costs }: { readonly costs: StudioActionCosts }) {
  const { t } = useI18n();
  const { look, animate, activity, regenerate, eyes } = costs;
  const priced = [
    {
      id: "pet",
      title: t("cc.credits.uses.pet"),
      detail: t("cc.credits.uses.petDetail", { look, animate }),
      cost: look + animate,
    },
    {
      id: "outfit",
      title: t("cc.credits.uses.outfit"),
      detail: t("cc.credits.uses.outfitDetail"),
      cost: look + animate,
    },
    {
      id: "activity",
      title: t("cc.credits.uses.activity"),
      detail: t("cc.credits.uses.activityDetail", { redo: regenerate, eyes }),
      cost: activity,
    },
  ];

  return (
    <section className="cc-credits-section">
      <div className="cc-credits-section-head">
        <h2>{t("cc.credits.uses.title")}</h2>
        <p>{t("cc.studio.price.refund")}</p>
      </div>
      <ul className="cc-credit-uses">
        {priced.map((use) => (
          <li key={use.id}>
            <strong>{use.title}</strong>
            <CreditCost amount={use.cost} />
            <p>{use.detail}</p>
          </li>
        ))}
        <li>
          <strong>{t("cc.credits.uses.app")}</strong>
          <span className="cc-credit-uses-free">{t("cc.credits.uses.free")}</span>
          <p>{t("cc.credits.uses.appDetail")}</p>
        </li>
      </ul>
    </section>
  );
}
