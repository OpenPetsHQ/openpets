import { useCallback, useEffect, useRef, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioSessionSnapshot } from "../../../studio/studio-contract.js";
import { useLatestRequest } from "./useLatestRequest.js";

export type GlobalSignInCallback = (session: StudioSessionSnapshot) => void | Promise<void>;

/**
 * Single host-level owner of Studio authentication session state and the shared
 * sign-in modal across the sidebar Account footer, Community, Studio, and Get Pets.
 */
export function useGlobalStudioSession({
  api,
  t,
}: {
  readonly api: ControlCenterApi;
  readonly t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  const [session, setSession] = useState<StudioSessionSnapshot | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(!api.getStudioSession);
  const [sessionVersion, setSessionVersion] = useState(0);
  const [signInOpen, setSignInOpen] = useState(false);
  const [signInReason, setSignInReason] = useState<string | null>(null);
  const [signInExternalError, setSignInExternalError] = useState<string | null>(null);
  const [welcomeNewAccount, setWelcomeNewAccount] = useState(false);

  const onSignedInRef = useRef<GlobalSignInCallback | null>(null);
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
    } catch {
      return null;
    } finally {
      if (sessionRequests.isMounted()) {
        setSessionLoaded(true);
      }
    }
  }, [api, sessionRequests]);

  useEffect(() => {
    void loadSession(false);
  }, [loadSession]);

  useEffect(() => {
    if (!api.onStudioSessionChanged) return;
    return api.onStudioSessionChanged(() => {
      void (async () => {
        const updated = await loadSession(false);
        if (!sessionRequests.isMounted()) return;
        setSessionVersion((v) => v + 1);
        if (updated?.signedIn) {
          setSignInOpen(false);
          setSignInExternalError(null);
          if (updated.newAccount) {
            setWelcomeNewAccount(true);
          }
          const pending = onSignedInRef.current;
          onSignedInRef.current = null;
          if (pending) {
            await pending(updated);
          }
        }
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

  const openSignIn = useCallback((reason: string | null = null, onSignedIn: GlobalSignInCallback | null = null) => {
    onSignedInRef.current = onSignedIn;
    setSignInReason(reason);
    if (reason === null) {
      setSignInExternalError(null);
    }
    setSignInOpen(true);
  }, []);

  const closeSignIn = useCallback(() => {
    setSignInOpen(false);
    setSignInExternalError(null);
    onSignedInRef.current = null;
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    if (!api.logoutStudio) return;
    const next = await api.logoutStudio().catch(() => null);
    if (!sessionRequests.isMounted()) return;
    if (next) {
      setSession(next);
    }
    setSessionVersion((v) => v + 1);
  }, [api, sessionRequests]);

  const startGoogle = useCallback(async () => {
    if (!api.startStudioGoogleAuth) {
      return { ok: false as const, message: t("cc.feed.auth.errorGeneric") };
    }
    const result = await api.startStudioGoogleAuth();
    return result.ok ? { ok: true as const } : { ok: false as const, message: result.message };
  }, [api, t]);

  const startEmail = useCallback(async (email: string) => {
    if (!api.startStudioEmailAuth) {
      return { ok: false as const, message: t("cc.feed.auth.errorGeneric") };
    }
    const result = await api.startStudioEmailAuth(email);
    return result.ok
      ? { ok: true as const, challengeId: result.data.challengeId, developmentCode: result.data.developmentCode }
      : { ok: false as const, message: result.message };
  }, [api, t]);

  const verifyEmail = useCallback(async (challengeId: string, code: string) => {
    if (!api.verifyStudioEmailAuth) {
      return { ok: false as const, message: t("cc.feed.auth.errorGeneric") };
    }
    const result = await api.verifyStudioEmailAuth(challengeId, code);
    if (!result.ok) {
      return { ok: false as const, message: result.message };
    }
    if (sessionRequests.isMounted()) {
      setSession(result.data);
      setSignInOpen(false);
      setSignInExternalError(null);
      setSessionVersion((v) => v + 1);
      if (result.data.newAccount) {
        setWelcomeNewAccount(true);
      }
      const pending = onSignedInRef.current;
      onSignedInRef.current = null;
      if (pending) {
        await pending(result.data);
      }
    }
    return { ok: true as const };
  }, [api, sessionRequests, t]);

  const applySessionSnapshot = useCallback((next: StudioSessionSnapshot) => {
    setSession(next);
    setSessionVersion((v) => v + 1);
  }, []);

  const dismissWelcomeNewAccount = useCallback(() => {
    setWelcomeNewAccount(false);
  }, []);

  return {
    session,
    sessionLoaded,
    sessionVersion,
    signedIn: Boolean(session?.signedIn),
    signInOpen,
    signInReason,
    signInExternalError,
    welcomeNewAccount,
    loadSession,
    applySessionSnapshot,
    dismissWelcomeNewAccount,
    openSignIn,
    closeSignIn,
    logout,
    startGoogle,
    startEmail,
    verifyEmail,
  };
}

export type GlobalStudioSession = ReturnType<typeof useGlobalStudioSession>;
