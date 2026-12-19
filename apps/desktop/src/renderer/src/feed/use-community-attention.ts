import { useCallback, useEffect, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import { isPetChoiceRoundOpen, pickFeaturedActiveChallenge } from "../../../studio/feed-timeline.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";

const SEEN_EVENTS_STORAGE_KEY = "openpets:community-seen-events";
const ATTENTION_POLL_INTERVAL_MS = 5 * 60 * 1000;

export interface SeenCommunityEvents {
  readonly voteRoundId?: string;
  readonly challengeSlug?: string;
}

export function readSeenCommunityEvents(): SeenCommunityEvents {
  try {
    const raw = window.localStorage.getItem(SEEN_EVENTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return {
      voteRoundId: typeof parsed.voteRoundId === "string" ? parsed.voteRoundId : undefined,
      challengeSlug: typeof parsed.challengeSlug === "string" ? parsed.challengeSlug : undefined,
    };
  } catch {
    return {};
  }
}

export function writeSeenCommunityEvents(next: SeenCommunityEvents): void {
  try {
    window.localStorage.setItem(SEEN_EVENTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Best-effort local persistence.
  }
}

/**
 * Lightweight, idle-friendly sidebar attention tracker shared above the route switch.
 * Never polls while Control Center is hidden in the tray.
 */
export function useCommunityAttention({
  api,
  isCommunityRoute,
}: {
  readonly api: ControlCenterApi;
  readonly isCommunityRoute: boolean;
}) {
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [hasUnseenEvent, setHasUnseenEvent] = useState(false);
  const requests = useLatestRequest();

  const refreshAttention = useCallback(async () => {
    if (document.visibilityState !== "visible") {
      return;
    }
    const gen = requests.begin();
    const [sessionRes, ballotRes, challengesRes] = await Promise.all([
      api.getStudioSession ? api.getStudioSession(false).catch(() => null) : Promise.resolve(null),
      api.getPetChoice ? api.getPetChoice().catch(() => null) : Promise.resolve(null),
      api.getFeedChallenges
        ? api.getFeedChallenges({ surface: "community" }).catch(() => null)
        : Promise.resolve(null),
    ]);
    if (!requests.isCurrent(gen)) return;

    if (sessionRes?.signedIn && api.getUnreadFeedNotificationCount) {
      const unreadRes = await api.getUnreadFeedNotificationCount().catch(() => null);
      if (!requests.isCurrent(gen)) return;
      if (unreadRes?.ok) {
        setUnreadNotifications(unreadRes.data);
      }
    } else {
      setUnreadNotifications(0);
    }

    const nowSeconds = Date.now() / 1000;
    const openVote = ballotRes?.ok && ballotRes.data.enabled
      ? ballotRes.data.rounds.find((round) => isPetChoiceRoundOpen(round, nowSeconds)) ?? null
      : null;
    const featuredChallenge = challengesRes?.ok
      ? pickFeaturedActiveChallenge(challengesRes.data.active)
      : null;

    const seen = readSeenCommunityEvents();
    if (isCommunityRoute) {
      const nextSeen: SeenCommunityEvents = {
        voteRoundId: openVote?.id ?? seen.voteRoundId,
        challengeSlug: featuredChallenge?.slug ?? seen.challengeSlug,
      };
      if (nextSeen.voteRoundId !== seen.voteRoundId || nextSeen.challengeSlug !== seen.challengeSlug) {
        writeSeenCommunityEvents(nextSeen);
      }
      setHasUnseenEvent(false);
      return;
    }

    const unseenVote = Boolean(openVote && openVote.id !== seen.voteRoundId);
    const unseenChallenge = Boolean(featuredChallenge && featuredChallenge.slug !== seen.challengeSlug);
    setHasUnseenEvent(unseenVote || unseenChallenge);
  }, [api, isCommunityRoute, requests]);

  useEffect(() => {
    void refreshAttention();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshAttention();
      }
    }, ATTENTION_POLL_INTERVAL_MS);
    const handleFocus = () => {
      if (document.visibilityState === "visible") {
        void refreshAttention();
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void refreshAttention();
      }
    };
    const unsubscribeSession = api.onStudioSessionChanged
      ? api.onStudioSessionChanged(() => {
          void refreshAttention();
        })
      : () => undefined;

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
      unsubscribeSession();
    };
  }, [api, refreshAttention]);

  const setAttentionFromFeed = useCallback((attention: {
    readonly unreadNotifications: number;
    readonly hasUnseenEvent: boolean;
  }) => {
    setUnreadNotifications(attention.unreadNotifications);
    setHasUnseenEvent(attention.hasUnseenEvent);
  }, []);

  return {
    unreadNotifications,
    hasUnseenEvent,
    setAttentionFromFeed,
  };
}
