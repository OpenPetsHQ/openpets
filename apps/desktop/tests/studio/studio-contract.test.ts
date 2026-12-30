import assert from "node:assert/strict";

import {
  buildSafeStudioWebUrl,
  buildShareUrl,
  parseChallengeDetail,
  parseChallengesSnapshot,
  parseCreatorProfile,
  parseLeaderboard,
  parseFeedPage,
  parseNotificationsPage,
  parsePetChoiceSnapshot,
  parseStudioCommentThread,
  resolveCatalogOrStudioMediaUrl,
  resolveStudioMediaUrl,
} from "../../src/studio/studio-contract.js";

const ORIGIN = "https://studio-api.openpets.dev";

// 1. Studio media URL allowlist (any /api/ path on configured origin; no off-origin, userinfo, or traversal)
assert.equal(
  resolveStudioMediaUrl(ORIGIN, "/api/community/pet_123/atlas.webp?v=2"),
  "https://studio-api.openpets.dev/api/community/pet_123/atlas.webp?v=2",
);
assert.equal(
  resolveStudioMediaUrl(ORIGIN, "/api/uploads/img_1.webp"),
  "https://studio-api.openpets.dev/api/uploads/img_1.webp",
);
assert.equal(
  resolveStudioMediaUrl(ORIGIN, "/api/v2/custom-media/hero.png?v=4"),
  "https://studio-api.openpets.dev/api/v2/custom-media/hero.png?v=4",
);
assert.equal(resolveStudioMediaUrl(ORIGIN, "https://evil.example/api/uploads/img_1.webp"), null);
assert.equal(resolveStudioMediaUrl(ORIGIN, "/admin/secret"), null);
assert.equal(resolveStudioMediaUrl(ORIGIN, "/api/uploads/../auth/me"), null);
assert.equal(resolveStudioMediaUrl(ORIGIN, "/api/uploads/%2e%2e/auth/me"), null);
assert.equal(resolveStudioMediaUrl(ORIGIN, "https://user:pass@studio-api.openpets.dev/api/uploads/a.webp"), null);

assert.equal(
  resolveCatalogOrStudioMediaUrl(ORIGIN, "https://openpets.dev/pets/motion/hoodie-cat/idle.webp"),
  "https://openpets.dev/pets/motion/hoodie-cat/idle.webp",
);
assert.equal(resolveCatalogOrStudioMediaUrl(ORIGIN, "https://evil.example/pets/cat.webp"), null);

// 2. Canonical share URLs & Studio web paths
assert.equal(buildShareUrl({ kind: "moment", id: "mom_123" }), "https://openpets.dev/studio/moments/mom_123");
assert.equal(buildShareUrl({ kind: "community-pet", id: "pet_abc" }), "https://openpets.dev/studio/community/pet_abc");
assert.equal(buildShareUrl({ kind: "catalog-pet", id: "hoodie-cat-motion" }), "https://openpets.dev/pets/hoodie-cat-motion");
assert.equal(buildShareUrl({ kind: "plugin", id: "openpets.pomodoro" }), "https://openpets.dev/plugins/openpets.pomodoro");
assert.equal(buildShareUrl({ kind: "pet-choice", roundId: "2026-12-14" }), "https://openpets.dev/studio/pet-choice?round=2026-12-14");
assert.throws(() => buildShareUrl({ kind: "moment", id: "../evil" }));
assert.throws(() => buildShareUrl({ kind: "pet-choice", roundId: "not-a-date" }));

assert.equal(buildSafeStudioWebUrl("/studio/u/alvin"), "https://openpets.dev/studio/u/alvin");
assert.throws(() => buildSafeStudioWebUrl("https://evil.example/studio"));
assert.throws(() => buildSafeStudioWebUrl("/studio/../admin"));

// 3. Feed page parsing across event kinds + malformed-entry resilience
const feed = parseFeedPage(
  {
    items: [
      {
        id: 101,
        kind: "pet_shared",
        createdAt: 1700000100,
        actor: { username: "alvin", name: "Alvin", avatarPath: "/api/creators/alvin/avatar.webp?v=1" },
        data: {},
        comments: { count: 2, preview: [] },
        pet: {
          id: "pet_cat",
          name: "Mochi",
          description: "Sleepy tabby",
          style: "pixel",
          creator: { username: "alvin", name: "Alvin", avatarPath: "/api/creators/alvin/avatar.webp?v=1" },
          hearts: 14,
          downloads: 42,
          views: 100,
          hearted: true,
          featured: true,
          publishedAt: 1700000100,
          remixOf: null,
          mine: false,
          atlasPath: "/api/community/pet_cat/atlas.webp?v=3",
          outfits: [{ id: "hat", name: "Party Hat", atlasPath: "/api/community/pet_cat/outfits/hat/atlas.webp" }],
          comments: 2,
          remixes: 1,
        },
      },
      {
        id: 100,
        kind: "moment",
        createdAt: 1700000050,
        actor: { username: "mira", name: "Mira", avatarPath: null },
        data: {},
        comments: { count: 0, preview: [] },
        moment: {
          id: "mom_9",
          author: { username: "mira", name: "Mira", avatarPath: null },
          caption: "Coding with Hoodie Cat!",
          scene: null,
          pets: [
            {
              source: "catalog",
              id: "hoodie-cat-motion",
              name: "Hoodie Cat",
              format: "motion",
              previewClip: "https://openpets.dev/pets/motion/hoodie-cat/idle.webp",
              atlasUrl: "https://openpets.dev/pets/motion/hoodie-cat/thumb.webp",
              rows: 1,
              row: "idle",
              x: 0.5,
              flip: false,
            },
          ],
          images: [{ id: "up_1", path: "/api/uploads/up_1.webp", width: 1200, height: 800 }],
          hearts: 5,
          hearted: false,
          comments: 0,
          createdAt: 1700000050,
          mine: true,
          playdate: false,
          challenge: null,
        },
      },
      {
        id: 99,
        kind: "challenge_entry",
        createdAt: 1700000010,
        actor: { username: "dev1", name: "Dev One", avatarPath: null },
        data: { challenge: { slug: "spring", title: "Spring Jam" } },
        comments: { count: 0, preview: [] },
        plugin: {
          id: "openpets.clock",
          name: "Desk Clock",
          description: "Shows the time",
          category: "utility",
          version: "1.2.0",
          iconUrl: "/api/marketplace/media/abc",
          sourceUrl: "https://github.com/openpets/clock",
          homepageUrl: null,
          license: "MIT",
          hearts: 8,
          hearted: false,
          downloads: 90,
        },
      },
      // Malformed item should be skipped without breaking the page
      { id: 98, kind: "unknown_kind", actor: null },
    ],
    next: 99,
  },
  ORIGIN,
);

assert.equal(feed.items.length, 3);
assert.equal(feed.next, 99);
assert.equal(feed.items[0]?.pet?.atlasUrl, "https://studio-api.openpets.dev/api/community/pet_cat/atlas.webp?v=3");
assert.equal(feed.items[1]?.moment?.pets[0]?.format, "motion");
assert.equal(feed.items[1]?.moment?.images[0]?.url, "https://studio-api.openpets.dev/api/uploads/up_1.webp");
assert.equal(feed.items[2]?.plugin?.iconUrl, "https://studio-api.openpets.dev/api/marketplace/media/abc");

// Off-origin plugin icons must be stripped to null
const untrustedPluginFeed = parseFeedPage(
  {
    items: [
      {
        id: 102,
        kind: "challenge_entry",
        createdAt: 1700000011,
        actor: { username: "dev1", name: "Dev One", avatarPath: null },
        data: {},
        comments: { count: 0, preview: [] },
        plugin: {
          id: "openpets.evil-icon",
          name: "Bad Icon",
          description: "",
          category: "utility",
          version: "1.0.0",
          iconUrl: "https://evil.example/tracker.png",
          hearts: 0,
          hearted: false,
          downloads: 0,
        },
      },
    ],
    next: null,
  },
  ORIGIN,
);
assert.equal(untrustedPluginFeed.items[0]?.plugin?.iconUrl, null);

// 4. Pet Choice & Challenges & Comments parsing
const ballot = parsePetChoiceSnapshot(
  {
    enabled: true,
    rounds: [
      {
        id: "2026-12-14",
        theme: "Cozy Winter",
        status: "voting",
        opensAt: 1700000000,
        closesAt: 1700604800,
        winner: null,
        projectId: null,
        totalVotes: 33,
        myVote: 2,
        candidates: [
          { id: 1, imagePath: "/api/pet-choice/2026-12-14/candidates/1.png?v=1", votes: 12 },
          { id: 2, imagePath: "/api/pet-choice/2026-12-14/candidates/2.png?v=1", votes: 21 },
        ],
      },
    ],
  },
  ORIGIN,
);
assert.equal(ballot.enabled, true);
assert.equal(ballot.rounds[0]?.myVote, 2);
assert.equal(
  ballot.rounds[0]?.candidates[0]?.imageUrl,
  "https://studio-api.openpets.dev/api/pet-choice/2026-12-14/candidates/1.png?v=1",
);

const challenges = parseChallengesSnapshot({
  active: [
    {
      id: "ch_1",
      slug: "winter-pets",
      title: "Winter Pets",
      description: "Build a cozy winter companion",
      startsAt: 1700000000,
      endsAt: 1700900000,
      prizeCredits: 500,
      entryKinds: ["pet", "moment"],
      status: "active",
      entries: 12,
    },
  ],
  upcoming: [],
});
assert.equal(challenges.active.length, 1);
assert.equal(challenges.active[0]?.slug, "winter-pets");

const thread = parseStudioCommentThread(
  {
    count: 2,
    comments: [
      {
        id: "c_1",
        parentId: null,
        author: { username: "alvin", name: "Alvin", avatarPath: null },
        body: "Love this!",
        createdAt: 1700000100,
        mine: true,
        canDelete: true,
        deleted: false,
        replies: [
          {
            id: "c_2",
            parentId: "c_1",
            author: { username: "mira", name: "Mira", avatarPath: null },
            body: "Thank you!",
            createdAt: 1700000120,
            mine: false,
            canDelete: true,
            deleted: false,
          },
        ],
      },
    ],
  },
  ORIGIN,
);
assert.equal(thread.count, 2);
assert.equal(thread.comments[0]?.replies.length, 1);

// Phase 3: media allowlists for companions, challenge covers, and web starter art
assert.equal(
  resolveStudioMediaUrl(ORIGIN, "/api/companions/alvin/atlas.webp?v=1"),
  "https://studio-api.openpets.dev/api/companions/alvin/atlas.webp?v=1",
);
assert.equal(
  resolveStudioMediaUrl(ORIGIN, "/api/challenges/covers/0123456789abcdef.webp"),
  "https://studio-api.openpets.dev/api/challenges/covers/0123456789abcdef.webp",
);
assert.equal(
  resolveCatalogOrStudioMediaUrl(ORIGIN, "https://openpets.dev/studio/challenges/launch.webp"),
  "https://openpets.dev/studio/challenges/launch.webp",
);
assert.equal(resolveStudioMediaUrl(ORIGIN, "/api/companions/../secrets"), null);

const detail = parseChallengeDetail(
  {
    id: "ch_2",
    slug: "v5-launch",
    title: "v5 Launch",
    description: "Celebrate launch",
    startsAt: 1700000000,
    endsAt: 1700900000,
    prizeCredits: 0,
    entryKinds: ["moment"],
    judgingMode: "hearts",
    status: "active",
    settledAt: null,
    entryCount: 1,
    coverImage: "builtin:launch",
    theme: "launch",
    category: "featured",
    featured: true,
    tagline: "Show your desk buddy",
    rules: ["One entry per person"],
    prizeLabel: "Launch Crown",
    participationBadge: "v5_launch",
    participationLabel: "v5 Launch Keepsake",
    topEntries: [
      {
        user: { username: "mira", name: "Mira", avatarPath: "/api/creators/mira/avatar.webp?v=cat-mochi" },
        kind: "moment",
        hearts: 7,
        thumbnailPath: null,
        label: "Desk cat!",
      },
    ],
    entries: [
      {
        user: { username: "mira", name: "Mira", avatarPath: "/api/creators/mira/avatar.webp?v=cat-mochi" },
        kind: "moment",
        hearts: 7,
        createdAt: 1700000100,
        moment: {
          id: "mom_1",
          author: { username: "mira", name: "Mira", avatarPath: null },
          caption: "Desk cat!",
          scene: null,
          pets: [],
          images: [],
          hearts: 7,
          hearted: false,
          comments: 0,
          createdAt: 1700000100,
          mine: false,
          playdate: false,
          challenge: { slug: "v5-launch", title: "v5 Launch" },
        },
      },
    ],
  },
  ORIGIN,
);
assert.equal(detail.featured, true);
assert.equal(detail.theme, "launch");
assert.equal(detail.coverImage, "builtin:launch");
assert.equal(detail.entryCount, 1);
assert.equal(detail.items[0]?.hearts, 7);
assert.equal(detail.topEntries[0]?.label, "Desk cat!");

const profile = parseCreatorProfile(
  {
    username: "mira",
    name: "Mira",
    displayName: "Mira",
    avatarPath: "/api/creators/mira/avatar.webp?v=cat-mochi",
    avatarPet: { source: "catalog", id: "mochi", name: "Mochi", format: "motion", rows: 11 },
    mine: true,
    bio: "Cozy companion fan",
    coverPath: "/api/creators/mira/cover.webp?v=abcd",
    coverTemplate: "beach",
    companion: { source: "own", id: "proj123", name: "Pip", atlasPath: "/api/companions/mira/atlas.webp?v=1", outfitId: "scarf" },
    hearts: 12,
    downloads: 4,
    views: 30,
    badges: [{ id: "v5_launch", earnedAt: 1700000100 }],
    badgeProgress: { pets: 2, hearts: "many" },
    keepsakes: { claimedKeys: { "pet:star": "2026-12-19T00:00:00Z" }, challengeWonSlugs: ["v5-launch"], votedRoundIds: ["2026-12-14"], voteCount: 1 },
    challenges: {
      wins: [{ slug: "v5-launch", title: "v5 Launch", category: "featured", theme: "launch", coverImage: "builtin:launch", prizeLabel: "Crown", prizeCredits: 0, settledAt: 1700900000 }],
      entries: [],
    },
    joinedAt: 1700000000,
    counts: { pets: 0, moments: 2 },
    pets: [],
  },
  ORIGIN,
);
assert.equal(profile.companion?.atlasUrl, "https://studio-api.openpets.dev/api/companions/mira/atlas.webp?v=1");
assert.equal(profile.companion?.outfitId, "scarf");
assert.equal(profile.coverTemplate, "beach");
// A Studio that does not know photos yet only has pet avatars.
assert.equal(profile.avatarPhoto, false);
assert.deepEqual(profile.badgeProgress, { pets: 2 });
assert.equal(profile.keepsakes.voteCount, 1);
assert.equal(profile.challengeWins[0]?.slug, "v5-launch");

const leaderboard = parseLeaderboard(
  {
    board: "loved",
    period: "all",
    weekEndsAt: 1700000000,
    places: [
      { username: "mira", rank: 1, score: 9, pets: [{ id: "p1", name: "Pip", posePath: "/api/community/p1/pose.webp" }] },
      { username: "", rank: 2 },
    ],
    me: { username: "tom", rank: 71, score: 1, toNext: 3 },
    lastWinners: [{ username: "ann", rank: 1, score: 4 }, null],
  },
  ORIGIN,
);
assert.deepEqual(leaderboard.places.map((place) => place.username), ["mira"]);
assert.equal(leaderboard.places[0]?.pets[0]?.poseUrl, "https://studio-api.openpets.dev/api/community/p1/pose.webp");
// The viewer keeps their place when it is further down than the list goes.
assert.equal(leaderboard.me?.rank, 71);
assert.equal(leaderboard.toNext, 3);
assert.deepEqual(leaderboard.lastWinners.map((winner) => winner.name), ["ann"]);

const notes = parseNotificationsPage(
  {
    unread: 1,
    next: null,
    items: [
      {
        id: 42,
        kind: "challenge_won",
        read: false,
        createdAt: 1700000200,
        actor: null,
        data: { credits: 0 },
        challenge: { slug: "v5-launch", title: "v5 Launch" },
      },
    ],
  },
  ORIGIN,
);
assert.equal(notes.unread, 1);
assert.equal(notes.items[0]?.challenge?.slug, "v5-launch");

const challengesWithCustomCover = parseChallengesSnapshot({
  active: [
    {
      id: "ch_custom",
      slug: "spring-art",
      title: "Spring Art",
      description: "Custom cover URL resolved via Studio origin",
      startsAt: 1700000000,
      endsAt: 1700900000,
      prizeCredits: 0,
      entryKinds: ["moment"],
      status: "active",
      entries: 1,
      coverImage: "/api/challenges/covers/spring-2026-banner.png?v=2",
    },
    {
      id: "ch_evil",
      slug: "evil-cover",
      title: "Evil Cover",
      description: "Off-origin cover must be stripped",
      startsAt: 1700000000,
      endsAt: 1700900000,
      prizeCredits: 0,
      entryKinds: ["moment"],
      status: "active",
      entries: 0,
      coverImage: "https://evil.example/api/challenges/covers/x.webp",
    },
  ],
  upcoming: [],
}, ORIGIN);
assert.equal(
  challengesWithCustomCover.active[0]?.coverImage,
  "https://studio-api.openpets.dev/api/challenges/covers/spring-2026-banner.png?v=2",
);
assert.equal(challengesWithCustomCover.active[1]?.coverImage, null);

console.log("studio-contract tests passed");
