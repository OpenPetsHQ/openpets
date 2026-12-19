import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  IconArrowRight,
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconExternalLink,
  IconRefresh,
  IconX,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type {
  StudioActionCosts,
  StudioBillingLinkEvent,
  StudioCreditPack,
  StudioCreditPurchase,
} from "../../../studio/studio-billing-contract.js";
import { AccessibleDialog } from "../components/ui/AccessibleDialog.js";
import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";
import {
  estimatePetsForPack,
  findBestValuePackId,
  formatMinorCurrency,
  selectDefaultCreditPack,
} from "./buy-credits-helpers.js";
import { creditPackCoinArt, studioArtUrl } from "./studio-art.js";
import type { OpenBuyCreditsOptions } from "./use-studio-credits.js";

export function BuyCreditsDialog({
  isOpen,
  api,
  balance,
  costs,
  options,
  lastBillingEvent,
  checkoutPending,
  onClose,
  onCheckoutLaunched,
  onRefreshCredits,
}: {
  readonly isOpen: boolean;
  readonly api: ControlCenterApi;
  readonly balance: number;
  readonly costs: StudioActionCosts;
  readonly options: OpenBuyCreditsOptions;
  readonly lastBillingEvent: StudioBillingLinkEvent | null;
  readonly checkoutPending: boolean;
  readonly onClose: () => void;
  readonly onCheckoutLaunched: () => void;
  readonly onRefreshCredits: () => Promise<number | null>;
}) {
  const { t, locale } = useI18n();
  const titleId = useId();
  const descId = useId();

  const [packs, setPacks] = useState<readonly StudioCreditPack[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [buying, setBuying] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [purchases, setPurchases] = useState<readonly StudioCreditPurchase[] | null>(null);
  const purchasesGenRef = useRef(0);

  const resetPurchases = useCallback(() => {
    purchasesGenRef.current += 1;
    setPurchases(null);
    setHistoryOpen(false);
  }, []);

  useEffect(() => {
    return api.onStudioSessionChanged(() => {
      resetPurchases();
    });
  }, [api, resetPurchases]);

  const need = options.need ?? null;
  const isShort = need !== null && need > balance;
  const fullPetCost = costs.look + costs.animate;
  const bestValueId = useMemo(() => findBestValuePackId(packs), [packs]);
  const selectedPack = useMemo(
    () => packs.find((pack) => pack.id === selectedId) ?? null,
    [packs, selectedId],
  );

  useEffect(() => {
    if (!isOpen) {
      setError(null);
      setBuying(false);
      resetPurchases();
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void api.getStudioBillingPacks()
      .then((result) => {
        if (cancelled) return;
        if (!result.ok) {
          setEnabled(false);
          setError(result.message);
          return;
        }
        setEnabled(result.data.enabled && result.data.packs.length > 0);
        setPacks(result.data.packs);
        setSelectedId(selectDefaultCreditPack(result.data.packs, balance, need));
      })
      .catch((err) => {
        if (!cancelled) {
          setEnabled(false);
          setError(String((err as Error)?.message ?? err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, api, balance, need]);

  const loadPurchases = useCallback(async () => {
    const requestId = purchasesGenRef.current + 1;
    purchasesGenRef.current = requestId;
    const result = await api.getStudioBillingPurchases().catch(() => null);
    if (requestId !== purchasesGenRef.current) {
      return;
    }
    if (result && result.ok) {
      setPurchases(result.data);
    } else {
      setPurchases([]);
    }
  }, [api]);

  const handleToggleHistory = () => {
    const next = !historyOpen;
    setHistoryOpen(next);
    if (next && purchases === null) {
      void loadPurchases();
    }
  };

  const handleBuy = async () => {
    if (!selectedPack || buying) return;
    setBuying(true);
    setError(null);
    try {
      const result = await api.startStudioBillingCheckout(selectedPack.id);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      onCheckoutLaunched();
    } catch (err) {
      setError(String((err as Error)?.message ?? err));
    } finally {
      setBuying(false);
    }
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshCredits();
      if (historyOpen) {
        await loadPurchases();
      }
    } finally {
      setRefreshing(false);
    }
  };

  const canResume = Boolean(
    options.onResume
    && lastBillingEvent?.status === "paid"
    && (need === null || balance >= need),
  );

  return (
    <AccessibleDialog
      isOpen={isOpen}
      onClose={onClose}
      titleId={titleId}
      descriptionId={descId}
      isBusy={buying}
      className="cc-studio-modal"
    >
      <div className="cc-studio-modal-hero is-warm">
        <div className="cc-studio-modal-hero-art">
          <div className="cc-studio-glow is-warm" aria-hidden="true" />
          <img
            src={studioArtUrl("cat-coin.webp")}
            alt=""
            width={72}
            height={60}
            draggable={false}
          />
        </div>
        <div className="cc-studio-modal-hero-copy">
          <h2 id={titleId}>
            {isShort ? t("cc.credits.buy.shortTitle") : t("cc.credits.buy.title")}
          </h2>
          <p id={descId} className="cc-studio-modal-intro">
            {isShort
              ? t("cc.credits.buy.shortIntro", { need, have: balance })
              : t("cc.credits.buy.intro", { balance, petCost: fullPetCost })}
          </p>
        </div>
        <button
          type="button"
          className="cc-icon-button cc-studio-modal-close"
          aria-label={t("cc.credits.buy.close")}
          onClick={onClose}
        >
          <IconX size={16} />
        </button>
      </div>

      {lastBillingEvent?.status === "paid" && (
        <div className="cc-studio-callout is-success" role="status">
          <IconCheck size={16} aria-hidden="true" />
          <div>
            <strong>
              {t("cc.credits.buy.added", { count: lastBillingEvent.purchased ?? 0 })}
            </strong>
            <span>{t("cc.credits.buy.newBalance", { balance })}</span>
          </div>
          {canResume && (
            <Button
              variant="primary"
              size="compact"
              onClick={() => {
                onClose();
                options.onResume?.(balance);
              }}
            >
              {options.resumeLabel ?? t("cc.credits.buy.resume")}
            </Button>
          )}
        </div>
      )}

      {lastBillingEvent?.status === "pending" && (
        <div className="cc-studio-callout" role="status">
          <IconRefresh size={16} aria-hidden="true" />
          <span>{t("cc.credits.buy.pending")}</span>
        </div>
      )}

      {lastBillingEvent?.status === "cancelled" && (
        <div className="cc-studio-callout" role="status">
          <span>{t("cc.credits.buy.cancelled")}</span>
        </div>
      )}

      {lastBillingEvent?.status === "error" && lastBillingEvent.message && (
        <div className="cc-studio-callout is-error" role="alert">
          <span>{lastBillingEvent.message}</span>
        </div>
      )}

      {checkoutPending && lastBillingEvent?.status !== "paid" && (
        <div className="cc-studio-callout" role="status">
          <IconExternalLink size={16} aria-hidden="true" />
          <span>{t("cc.credits.buy.waiting")}</span>
          <Button
            variant="secondary"
            size="compact"
            icon={<IconRefresh size={14} />}
            disabled={refreshing}
            onClick={() => void handleManualRefresh()}
          >
            {t("cc.credits.buy.refresh")}
          </Button>
        </div>
      )}

      {error && (
        <div className="cc-studio-callout is-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {loading && packs.length === 0 ? (
        <div className="cc-credit-pack-grid" aria-busy="true" aria-label={t("cc.credits.buy.loading")}>
          <div className="cc-studio-skeleton-card" />
          <div className="cc-studio-skeleton-card" />
          <div className="cc-studio-skeleton-card" />
        </div>
      ) : !enabled ? (
        <div className="cc-studio-empty-inline">{t("cc.credits.buy.unavailable")}</div>
      ) : (
        <div className="cc-credit-pack-grid" role="radiogroup" aria-label={t("cc.credits.buy.title")}>
          {packs.map((pack, index) => {
            const isSelected = pack.id === selectedId;
            const isBest = pack.id === bestValueId;
            const estPets = estimatePetsForPack(pack.credits, fullPetCost);
            return (
              <button
                key={pack.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                className={`cc-credit-pack ${isSelected ? "is-selected" : ""}`}
                onClick={() => setSelectedId(pack.id)}
              >
                {isBest && (
                  <span className="cc-credit-pack-badge">{t("cc.credits.buy.bestValue")}</span>
                )}
                <strong className="cc-credit-pack-count">
                  {t("cc.credits.pill", { count: pack.credits })}
                </strong>
                <div className="cc-credit-pack-art">
                  <div className="cc-studio-glow is-warm" aria-hidden="true" />
                  <img
                    src={creditPackCoinArt(index, packs.length)}
                    alt=""
                    width={96}
                    height={64}
                    draggable={false}
                  />
                </div>
                <span className="cc-credit-pack-price">
                  {formatMinorCurrency(pack.amount, pack.currency, locale)}
                </span>
                {estPets !== null && (
                  <span className="cc-credit-pack-sub">
                    {t("cc.credits.buy.petsEstimate", { count: estPets })}
                  </span>
                )}
                <span className="cc-credit-pack-unit">
                  {t("cc.credits.buy.perCredit", {
                    price: formatMinorCurrency(pack.amount / pack.credits, pack.currency, locale),
                  })}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="cc-studio-cost-note">
        <img
          src={studioArtUrl("coin.webp")}
          alt=""
          width={16}
          height={16}
          className="cc-coin-icon"
          draggable={false}
        />
        <span>
          {t("cc.credits.buy.breakdown", {
            look: costs.look,
            animate: costs.animate,
            total: fullPetCost,
          })}
        </span>
      </div>

      <button
        type="button"
        className="cc-studio-earn-strip"
        onClick={() => void api.openStudioProjectWeb("earn")}
      >
        <img
          src={studioArtUrl("coin.webp")}
          alt=""
          width={18}
          height={18}
          className="cc-coin-icon is-lg"
          draggable={false}
        />
        <span>{t("cc.credits.buy.earnFree")}</span>
        <IconArrowRight size={15} aria-hidden="true" />
      </button>

      <div className="cc-studio-modal-actions">
        <span className="cc-spacer" />
        <Button variant="secondary" onClick={onClose}>
          {t("cc.credits.buy.close")}
        </Button>
        <Button
          variant="primary"
          icon={<IconExternalLink size={15} />}
          disabled={!enabled || !selectedPack || buying}
          onClick={() => void handleBuy()}
        >
          {buying
            ? t("cc.credits.buy.opening")
            : selectedPack
              ? t("cc.credits.buy.pay", {
                  price: formatMinorCurrency(selectedPack.amount, selectedPack.currency, locale),
                })
              : t("cc.credits.buy.title")}
        </Button>
      </div>

      <div className="cc-studio-history">
        <button
          type="button"
          className="cc-studio-history-toggle"
          aria-expanded={historyOpen}
          onClick={handleToggleHistory}
        >
          <span>{t("cc.credits.history.title")}</span>
          {historyOpen ? <IconChevronUp size={15} /> : <IconChevronDown size={15} />}
        </button>
        {historyOpen && (
          <div className="cc-studio-history-list">
            {purchases === null ? (
              <p className="cc-studio-muted">{t("cc.credits.buy.loading")}</p>
            ) : purchases.length === 0 ? (
              <p className="cc-studio-muted">{t("cc.credits.history.empty")}</p>
            ) : (
              purchases.map((purchase, idx) => (
                <div key={`${purchase.createdAt}-${idx}`} className="cc-studio-history-row">
                  <span className="cc-studio-history-credits">
                    <img
                      src={studioArtUrl("coin.webp")}
                      alt=""
                      width={14}
                      height={14}
                      className="cc-coin-icon is-sm"
                      draggable={false}
                    />
                    {t("cc.credits.pill", { count: purchase.credits })}
                  </span>
                  <span className="cc-studio-muted">
                    {new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
                      new Date(purchase.createdAt * 1000),
                    )}
                  </span>
                  <strong>{formatMinorCurrency(purchase.amount, purchase.currency, locale)}</strong>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </AccessibleDialog>
  );
}
