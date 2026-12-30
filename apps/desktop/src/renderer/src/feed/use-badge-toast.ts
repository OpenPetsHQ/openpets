import { useEffect, useRef } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioNotification } from "../../../studio/studio-contract.js";
import { useI18n } from "../i18n.js";
import { showToast } from "../shell/toasts.js";
import { creatorBadgeArt } from "./creator-badges.js";
import { describeNotification } from "./notification-view.js";

const CELEBRATED_STORAGE_KEY = "openpets:celebrated-badge";
/** On a computer that never celebrated one, older badges are history rather than news. */
const FRESH_SECONDS = 10 * 60;

function readCelebratedId(): number | null {
  const stored = Number(window.localStorage.getItem(CELEBRATED_STORAGE_KEY));
  return Number.isInteger(stored) && stored > 0 ? stored : null;
}

function isNews(item: StudioNotification, celebratedId: number | null): boolean {
  if (item.kind !== "badge" || item.read) return false;
  return celebratedId === null
    ? Date.now() / 1000 - item.createdAt < FRESH_SECONDS
    : item.id > celebratedId;
}

/** Celebrates a badge once, soon after it was earned. */
export function useBadgeToast({ api, unreadNotifications, onOpenBadges }: {
  readonly api: ControlCenterApi;
  readonly unreadNotifications: number;
  readonly onOpenBadges: () => void;
}): void {
  const { t } = useI18n();
  const latest = useRef({ t, onOpenBadges });
  latest.current = { t, onOpenBadges };

  useEffect(() => {
    if (unreadNotifications === 0 || !api.listFeedNotifications) return;
    let cancelled = false;

    async function celebrate(): Promise<void> {
      const page = await api.listFeedNotifications({}).catch(() => null);
      if (cancelled || !page?.ok) return;
      const celebratedId = readCelebratedId();
      const newest = page.data.items.find((item) => isNews(item, celebratedId));
      if (!newest) return;

      window.localStorage.setItem(CELEBRATED_STORAGE_KEY, String(newest.id));
      showToast(describeNotification(newest, null, latest.current.t).text, {
        tone: "news",
        pictureUrl: creatorBadgeArt(String(newest.data.badge ?? "")),
        action: {
          label: latest.current.t("cc.feed.badges.see"),
          onClick: () => latest.current.onOpenBadges(),
        },
      });
    }

    void celebrate();
    return () => {
      cancelled = true;
    };
  }, [api, unreadNotifications]);
}
