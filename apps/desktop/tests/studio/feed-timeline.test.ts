import assert from "node:assert/strict";

import type { ResolvedAnnouncement } from "../../src/updates/announcements-contract.js";
import { composeFeedTimeline, orderPetChoiceCandidates } from "../../src/studio/feed-timeline.js";
import type { FeedItem, PetChoiceRound, StudioChallengeSummary } from "../../src/studio/studio-contract.js";

function sampleAnnouncement(id: string, publishedAt: string, pinned = false): ResolvedAnnouncement {
  return {
    id,
    startsAt: "2026-01-01T00:00:00Z",
    publishedAt,
    pinned,
    presentation: "feed",
    showInFeed: true,
    bannerDismissible: true,
    theme: "launch",
    category: "release",
    eyebrow: "Release",
    title: `Post ${id}`,
    body: "Body",
  };
}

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
  featured: false,
  tagline: "Cozy companion contest",
  rules: [],
  prizeLabel: "Winter Crown",
  rewardTargetKey: null,
  participationBadge: null,
  participationLabel: "",
  topEntries: [],
};

const withBallot = composeFeedTimeline({
  announcements: [
    sampleAnnouncement("pinned", "2026-12-15T10:00:00Z", true),
    sampleAnnouncement("older", "2026-12-10T10:00:00Z", false),
  ],
  communityItems: [
    sampleCommunityItem(1, Date.parse("2026-12-14T10:00:00Z") / 1000),
    sampleCommunityItem(2, Date.parse("2026-12-12T10:00:00Z") / 1000),
  ],
  petChoiceRounds: [openBallot],
  motionPets: [{ id: "hoodie-cat-motion" }],
  activeChallenge: sampleChallenge,
  nowMs: 1_700_100_000 * 1000,
});

assert.equal(withBallot.hero?.kind, "pet-choice");
assert.equal(withBallot.entries[0]?.kind, "announcement");
assert.equal(withBallot.entries[1]?.kind, "motion-drops");
assert.equal(withBallot.entries[2]?.kind, "community");
assert.equal(withBallot.entries[3]?.kind, "community");
assert.equal(withBallot.entries[4]?.kind, "challenge");
assert.equal(withBallot.entries[5]?.kind, "announcement");

const withoutBallot = composeFeedTimeline({
  announcements: [
    sampleAnnouncement("pinned", "2026-12-15T10:00:00Z", true),
    sampleAnnouncement("regular", "2026-12-11T10:00:00Z", false),
  ],
  communityItems: [],
  petChoiceRounds: [],
  motionPets: [],
  activeChallenge: null,
  nowMs: 1_700_100_000 * 1000,
});

assert.equal(withoutBallot.hero?.kind, "announcement");
if (withoutBallot.hero?.kind === "announcement") {
  assert.equal(withoutBallot.hero.post.id, "pinned");
}
assert.equal(withoutBallot.entries.length, 1);
assert.equal(withoutBallot.entries[0]?.key, "official:regular");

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

const withCompletedBallot = composeFeedTimeline({
  announcements: [
    sampleAnnouncement("pinned", "2026-12-15T10:00:00Z", true),
    sampleAnnouncement("regular", "2026-12-11T10:00:00Z", false),
  ],
  communityItems: [sampleCommunityItem(1, Date.parse("2026-12-14T10:00:00Z") / 1000)],
  petChoiceRounds: [olderCompletedBallot, latestCompletedBallot],
  motionPets: [],
  activeChallenge: null,
  nowMs: Date.parse("2026-12-15T12:00:00Z"),
});

assert.equal(withCompletedBallot.hero?.kind, "announcement");
const resultEntries = withCompletedBallot.entries.filter((entry) => entry.kind === "pet-choice-result");
assert.equal(resultEntries.length, 1);
assert.equal(resultEntries[0]?.key, "pet-choice-result:2026-12-08");
assert.deepEqual(
  withCompletedBallot.entries.map((entry) => entry.key),
  ["community:1", "pet-choice-result:2026-12-08", "official:regular"],
);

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
