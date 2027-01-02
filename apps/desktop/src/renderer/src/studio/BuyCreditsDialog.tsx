import React, { useId } from "react";
import { IconX } from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioKindCosts, StudioBillingLinkEvent } from "../../../studio/studio-billing-contract.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import { CheckoutStatus, CreditPackPicker } from "./CreditPackPicker.js";
import { studioArtUrl } from "./studio-art.js";
import { useCreditPacks } from "./use-credit-packs.js";
import type { OpenBuyCreditsOptions } from "./use-studio-credits.js";

/**
 * A quick top-up for someone who is short of credits in the middle of something. It stays a dialog so
 * that work is still there afterwards; everything else about credits is on `CreditsPage`.
 */
export function BuyCreditsDialog({
  api,
  balance,
  kindCosts,
  options,
  lastBillingEvent,
  checkoutPending,
  onClose,
  onCheckoutLaunched,
  onRefreshCredits,
  onGetHelp,
}: {
  readonly api: ControlCenterApi;
  readonly balance: number;
  readonly kindCosts: StudioKindCosts;
  /** Null when closed. */
  readonly options: OpenBuyCreditsOptions | null;
  readonly lastBillingEvent: StudioBillingLinkEvent | null;
  readonly checkoutPending: boolean;
  readonly onClose: () => void;
  readonly onCheckoutLaunched: () => void;
  readonly onRefreshCredits: () => Promise<number | null>;
  readonly onGetHelp: () => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const introId = useId();
  const isOpen = options !== null;
  const packs = useCreditPacks({ api, active: isOpen, onCheckoutLaunched });
  const need = options?.need ?? null;
  const canResume = need !== null && lastBillingEvent?.status === "paid" && balance >= need;

  function resume(): void {
    onClose();
    options?.onResume(balance);
  }

  return (
    <AccessibleDialog
      isOpen={isOpen}
      onClose={onClose}
      titleId={titleId}
      descriptionId={introId}
      isBusy={packs.openingId !== null}
      className="cc-dialog cc-credits-dialog"
    >
      <div className="cc-credits-dialog-head">
        <img src={studioArtUrl("cat-coin.webp")} alt="" draggable={false} />
        <div>
          <h2 id={titleId}>
            {canResume
              ? t("cc.credits.buy.added", { count: lastBillingEvent.purchased ?? 0 })
              : t("cc.credits.buy.shortTitle")}
          </h2>
          <p id={introId}>
            {canResume
              ? t("cc.credits.buy.newBalance", { balance })
              : t("cc.credits.buy.shortIntro", { need: need ?? 0, have: balance })}
          </p>
        </div>
        <button type="button" className="cc-icon-button" aria-label={t("cc.credits.buy.close")} onClick={onClose}>
          <IconX size={16} />
        </button>
      </div>

      {canResume ? (
        <div className="cc-dialog-footer">
          <Button onClick={resume}>{options?.resumeLabel}</Button>
        </div>
      ) : (
        <>
          <CheckoutStatus
            event={lastBillingEvent}
            pending={checkoutPending}
            balance={balance}
            onRefresh={onRefreshCredits}
          />
          <CreditPackPicker state={packs} balance={balance} need={need} kindCosts={kindCosts} />
          <div className="cc-credits-terms">
            <span>{t("cc.credits.buy.terms")}</span>
            <button type="button" className="cc-link-button" onClick={onGetHelp}>
              {t("cc.support.needHelp")}
            </button>
          </div>
        </>
      )}
    </AccessibleDialog>
  );
}
