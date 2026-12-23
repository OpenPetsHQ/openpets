import { useCallback, useEffect, useRef } from "react";

import type { StudioHeartTargetKind } from "../../../studio/studio-contract.js";
import type { GlobalStudioSession } from "../hooks/useGlobalStudioSession.js";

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
 * Community adapter over the single host-level `useGlobalStudioSession`.
 * Delegates authentication and modal display to the global owner (avoiding
 * duplicate sign-in dialogs or auth-error listeners) while preserving Feed's
 * deferred post-login action replay and session-change reloads.
 */
export function useStudioSession({
  globalSession,
  callbacks,
}: {
  readonly globalSession: GlobalStudioSession;
  readonly callbacks: StudioSessionCallbacks;
}) {
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;
  const lastVersionRef = useRef(globalSession.sessionVersion);

  useEffect(() => {
    if (globalSession.sessionVersion === lastVersionRef.current) {
      return;
    }
    lastVersionRef.current = globalSession.sessionVersion;
    void callbacksRef.current.onSessionChangedReload();
  }, [globalSession.sessionVersion]);

  const openSignIn = useCallback((reason: string | null = null, pending: PendingAuthAction | null = null) => {
    globalSession.openSignIn(reason, pending ? async () => {
      if (pending.type === "heart") {
        await callbacksRef.current.onReplayHeart(pending.kind, pending.id, pending.on);
      } else if (pending.type === "vote") {
        await callbacksRef.current.onReplayVote(pending.roundId, pending.candidateId);
      } else if (pending.type === "compose") {
        callbacksRef.current.onOpenComposer({
          preTaggedPetId: pending.preTaggedPetId,
          enterChallengeSlug: pending.enterChallengeSlug,
        });
      } else if (pending.type === "enter-challenge") {
        callbacksRef.current.onOpenChallengeEnter?.(pending.challengeSlug);
      } else if (pending.type === "edit-profile") {
        callbacksRef.current.onOpenEditProfile?.();
      }
    } : null);
  }, [globalSession]);

  const requireSignIn = useCallback((reason: string) => {
    openSignIn(reason, null);
  }, [openSignIn]);

  const logout = useCallback(() => {
    void globalSession.logout();
  }, [globalSession]);

  return {
    session: globalSession.session,
    sessionLoaded: globalSession.sessionLoaded,
    signInOpen: globalSession.signInOpen,
    welcomeNewAccount: globalSession.welcomeNewAccount,
    loadSession: globalSession.loadSession,
    applySessionSnapshot: globalSession.applySessionSnapshot,
    dismissWelcomeNewAccount: globalSession.dismissWelcomeNewAccount,
    openSignIn,
    requireSignIn,
    logout,
  };
}
