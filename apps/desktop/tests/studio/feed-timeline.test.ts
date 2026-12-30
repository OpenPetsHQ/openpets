import assert from "node:assert/strict";

import { composeFeedStream, findOpenPetChoiceRound, orderPetChoiceCandidates } from "../../src/studio/feed-timeline.js";
import type { FeedItem, PetChoiceRound, StudioChallengeSummary } from "../../src/studio/studio-contract.js";

function sampleCommunityItem(id: number, createdAt: number): FeedItem {
  return {
    id,
    kind: "moment",
    createdAt,
    actor: { username: "alvin", name: "Alvin", avatarUrl: null },
    data: {},
    comments: { count: 0, preview: [] },
    moment: {
      id: `mom_${id}`,
      author: { username: "alvin", name: "Alvin", avatarUrl: null },
      caption: `Moment ${id}`,
      scene: null,
      pets: [],
      images: [],
      hearts: 0,
      hearted: false,
      comments: 0,
      createdAt,
      mine: false,
      playdate: false,
      challenge: null,
    },
  };
}

const openBallot: PetChoiceRound = {
  id: "2026-12-14",
  theme: "Winter",
  status: "voting",
  opensAt: 1_700_000_000,
  closesAt: 1_700_600_000,
  winner: null,
  projectId: null,
  totalVotes: 20,
  myVote: null,
  candidates: [
    { id: 1, imageUrl: null, votes: 10 },
    { id: 2, imageUrl: null, votes: 10 },
  ],
};

const sampleChallenge: StudioChallengeSummary = {
  id: "ch_1",
  slug: "winter-jam",
  title: "Winter Jam",
  description: "Make a cozy companion",
  startsAt: 1_700_000_000,
  endsAt: 1_700_900_000,
  prizeCredits: 500,
  entryKinds: ["pet"],
  judgingMode: "hearts",
  status: "active",
  settledAt: null,
  entries: 5,
  myEntry: null,
  winner: null,
  winnerNote: "",
  photoPrize: null,
  coverImage: "builtin:cozy",
  coverFit: "cover",
  theme: "amber",
  category: "community",
  featured: true,
  tagline: "Cozy companion contest",
  rules: [],
  prizeLabel: "Winter Crown",
  rewardTargetKey: null,
  participationBadge: null,
  participationLabel: "",
  topEntries: [],
};

// 1. A post that was shared, entered in a challenge, and won shows once, as its newest event.
const shared = sampleCommunityItem(1, 1_700_000_000);
const entered: FeedItem = { ...shared, id: 2, kind: "challenge_entry", createdAt: 1_700_000_100 };
const won: FeedItem = { ...shared, id: 3, kind: "challenge_won", createdAt: 1_700_000_200 };
const otherPost = sampleCommunityItem(4, 1_700_000_150);
const merged = composeFeedStream({
  communityItems: [won, otherPost, entered, shared],
  petChoiceRounds: [],
  pastChallenges: [],
  limitedDrops: [],
});
assert.deepEqual(merged.map((entry) => entry.key), ["community:3", "community:4"]);

// 2. Limited drops never push the newest post off the top.
const withDrops = composeFeedStream({
  communityItems: [otherPost, sampleCommunityItem(5, 1_700_000_300)],
  petChoiceRounds: [],
  pastChallenges: [],
  limitedDrops: [{ id: "limited-cat-motion" }],
});
assert.deepEqual(withDrops.map((entry) => entry.kind), ["community", "motion-drops", "community"]);

// 3. A vote leaves "Happening now" the moment it closes.
assert.equal(findOpenPetChoiceRound([openBallot], 1_700_599_999)?.id, openBallot.id);
assert.equal(findOpenPetChoiceRound([openBallot], 1_700_600_000), null);

// 4. Completed Pet Choice and ready Photo Contest payoff surface cleanly in chronological order.
const olderCompletedBallot: PetChoiceRound = {
  ...openBallot,
  id: "2026-12-01",
  status: "done",
  opensAt: 1_699_000_000,
  closesAt: 1_699_500_000,
  winner: 1,
};

const latestCompletedBallot: PetChoiceRound = {
  ...openBallot,
  id: "2026-12-08",
  status: "done",
  opensAt: 1_699_600_000,
  closesAt: Date.parse("2026-12-13T10:00:00Z") / 1000,
  winner: 2,
};

const payoffPhotoChallenge: StudioChallengeSummary = {
  ...sampleChallenge,
  slug: "photo-week-1",
  status: "done",
  settledAt: Date.parse("2026-12-14T08:00:00Z") / 1000,
  winner: {
    user: { username: "mira", name: "Mira", avatarUrl: null },
    kind: "moment",
    hearts: 42,
    createdAt: Date.parse("2026-12-10T08:00:00Z") / 1000,
  },
  photoPrize: { status: "ready", projectId: "proj_photo_1" },
};

const withPayoffs = composeFeedStream({
  communityItems: [sampleCommunityItem(1, Date.parse("2026-12-14T10:00:00Z") / 1000)],
  petChoiceRounds: [openBallot, olderCompletedBallot, latestCompletedBallot],
  pastChallenges: [payoffPhotoChallenge],
  limitedDrops: [],
});
assert.deepEqual(
  withPayoffs.map((entry) => entry.key),
  ["community:1", "challenge-payoff:photo-week-1", "pet-choice-result:2026-12-08"],
);

// 5. Deterministic ballot candidate ordering.
const candidates = [
  { id: 1, imageUrl: null, votes: 1 },
  { id: 2, imageUrl: null, votes: 2 },
  { id: 3, imageUrl: null, votes: 3 },
  { id: 4, imageUrl: null, votes: 4 },
];
const orderA = orderPetChoiceCandidates(candidates, "2026-12-14", "usr_1").map((c) => c.id);
const orderB = orderPetChoiceCandidates(candidates, "2026-12-14", "usr_1").map((c) => c.id);
assert.deepEqual(orderA, orderB);
assert.equal(new Set(orderA).size, 4);

console.log("feed-timeline tests passed");
