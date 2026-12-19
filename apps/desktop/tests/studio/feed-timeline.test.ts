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
  featured: true,
  tagline: "Cozy companion contest",
  rules: [],
  prizeLabel: "Winter Crown",
  rewardTargetKey: null,
  participationBadge: null,
  participationLabel: "",
  topEntries: [],
};

// 1. Pinned UNSEEN official announcement takes Priority 1 over open Pet Vote and unentered Challenge.
const withUnseenPinned = composeFeedTimeline({
  announcements: [
    sampleAnnouncement("pinned", "2026-12-15T10:00:00Z", true),
    sampleAnnouncement("older", "2026-12-10T10:00:00Z", false),
  ],
  communityItems: [
    sampleCommunityItem(1, Date.parse("2026-12-14T10:00:00Z") / 1000),
    sampleCommunityItem(2, Date.parse("2026-12-12T10:00:00Z") / 1000),
  ],
  petChoiceRounds: [openBallot],
  motionPets: [{ id: "limited-cat-motion" }],
  activeChallenges: [sampleChallenge],
  nowMs: 1_700_100_000 * 1000,
});

assert.equal(withUnseenPinned.hero?.kind, "announcement");
assert.deepEqual(
  withUnseenPinned.railItems.map((item) => item.kind),
  ["pet-vote", "challenge", "limited-drop"],
);
assert.equal(withUnseenPinned.entries[0]?.kind, "community");
assert.equal(withUnseenPinned.entries[1]?.kind, "motion-drops");
assert.equal(withUnseenPinned.entries[2]?.kind, "community");
assert.equal(withUnseenPinned.entries[3]?.kind, "announcement");

// 2. Once pinned announcement is seen, open unvoted Pet Vote takes Slot 0; challenge stays in rail.
const seenPinned = composeFeedTimeline({
  announcements: [sampleAnnouncement("pinned", "2026-12-15T10:00:00Z", true)],
  communityItems: [],
  petChoiceRounds: [openBallot],
  motionPets: [],
  activeChallenges: [sampleChallenge],
  seenAnnouncementIds: new Set(["pinned"]),
  nowMs: 1_700_100_000 * 1000,
});

assert.equal(seenPinned.hero?.kind, "pet-choice");
assert.deepEqual(seenPinned.railItems.map((item) => item.kind), ["challenge"]);

// 3. Once Pet Vote is voted, unentered featured Challenge takes Slot 0; ballot yields to rail.
const votedBallot: PetChoiceRound = { ...openBallot, myVote: 1 };
const afterVote = composeFeedTimeline({
  announcements: [],
  communityItems: [],
  petChoiceRounds: [votedBallot],
  motionPets: [],
  activeChallenges: [sampleChallenge],
  nowMs: 1_700_100_000 * 1000,
});

assert.equal(afterVote.hero?.kind, "challenge");
assert.deepEqual(afterVote.railItems.map((item) => item.kind), ["pet-vote"]);

// 4. Once user has entered the featured challenge too, Slot 0 collapses to null so stream leads immediately.
const enteredChallenge: StudioChallengeSummary = {
  ...sampleChallenge,
  myEntry: {
    user: { username: "alvin", name: "Alvin", avatarUrl: null },
    kind: "moment",
    hearts: 2,
    createdAt: 1_700_050_000,
  },
};
const afterEnter = composeFeedTimeline({
  announcements: [],
  communityItems: [sampleCommunityItem(1, Date.parse("2026-12-14T10:00:00Z") / 1000)],
  petChoiceRounds: [votedBallot],
  motionPets: [],
  activeChallenges: [enteredChallenge],
  nowMs: 1_700_100_000 * 1000,
});

assert.equal(afterEnter.hero, null);
assert.deepEqual(afterEnter.railItems.map((item) => item.kind), ["pet-vote", "challenge"]);

// 5. Completed Pet Choice and ready Photo Contest payoff surface cleanly in chronological order.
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

const withPayoffs = composeFeedTimeline({
  announcements: [
    sampleAnnouncement("pinned", "2026-12-15T10:00:00Z", true),
    sampleAnnouncement("regular", "2026-12-11T10:00:00Z", false),
  ],
  communityItems: [sampleCommunityItem(1, Date.parse("2026-12-14T10:00:00Z") / 1000)],
  petChoiceRounds: [olderCompletedBallot, latestCompletedBallot],
  pastChallenges: [payoffPhotoChallenge],
  motionPets: [],
  activeChallenge: null,
  nowMs: Date.parse("2026-12-15T12:00:00Z"),
});

assert.equal(withPayoffs.hero?.kind, "announcement");
assert.deepEqual(
  withPayoffs.entries.map((entry) => entry.key),
  ["community:1", "challenge-payoff:photo-week-1", "pet-choice-result:2026-12-08", "official:regular"],
);

// 6. Deterministic ballot candidate ordering.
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
