import { useCallback, useEffect, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioCreditPack } from "../../../studio/studio-billing-contract.js";

export interface CreditPacksState {
  /** Null until they have loaded. */
  readonly packs: readonly StudioCreditPack[] | null;
  readonly loadError: string | null;
  /** The pack whose checkout is being opened. */
  readonly openingId: string | null;
  readonly checkoutError: string | null;
  readonly reload: () => void;
  readonly buy: (packId: string) => Promise<void>;
}

/** The credit packs on sale, and opening the checkout for one in the browser. */
export function useCreditPacks({ api, active, onCheckoutLaunched }: {
  readonly api: ControlCenterApi;
  /** Packs load each time this turns true, so prices are never old ones. */
  readonly active: boolean;
  readonly onCheckoutLaunched: () => void;
}): CreditPacksState {
  const [packs, setPacks] = useState<readonly StudioCreditPack[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setLoadError(null);
    setCheckoutError(null);
    void api.getStudioBillingPacks()
      .then((result) => {
        if (cancelled) return;
        if (!result.ok) {
          setLoadError(result.message);
          return;
        }
        setPacks(result.data.enabled ? result.data.packs : []);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(String((error as Error)?.message ?? error));
      });
    return () => {
      cancelled = true;
    };
  }, [api, active, attempt]);

  const buy = useCallback(async (packId: string) => {
    setOpeningId(packId);
    setCheckoutError(null);
    try {
      const result = await api.startStudioBillingCheckout(packId);
      if (!result.ok) {
        setCheckoutError(result.message);
        return;
      }
      onCheckoutLaunched();
    } catch (error) {
      setCheckoutError(String((error as Error)?.message ?? error));
    } finally {
      setOpeningId(null);
    }
  }, [api, onCheckoutLaunched]);

  return {
    packs,
    loadError,
    openingId,
    checkoutError,
    reload: () => setAttempt((current) => current + 1),
    buy,
  };
}
