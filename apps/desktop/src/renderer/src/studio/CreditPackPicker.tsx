import React, { useState } from "react";
import { IconExternalLink, IconRefresh } from "@tabler/icons-react";

import type {
  StudioActionCosts,
  StudioBillingLinkEvent,
  StudioCreditPack,
} from "../../../studio/studio-billing-contract.js";
import { Button } from "../components/ui/Button.js";
import { TileSkeletons } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import { PetFormatBadge } from "../pets/PetFormatBadge.js";
import { LoadFailed, PageNotice } from "../shell/page-kit.js";
import {
  estimatePetsForPack,
  findBestValuePackId,
  formatMinorCurrency,
  packSavingPercent,
  recommendCreditPack,
} from "./buy-credits-helpers.js";
import { PetGang } from "./PetGang.js";
import type { CreditPacksState } from "./use-credit-packs.js";

/** The scene color behind each pack's pets, from the smallest pack up. */
const packTones = ["mint", "sky", "lilac"] as const;

/** Credit packs, each with its own buy button. One stands out: the one that fits, else the best value. */
export function CreditPackPicker({ state, balance, need, costs }: {
  readonly state: CreditPacksState;
  /** Null while unknown. */
  readonly balance: number | null;
  /** What the user is trying to pay for; null when just topping up. */
  readonly need: number | null;
  readonly costs: StudioActionCosts;
}) {
  const { t } = useI18n();
  const { packs, loadError } = state;

  if (loadError) {
    return <LoadFailed message={loadError} onRetry={state.reload} />;
  }
  if (packs === null) {
    return <TileSkeletons count={3} className="cc-credit-packs" label={t("cc.credits.buy.loading")} />;
  }
  if (packs.length === 0) {
    return <PageNotice tone="info">{t("cc.credits.buy.unavailable")}</PageNotice>;
  }

  const recommendedId = recommendCreditPack(packs, balance ?? 0, need);
  const bestValueId = findBestValuePackId(packs);
  const petCost = costs.look + costs.animate;
  return (
    <>
      <ul className="cc-credit-packs">
        {packs.map((pack, index) => (
          <CreditPackCard
            key={pack.id}
            pack={pack}
            tone={packTones[index % packTones.length] ?? packTones[0]}
            petCost={petCost}
            savingPercent={packSavingPercent(pack, packs)}
            recommended={pack.id === recommendedId}
            bestValue={pack.id === bestValueId}
            opening={state.openingId === pack.id}
            disabled={state.openingId !== null}
            onBuy={() => void state.buy(pack.id)}
          />
        ))}
      </ul>
      <p className="cc-credits-format">
        <PetFormatBadge isMotion={false} />
        {t("cc.credits.buy.classicOnly")}
      </p>
      {state.checkoutError && <PageNotice tone="error">{state.checkoutError}</PageNotice>}
    </>
  );
}

/** A pack shows the pets it is good for: those, not coins, are what someone is buying. */
function CreditPackCard({ pack, tone, petCost, savingPercent, recommended, bestValue, opening, disabled, onBuy }: {
  readonly pack: StudioCreditPack;
  readonly tone: (typeof packTones)[number];
  readonly petCost: number;
  readonly savingPercent: number;
  readonly recommended: boolean;
  readonly bestValue: boolean;
  readonly opening: boolean;
  readonly disabled: boolean;
  readonly onBuy: () => void;
}) {
  const { t, locale } = useI18n();
  const pets = estimatePetsForPack(pack.credits, petCost) ?? 1;
  const price = formatMinorCurrency(pack.amount, pack.currency, locale);
  const pricePerPet = formatMinorCurrency((pack.amount / pack.credits) * petCost, pack.currency, locale);

  return (
    <li className={`cc-credit-pack ${recommended ? "is-recommended" : ""}`} data-pet-tone={tone}>
      <PetGang count={pets} />
      <div className="cc-credit-pack-tags">
        {bestValue && <span className="is-best">{t("cc.credits.buy.bestValue")}</span>}
        {savingPercent > 0 && <span>{t("cc.credits.buy.save", { percent: savingPercent })}</span>}
      </div>
      <div className="cc-credit-pack-copy">
        <strong>{t("cc.credits.pill", { count: pack.credits })}</strong>
        <span>{t("cc.credits.buy.petsEstimate", { count: pets })}</span>
        <small>{t("cc.credits.buy.perPet", { price: pricePerPet })}</small>
        <Button
          fullWidth
          disabled={disabled}
          ariaLabel={t("cc.credits.buy.packAction", { count: pack.credits, price })}
          onClick={onBuy}
        >
          {opening ? t("cc.credits.buy.opening") : t("cc.credits.buy.buyFor", { price })}
        </Button>
      </div>
    </li>
  );
}

/** Where a purchase stands once the checkout has opened in the browser. */
export function CheckoutStatus({ event, pending, balance, onRefresh }: {
  readonly event: StudioBillingLinkEvent | null;
  /** The checkout is open and nothing has come back from it yet. */
  readonly pending: boolean;
  readonly balance: number | null;
  readonly onRefresh: () => Promise<unknown>;
}) {
  const { t } = useI18n();
  const [refreshing, setRefreshing] = useState(false);

  async function refresh(): Promise<void> {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  }

  if (event?.status === "paid") {
    return (
      <PageNotice tone="success" title={t("cc.credits.buy.added", { count: event.purchased ?? 0 })}>
        {balance !== null && t("cc.credits.buy.newBalance", { balance })}
      </PageNotice>
    );
  }
  if (event?.status === "error") {
    return <PageNotice tone="error">{event.message ?? t("cc.credits.buy.unavailable")}</PageNotice>;
  }
  if (event?.status === "cancelled") {
    return <PageNotice tone="info">{t("cc.credits.buy.cancelled")}</PageNotice>;
  }
  if (event?.status !== "pending" && !pending) {
    return null;
  }
  return (
    <PageNotice
      tone="info"
      icon={<IconExternalLink />}
      action={(
        <Button
          variant="secondary"
          size="compact"
          icon={<IconRefresh size={14} />}
          disabled={refreshing}
          onClick={() => void refresh()}
        >
          {t("cc.credits.buy.refresh")}
        </Button>
      )}
    >
      {t(event?.status === "pending" ? "cc.credits.buy.pending" : "cc.credits.buy.waiting")}
    </PageNotice>
  );
}
