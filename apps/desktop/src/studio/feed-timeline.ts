/**
 * Pure composition for the Community feed (`docs/feed.md`).
 *
 * The stream holds posts only: community items, the latest Pet Vote winner, the
 * latest shipped photo prize, and claimable limited drops. Live events (the open
 * vote, challenges, and the latest update) sit beside it in "Happening now".
 */

import type {
  FeedItem,
  PetChoiceCandidate,
  PetChoiceRound,
  StudioChallengeSummary,
} from "./studio-contract.js";

type DatedFeedEntry =
  | { readonly key: string; readonly kind: "community"; readonly item: FeedItem; readonly timestampMs: number }
  | { readonly key: string; readonly kind: "pet-choice-result"; readonly round: PetChoiceRound; readonly timestampMs: number }
  | { readonly key: string; readonly kind: "challenge-payoff"; readonly challenge: StudioChallengeSummary; readonly timestampMs: number };

export type FeedStreamEntry<TMotionPet = unknown> =
  | DatedFeedEntry
  | { readonly key: string; readonly kind: "motion-drops"; readonly pets: readonly TMotionPet[] };

export function isPetChoiceRoundOpen(round: PetChoiceRound | null | undefined, nowSeconds: number): boolean {
  if (!round || round.status !== "voting" || round.candidates.length === 0) {
    return false;
  }
  if (round.closesAt === null) {
    return false;
  }
  return nowSeconds < round.closesAt;
}

export function findOpenPetChoiceRound(
  rounds: readonly PetChoiceRound[],
  nowSeconds: number,
): PetChoiceRound | null {
  return rounds.find((round) => isPetChoiceRoundOpen(round, nowSeconds)) ?? null;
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

function feedItemSubjectKey(item: FeedItem): string {
  if (item.moment) return `moment:${item.moment.id}`;
  if (item.pet) return `pet:${item.pet.id}`;
  if (item.plugin) return `plugin:${item.plugin.id}`;
  return `event:${item.id}`;
}

/**
 * Sharing a pet, entering it in a challenge, and winning are separate server
 * events about one post. Only the newest one is shown.
 */
function keepNewestPerSubject(items: readonly FeedItem[]): readonly FeedItem[] {
  const newestBySubject = new Map<string, FeedItem>();
  for (const item of items) {
    const key = feedItemSubjectKey(item);
    const current = newestBySubject.get(key);
    if (!current || item.createdAt > current.createdAt) {
      newestBySubject.set(key, item);
    }
  }
  return [...newestBySubject.values()];
}

function findLatestPetChoiceResult(rounds: readonly PetChoiceRound[]): PetChoiceRound | null {
  const finished = rounds.filter((round) => round.status !== "voting" && round.winner !== null && round.candidates.length > 0);
  const closedAt = (round: PetChoiceRound): number => round.closesAt ?? round.opensAt ?? 0;
  return finished.sort((left, right) => closedAt(right) - closedAt(left))[0] ?? null;
}

function findLatestPhotoPrize(challenges: readonly StudioChallengeSummary[]): StudioChallengeSummary | null {
  const shipped = challenges.filter((challenge) => challenge.winner !== null && Boolean(challenge.photoPrize?.projectId));
  const settledAt = (challenge: StudioChallengeSummary): number => challenge.settledAt ?? challenge.endsAt;
  return shipped.sort((left, right) => settledAt(right) - settledAt(left))[0] ?? null;
}

export function composeFeedStream<TMotionPet>({
  communityItems,
  petChoiceRounds,
  pastChallenges,
  limitedDrops,
}: {
  readonly communityItems: readonly FeedItem[];
  readonly petChoiceRounds: readonly PetChoiceRound[];
  readonly pastChallenges: readonly StudioChallengeSummary[];
  /** Limited drops the viewer can still claim; the caller filters them. */
  readonly limitedDrops: readonly TMotionPet[];
}): readonly FeedStreamEntry<TMotionPet>[] {
  const dated: DatedFeedEntry[] = keepNewestPerSubject(communityItems).map((item) => ({
    key: `community:${item.id}`,
    kind: "community",
    item,
    timestampMs: item.createdAt * 1000,
  }));

  const result = findLatestPetChoiceResult(petChoiceRounds);
  if (result) {
    dated.push({
      key: `pet-choice-result:${result.id}`,
      kind: "pet-choice-result",
      round: result,
      timestampMs: (result.closesAt ?? result.opensAt ?? 0) * 1000,
    });
  }

  const photoPrize = findLatestPhotoPrize(pastChallenges);
  if (photoPrize) {
    dated.push({
      key: `challenge-payoff:${photoPrize.slug}`,
      kind: "challenge-payoff",
      challenge: photoPrize,
      timestampMs: (photoPrize.settledAt ?? photoPrize.endsAt) * 1000,
    });
  }

  dated.sort((left, right) => right.timestampMs - left.timestampMs || left.key.localeCompare(right.key));

  if (limitedDrops.length === 0) {
    return dated;
  }
  const [newest, ...older] = dated;
  return [
    ...(newest ? [newest] : []),
    { key: "limited-drops", kind: "motion-drops", pets: limitedDrops },
    ...older,
  ];
}
