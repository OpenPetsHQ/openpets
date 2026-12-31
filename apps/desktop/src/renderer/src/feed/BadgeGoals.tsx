import React, { useState } from "react";
import { IconChevronRight } from "@tabler/icons-react";

import type { StudioLeaderboardId } from "../../../studio/studio-contract.js";
import { useI18n } from "../i18n.js";
import { nextBadgeGoals, type BadgeAction, type BadgeGoal } from "./badge-families.js";
import { describeCreatorBadge } from "./creator-badges.js";
import { BOARD_LOOKS } from "./leaderboard-boards.js";
import "./badge-goals.css";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** Two rows on a wide window; the rest opens on request. */
const FIRST_GOAL_COUNT = 6;

const HOW_KEYS: Readonly<Record<string, string>> = {
  pets: "cc.feed.badges.how.pets",
  outfits: "cc.feed.badges.how.outfits",
  remixes: "cc.feed.badges.how.remixes",
  plugins: "cc.feed.badges.how.plugins",
  moments: "cc.feed.badges.how.moments",
  comments: "cc.feed.badges.how.comments",
  playdates: "cc.feed.badges.how.playdates",
  votes: "cc.feed.badges.how.votes",
  good_eye: "cc.feed.badges.how.goodEye",
  challenges: "cc.feed.badges.how.challenges",
  wins: "cc.feed.badges.how.wins",
  hearts: "cc.feed.badges.how.hearts",
  remixed: "cc.feed.badges.how.remixed",
  days: "cc.feed.badges.how.days",
  week_wins: "cc.feed.badges.how.weekWins",
  podiums: "cc.feed.badges.how.podiums",
  downloads: "cc.feed.badges.how.downloads",
  hearts_given: "cc.feed.badges.how.heartsGiven",
  loved_posts: "cc.feed.badges.how.lovedPosts",
  featured: "cc.feed.badges.how.featured",
  styles: "cc.feed.badges.how.styles",
  collection: "cc.feed.badges.how.collection",
  together: "cc.feed.badges.how.together",
  coworker: "cc.feed.badges.how.coworker",
  deep_work: "cc.feed.badges.how.deepWork",
  well_dressed: "cc.feed.badges.how.wellDressed",
  well_watered: "cc.feed.badges.how.wellWatered",
};

/** Families that ask for a place among the first three of one leaderboard. */
const FAMILY_BOARDS: Readonly<Record<string, StudioLeaderboardId>> = {
  top_makers: "makers",
  top_loved: "loved",
  top_collectors: "collectors",
};

function describeHow(familyId: string, t: Translate): string {
  const board = FAMILY_BOARDS[familyId];
  if (board) {
    return t("cc.feed.badges.how.top3", { board: t(BOARD_LOOKS[board].nameKey) });
  }
  return t(HOW_KEYS[familyId] ?? familyId);
}

const ACTION_KEYS: Readonly<Record<BadgeAction, string>> = {
  "create-pet": "cc.studio.createCta",
  "dress-pet": "cc.feed.badges.action.dress",
  "remix-pet": "cc.remix.entry.title",
  "make-plugin": "cc.plugins.build.new",
  post: "cc.feed.badges.action.post",
  "open-feed": "cc.feed.badges.action.feed",
  "pet-vote": "cc.feed.badges.action.vote",
  challenges: "cc.credits.earn.challenge.browse",
  "share-profile": "cc.feed.profile.shareProfile",
  leaderboard: "cc.feed.badges.action.leaderboard",
  "my-pets": "cc.feed.badges.action.myPets",
  agents: "cc.feed.badges.action.agents",
  plugins: "cc.feed.badges.action.plugins",
};

/** The badges someone can earn next, the closest first. */
export function BadgeGoals({ earnedIds, progress, onAction }: {
  readonly earnedIds: ReadonlySet<string>;
  readonly progress: Readonly<Record<string, number>>;
  readonly onAction: (action: BadgeAction) => void;
}) {
  const { t } = useI18n();
  const [showsAll, setShowsAll] = useState(false);
  const goals = nextBadgeGoals(earnedIds, progress);
  if (goals.length === 0) return null;

  const shown = showsAll ? goals : goals.slice(0, FIRST_GOAL_COUNT);
  return (
    <section className="cc-challenges-lane">
      <h3 className="cc-challenges-lane-title">{t("cc.feed.badges.next")}</h3>
      <div className="cc-badge-goals">
        {shown.map((goal) => <GoalCard key={goal.badgeId} goal={goal} onAction={onAction} />)}
      </div>
      {shown.length < goals.length && (
        <button type="button" className="cc-link-button cc-badge-goals-more" onClick={() => setShowsAll(true)}>
          {t("cc.feed.badges.showAll", { count: goals.length })}
        </button>
      )}
    </section>
  );
}

function GoalCard({ goal: { family, badgeId, goal, count }, onAction }: {
  readonly goal: BadgeGoal;
  readonly onAction: (action: BadgeAction) => void;
}) {
  const { t } = useI18n();
  const { artUrl, label } = describeCreatorBadge(badgeId, t);
  const { action } = family;
  const filled = Math.round(((count ?? 0) / goal) * 100);

  return (
    <article className="cc-badge-goal">
      <span className="cc-badge-goal-art" style={{ "--filled": `${filled}%` } as React.CSSProperties} aria-hidden="true">
        <img src={artUrl} alt="" draggable={false} />
        {filled > 0 && <img src={artUrl} alt="" draggable={false} className="is-filled" />}
      </span>
      <div className="cc-badge-goal-copy">
        <strong>{label}</strong>
        <p>{describeHow(family.id, t)}</p>
        {count !== null && (
          <div className="cc-badge-goal-progress">
            <progress value={count} max={goal} aria-label={label} />
            <span>{t("cc.feed.badges.progress", { count, goal })}</span>
          </div>
        )}
        {action && (
          <button type="button" className="cc-link-button" onClick={() => onAction(action)}>
            {t(ACTION_KEYS[action])}
            <IconChevronRight aria-hidden="true" />
          </button>
        )}
      </div>
    </article>
  );
}
