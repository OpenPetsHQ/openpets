import { useCallback, useEffect, useRef, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioHeartTargetKind, StudioSessionSnapshot } from "../../../studio/studio-contract.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";

export type PendingAuthAction =
  | { readonly type: "heart"; readonly kind: StudioHeartTargetKind; readonly id: string; readonly on: boolean }
  | { readonly type: "vote"; readonly roundId: string; readonly candidateId: number }
  | { readonly type: "compose"; readonly preTaggedPetId?: string; readonly enterChallengeSlug?: string }
  | { readonly type: "enter-challenge"; readonly challengeSlug: string }
  | { readonly type: "edit-profile" };

export interface StudioSessionCallbacks {
  readonly onReplayHeart: (kind: StudioHeartTargetKind, id: string, nextOn: boolean) => Promise<void>;
  readonly onReplayVote: (roundId: string, candidateId: number) => Promise<void>;
  readonly onOpenComposer: (options?: { readonly preTaggedPetId?: string; readonly enterChallengeSlug?: string }) => void;
  readonly onOpenChallengeEnter?: (challengeSlug: string) => void;
  readonly onOpenEditProfile?: () => void;
  readonly onSessionChangedReload: () => Promise<void>;
}

/**
 * Owns Studio authentication session state, sign-in modal state, deferred
 * pending-action replay after OAuth/email login, and logout transitions.
 */
export function useStudioSession({
  api,
  t,
  callbacks,
}: {
  readonly api: ControlCenterApi;
  readonly t: (key: string, vars?: Record<string, string | number>) => string;
  readonly callbacks: StudioSessionCallbacks;
}) {
  const [session, setSession] = useState<StudioSessionSnapshot | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(!api.getStudioSession);
  const [signInOpen, setSignInOpen] = useState(false);
  const [signInReason, setSignInReason] = useState<string | null>(null);
  const [signInExternalError, setSignInExternalError] = useState<string | null>(null);
  const [welcomeNewAccount, setWelcomeNewAccount] = useState(false);

  const pendingActionRef = useRef<PendingAuthAction | null>(null);
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;
  const sessionRequests = useLatestRequest();

  const loadSession = useCallback(async (refresh = false): Promise<StudioSessionSnapshot | null> => {
    if (!api.getStudioSession) {
      setSessionLoaded(true);
      return null;
    }
    const requestId = sessionRequests.begin();
    try {
      const next = await api.getStudioSession(refresh);
      if (!sessionRequests.isCurrent(requestId)) return null;
      setSession(next);
      return next;
    } finally {
      if (sessionRequests.isMounted()) {
        setSessionLoaded(true);
      }
    }
  }, [api, sessionRequests]);

  useEffect(() => {
    void loadSession(false);
  }, [loadSession]);

  // Listen for main-process Studio session updates (including Google OAuth deep-link completion)
  useEffect(() => {
    if (!api.onStudioSessionChanged) return;
    return api.onStudioSessionChanged(() => {
      void (async () => {
        const updated = await loadSession(false);
        if (!sessionRequests.isMounted()) return;
        if (updated?.signedIn) {
          setSignInOpen(false);
          setSignInExternalError(null);
          const pending = pendingActionRef.current;
          pendingActionRef.current = null;
          if (pending?.type === "heart") {
            await callbacksRef.current.onReplayHeart(pending.kind, pending.id, pending.on);
          } else if (pending?.type === "vote") {
            await callbacksRef.current.onReplayVote(pending.roundId, pending.candidateId);
          } else if (pending?.type === "compose") {
            callbacksRef.current.onOpenComposer({
              preTaggedPetId: pending.preTaggedPetId,
              enterChallengeSlug: pending.enterChallengeSlug,
            });
          } else if (pending?.type === "enter-challenge") {
            callbacksRef.current.onOpenChallengeEnter?.(pending.challengeSlug);
          } else if (pending?.type === "edit-profile") {
            callbacksRef.current.onOpenEditProfile?.();
          }
          if (updated.newAccount) {
            setWelcomeNewAccount(true);
          }
        }
        await callbacksRef.current.onSessionChangedReload();
      })();
    });
  }, [api, loadSession, sessionRequests]);

  useEffect(() => {
    if (!api.onStudioAuthError) return;
    return api.onStudioAuthError((message) => {
      setSignInExternalError(message);
      setSignInOpen(true);
    });
  }, [api]);

  const openSignIn = useCallback((reason: string | null = null, pending: PendingAuthAction | null = null) => {
    pendingActionRef.current = pending;
    setSignInReason(reason);
    if (reason === null) {
      setSignInExternalError(null);
    }
    setSignInOpen(true);
  }, []);

  const closeSignIn = useCallback(() => {
    setSignInOpen(false);
    setSignInExternalError(null);
    pendingActionRef.current = null;
  }, []);

  const requireSignIn = useCallback((reason: string) => {
    openSignIn(reason, null);
  }, [openSignIn]);

  const logout = useCallback(() => {
    void api.logoutStudio?.().then((next) => {
      if (!sessionRequests.isMounted()) return;
      setSession(next);
      void callbacksRef.current.onSessionChangedReload();
    });
  }, [api, sessionRequests]);

  const startGoogle = useCallback(async () => {
    if (!api.startStudioGoogleAuth) return { ok: false as const, message: t("cc.feed.auth.errorGeneric") };
    const result = await api.startStudioGoogleAuth();
    return result.ok ? { ok: true as const } : { ok: false as const, message: result.message };
  }, [api, t]);

  const startEmail = useCallback(async (email: string) => {
    if (!api.startStudioEmailAuth) return { ok: false as const, message: t("cc.feed.auth.errorGeneric") };
    const result = await api.startStudioEmailAuth(email);
    return result.ok
      ? { ok: true as const, challengeId: result.data.challengeId, developmentCode: result.data.developmentCode }
      : { ok: false as const, message: result.message };
  }, [api, t]);

  const verifyEmail = useCallback(async (challengeId: string, code: string) => {
    if (!api.verifyStudioEmailAuth) return { ok: false as const, message: t("cc.feed.auth.errorGeneric") };
    const result = await api.verifyStudioEmailAuth(challengeId, code);
    if (!result.ok) {
      return { ok: false as const, message: result.message };
    }
    if (sessionRequests.isMounted()) {
      setSession(result.data);
      setSignInOpen(false);
      if (result.data.newAccount) {
        setWelcomeNewAccount(true);
      }
    }
    return { ok: true as const };
  }, [api, sessionRequests, t]);

  const applySessionSnapshot = useCallback((next: StudioSessionSnapshot) => {
    setSession(next);
  }, []);

  const dismissWelcomeNewAccount = useCallback(() => {
    setWelcomeNewAccount(false);
  }, []);

  return {
    session,
    sessionLoaded,
    signInOpen,
    signInReason,
    signInExternalError,
    welcomeNewAccount,
    loadSession,
    applySessionSnapshot,
    dismissWelcomeNewAccount,
    openSignIn,
    closeSignIn,
    requireSignIn,
    logout,
    startGoogle,
    startEmail,
    verifyEmail,
  };
}
