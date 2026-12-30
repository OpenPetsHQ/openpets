import { useEffect, useRef, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import type { StudioResult } from "../../../studio/studio-contract.js";
import type { OpenBuyCreditsOptions } from "./use-studio-credits.js";

export interface StudioProjectAction {
  /** Names the running action, for the button that shows it. */
  readonly id: string;
  readonly send: () => Promise<StudioResult<StudioProjectSummary>>;
  readonly price?: {
    readonly amount: number;
    readonly resumeLabel: string;
  };
  /** Whether a pet fetched after an unclear answer shows that the action did go through. */
  readonly landed?: (latest: StudioProjectSummary) => boolean;
  readonly onDone?: (updated: StudioProjectSummary) => void;
}

/**
 * Runs one change to a Studio pet at a time. Paid ones ask for credits first,
 * and a request that got no clear answer is looked up instead of repeated, so
 * nobody pays twice for the same drawing.
 */
export function useProjectActions({ api, projectId, balance, onProjectUpdated, onOpenBuyCredits }: {
  readonly api: ControlCenterApi;
  readonly projectId: string;
  /** Null while unknown; Studio then decides whether it is enough. */
  readonly balance: number | null;
  readonly onProjectUpdated: (project: StudioProjectSummary) => void;
  readonly onOpenBuyCredits: (options: OpenBuyCreditsOptions) => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const finish = (action: StudioProjectAction, updated: StudioProjectSummary) => {
    onProjectUpdated(updated);
    if (mountedRef.current) {
      action.onDone?.(updated);
    }
  };

  const runWithBalance = async (action: StudioProjectAction, knownBalance: number | null): Promise<void> => {
    if (busyRef.current) return;
    const { price } = action;
    const buyThenRun = () => {
      if (!price) return;
      onOpenBuyCredits({
        need: price.amount,
        resumeLabel: price.resumeLabel,
        onResume: (latestBalance) => void runWithBalance(action, latestBalance),
      });
    };
    if (price && knownBalance !== null && knownBalance < price.amount) {
      buyThenRun();
      return;
    }

    busyRef.current = true;
    setBusyId(action.id);
    setError(null);
    try {
      const result = await action.send();
      if (result.ok) {
        finish(action, result.data);
        return;
      }
      if (result.kind === "insufficient_credits" && price) {
        buyThenRun();
        return;
      }
      if (result.kind === "offline" || result.kind === "conflict") {
        const latest = await api.getStudioProject(projectId);
        if (latest.ok && action.landed?.(latest.data)) {
          finish(action, latest.data);
          return;
        }
        if (latest.ok) {
          onProjectUpdated(latest.data);
        }
      }
      setError(result.message);
    } catch (err) {
      setError(String((err as Error)?.message ?? err));
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  };

  return {
    busyId,
    error,
    setError,
    run: (action: StudioProjectAction) => void runWithBalance(action, balance),
  };
}
