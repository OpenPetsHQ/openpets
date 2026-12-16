/**
 * Pure timeline composition for the v5.0.0 Unified Community Feed (`docs/feed.md`).
 *
 * Enforces the visual hierarchy:
 * - At most ONE top hero in `All`: an open weekly Pet Choice ballot takes
 *   priority over a pinned official announcement.
 * - Remaining official announcements (`publishedAt`) and community items
 *   (`createdAt`) interleave chronologically descending.
 * - Motion Pet Drops and an active Challenge weave into the stream as native
 *   cards instead of stacking above the fold.
 */

import type { ResolvedAnnouncement } from "../updates/announcements-contract.js";
import type {
  FeedItem,
  PetChoiceCandidate,
  PetChoiceRound,
  StudioChallengeSummary,
} from "./studio-contract.js";

export type FeedTopHero =
  | { readonly kind: "pet-choice"; readonly round: PetChoiceRound }
  | { readonly kind: "announcement"; readonly post: ResolvedAnnouncement };

export type FeedStreamEntry<TMotionPet = unknown> =
  | { readonly key: string; readonly kind: "announcement"; readonly post: ResolvedAnnouncement; readonly timestampMs: number }
  | { readonly key: string; readonly kind: "community"; readonly item: FeedItem; readonly timestampMs: number }
  | { readonly key: string; readonly kind: "pet-choice-result"; readonly round: PetChoiceRound; readonly timestampMs: number }
  | { readonly key: string; readonly kind: "motion-drops"; readonly pets: readonly TMotionPet[] }
  | { readonly key: string; readonly kind: "challenge"; readonly challenge: StudioChallengeSummary };

export interface ComposedFeedTimeline<TMotionPet = unknown> {
  readonly hero: FeedTopHero | null;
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
  activeChallenge,
  nowMs = Date.now(),
}: {
  readonly announcements: readonly ResolvedAnnouncement[];
  readonly communityItems: readonly FeedItem[];
  readonly petChoiceRounds: readonly PetChoiceRound[];
  readonly motionPets: readonly TMotionPet[];
  readonly activeChallenge: StudioChallengeSummary | null;
  readonly nowMs?: number;
}): ComposedFeedTimeline<TMotionPet> {
  const nowSeconds = nowMs / 1000;
  const feedAnnouncements = announcements.filter((post) => post.showInFeed);
  const pinnedAnnouncement = feedAnnouncements.find((post) => post.pinned) ?? null;
  const openBallot = petChoiceRounds.find((round) => isPetChoiceRoundOpen(round, nowSeconds)) ?? null;

  let hero: FeedTopHero | null = null;
  let promotedAnnouncementId: string | null = null;

  if (openBallot) {
    hero = { kind: "pet-choice", round: openBallot };
  } else if (pinnedAnnouncement) {
    hero = { kind: "announcement", post: pinnedAnnouncement };
    promotedAnnouncementId = pinnedAnnouncement.id;
  }

  const chronological: Array<
    | { readonly key: string; readonly kind: "announcement"; readonly post: ResolvedAnnouncement; readonly timestampMs: number }
    | { readonly key: string; readonly kind: "community"; readonly item: FeedItem; readonly timestampMs: number }
    | { readonly key: string; readonly kind: "pet-choice-result"; readonly round: PetChoiceRound; readonly timestampMs: number }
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
    // Keep pinned official announcements ahead on exact timestamp ties.
    const leftPinned = left.kind === "announcement" && left.post.pinned ? 1 : 0;
    const rightPinned = right.kind === "announcement" && right.post.pinned ? 1 : 0;
    if (rightPinned !== leftPinned) {
      return rightPinned - leftPinned;
    }
    return left.key < right.key ? -1 : left.key > right.key ? 1 : 0;
  });

  const entries: FeedStreamEntry<TMotionPet>[] = [...chronological];

  if (motionPets.length > 0) {
    const motionIndex = Math.min(1, entries.length);
    entries.splice(motionIndex, 0, {
      key: "spotlight:motion-drops",
      kind: "motion-drops",
      pets: motionPets,
    });
  }

  if (activeChallenge) {
    const challengeIndex = Math.min(4, entries.length);
    entries.splice(challengeIndex, 0, {
      key: `spotlight:challenge:${activeChallenge.slug}`,
      kind: "challenge",
      challenge: activeChallenge,
    });
  }

  return { hero, entries };
}
