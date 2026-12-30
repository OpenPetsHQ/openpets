import challengeEntryArt from "../../../../assets/badges/challenge-entry.webp";
import challengeWinnerArt from "../../../../assets/badges/challenge-winner.webp";
import earlyMemberArt from "../../../../assets/badges/early-member.webp";
import firstCommentArt from "../../../../assets/badges/first-comment.webp";
import firstMomentArt from "../../../../assets/badges/first-moment.webp";
import firstShareArt from "../../../../assets/badges/first-share.webp";
import followers10Art from "../../../../assets/badges/followers-10.webp";
import followers100Art from "../../../../assets/badges/followers-100.webp";
import hearts100Art from "../../../../assets/badges/hearts-100.webp";
import outfitKeepsakeArt from "../../../../assets/badges/keepsake-outfit.webp";
import petKeepsakeArt from "../../../../assets/badges/keepsake-pet.webp";
import playdateArt from "../../../../assets/badges/playdate.webp";
import remixedArt from "../../../../assets/badges/remixed.webp";
import specialArt from "../../../../assets/badges/special.webp";

interface BadgeLook {
  readonly artUrl: string;
  readonly labelKey: string;
}

/** Every badge Studio awards by itself; the ids come from its API. */
const BADGE_LOOKS: Readonly<Record<string, BadgeLook>> = {
  first_share: { artUrl: firstShareArt, labelKey: "cc.feed.badge.firstShare" },
  first_moment: { artUrl: firstMomentArt, labelKey: "cc.feed.badge.firstMoment" },
  first_comment: { artUrl: firstCommentArt, labelKey: "cc.feed.badge.firstComment" },
  followers_10: { artUrl: followers10Art, labelKey: "cc.feed.badge.followers10" },
  followers_100: { artUrl: followers100Art, labelKey: "cc.feed.badge.followers100" },
  hearts_100: { artUrl: hearts100Art, labelKey: "cc.feed.badge.hearts100" },
  remixed: { artUrl: remixedArt, labelKey: "cc.feed.badge.remixed" },
  playdate: { artUrl: playdateArt, labelKey: "cc.feed.badge.playdate" },
  challenge_entry: { artUrl: challengeEntryArt, labelKey: "cc.feed.badge.challengeEntry" },
  challenge_winner: { artUrl: challengeWinnerArt, labelKey: "cc.feed.badge.challengeWinner" },
  early_member: { artUrl: earlyMemberArt, labelKey: "cc.feed.badge.earlyMember" },
};

/** The badges someone can still earn from inside the app, easiest first. */
const EARNABLE_BADGE_IDS = [
  "first_comment",
  "first_moment",
  "challenge_entry",
  "first_share",
  "hearts_100",
  "challenge_winner",
] as const;

function sentenceFromId(id: string): string {
  const words = id.split(/[:_-]+/).filter(Boolean).join(" ");
  return words.slice(0, 1).toUpperCase() + words.slice(1);
}

export interface EarnedArt {
  readonly artUrl: string;
  readonly label: string;
}

export function creatorBadgeArt(badgeId: string): string {
  return BADGE_LOOKS[badgeId]?.artUrl ?? specialArt;
}

export function describeCreatorBadge(badgeId: string, t: (key: string) => string): EarnedArt {
  const look = BADGE_LOOKS[badgeId];
  return {
    artUrl: creatorBadgeArt(badgeId),
    // Badges made for one event are not known here, so their id is spelled out.
    label: look ? t(look.labelKey) : sentenceFromId(badgeId),
  };
}

export function badgesStillToEarn(earnedIds: readonly string[]): readonly string[] {
  return EARNABLE_BADGE_IDS.filter((id) => !earnedIds.includes(id));
}

/** A claimed Motion reward: `pet:<pet>` or `outfit:<pet>:<outfit>`. */
export function describeKeepsake(claimedKey: string): EarnedArt {
  const [kind, petId = "", outfitId = ""] = claimedKey.split(":");
  const petName = sentenceFromId(petId.replace(/-motion$/, ""));
  return kind === "outfit"
    ? { artUrl: outfitKeepsakeArt, label: `${sentenceFromId(outfitId)} · ${petName}` }
    : { artUrl: petKeepsakeArt, label: petName };
}
