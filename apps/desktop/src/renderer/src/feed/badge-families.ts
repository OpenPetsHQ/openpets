import { usageBadgeFamilies, type UsageFamilyId } from "../../../usage/usage-badges-core.js";

/** Where a badge's button leads, to do more of what it counts. */
export type BadgeAction =
  | "create-pet"
  | "dress-pet"
  | "remix-pet"
  | "make-plugin"
  | "post"
  | "open-feed"
  | "pet-vote"
  | "challenges"
  | "share-profile"
  | "leaderboard"
  | "my-pets"
  | "agents"
  | "plugins";

export interface BadgeStep {
  readonly id: string;
  readonly goal: number;
}

/** Badges that ask for more of the same thing, the first step first. */
export interface BadgeFamily {
  readonly id: string;
  readonly steps: readonly BadgeStep[];
  /** Null when time or other badges bring it closer. */
  readonly action: BadgeAction | null;
}

const USAGE_ACTIONS: Readonly<Record<UsageFamilyId, BadgeAction>> = {
  together: "my-pets",
  coworker: "agents",
  deep_work: "plugins",
  well_dressed: "my-pets",
  well_watered: "plugins",
};

function family(id: string, action: BadgeAction | null, steps: Readonly<Record<string, number>>): BadgeFamily {
  return { id, action, steps: Object.entries(steps).map(([badgeId, goal]) => ({ id: badgeId, goal })) };
}

/**
 * The badges someone can work towards in the app, with the ids and goals Studio awards them by
 * (`web/studio/studio/accounts/badges.py`). Followers are missing because the app has no following.
 */
export const BADGE_FAMILIES: readonly BadgeFamily[] = [
  family("moments", "post", { first_moment: 1, moments_10: 10, moments_50: 50 }),
  family("comments", "open-feed", { first_comment: 1, comments_10: 10, comments_50: 50 }),
  family("votes", "pet-vote", { votes_1: 1, votes_4: 4, votes_12: 12 }),
  family("pets", "create-pet", { first_share: 1, pets_3: 3, pets_10: 10 }),
  family("challenges", "challenges", { challenge_entry: 1, challenges_4: 4, challenges_12: 12 }),
  family("hearts", "share-profile", { hearts_10: 10, hearts_100: 100, hearts_1000: 1000 }),
  family("outfits", "dress-pet", { outfits_1: 1, outfits_5: 5 }),
  family("remixes", "remix-pet", { remixes_1: 1, remixes_5: 5 }),
  family("good_eye", "pet-vote", { good_eye_1: 1, good_eye_5: 5 }),
  family("playdates", "post", { playdate: 1 }),
  family("remixed", "share-profile", { remixed: 1, remixed_10: 10 }),
  family("wins", "challenges", { challenge_winner: 1, wins_3: 3 }),
  family("plugins", "make-plugin", { plugins_1: 1, plugins_3: 3 }),
  family("featured", "create-pet", { featured_1: 1, featured_3: 3 }),
  family("downloads", "share-profile", { downloads_25: 25, downloads_100: 100, downloads_500: 500 }),
  family("hearts_given", "open-feed", { hearts_given_10: 10, hearts_given_50: 50 }),
  family("loved_posts", "post", { post_hearts_10: 10 }),
  family("styles", "create-pet", { styles_3: 3 }),
  family("top_makers", "leaderboard", { makers_top3: 1 }),
  family("top_loved", "leaderboard", { loved_top3: 1 }),
  family("top_collectors", "leaderboard", { collectors_top3: 1 }),
  family("week_wins", "leaderboard", { week_first: 1 }),
  family("podiums", "leaderboard", { podium_4: 4 }),
  family("collection", null, { collector_10: 10, collector_25: 25 }),
  ...usageBadgeFamilies.map(({ id, steps }) => ({ id, steps, action: USAGE_ACTIONS[id] })),
  family("days", null, { year_1: 365 }),
];

/** The next badge of a family and how far it is. */
export interface BadgeGoal {
  readonly family: BadgeFamily;
  readonly badgeId: string;
  readonly goal: number;
  /** Null when Studio did not say. */
  readonly count: number | null;
}

function completionOf({ count, goal }: BadgeGoal): number {
  return (count ?? 0) / goal;
}

/** The next badge of every unfinished family, the closest first and those that only take time last. */
export function nextBadgeGoals(
  earnedIds: ReadonlySet<string>,
  progress: Readonly<Record<string, number>>,
): readonly BadgeGoal[] {
  const goals: BadgeGoal[] = [];
  for (const item of BADGE_FAMILIES) {
    // A higher badge is never followed by a lower one, even when the lower one was never awarded.
    const lastEarned = item.steps.reduce((last, step, index) => (earnedIds.has(step.id) ? index : last), -1);
    const next = item.steps[lastEarned + 1];
    if (!next) continue;
    const known = progress[item.id];
    goals.push({
      family: item,
      badgeId: next.id,
      goal: next.goal,
      count: known === undefined ? null : Math.min(Math.max(known, 0), next.goal),
    });
  }
  const waitingLast = (goal: BadgeGoal) => Number(goal.family.action === null);
  return goals.sort((left, right) => (
    waitingLast(left) - waitingLast(right) || completionOf(right) - completionOf(left)
  ));
}

/** How many of the badges someone can work towards they have. */
export function badgeCollectionCount(earnedIds: ReadonlySet<string>): { readonly earned: number; readonly total: number } {
  const all = BADGE_FAMILIES.flatMap((item) => item.steps);
  return { earned: all.filter((step) => earnedIds.has(step.id)).length, total: all.length };
}
