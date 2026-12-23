import { useCallback, useEffect, useMemo, useState } from "react";
import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type {
  MotionUnlockNotification,
  MotionUnlocksUiSnapshot,
} from "../../../studio/motion-unlocks-service.js";
import type { MotionUnlockActionHandlers } from "./motion-rarity.js";

/**
 * Owns Motion rarity unlock snapshot hydration, window focus & Studio session
 * refresh listeners, timed `limited_claim` boundary timers, and unlock claim actions.
 */
export function useMotionUnlocks(options: {
  readonly api: ControlCenterApi;
  readonly onError: (message: string) => void;
  readonly onOpenFeed: () => void;
  readonly onOpenPetVote?: () => void;
  readonly onOpenChallenges?: (challengeSlug?: string) => void;
  readonly onRequestCreditUnlock?: (targetKey: string, credits: number, title?: string) => void;
}) {
  const { api, onError, onOpenFeed, onOpenPetVote, onOpenChallenges, onRequestCreditUnlock } = options;

  const [motionUnlocks, setMotionUnlocks] = useState<MotionUnlocksUiSnapshot | null>(null);
  const [claimingTargetKey, setClaimingTargetKey] = useState<string | null>(null);
  const [unlockNotice, setUnlockNotice] = useState<MotionUnlockNotification | null>(null);

  const loadMotionUnlocks = useCallback((refreshStudio = false) => {
    if (!api.getMotionUnlocks) return;
    void api.getMotionUnlocks({ refreshStudio })
      .then((snapshot) => {
        setMotionUnlocks(snapshot);
        if (snapshot.newlyUnlocked.length > 0) {
          setUnlockNotice(snapshot.newlyUnlocked[0]!);
        }
      })
      .catch(() => undefined);
  }, [api]);

  useEffect(() => {
    loadMotionUnlocks(false);
    const unsubUnlocks = api.onMotionUnlocksChanged((event) => {
      if (event.newlyUnlocked.length > 0) {
        setUnlockNotice(event.newlyUnlocked[0]!);
      }
      loadMotionUnlocks(false);
    });
    const unsubSession = api.onStudioSessionChanged(() => {
      loadMotionUnlocks(true);
    });
    const handleWindowFocus = () => {
      loadMotionUnlocks(false);
    };
    window.addEventListener("focus", handleWindowFocus);
    return () => {
      unsubUnlocks();
      unsubSession();
      window.removeEventListener("focus", handleWindowFocus);
    };
  }, [api, loadMotionUnlocks]);

  // Re-evaluate timed `limited_claim` drops right when their next startsAt or
  // endsAt boundary arrives so open Control Center windows never show stale CTAs.
  useEffect(() => {
    if (!motionUnlocks) return;
    const nowMs = Date.now();
    let nextBoundaryMs = Infinity;
    for (const unlockState of Object.values(motionUnlocks.targets)) {
      if (unlockState.unlocked || unlockState.rule?.kind !== "limited_claim") continue;
      if (unlockState.startsAt) {
        const startMs = Date.parse(unlockState.startsAt);
        if (Number.isFinite(startMs) && startMs > nowMs) {
          nextBoundaryMs = Math.min(nextBoundaryMs, startMs);
        }
      }
      if (unlockState.endsAt) {
        const endMs = Date.parse(unlockState.endsAt);
        if (Number.isFinite(endMs) && endMs > nowMs) {
          nextBoundaryMs = Math.min(nextBoundaryMs, endMs);
        }
      }
    }
    if (!Number.isFinite(nextBoundaryMs)) return;
    const maxTimerDelayMs = 24 * 60 * 60 * 1000;
    const delayMs = Math.max(250, Math.min(nextBoundaryMs - nowMs + 250, maxTimerDelayMs));
    const timer = window.setTimeout(() => {
      loadMotionUnlocks(false);
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [motionUnlocks, loadMotionUnlocks]);

  const handleClaimMotionUnlock = useCallback((targetKey: string) => {
    if (!api.claimMotionUnlock || claimingTargetKey) return;
    setClaimingTargetKey(targetKey);
    onError("");
    void api.claimMotionUnlock(targetKey)
      .then((result) => {
        if (result.ok) {
          setMotionUnlocks(result.data);
          if (result.data.newlyUnlocked.length > 0) {
            setUnlockNotice(result.data.newlyUnlocked[0]!);
          }
        } else {
          onError(result.message);
        }
      })
      .catch((err) => onError(String((err as Error)?.message ?? err)))
      .finally(() => setClaimingTargetKey(null));
  }, [api, claimingTargetKey, onError]);

  const handleStartPrimaryFetch = useCallback(() => {
    if (!api.startPrimaryFetch) return;
    onError("");
    void api.startPrimaryFetch()
      .then((result) => {
        if (!result.started && result.reason) {
          onError(result.reason);
        }
      })
      .catch((err) => onError(String((err as Error)?.message ?? err)));
  }, [api, onError]);

  const handlePurchaseMotionUnlock = useCallback(async (targetKey: string) => {
    if (!api.purchaseMotionUnlock) {
      return { ok: false as const, kind: "server" as const, message: "Unavailable" };
    }
    setClaimingTargetKey(targetKey);
    onError("");
    try {
      const result = await api.purchaseMotionUnlock(targetKey);
      if (result.ok) {
        setMotionUnlocks(result.data.snapshot);
        if (result.data.snapshot.newlyUnlocked.length > 0) {
          setUnlockNotice(result.data.snapshot.newlyUnlocked[0]!);
        }
      }
      return result;
    } catch (err) {
      const message = String((err as Error)?.message ?? err);
      return { ok: false as const, kind: "server" as const, message };
    } finally {
      setClaimingTargetKey(null);
    }
  }, [api, onError]);

  const motionUnlockHandlers = useMemo<MotionUnlockActionHandlers>(() => ({
    onClaim: handleClaimMotionUnlock,
    onPurchaseWithCredits: onRequestCreditUnlock,
    onStartFetch: handleStartPrimaryFetch,
    onOpenFeed,
    onOpenPetVote,
    onOpenChallenges,
    onSignIn: onOpenFeed,
  }), [handleClaimMotionUnlock, onRequestCreditUnlock, handleStartPrimaryFetch, onOpenFeed, onOpenPetVote, onOpenChallenges]);

  return {
    motionUnlocks,
    claimingTargetKey,
    unlockNotice,
    setUnlockNotice,
    handleClaimMotionUnlock,
    handlePurchaseMotionUnlock,
    motionUnlockHandlers,
  };
}
