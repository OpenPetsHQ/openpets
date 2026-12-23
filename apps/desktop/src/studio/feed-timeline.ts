/**
 * Pure timeline composition for the v5.0.0 Community Hub (`docs/challenges.md`, `docs/feed.md`).
 *
 * Enforces the strict three-tier visual budget on `Community -> Feed`:
 * - Slot 0 (Smart Yielding Hero, max 1 card above the fold):
 *   1. Pinned unseen official announcement
 *   2. Open unvoted weekly Pet Choice ballot
 *   3. Featured unentered active consumer challenge
 *   4. Otherwise null so the rail and stream start immediately
 * - Slot 1 ("Happening Now" compact rail): clickable pills for live items NOT
 *   currently occupying Slot 0.
 * - Stream: chronological official `showInFeed` announcements, community items,
 *   Payoff Celebrations (completed Pet Choice & ready Photo Contest winners),
 *   and selective `motion-drops` only when the caller passes active unclaimed
 *   `limited_claim` drops.
 */

import type { ResolvedAnnouncement } from "../updates/announcements-contract.js";
import type {
  FeedItem,
  PetChoiceCandidate,
  PetChoiceRound,
  StudioChallengeSummary,
} from "./studio-contract.js";

export type FeedTopHero =
  | { readonly kind: "announcement"; readonly post: ResolvedAnnouncement }
  | { readonly kind: "pet-choice"; readonly round: PetChoiceRound }
  | { readonly kind: "challenge"; readonly challenge: StudioChallengeSummary };

export type FeedRailItem =
  | { readonly key: string; readonly kind: "challenge"; readonly count: number; readonly featuredSlug: string; readonly title: string }
  | { readonly key: string; readonly kind: "pet-vote"; readonly round: PetChoiceRound }
  | { readonly key: string; readonly kind: "limited-drop"; readonly count: number };

export type FeedStreamEntry<TMotionPet = unknown> =
  | { readonly key: string; readonly kind: "announcement"; readonly post: ResolvedAnnouncement; readonly timestampMs: number }
  | { readonly key: string; readonly kind: "community"; readonly item: FeedItem; readonly timestampMs: number }
  | { readonly key: string; readonly kind: "pet-choice-result"; readonly round: PetChoiceRound; readonly timestampMs: number }
  | { readonly key: string; readonly kind: "challenge-payoff"; readonly challenge: StudioChallengeSummary; readonly timestampMs: number }
  | { readonly key: string; readonly kind: "motion-drops"; readonly pets: readonly TMotionPet[] };

export interface ComposedFeedTimeline<TMotionPet = unknown> {
  readonly hero: FeedTopHero | null;
  readonly railItems: readonly FeedRailItem[];
  readonly entries: readonly FeedStreamEntry<TMotionPet>[];
}

export function isPetChoiceRoundOpen(round: PetChoiceRound | null | undefined, nowSeconds: number): boolean {
  if (!round || round.status !== "voting" || round.candidates.length === 0) {
    return false;
  }
  if (round.closesAt === null) {
    return false;
  }
  return nowSeconds < round.closesAt;
}

export function pickFeaturedPetChoiceRound(
  rounds: readonly PetChoiceRound[],
  nowSeconds: number,
): PetChoiceRound | null {
  const open = rounds.find((round) => isPetChoiceRoundOpen(round, nowSeconds));
  if (open) {
    return open;
  }
  return rounds.find((round) => round.candidates.length > 0 && round.winner !== null) ?? null;
}

export function pickFeaturedActiveChallenge(
  challenges: readonly StudioChallengeSummary[],
): StudioChallengeSummary | null {
  const active = challenges.filter((item) => item.status === "active");
  if (active.length === 0) {
    return null;
  }
  return active.find((item) => item.featured) ?? active[0] ?? null;
}

/**
 * Deterministic candidate ordering keyed by roundId + viewerId so ballot order
 * does not favor candidate #1 while staying stable across re-renders.
 */
export function orderPetChoiceCandidates(
  candidates: readonly PetChoiceCandidate[],
  roundId: string,
  viewerId?: string | null,
): readonly PetChoiceCandidate[] {
  const seed = `${roundId}:${viewerId ?? "anon"}`;
  const hashOf = (id: number): number => {
    const input = `${seed}:${id}`;
    let hash = 2166136261;
    for (let index = 0; index < input.length; index += 1) {
      hash ^= input.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  };
  return [...candidates].sort((left, right) => {
    const diff = hashOf(left.id) - hashOf(right.id);
    return diff !== 0 ? diff : left.id - right.id;
  });
}

function parseIsoTimestampMs(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function composeFeedTimeline<TMotionPet>({
  announcements,
  communityItems,
  petChoiceRounds,
  motionPets,
  activeChallenge = null,
  activeChallenges,
  pastChallenges = [],
  seenAnnouncementIds,
  nowMs = Date.now(),
}: {
  readonly announcements: readonly ResolvedAnnouncement[];
  readonly communityItems: readonly FeedItem[];
  readonly petChoiceRounds: readonly PetChoiceRound[];
  readonly motionPets: readonly TMotionPet[];
  readonly activeChallenge?: StudioChallengeSummary | null;
  readonly activeChallenges?: readonly StudioChallengeSummary[];
  readonly pastChallenges?: readonly StudioChallengeSummary[];
  readonly seenAnnouncementIds?: ReadonlySet<string>;
  readonly nowMs?: number;
}): ComposedFeedTimeline<TMotionPet> {
  const nowSeconds = nowMs / 1000;
  const seenIds = seenAnnouncementIds ?? new Set<string>();
  const feedAnnouncements = announcements.filter((post) => post.showInFeed);
  const pinnedAnnouncement = feedAnnouncements.find((post) => post.pinned && !seenIds.has(post.id)) ?? null;
  const openBallot = petChoiceRounds.find((round) => isPetChoiceRoundOpen(round, nowSeconds)) ?? null;
  const liveChallenges = activeChallenges
    ? activeChallenges.filter((item) => item.status === "active")
    : activeChallenge
      ? [activeChallenge]
      : [];
  const featuredChallenge = pickFeaturedActiveChallenge(liveChallenges);
  const unenteredFeaturedChallenge = featuredChallenge && !featuredChallenge.myEntry ? featuredChallenge : null;

  let hero: FeedTopHero | null = null;
  let promotedAnnouncementId: string | null = null;

  if (pinnedAnnouncement) {
    hero = { kind: "announcement", post: pinnedAnnouncement };
    promotedAnnouncementId = pinnedAnnouncement.id;
  } else if (openBallot && openBallot.myVote === null) {
    hero = { kind: "pet-choice", round: openBallot };
  } else if (unenteredFeaturedChallenge) {
    hero = { kind: "challenge", challenge: unenteredFeaturedChallenge };
  }

  // Slot 1: Compact "Happening Now" rail for live items NOT occupying Slot 0.
  const railItems: FeedRailItem[] = [];
  if (openBallot && hero?.kind !== "pet-choice") {
    railItems.push({
      key: `rail:pet-vote:${openBallot.id}`,
      kind: "pet-vote",
      round: openBallot,
    });
  }
  const railChallenges = hero?.kind === "challenge"
    ? liveChallenges.filter((item) => item.slug !== hero.challenge.slug)
    : liveChallenges;
  if (railChallenges.length > 0) {
    const primary = pickFeaturedActiveChallenge(railChallenges) ?? railChallenges[0]!;
    railItems.push({
      key: `rail:challenges:${primary.slug}`,
      kind: "challenge",
      count: railChallenges.length,
      featuredSlug: primary.slug,
      title: primary.title,
    });
  }
  if (motionPets.length > 0) {
    railItems.push({
      key: "rail:limited-drop",
      kind: "limited-drop",
      count: motionPets.length,
    });
  }

  const chronological: Array<
    | { readonly key: string; readonly kind: "announcement"; readonly post: ResolvedAnnouncement; readonly timestampMs: number }
    | { readonly key: string; readonly kind: "community"; readonly item: FeedItem; readonly timestampMs: number }
    | { readonly key: string; readonly kind: "pet-choice-result"; readonly round: PetChoiceRound; readonly timestampMs: number }
    | { readonly key: string; readonly kind: "challenge-payoff"; readonly challenge: StudioChallengeSummary; readonly timestampMs: number }
  > = [];

  const latestCompletedBallot =
    petChoiceRounds
      .filter(
        (round) =>
          round.id !== openBallot?.id
          && !isPetChoiceRoundOpen(round, nowSeconds)
          && round.candidates.length > 0
          && round.winner !== null,
      )
      .sort((left, right) => {
        const rightTs = right.closesAt ?? right.opensAt ?? 0;
        const leftTs = left.closesAt ?? left.opensAt ?? 0;
        return rightTs - leftTs;
      })[0] ?? null;

  if (latestCompletedBallot) {
    chronological.push({
      key: `pet-choice-result:${latestCompletedBallot.id}`,
      kind: "pet-choice-result",
      round: latestCompletedBallot,
      timestampMs: (latestCompletedBallot.closesAt ?? latestCompletedBallot.opensAt ?? 0) * 1000,
    });
  }

  const payoffChallenge =
    pastChallenges
      .filter(
        (challenge) =>
          challenge.winner !== null
          && challenge.photoPrize !== null
          && Boolean(challenge.photoPrize.projectId),
      )
      .sort((left, right) => (right.settledAt ?? right.endsAt) - (left.settledAt ?? left.endsAt))[0] ?? null;

  if (payoffChallenge) {
    chronological.push({
      key: `challenge-payoff:${payoffChallenge.slug}`,
      kind: "challenge-payoff",
      challenge: payoffChallenge,
      timestampMs: (payoffChallenge.settledAt ?? payoffChallenge.endsAt) * 1000,
    });
  }

  for (const post of feedAnnouncements) {
    if (post.id === promotedAnnouncementId) {
      continue;
    }
    chronological.push({
      key: `official:${post.id}`,
      kind: "announcement",
      post,
      timestampMs: parseIsoTimestampMs(post.publishedAt),
    });
  }

  for (const item of communityItems) {
    chronological.push({
      key: `community:${item.id}`,
      kind: "community",
      item,
      timestampMs: item.createdAt * 1000,
    });
  }

  chronological.sort((left, right) => {
    if (right.timestampMs !== left.timestampMs) {
      return right.timestampMs - left.timestampMs;
    }
    const leftPinned = left.kind === "announcement" && left.post.pinned ? 1 : 0;
    const rightPinned = right.kind === "announcement" && right.post.pinned ? 1 : 0;
    if (rightPinned !== leftPinned) {
      return rightPinned - leftPinned;
    }
    return left.key < right.key ? -1 : left.key > right.key ? 1 : 0;
  });

  const entries: FeedStreamEntry<TMotionPet>[] = [...chronological];

  // Caller filters `motionPets` strictly to active unclaimed `limited_claim` drops.
  if (motionPets.length > 0) {
    const motionIndex = Math.min(1, entries.length);
    entries.splice(motionIndex, 0, {
      key: "spotlight:motion-drops",
      kind: "motion-drops",
      pets: motionPets,
    });
  }

  return { hero, railItems, entries };
}
