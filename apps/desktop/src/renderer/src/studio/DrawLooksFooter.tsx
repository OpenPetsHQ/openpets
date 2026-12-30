import React from "react";

import type { StudioActionCosts } from "../../../studio/studio-billing-contract.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { PageNotice } from "../shell/page-kit.js";
import { CreditCost } from "./CreditCost.js";
import { LookCountPicker } from "./LookCountPicker.js";

/** The end of a form that orders looks: how many, what comes after, and the price on the button. */
export function DrawLooksFooter({
  looks,
  costs,
  canAfford,
  busy,
  error,
  onLooksChange,
  onDismissError,
  onBuyCredits,
}: {
  readonly looks: number;
  readonly costs: StudioActionCosts;
  readonly canAfford: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onLooksChange: (next: number) => void;
  readonly onDismissError: () => void;
  readonly onBuyCredits: () => void;
}) {
  const { t } = useI18n();

  return (
    <footer className="cc-studio-create-foot">
      {error && (
        <PageNotice tone="error" onDismiss={onDismissError}>
          {error}
        </PageNotice>
      )}
      <div className="cc-studio-create-pay">
        <LookCountPicker value={looks} costs={costs} disabled={busy} onChange={onLooksChange} />
        <p>{t("cc.studio.create.thenAnimate", { cost: costs.animate })}</p>
        {canAfford ? (
          <Button type="submit" disabled={busy}>
            {busy ? t("cc.studio.create.submitting") : (
              <span className="cc-studio-priced">
                {t("cc.studio.create.submit")}
                <CreditCost amount={looks * costs.look} />
              </span>
            )}
          </Button>
        ) : (
          <Button onClick={onBuyCredits}>{t("cc.credits.buy.shortTitle")}</Button>
        )}
      </div>
    </footer>
  );
}
