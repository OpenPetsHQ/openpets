import { useCallback, useEffect, useRef, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import {
  defaultStudioKindCosts,
  type StudioKindCosts,
  type StudioBillingLinkEvent,
} from "../../../studio/studio-billing-contract.js";

const pendingCheckoutTtlMs = 15 * 60 * 1000;
const focusRefreshCooldownMs = 2_000;
/** The user's clock and Studio's may disagree a little about when a purchase happened. */
const purchaseClockSlackMs = 5 * 60 * 1000;

/** What the user was paying for when their credits ran short, and how to go on with it. */
export interface OpenBuyCreditsOptions {
  readonly need: number;
  readonly resumeLabel: string;
  readonly onResume: (latestBalance: number) => void;
}

interface PendingCheckoutState {
  readonly startedAt: number;
  readonly baselineBalance: number;
}

/**
 * Owns Studio credit balance/costs hydration, Buy Credits modal state,
 * shortfall resume callbacks, and resilient post-checkout focus refresh.
 */
export function useStudioCredits(api: ControlCenterApi) {
  const [signedIn, setSignedIn] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [balance, setBalance] = useState(0);
  const [kindCosts, setKindCosts] = useState<StudioKindCosts>(defaultStudioKindCosts);
  const [creditsError, setCreditsError] = useState<string | null>(null);
  const [buyOptions, setBuyOptions] = useState<OpenBuyCreditsOptions | null>(null);
  const [lastBillingEvent, setLastBillingEvent] = useState<StudioBillingLinkEvent | null>(null);
  const [checkoutPending, setCheckoutPending] = useState(false);

  const pendingCheckoutRef = useRef<PendingCheckoutState | null>(null);
  const lastFocusRefreshRef = useRef(0);
  const balanceRef = useRef(0);
  const creditsErrorRef = useRef<string | null>(null);
  const requestGenRef = useRef(0);

  const setCreditsErrorSynced = useCallback((next: string | null) => {
    creditsErrorRef.current = next;
    setCreditsError(next);
  }, []);

  const clearPendingCheckout = useCallback(() => {
    pendingCheckoutRef.current = null;
    setCheckoutPending(false);
  }, []);

  const syncSignedInFromSession = useCallback(async (requestId: number): Promise<boolean | null> => {
    const session = await api.getStudioSession(false).catch(() => null);
    if (!session || requestId !== requestGenRef.current) {
      return null;
    }
    setSignedIn(session.signedIn);
    if (!session.signedIn) {
      setBalance(0);
      balanceRef.current = 0;
      setCreditsErrorSynced(null);
      clearPendingCheckout();
    }
    return session.signedIn;
  }, [api, clearPendingCheckout, setCreditsErrorSynced]);

  /**
   * The balance also grows when a failed drawing is refunded, so a checkout only
   * counts as paid once the purchase itself shows up.
   */
  const confirmPendingPurchase = useCallback(async (pending: PendingCheckoutState): Promise<void> => {
    const result = await api.getStudioBillingPurchases().catch(() => null);
    if (!result?.ok || pendingCheckoutRef.current !== pending) {
      return;
    }
    const purchase = result.data.find(
      (item) => item.createdAt * 1000 >= pending.startedAt - purchaseClockSlackMs,
    );
    if (!purchase) {
      return;
    }
    clearPendingCheckout();
    setLastBillingEvent({
      status: "paid",
      purchased: purchase.credits,
      balance: balanceRef.current,
    });
  }, [api, clearPendingCheckout]);

  const refreshCredits = useCallback(async (): Promise<number | null> => {
    const requestId = requestGenRef.current + 1;
    requestGenRef.current = requestId;
    try {
      const result = await api.getStudioCredits();
      if (requestId !== requestGenRef.current) {
        return null;
      }
      if (!result.ok) {
        const sessionSignedIn = await syncSignedInFromSession(requestId);
        if (requestId !== requestGenRef.current) {
          return null;
        }
        if (sessionSignedIn !== false) {
          setCreditsErrorSynced(result.message);
        }
        setLoaded(true);
        return null;
      }
      if (!result.data.signedIn) {
        setSignedIn(false);
        setBalance(0);
        balanceRef.current = 0;
        setCreditsErrorSynced(null);
        clearPendingCheckout();
        setLoaded(true);
        return 0;
      }
      const nextBalance = result.data.credits.balance;
      const pending = pendingCheckoutRef.current;
      setSignedIn(true);
      setBalance(nextBalance);
      balanceRef.current = nextBalance;
      if (pending && nextBalance > pending.baselineBalance) {
        void confirmPendingPurchase(pending);
      }
      setKindCosts(result.data.kindCosts);
      setCreditsErrorSynced(null);
      setLoaded(true);
      return nextBalance;
    } catch (err) {
      if (requestId === requestGenRef.current) {
        const sessionSignedIn = await syncSignedInFromSession(requestId);
        if (requestId === requestGenRef.current) {
          if (sessionSignedIn !== false) {
            setCreditsErrorSynced(String((err as Error)?.message ?? err));
          }
          setLoaded(true);
        }
      }
      return null;
    }
  }, [api, clearPendingCheckout, confirmPendingPurchase, setCreditsErrorSynced, syncSignedInFromSession]);

  const markCheckoutLaunched = useCallback(() => {
    pendingCheckoutRef.current = {
      startedAt: Date.now(),
      baselineBalance: balanceRef.current,
    };
    setCheckoutPending(true);
    setLastBillingEvent(null);
  }, []);

  const openBuyCredits = useCallback((options: OpenBuyCreditsOptions) => {
    setBuyOptions(options);
    setLastBillingEvent(null);
  }, []);

  const closeBuyCredits = useCallback(() => {
    setBuyOptions(null);
  }, []);

  const dismissBillingEvent = useCallback(() => {
    setLastBillingEvent(null);
  }, []);

  useEffect(() => {
    const applyBillingEvent = (event: StudioBillingLinkEvent) => {
      setLastBillingEvent(event);
      if (event.status === "paid" || event.status === "cancelled" || event.status === "error") {
        clearPendingCheckout();
      }
      if (typeof event.balance === "number") {
        setBalance(event.balance);
        balanceRef.current = event.balance;
      }
      if (event.status === "paid") {
        void refreshCredits();
      }
    };

    let active = true;
    let sessionEpoch = 0;
    void refreshCredits();
    void api.consumeStudioBillingResult()
      .then((pending) => {
        if (active && sessionEpoch === 0 && pending) {
          applyBillingEvent(pending);
        }
      })
      .catch(() => undefined);

    const unsubSession = api.onStudioSessionChanged(() => {
      sessionEpoch += 1;
      clearPendingCheckout();
      setLastBillingEvent(null);
      setCreditsErrorSynced(null);
      void refreshCredits();
    });
    const unsubCredits = api.onStudioCreditsChanged(() => {
      void refreshCredits();
    });
    const unsubBilling = api.onStudioBillingResult(applyBillingEvent);

    const retryIfNeeded = () => {
      const pending = pendingCheckoutRef.current;
      const hasWalletError = creditsErrorRef.current !== null;
      if (!pending && !hasWalletError) {
        return;
      }
      const now = Date.now();
      if (pending && now - pending.startedAt > pendingCheckoutTtlMs) {
        clearPendingCheckout();
        if (!hasWalletError) {
          return;
        }
      }
      if (now - lastFocusRefreshRef.current < focusRefreshCooldownMs) {
        return;
      }
      lastFocusRefreshRef.current = now;
      void refreshCredits();
    };
    window.addEventListener("focus", retryIfNeeded);
    window.addEventListener("online", retryIfNeeded);
    return () => {
      active = false;
      unsubSession();
      unsubCredits();
      unsubBilling();
      window.removeEventListener("focus", retryIfNeeded);
      window.removeEventListener("online", retryIfNeeded);
    };
  }, [api, clearPendingCheckout, refreshCredits, setCreditsErrorSynced]);

  return {
    signedIn,
    loaded,
    balance,
    kindCosts,
    creditsError,
    buyOptions,
    lastBillingEvent,
    checkoutPending,
    refreshCredits,
    markCheckoutLaunched,
    openBuyCredits,
    closeBuyCredits,
    dismissBillingEvent,
  };
}
