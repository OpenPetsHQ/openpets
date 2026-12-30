import { useCallback, useEffect, useMemo, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import { findOpenPetChoiceRound, pickFeaturedActiveChallenge } from "../../../studio/feed-timeline.js";
import type { PetChoiceRound, StudioChallengeSummary } from "../../../studio/studio-contract.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";

const SEEN_EVENTS_STORAGE_KEY = "openpets:community-seen-events";
const ATTENTION_POLL_INTERVAL_MS = 5 * 60 * 1000;

interface SeenCommunityEvents {
  readonly voteRoundId?: string;
  readonly challengeSlug?: string;
}

function readSeenCommunityEvents(): SeenCommunityEvents {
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

function writeSeenCommunityEvents(next: SeenCommunityEvents): void {
  try {
    window.localStorage.setItem(SEEN_EVENTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Best-effort local persistence.
  }
}

/** Live events the viewer has not taken part in yet. */
export interface CommunityEvents {
  readonly vote: PetChoiceRound | null;
  readonly challenge: StudioChallengeSummary | null;
}

export interface CommunityAttention {
  readonly unreadNotifications: number;
  readonly events: CommunityEvents;
  readonly unseenEventCount: number;
  readonly setUnreadNotifications: (count: number) => void;
  readonly refresh: () => Promise<void>;
}

const NO_EVENTS: CommunityEvents = { vote: null, challenge: null };

/**
 * The one owner of community attention: unread personal notifications plus newly
 * opened votes and challenges, shown by the Notifications count and the Community dot.
 * Never polls while Control Center is hidden in the tray.
 */
export function useCommunityAttention({
  api,
  showsEvents,
}: {
  readonly api: ControlCenterApi;
  /** True on the pages that list open votes and challenges. */
  readonly showsEvents: boolean;
}): CommunityAttention {
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [events, setEvents] = useState<CommunityEvents>(NO_EVENTS);
  const [seen, setSeen] = useState(readSeenCommunityEvents);
  const requests = useLatestRequest();

  const refreshAttention = useCallback(async () => {
    if (document.visibilityState !== "visible") {
      return;
    }
    const generation = requests.begin();
    const [session, ballot, challenges] = await Promise.all([
      api.getStudioSession ? api.getStudioSession(false).catch(() => null) : null,
      api.getPetChoice ? api.getPetChoice().catch(() => null) : null,
      api.getFeedChallenges ? api.getFeedChallenges({ surface: "community" }).catch(() => null) : null,
    ]);
    if (!requests.isCurrent(generation)) return;

    const rounds = ballot?.ok && ballot.data.enabled ? ballot.data.rounds : [];
    const openVote = findOpenPetChoiceRound(rounds, Date.now() / 1000);
    const featured = challenges?.ok ? pickFeaturedActiveChallenge(challenges.data.active) : null;
    setEvents({
      vote: openVote?.myVote === null ? openVote : null,
      challenge: featured?.myEntry === null ? featured : null,
    });

    if (!session?.signedIn || !api.getUnreadFeedNotificationCount) {
      setUnreadNotifications(0);
      return;
    }
    const unread = await api.getUnreadFeedNotificationCount().catch(() => null);
    if (requests.isCurrent(generation) && unread?.ok) {
      setUnreadNotifications(unread.data);
    }
  }, [api, requests]);

  useEffect(() => {
    const refreshWhenVisible = (): void => {
      void refreshAttention();
    };
    refreshWhenVisible();
    const interval = window.setInterval(refreshWhenVisible, ATTENTION_POLL_INTERVAL_MS);
    const unsubscribeSession = api.onStudioSessionChanged?.(refreshWhenVisible);
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      unsubscribeSession?.();
    };
  }, [api, refreshAttention, showsEvents]);

  const voteUnseen = events.vote !== null && events.vote.id !== seen.voteRoundId;
  const challengeUnseen = events.challenge !== null && events.challenge.slug !== seen.challengeSlug;
  const unseenEventCount = Number(voteUnseen) + Number(challengeUnseen);

  const markEventsSeen = useCallback(() => {
    const next: SeenCommunityEvents = {
      voteRoundId: events.vote?.id ?? seen.voteRoundId,
      challengeSlug: events.challenge?.slug ?? seen.challengeSlug,
    };
    writeSeenCommunityEvents(next);
    setSeen(next);
  }, [events, seen]);

  // Community and Notifications both show the events, so opening either counts as seeing them.
  useEffect(() => {
    if (showsEvents && unseenEventCount > 0) {
      markEventsSeen();
    }
  }, [showsEvents, unseenEventCount, markEventsSeen]);

  return useMemo(
    () => ({
      unreadNotifications,
      events,
      unseenEventCount,
      setUnreadNotifications,
      refresh: refreshAttention,
    }),
    [unreadNotifications, events, unseenEventCount, refreshAttention],
  );
}
