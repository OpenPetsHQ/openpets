import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { SupportSnapshot, SupportTopic } from "../../../support/support-contract.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";

const OPEN_POLL_INTERVAL_MS = 15 * 1000;
const BACKGROUND_POLL_INTERVAL_MS = 5 * 60 * 1000;

/** What the next message is about, as far as the app knows. */
export interface SupportContext {
  readonly topic: SupportTopic | null;
  readonly projectId: string | null;
  /** The app page the user came from. */
  readonly page: string | null;
}

export const emptySupportContext: SupportContext = { topic: null, projectId: null, page: null };

export interface SupportState {
  /** Null until it has loaded. */
  readonly conversation: SupportSnapshot | null;
  readonly loadError: string | null;
  readonly unread: number;
  readonly draft: string;
  readonly context: SupportContext;
  readonly sending: boolean;
  readonly sendError: string | null;
  readonly setDraft: (draft: string) => void;
  readonly setContext: (context: SupportContext) => void;
  readonly send: (body: string) => Promise<void>;
  readonly reload: () => void;
}

/**
 * The one owner of the conversation with the team. It watches for replies in the background, and more
 * often while the help page is open, which also counts as reading them.
 */
export function useSupport({ api, accountId, isOpen }: {
  readonly api: ControlCenterApi;
  /** Whose conversation it is; null when signed out. */
  readonly accountId: string | null;
  readonly isOpen: boolean;
}): SupportState {
  const [conversation, setConversation] = useState<SupportSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [context, setContext] = useState<SupportContext>(emptySupportContext);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const requests = useLatestRequest();
  const sendingRef = useRef(false);

  // Another account must not see this one's conversation or half-written message.
  const shownAccountRef = useRef(accountId);
  useEffect(() => {
    if (shownAccountRef.current === accountId) return;
    const hadAccount = shownAccountRef.current !== null;
    shownAccountRef.current = accountId;
    requests.invalidate();
    setConversation(null);
    setLoadError(null);
    setSendError(null);
    if (hadAccount) {
      setDraft("");
      setContext(emptySupportContext);
    }
  }, [accountId, requests]);

  const load = useCallback(async () => {
    if (accountId === null || document.visibilityState !== "visible" || sendingRef.current) return;
    const generation = requests.begin();
    const result = await api.getSupportConversation();
    if (!requests.isCurrent(generation)) return;
    if (!result.ok) {
      setLoadError(result.message);
      return;
    }
    setLoadError(null);
    if (!isOpen || result.data.unread === 0) {
      setConversation(result.data);
      return;
    }
    setConversation({ ...result.data, unread: 0 });
    await api.markSupportRead();
  }, [api, accountId, isOpen, requests]);

  useEffect(() => {
    const refresh = (): void => void load();
    refresh();
    const interval = window.setInterval(refresh, isOpen ? OPEN_POLL_INTERVAL_MS : BACKGROUND_POLL_INTERVAL_MS);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load, isOpen]);

  const send = useCallback(async (body: string) => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setSendError(null);
    const generation = requests.begin();
    try {
      const result = await api.sendSupportMessage(body);
      if (!requests.isCurrent(generation)) return;
      if (!result.ok) {
        setSendError(result.message);
        return;
      }
      setConversation(result.data);
      setDraft("");
      setContext(emptySupportContext);
    } catch (error) {
      if (requests.isCurrent(generation)) {
        setSendError(String((error as Error)?.message ?? error));
      }
    } finally {
      sendingRef.current = false;
      if (requests.isMounted()) setSending(false);
    }
  }, [api, requests]);

  return useMemo(() => ({
    conversation,
    loadError,
    unread: conversation?.unread ?? 0,
    draft,
    context,
    sending,
    sendError,
    setDraft,
    setContext,
    send,
    reload: () => void load(),
  }), [conversation, loadError, draft, context, sending, sendError, send, load]);
}
