import { IconAward, IconDownload, IconHeartFilled, type Icon } from "@tabler/icons-react";

import collectorsTrophy from "../../../../assets/leaderboard-trophies/collectors.webp";
import lovedTrophy from "../../../../assets/leaderboard-trophies/loved.webp";
import makersTrophy from "../../../../assets/leaderboard-trophies/makers.webp";
import type { StudioLeaderboardId, StudioLeaderboardPeriod } from "../../../studio/studio-contract.js";

/** What the leaderboard page shows first. */
export interface LeaderboardView {
  readonly board: StudioLeaderboardId;
  readonly period: StudioLeaderboardPeriod;
}

interface BoardLook {
  readonly trophyUrl: string;
  readonly nameKey: string;
  readonly introKey: string;
  /** What the board counts, beside every number. */
  readonly scoreIcon: Icon;
  readonly scoreKey: string;
  readonly toNextKey: string;
  readonly joinKey: string;
  readonly actionKey: string;
  /** Awarded with the trophy. */
  readonly badgeId: string;
  readonly firstPeriod: StudioLeaderboardPeriod;
}

export const BOARD_LOOKS: Readonly<Record<StudioLeaderboardId, BoardLook>> = {
  makers: {
    trophyUrl: makersTrophy,
    nameKey: "cc.feed.leaderboard.makers.name",
    introKey: "cc.feed.leaderboard.makers.intro",
    scoreIcon: IconDownload,
    scoreKey: "cc.pet.about.statsDownloads",
    toNextKey: "cc.feed.leaderboard.makers.toNext",
    joinKey: "cc.feed.leaderboard.makers.join",
    actionKey: "cc.feed.leaderboard.makers.action",
    badgeId: "makers_top3",
    firstPeriod: "week",
  },
  loved: {
    trophyUrl: lovedTrophy,
    nameKey: "cc.feed.leaderboard.loved.name",
    introKey: "cc.feed.leaderboard.loved.intro",
    scoreIcon: IconHeartFilled,
    scoreKey: "cc.feed.leaderboard.loved.score",
    toNextKey: "cc.feed.leaderboard.loved.toNext",
    joinKey: "cc.feed.leaderboard.loved.join",
    actionKey: "cc.feed.badges.action.post",
    badgeId: "loved_top3",
    // Few people get hearts in one week, so the longer list is the livelier one.
    firstPeriod: "all",
  },
  collectors: {
    trophyUrl: collectorsTrophy,
    nameKey: "cc.feed.leaderboard.collectors.name",
    introKey: "cc.feed.leaderboard.collectors.intro",
    scoreIcon: IconAward,
    scoreKey: "cc.feed.profile.badgesTitle",
    toNextKey: "cc.feed.leaderboard.collectors.toNext",
    joinKey: "cc.feed.leaderboard.collectors.join",
    actionKey: "cc.feed.badges.see",
    badgeId: "collectors_top3",
    firstPeriod: "week",
  },
};
