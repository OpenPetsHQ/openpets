import React from "react";
import { IconAward, IconLock } from "@tabler/icons-react";

import type { StudioCreatorProfile } from "../../../studio/studio-contract.js";
import type { UsageProgress } from "../../../usage/usage-badges-core.js";
import { useI18n } from "../i18n.js";
import { resolveChallengeArt } from "./challenge-art.js";
import { prizeText } from "./ChallengePoster.js";
import { badgeCollectionCount, type BadgeAction } from "./badge-families.js";
import { BadgeGoals } from "./BadgeGoals.js";
import { describeCreatorBadge, describeKeepsake, type EarnedArt } from "./creator-badges.js";
import { BOARD_LOOKS } from "./leaderboard-boards.js";
import { formatMonth } from "./time-left.js";
import { TrophyTile } from "./TrophyTile.js";
import { ownBadges } from "./usage-badges.js";

function EarnedTile({ art, note, children }: {
  readonly art: EarnedArt;
  readonly note?: React.ReactNode;
  readonly children?: React.ReactNode;
}) {
  return (
    <div className="cc-earned-tile">
      <img src={art.artUrl} alt="" draggable={false} />
      <strong>{art.label}</strong>
      {note && <small>{note}</small>}
      {children}
    </div>
  );
}

export function trophyCountOf(profile: StudioCreatorProfile, usage: UsageProgress | null): number {
  return ownBadges(profile.badges, usage).length
    + profile.challengeWins.length
    + profile.leaderboardWins.length
    + Object.keys(profile.keepsakes.claimedKeys).length;
}

/** Everything a creator won, and on their own profile the badges to go for next. */
export function ProfileTrophiesTab({ profile, usage, busyBadgeId, onShowBadge, onOpenChallenge, onBadgeAction }: {
  readonly profile: StudioCreatorProfile;
  /** What this computer counted, on the user's own profile only. */
  readonly usage: UsageProgress | null;
  readonly busyBadgeId: string | null;
  readonly onShowBadge: (badgeId: string, shown: boolean) => void;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onBadgeAction: (action: BadgeAction) => void;
}) {
  const { t, locale } = useI18n();
  const keepsakeKeys = Object.keys(profile.keepsakes.claimedKeys);
  const newestBadges = [...ownBadges(profile.badges, usage)].sort((a, b) => b.earnedAt - a.earnedAt);
  const earnedIds = new Set(newestBadges.map((badge) => badge.id));
  const collection = badgeCollectionCount(earnedIds);
  const isEmpty = !profile.mine && trophyCountOf(profile, usage) === 0 && profile.challengeEntries.length === 0;

  return (
    <div className="cc-profile-trophies">
      {profile.mine && (
        <BadgeGoals earnedIds={earnedIds} progress={{ ...profile.badgeProgress, ...usage?.counts }} onAction={onBadgeAction} />
      )}

      {profile.leaderboardWins.length > 0 && (
        <section className="cc-challenges-lane">
          <h3 className="cc-challenges-lane-title">{t("cc.feed.profile.leaderboardWinsTitle")}</h3>
          <div className="cc-earned-tiles">
            {profile.leaderboardWins.map(({ board, best, times }) => (
              <EarnedTile
                key={board}
                art={{ artUrl: BOARD_LOOKS[board].trophyUrl, label: t(BOARD_LOOKS[board].nameKey) }}
                note={times > 1 ? `#${best} · ${times}×` : `#${best}`}
              />
            ))}
          </div>
        </section>
      )}

      {profile.challengeWins.length > 0 && (
        <section className="cc-challenges-lane">
          <h3 className="cc-challenges-lane-title">{t("cc.feed.profile.challengeWinsTitle")}</h3>
          <div className="cc-trophy-tiles">
            {profile.challengeWins.map((win) => (
              <TrophyTile
                key={win.slug}
                art={resolveChallengeArt(win)}
                title={win.title}
                onOpen={() => onOpenChallenge(win.slug)}
              >
                <span>{prizeText(win, t)}</span>
              </TrophyTile>
            ))}
          </div>
        </section>
      )}

      {newestBadges.length > 0 && (
        <section className="cc-challenges-lane">
          <h3 className="cc-challenges-lane-title">
            {t("cc.feed.profile.badgesTitle")}
            <span className="cc-badge-collection">
              {t("cc.feed.badges.progress", { count: collection.earned, goal: collection.total })}
            </span>
          </h3>
          <div className="cc-earned-tiles">
            {newestBadges.map((badge) => (
              <EarnedTile
                key={badge.id}
                art={describeCreatorBadge(badge.id, t)}
                note={badge.shown === false
                  ? <><IconLock aria-hidden="true" />{t("cc.feed.badges.private")}</>
                  : formatMonth(badge.earnedAt, locale)}
              >
                {profile.mine && badge.shown !== null && (
                  <button
                    type="button"
                    className="cc-link-button"
                    disabled={busyBadgeId !== null}
                    onClick={() => onShowBadge(badge.id, !badge.shown)}
                  >
                    {t(badge.shown ? "cc.feed.badges.hide" : "cc.feed.badges.show")}
                  </button>
                )}
              </EarnedTile>
            ))}
          </div>
        </section>
      )}

      {keepsakeKeys.length > 0 && (
        <section className="cc-challenges-lane">
          <h3 className="cc-challenges-lane-title">{t("cc.feed.profile.keepsakesTitle")}</h3>
          <div className="cc-earned-tiles">
            {keepsakeKeys.map((key) => <EarnedTile key={key} art={describeKeepsake(key)} />)}
          </div>
        </section>
      )}

      {profile.challengeEntries.length > 0 && (
        <section className="cc-challenges-lane">
          <h3 className="cc-challenges-lane-title">{t("cc.feed.profile.entriesTitle")}</h3>
          <div className="cc-next-challenges">
            {profile.challengeEntries.map((entry) => {
              const art = resolveChallengeArt(entry);
              return (
                <button
                  key={`${entry.slug}-${entry.subjectId}`}
                  type="button"
                  className={`cc-next-challenge ${art.toneClass}`}
                  onClick={() => onOpenChallenge(entry.slug)}
                >
                  <span className="cc-next-challenge-art">
                    <img src={art.imageUrl} alt="" className={`is-${art.kind}`} />
                  </span>
                  <span className="cc-next-challenge-copy">
                    <strong>{entry.title}</strong>
                    <span>{t("cc.feed.challenges.yourEntryHearts", { hearts: String(entry.hearts) })}</span>
                  </span>
                  {entry.won && (
                    <span className="cc-next-challenge-status">{t("cc.feed.badge.challengeWinner")}</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {isEmpty && (
        <div className="cc-challenges-empty">
          <IconAward size={22} aria-hidden="true" />
          <strong>{t("cc.feed.profile.noTrophiesTitle")}</strong>
          <p>{t("cc.feed.profile.noTrophiesBody")}</p>
        </div>
      )}
    </div>
  );
}
