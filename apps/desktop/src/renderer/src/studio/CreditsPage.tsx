import React, { useCallback, useEffect, useRef, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type {
  StudioActionCosts,
  StudioBillingLinkEvent,
  StudioCreditPurchase,
  StudioProjectSummary,
} from "../../../studio/studio-billing-contract.js";
import { Button } from "../components/ui/Button.js";
import { LinkTile, LinkTiles } from "../components/ui/LinkTile.js";
import { PawTrail } from "../components/ui/Loading.js";
import { useI18n } from "../i18n.js";
import { IllustratedEmpty, LoadFailed, PageHeader, PageNotice } from "../shell/page-kit.js";
import { formatMinorCurrency } from "./buy-credits-helpers.js";
import { CreditCost } from "./CreditCost.js";
import { CheckoutStatus, CreditPackPicker } from "./CreditPackPicker.js";
import { EarnCredits } from "./EarnCredits.js";
import { FriendInvite } from "./FriendInvite.js";
import { studioArtUrl } from "./studio-art.js";
import { useCreditPacks } from "./use-credit-packs.js";
import { useEarn } from "./use-earn.js";

/** The user's credits: how many they have, what they pay for, buying or earning more, and past purchases. */
export function CreditsPage({
  api,
  sessionLoaded,
  signedIn,
  balance,
  balanceError,
  costs,
  lastBillingEvent,
  checkoutPending,
  projects,
  onCheckoutLaunched,
  onRefreshCredits,
  onDismissBillingEvent,
  onOpenStudio,
  onOpenChallenge,
  onOpenChallenges,
  onBuildPlugin,
  onOpenCreators,
  onGetHelp,
  onSignIn,
}: {
  readonly api: ControlCenterApi;
  readonly sessionLoaded: boolean;
  readonly signedIn: boolean;
  /** Null while unknown. */
  readonly balance: number | null;
  readonly balanceError: string | null;
  readonly costs: StudioActionCosts;
  readonly lastBillingEvent: StudioBillingLinkEvent | null;
  readonly checkoutPending: boolean;
  /** The user's own Studio pets. */
  readonly projects: readonly StudioProjectSummary[];
  readonly onCheckoutLaunched: () => void;
  readonly onRefreshCredits: () => Promise<number | null>;
  readonly onDismissBillingEvent: () => void;
  readonly onOpenStudio: () => void;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onOpenChallenges: () => void;
  readonly onBuildPlugin: () => void;
  readonly onOpenCreators: () => void;
  readonly onGetHelp: () => void;
  readonly onSignIn: () => void;
}) {
  const { t } = useI18n();
  const packs = useCreditPacks({ api, active: signedIn, onCheckoutLaunched });
  const justPaid = lastBillingEvent?.status === "paid";
  const earn = useEarn({ api, active: signedIn, refreshKey: justPaid });

  // This page already said how the purchase went; Studio must not say it again.
  useEffect(() => onDismissBillingEvent, [onDismissBillingEvent]);

  if (sessionLoaded && !signedIn) {
    return (
      <div className="cc-page cc-credits-page">
        <PageHeader title={t("cc.credits.page.title")} description={t("cc.credits.page.subtitle")} />
        <IllustratedEmpty
          art="empty-community"
          title={t("cc.credits.page.signIn")}
          actions={<Button onClick={onSignIn}>{t("cc.account.signIn")}</Button>}
        />
      </div>
    );
  }

  return (
    <div className="cc-page cc-credits-page">
      <PageHeader title={t("cc.credits.page.title")} description={t("cc.credits.page.subtitle")} />
      {balanceError && (
        <PageNotice
          tone="error"
          action={(
            <Button variant="secondary" size="compact" onClick={() => void onRefreshCredits()}>
              {t("common.retry")}
            </Button>
          )}
        >
          {balanceError}
        </PageNotice>
      )}
      <Balance balance={balance} costs={costs} />

      <section className="cc-credits-section">
        <div className="cc-credits-section-head">
          <h2>{t("cc.credits.buy.title")}</h2>
          <p>{t("cc.credits.buy.terms")}</p>
        </div>
        <CheckoutStatus
          event={lastBillingEvent}
          pending={checkoutPending}
          balance={balance}
          onRefresh={onRefreshCredits}
        />
        <CreditPackPicker state={packs} balance={balance} need={null} costs={costs} />
        <FriendInvite state={earn} />
      </section>

      <EarnCredits
        api={api}
        state={earn}
        projects={projects}
        onOpenStudio={onOpenStudio}
        onOpenChallenge={onOpenChallenge}
        onOpenChallenges={onOpenChallenges}
        onBuildPlugin={onBuildPlugin}
      />

      <LinkTiles>
        <LinkTile
          art="creators/brands.webp"
          tone="peach"
          title={t("cc.creators.entry.title")}
          body={t("cc.creators.entry.body")}
          action={t("cc.creators.entry.action")}
          onClick={onOpenCreators}
        />
        <LinkTile
          art="illustrations/empty-feedback.webp"
          tone="mint"
          title={t("cc.support.needHelp")}
          body={t("cc.credits.help.body")}
          action={t("cc.support.entry.action")}
          onClick={onGetHelp}
        />
      </LinkTiles>

      {signedIn && <PurchaseHistory api={api} paid={justPaid} />}
    </div>
  );
}

function Balance({ balance, costs }: { readonly balance: number | null; readonly costs: StudioActionCosts }) {
  const { t } = useI18n();
  const petCost = costs.look + costs.animate;
  const pets = balance === null ? 0 : Math.floor(balance / petCost);

  return (
    <section className="cc-credits-balance">
      <img src={studioArtUrl("cat-coin.webp")} alt="" draggable={false} />
      <div>
        <strong>{balance === null ? "…" : t("cc.credits.pill", { count: balance })}</strong>
        <p>
          {pets >= 2
            ? t("cc.credits.page.enough", { count: pets })
            : t("cc.credits.page.onePet", { cost: petCost })}
        </p>
      </div>
      <ul>
        <li>{t("cc.studio.price.look")}<CreditCost amount={costs.look} /></li>
        <li>{t("cc.studio.price.animate")}<CreditCost amount={costs.animate} /></li>
        <li>{t("cc.studio.price.refund")}</li>
      </ul>
    </section>
  );
}

function PurchaseHistory({ api, paid }: {
  readonly api: ControlCenterApi;
  /** Turns true when a purchase came through, which is then in the list too. */
  readonly paid: boolean;
}) {
  const { t, locale } = useI18n();
  const [purchases, setPurchases] = useState<readonly StudioCreditPurchase[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    const result = await api.getStudioBillingPurchases();
    if (requestId !== requestRef.current) return;
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setError(null);
    setPurchases(result.data);
  }, [api]);

  useEffect(() => {
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [load, paid]);

  function renderPurchases(): React.ReactNode {
    if (purchases === null) {
      return error
        ? <LoadFailed message={error} onRetry={() => void load()} />
        : <PawTrail label={t("cc.credits.buy.loading")} />;
    }
    if (purchases.length === 0) {
      return <p className="cc-credits-none">{t("cc.credits.history.empty")}</p>;
    }
    const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
    return (
      <ul className="cc-credits-history">
        {purchases.map((purchase, index) => (
          <li key={`${purchase.createdAt}-${index}`}>
            <strong>{t("cc.credits.pill", { count: purchase.credits })}</strong>
            <span>{dateFormat.format(purchase.createdAt * 1000)}</span>
            <span>{formatMinorCurrency(purchase.amount, purchase.currency, locale)}</span>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section className="cc-credits-section">
      <h2>{t("cc.credits.history.title")}</h2>
      {renderPurchases()}
    </section>
  );
}
