import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  IconAward,
  IconBell,
  IconHeartFilled,
  IconMessageCircle,
  IconPaw,
  IconSparkles,
  IconTrophy,
  IconX,
} from "@tabler/icons-react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioCommentTargetKind, StudioNotification } from "../../../studio/studio-contract.js";
import { safeStudioMediaUrl } from "../components/PetSprite.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import { useI18n } from "../i18n.js";

const POLL_INTERVAL_MS = 5 * 60 * 1000;

function formatRelativeNotificationTime(unixSeconds: number, locale: string): string {
  const diffSeconds = Math.round(unixSeconds - Date.now() / 1000);
  const abs = Math.abs(diffSeconds);
  try {
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    if (abs < 60) return rtf.format(diffSeconds, "second");
    if (abs < 3600) return rtf.format(Math.round(diffSeconds / 60), "minute");
    if (abs < 86400) return rtf.format(Math.round(diffSeconds / 3600), "hour");
    return rtf.format(Math.round(diffSeconds / 86400), "day");
  } catch {
    return "";
  }
}

function renderNotificationIcon(kind: string): React.ReactNode {
  if (kind.includes("heart")) {
    return <IconHeartFilled size={13} className="cc-notif-icon is-heart" aria-hidden="true" />;
  }
  if (kind.includes("comment") || kind.includes("reply") || kind.includes("mention")) {
    return <IconMessageCircle size={13} className="cc-notif-icon is-comment" aria-hidden="true" />;
  }
  if (kind.includes("challenge") || kind.includes("win") || kind.includes("won")) {
    return <IconTrophy size={13} className="cc-notif-icon is-trophy" aria-hidden="true" />;
  }
  if (kind.includes("badge")) {
    return <IconAward size={13} className="cc-notif-icon is-badge" aria-hidden="true" />;
  }
  if (kind.includes("playdate")) {
    return <IconPaw size={13} className="cc-notif-icon is-playdate" aria-hidden="true" />;
  }
  return <IconSparkles size={13} className="cc-notif-icon" aria-hidden="true" />;
}

function describeNotification(
  item: StudioNotification,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const actor = item.actor ? `@${item.actor.username}` : t("cc.feed.notifications.someone");
  switch (item.kind) {
    case "heart":
    case "pet_heart":
    case "moment_heart":
      return item.pet
        ? t("cc.feed.notifications.heartedPet", { actor, name: item.pet.name })
        : t("cc.feed.notifications.heartedMoment", { actor });
    case "comment":
    case "pet_comment":
    case "moment_comment":
      return t("cc.feed.notifications.commented", { actor });
    case "reply":
    case "comment_reply":
      return t("cc.feed.notifications.replied", { actor });
    case "mention":
      return t("cc.feed.notifications.mentioned", { actor });
    case "playdate":
      return t("cc.feed.notifications.playdate", { actor });
    case "badge": {
      const badgeId = typeof item.data.badge === "string" ? item.data.badge : "";
      return badgeId
        ? t("cc.feed.notifications.badgeEarnedNamed", { badge: badgeId })
        : t("cc.feed.notifications.badgeEarned");
    }
    case "challenge_won":
      return item.challenge
        ? t("cc.feed.notifications.challengeWonNamed", { title: item.challenge.title })
        : t("cc.feed.notifications.challengeWon");
    case "photo_prize_ready":
    case "pet_choice_ready":
      return t("cc.feed.notifications.prizeReady");
    default:
      return item.challenge
        ? t("cc.feed.notifications.challengeUpdate", { title: item.challenge.title })
        : t("cc.feed.notifications.generic", { actor });
  }
}

export function NotificationBellPopover({
  api,
  signedIn,
  unreadCount,
  onUnreadCountChange,
  onOpenCreator,
  onOpenChallenge,
  onOpenComments,
  onTargetUnavailable,
  onRequireSignIn,
  refreshSignal,
}: {
  readonly api: ControlCenterApi;
  readonly signedIn: boolean;
  readonly unreadCount: number;
  readonly onUnreadCountChange: (count: number) => void;
  readonly onOpenCreator: (username: string) => void;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onOpenComments: (kind: StudioCommentTargetKind, id: string, title: string) => void;
  readonly onTargetUnavailable: () => void;
  readonly onRequireSignIn: () => void;
  readonly refreshSignal: number;
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<readonly StudioNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const unreadRequests = useLatestRequest();
  const listRequests = useLatestRequest();

  const fetchUnread = useCallback(async () => {
    if (!signedIn || !api.getUnreadFeedNotificationCount) {
      onUnreadCountChange(0);
      return;
    }
    if (document.visibilityState !== "visible") {
      return;
    }
    const gen = unreadRequests.begin();
    const result = await api.getUnreadFeedNotificationCount();
    if (!unreadRequests.isCurrent(gen)) return;
    if (result.ok) {
      onUnreadCountChange(result.data);
    }
  }, [api, signedIn, onUnreadCountChange, unreadRequests]);

  // Idle-friendly polling: only fetch when visible, on mount, focus, post-action, or >= 5m.
  useEffect(() => {
    if (!signedIn) {
      onUnreadCountChange(0);
      setItems([]);
      setOpen(false);
      return;
    }
    void fetchUnread();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchUnread();
      }
    }, POLL_INTERVAL_MS);
    const handleFocus = () => {
      if (document.visibilityState === "visible") {
        void fetchUnread();
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void fetchUnread();
      }
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [signedIn, fetchUnread, onUnreadCountChange, refreshSignal]);

  // Close popover on outside click or Escape key.
  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const loadNotifications = useCallback(async () => {
    if (!signedIn || !api.listFeedNotifications) return;
    const gen = listRequests.begin();
    setLoading(true);
    setError(null);
    const result = await api.listFeedNotifications({});
    if (!listRequests.isCurrent(gen)) return;
    setLoading(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setItems(result.data.items);
    onUnreadCountChange(result.data.unread);
    const newestId = result.data.items.reduce((max, item) => Math.max(max, item.id), 0);
    if (result.data.unread > 0 && newestId > 0 && api.markFeedNotificationsRead) {
      const marked = await api.markFeedNotificationsRead(newestId);
      if (listRequests.isCurrent(gen) && marked.ok) {
        onUnreadCountChange(marked.data);
        setItems((prev) => prev.map((entry) => ({ ...entry, read: true })));
      }
    }
  }, [api, signedIn, listRequests, onUnreadCountChange]);

  function handleToggle(): void {
    if (!signedIn) {
      onRequireSignIn();
      return;
    }
    const next = !open;
    setOpen(next);
    if (next) {
      void loadNotifications();
    }
  }

  function handleSelectNotification(item: StudioNotification): void {
    setOpen(false);
    if (item.challenge?.slug) {
      onOpenChallenge(item.challenge.slug);
      return;
    }
    if (item.moment?.id) {
      onOpenComments("moment", item.moment.id, item.actor?.name || item.actor?.username || t("cc.feed.notifications.momentTitle"));
      return;
    }
    if (item.pet?.id) {
      onOpenComments("pet", item.pet.id, item.pet.name);
      return;
    }
    if (item.actor?.username) {
      onOpenCreator(item.actor.username);
      return;
    }
    onTargetUnavailable();
  }

  return (
    <div className="cc-notif-wrap" ref={containerRef}>
      <button
        type="button"
        className={`cc-feed-icon-btn cc-notif-bell-btn ${open ? "is-open" : ""}`}
        aria-label={t("cc.feed.notifications.bellLabel")}
        aria-expanded={open}
        aria-haspopup="menu"
        title={t("cc.feed.notifications.bellLabel")}
        onClick={handleToggle}
      >
        <IconBell size={16} />
        {signedIn && unreadCount > 0 && (
          <span className="cc-notif-badge" aria-label={t("cc.feed.notifications.unreadCount", { count: String(unreadCount) })}>
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="cc-notif-popover" role="menu" aria-label={t("cc.feed.notifications.title")}>
          <header className="cc-notif-header">
            <strong>{t("cc.feed.notifications.title")}</strong>
            <button
              type="button"
              className="cc-feed-icon-btn"
              aria-label={t("cc.feed.close")}
              onClick={() => setOpen(false)}
            >
              <IconX size={14} />
            </button>
          </header>

          <div className="cc-notif-list">
            {error && <p className="cc-notif-empty is-error">{error}</p>}
            {loading && items.length === 0 ? (
              <p className="cc-notif-empty">{t("cc.feed.loading")}</p>
            ) : items.length === 0 ? (
              <p className="cc-notif-empty">{t("cc.feed.notifications.empty")}</p>
            ) : (
              items.slice(0, 20).map((item) => {
                const avatar = safeStudioMediaUrl(item.actor?.avatarUrl ?? undefined);
                const snippet = item.comment?.body || item.moment?.caption || item.challenge?.title || "";
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    className={`cc-notif-row ${item.read ? "" : "is-unread"}`}
                    onClick={() => handleSelectNotification(item)}
                  >
                    <div className="cc-notif-avatar-wrap">
                      {avatar ? (
                        <img src={avatar} alt="" width={30} height={30} className="cc-notif-avatar" loading="lazy" />
                      ) : (
                        <span className="cc-notif-avatar-fallback" aria-hidden="true">
                          {(item.actor?.name || item.actor?.username || "?").slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <span className="cc-notif-type-dot">{renderNotificationIcon(item.kind)}</span>
                    </div>
                    <div className="cc-notif-copy">
                      <span className="cc-notif-text">{describeNotification(item, t)}</span>
                      {snippet && <span className="cc-notif-snippet">{snippet}</span>}
                      <span className="cc-notif-time">{formatRelativeNotificationTime(item.createdAt, locale)}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
