import React, { useId, useState } from "react";
import { IconCheck, IconExternalLink, IconLock, IconRefresh } from "@tabler/icons-react";

import {
  studioPetPrice,
  type StudioBillingLinkEvent,
  type StudioCreditPack,
  type StudioKindCosts,
} from "../../../studio/studio-billing-contract.js";
import { Button } from "../components/ui/Button.js";
import { TileSkeletons } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import { LoadFailed, PageNotice } from "../shell/page-kit.js";
import {
  estimatePetsForPack,
  findBestValuePackId,
  formatMinorCurrency,
  packSavingPercent,
  recommendCreditPack,
} from "./buy-credits-helpers.js";
import { PetGang } from "./PetGang.js";
import { studioArtUrl } from "./studio-art.js";
import type { CreditPacksState } from "./use-credit-packs.js";

/** The scene color behind each pack's pets, from the smallest pack up. */
const packTones = ["mint", "sky", "lilac"] as const;

/** Pick a pack, then pay for it. The pack that fits what the user needs is picked at first. */
export function CreditPackPicker({ state, balance, need, kindCosts }: {
  readonly state: CreditPacksState;
  /** Null while unknown. */
  readonly balance: number | null;
  /** What the user is trying to pay for; null when just topping up. */
  readonly need: number | null;
  readonly kindCosts: StudioKindCosts;
}) {
  const { t, locale } = useI18n();
  const groupName = useId();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const { packs, loadError } = state;

  if (loadError) {
    return <LoadFailed message={loadError} onRetry={state.reload} />;
  }
  if (packs === null) {
    return <TileSkeletons count={3} className="cc-credit-packs" label={t("cc.credits.buy.loading")} />;
  }

  const recommendedId = recommendCreditPack(packs, balance ?? 0, need);
  const selected = packs.find((pack) => pack.id === pickedId) ?? packs.find((pack) => pack.id === recommendedId);
  if (!selected) {
    return <PageNotice tone="info">{t("cc.credits.buy.unavailable")}</PageNotice>;
  }

  const bestValueId = findBestValuePackId(packs);
  const petCost = studioPetPrice(kindCosts.classic);
  const opening = state.openingId !== null;
  return (
    <>
      <div className="cc-credit-packs" role="radiogroup" aria-label={t("cc.credits.buy.title")}>
        {packs.map((pack, index) => (
          <CreditPackCard
            key={pack.id}
            pack={pack}
            groupName={groupName}
            tone={packTones[index % packTones.length] ?? packTones[0]}
            petCost={petCost}
            savingPercent={packSavingPercent(pack, packs)}
            bestValue={pack.id === bestValueId}
            selected={pack.id === selected.id}
            disabled={opening}
            onSelect={() => setPickedId(pack.id)}
          />
        ))}
      </div>
      <div className="cc-credits-pay">
        <p>
          <IconLock size={16} aria-hidden="true" />
          {t("cc.credits.buy.secure")}
        </p>
        <Button disabled={opening} onClick={() => void state.buy(selected.id)}>
          {opening
            ? t("cc.credits.buy.opening")
            : t("cc.credits.buy.pay", { price: formatMinorCurrency(selected.amount, selected.currency, locale) })}
        </Button>
      </div>
      {state.checkoutError && <PageNotice tone="error">{state.checkoutError}</PageNotice>}
      {kindCosts.motion && kindCosts.pixel && (
        <p className="cc-credits-format">
          {t("cc.credits.buy.otherKinds", {
            motion: studioPetPrice(kindCosts.motion),
            pixel: studioPetPrice(kindCosts.pixel),
          })}
        </p>
      )}
    </>
  );
}

/** A pack shows the pets it is good for: those, not coins, are what someone is buying. */
function CreditPackCard({ pack, groupName, tone, petCost, savingPercent, bestValue, selected, disabled, onSelect }: {
  readonly pack: StudioCreditPack;
  readonly groupName: string;
  readonly tone: (typeof packTones)[number];
  readonly petCost: number;
  readonly savingPercent: number;
  readonly bestValue: boolean;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly onSelect: () => void;
}) {
  const { t, locale } = useI18n();
  const pets = estimatePetsForPack(pack.credits, petCost) ?? 1;

  return (
    <label className="cc-credit-pack" data-pet-tone={tone}>
      <input
        type="radio"
        className="sr-only"
        name={groupName}
        checked={selected}
        disabled={disabled}
        onChange={onSelect}
      />
      <PetGang count={pets} />
      {bestValue && <span className="cc-credit-pack-best">{t("cc.credits.buy.bestValue")}</span>}
      {selected && (
        <span className="cc-credit-pack-mark" aria-hidden="true">
          <IconCheck size={14} />
        </span>
      )}
      <span className="cc-credit-pack-copy">
        <span className="cc-credit-pack-offer">
          <strong>
            <img src={studioArtUrl("coin.webp")} alt="" width={20} height={20} draggable={false} />
            {t("cc.credits.pill", { count: pack.credits })}
          </strong>
          <strong>{formatMinorCurrency(pack.amount, pack.currency, locale)}</strong>
        </span>
        <span className="cc-credit-pack-worth">
          <span>{t("cc.credits.buy.petsEstimate", { count: pets })}</span>
          {savingPercent > 0 && <b>{t("cc.credits.buy.save", { percent: savingPercent })}</b>}
        </span>
      </span>
    </label>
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
