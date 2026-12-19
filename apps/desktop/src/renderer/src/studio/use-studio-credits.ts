import { useCallback, useEffect, useRef, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import {
  defaultStudioActionCosts,
  type StudioActionCosts,
  type StudioBillingLinkEvent,
} from "../../../studio/studio-billing-contract.js";

const pendingCheckoutTtlMs = 15 * 60 * 1000;
const focusRefreshCooldownMs = 2_000;

export interface OpenBuyCreditsOptions {
  readonly need?: number;
  readonly resumeLabel?: string;
  readonly onResume?: () => void;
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
  const [costs, setCosts] = useState<StudioActionCosts>(defaultStudioActionCosts);
  const [buyOpen, setBuyOpen] = useState(false);
  const [buyOptions, setBuyOptions] = useState<OpenBuyCreditsOptions>({});
  const [lastBillingEvent, setLastBillingEvent] = useState<StudioBillingLinkEvent | null>(null);
  const [checkoutPending, setCheckoutPending] = useState(false);

  const pendingCheckoutRef = useRef<PendingCheckoutState | null>(null);
  const lastFocusRefreshRef = useRef(0);
  const balanceRef = useRef(0);
  const requestGenRef = useRef(0);

  const clearPendingCheckout = useCallback(() => {
    pendingCheckoutRef.current = null;
    setCheckoutPending(false);
  }, []);

  const refreshCredits = useCallback(async (): Promise<number | null> => {
    const requestId = requestGenRef.current + 1;
    requestGenRef.current = requestId;
    try {
      const result = await api.getStudioCredits();
      if (requestId !== requestGenRef.current) {
        return null;
      }
      if (!result.ok) {
        setLoaded(true);
        return null;
      }
      if (!result.data.signedIn) {
        setSignedIn(false);
        setBalance(0);
        balanceRef.current = 0;
        clearPendingCheckout();
        setLoaded(true);
        return 0;
      }
      const nextBalance = result.data.credits.balance;
      const pending = pendingCheckoutRef.current;
      if (pending && nextBalance > pending.baselineBalance) {
        const added = nextBalance - pending.baselineBalance;
        clearPendingCheckout();
        setLastBillingEvent({
          status: "paid",
          purchased: added,
          balance: nextBalance,
        });
      }
      setSignedIn(true);
      setBalance(nextBalance);
      balanceRef.current = nextBalance;
      setCosts(result.data.costs);
      setLoaded(true);
      return nextBalance;
    } catch {
      if (requestId === requestGenRef.current) {
        setLoaded(true);
      }
      return null;
    }
  }, [api, clearPendingCheckout]);

  const markCheckoutLaunched = useCallback(() => {
    pendingCheckoutRef.current = {
      startedAt: Date.now(),
      baselineBalance: balanceRef.current,
    };
    setCheckoutPending(true);
    setLastBillingEvent(null);
  }, []);

  const openBuyCredits = useCallback((options: OpenBuyCreditsOptions = {}) => {
    setBuyOptions(options);
    setLastBillingEvent(null);
    setBuyOpen(true);
  }, []);

  const closeBuyCredits = useCallback(() => {
    setBuyOpen(false);
  }, []);

  useEffect(() => {
    void refreshCredits();
    const unsubSession = api.onStudioSessionChanged(() => {
      clearPendingCheckout();
      setLastBillingEvent(null);
      void refreshCredits();
    });
    const unsubCredits = api.onStudioCreditsChanged(() => {
      void refreshCredits();
    });
    const unsubBilling = api.onStudioBillingResult((event) => {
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
    });
    const handleFocus = () => {
      const pending = pendingCheckoutRef.current;
      if (!pending) {
        return;
      }
      const now = Date.now();
      if (now - pending.startedAt > pendingCheckoutTtlMs) {
        clearPendingCheckout();
        return;
      }
      if (now - lastFocusRefreshRef.current < focusRefreshCooldownMs) {
        return;
      }
      lastFocusRefreshRef.current = now;
      void refreshCredits();
    };
    window.addEventListener("focus", handleFocus);
    return () => {
      unsubSession();
      unsubCredits();
      unsubBilling();
      window.removeEventListener("focus", handleFocus);
    };
  }, [api, clearPendingCheckout, refreshCredits]);

  return {
    signedIn,
    loaded,
    balance,
    costs,
    buyOpen,
    buyOptions,
    lastBillingEvent,
    checkoutPending,
    refreshCredits,
    markCheckoutLaunched,
    openBuyCredits,
    closeBuyCredits,
  };
}
