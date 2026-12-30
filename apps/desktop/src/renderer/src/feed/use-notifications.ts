import { useCallback, useEffect, useRef, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioNotification } from "../../../studio/studio-contract.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import type { CommunityAttention } from "./use-community-attention.js";

export interface NotificationsState {
  readonly items: readonly StudioNotification[];
  /** What was unread when it arrived here; it stays marked as new until the page is left. */
  readonly newIds: ReadonlySet<number>;
  readonly loaded: boolean;
  readonly error: string | null;
  readonly nextCursor: number | null;
  readonly loadingMore: boolean;
  readonly loadMoreFailed: boolean;
  readonly reload: () => void;
  readonly loadMore: () => void;
}

/** Loads personal notifications while the page is on screen, and marks what it shows as read. */
export function useNotifications({ api, enabled, attention }: {
  readonly api: ControlCenterApi;
  readonly enabled: boolean;
  readonly attention: CommunityAttention;
}): NotificationsState {
  const { unreadNotifications, setUnreadNotifications, refresh } = attention;
  const [items, setItems] = useState<readonly StudioNotification[]>([]);
  const [newIds, setNewIds] = useState<ReadonlySet<number>>(new Set());
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const requests = useLatestRequest();
  const refreshAttentionRef = useRef(refresh);
  refreshAttentionRef.current = refresh;

  const load = useCallback(async () => {
    const generation = requests.begin();
    setError(null);
    setLoadingMore(false);
    setLoadMoreFailed(false);
    const page = await api.listFeedNotifications({});
    if (!requests.isCurrent(generation)) return;
    setLoaded(true);
    if (!page.ok) {
      setError(page.message);
      return;
    }

    const unreadIds = page.data.items.filter((item) => !item.read).map((item) => item.id);
    setItems(page.data.items);
    setNextCursor(page.data.next);
    setNewIds((previous) => new Set([...previous, ...unreadIds]));

    const newestId = page.data.items[0]?.id;
    if (page.data.unread === 0 || newestId === undefined) return;
    const marked = await api.markFeedNotificationsRead(newestId);
    if (!requests.isMounted() || !marked.ok) return;
    setUnreadNotifications(marked.data);
    // An unread count requested before this one would bring the old number back.
    void refreshAttentionRef.current();
  }, [api, requests, setUnreadNotifications]);

  // Loads on opening, and again when something new arrives while the page is open.
  const seenUnreadRef = useRef<number | null>(null);
  useEffect(() => {
    if (!enabled) {
      seenUnreadRef.current = null;
      return;
    }
    const seenUnread = seenUnreadRef.current;
    seenUnreadRef.current = unreadNotifications;
    if (seenUnread === null || unreadNotifications > seenUnread) {
      void load();
    }
  }, [enabled, unreadNotifications, load]);

  const loadMore = useCallback(() => {
    if (nextCursor === null || loadingMore) return;
    const generation = requests.begin();
    setLoadingMore(true);
    setLoadMoreFailed(false);
    void api.listFeedNotifications({ before: nextCursor }).then((page) => {
      if (!requests.isCurrent(generation)) return;
      setLoadingMore(false);
      if (!page.ok) {
        setLoadMoreFailed(true);
        return;
      }
      setItems((previous) => [...previous, ...page.data.items]);
      setNextCursor(page.data.next);
    });
  }, [api, nextCursor, loadingMore, requests]);

  return {
    items,
    newIds,
    loaded,
    error,
    nextCursor,
    loadingMore,
    loadMoreFailed,
    reload: () => void load(),
    loadMore,
  };
}
