import React from "react";
import { IconAward } from "@tabler/icons-react";

import type { StudioCreatorProfile } from "../../../studio/studio-contract.js";
import { useI18n } from "../i18n.js";
import { resolveChallengeArt } from "./challenge-art.js";
import { prizeText } from "./ChallengePoster.js";
import { badgeCollectionCount, type BadgeAction } from "./badge-families.js";
import { BadgeGoals } from "./BadgeGoals.js";
import { describeCreatorBadge, describeKeepsake, type EarnedArt } from "./creator-badges.js";
import { formatMonth } from "./time-left.js";
import { TrophyTile } from "./TrophyTile.js";

function EarnedTile({ art, note }: { readonly art: EarnedArt; readonly note?: string }) {
  return (
    <div className="cc-earned-tile">
      <img src={art.artUrl} alt="" draggable={false} />
      <strong>{art.label}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}

export function trophyCountOf(profile: StudioCreatorProfile): number {
  return profile.badges.length + profile.challengeWins.length + Object.keys(profile.keepsakes.claimedKeys).length;
}

/** Everything a creator won, and on their own profile the badges to go for next. */
export function ProfileTrophiesTab({ profile, onOpenChallenge, onBadgeAction }: {
  readonly profile: StudioCreatorProfile;
  readonly onOpenChallenge: (slug: string) => void;
  readonly onBadgeAction: (action: BadgeAction) => void;
}) {
  const { t, locale } = useI18n();
  const keepsakeKeys = Object.keys(profile.keepsakes.claimedKeys);
  const newestBadges = [...profile.badges].sort((a, b) => b.earnedAt - a.earnedAt);
  const earnedIds = new Set(profile.badges.map((badge) => badge.id));
  const collection = badgeCollectionCount(earnedIds);
  const isEmpty = !profile.mine && trophyCountOf(profile) === 0 && profile.challengeEntries.length === 0;

  return (
    <div className="cc-profile-trophies">
      {profile.mine && (
        <BadgeGoals earnedIds={earnedIds} progress={profile.badgeProgress} onAction={onBadgeAction} />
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
                note={formatMonth(badge.earnedAt, locale)}
              />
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
