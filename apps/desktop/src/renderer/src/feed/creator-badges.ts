import challengeEntryArt from "../../../../assets/badges/challenge-entry.webp";
import challengeWinnerArt from "../../../../assets/badges/challenge-winner.webp";
import challenges12Art from "../../../../assets/badges/challenges-12.webp";
import challenges4Art from "../../../../assets/badges/challenges-4.webp";
import comments10Art from "../../../../assets/badges/comments-10.webp";
import comments50Art from "../../../../assets/badges/comments-50.webp";
import earlyMemberArt from "../../../../assets/badges/early-member.webp";
import firstCommentArt from "../../../../assets/badges/first-comment.webp";
import firstMomentArt from "../../../../assets/badges/first-moment.webp";
import firstShareArt from "../../../../assets/badges/first-share.webp";
import followers10Art from "../../../../assets/badges/followers-10.webp";
import followers100Art from "../../../../assets/badges/followers-100.webp";
import goodEye1Art from "../../../../assets/badges/good-eye-1.webp";
import goodEye5Art from "../../../../assets/badges/good-eye-5.webp";
import hearts10Art from "../../../../assets/badges/hearts-10.webp";
import hearts100Art from "../../../../assets/badges/hearts-100.webp";
import hearts1000Art from "../../../../assets/badges/hearts-1000.webp";
import outfitKeepsakeArt from "../../../../assets/badges/keepsake-outfit.webp";
import petKeepsakeArt from "../../../../assets/badges/keepsake-pet.webp";
import moments10Art from "../../../../assets/badges/moments-10.webp";
import moments50Art from "../../../../assets/badges/moments-50.webp";
import outfits1Art from "../../../../assets/badges/outfits-1.webp";
import outfits5Art from "../../../../assets/badges/outfits-5.webp";
import pets10Art from "../../../../assets/badges/pets-10.webp";
import pets3Art from "../../../../assets/badges/pets-3.webp";
import playdateArt from "../../../../assets/badges/playdate.webp";
import plugins1Art from "../../../../assets/badges/plugins-1.webp";
import plugins3Art from "../../../../assets/badges/plugins-3.webp";
import remixed10Art from "../../../../assets/badges/remixed-10.webp";
import remixedArt from "../../../../assets/badges/remixed.webp";
import remixes1Art from "../../../../assets/badges/remixes-1.webp";
import remixes5Art from "../../../../assets/badges/remixes-5.webp";
import specialArt from "../../../../assets/badges/special.webp";
import votes1Art from "../../../../assets/badges/votes-1.webp";
import votes12Art from "../../../../assets/badges/votes-12.webp";
import votes4Art from "../../../../assets/badges/votes-4.webp";
import wins3Art from "../../../../assets/badges/wins-3.webp";
import year1Art from "../../../../assets/badges/year-1.webp";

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
  pets_3: { artUrl: pets3Art, labelKey: "cc.feed.badge.pets3" },
  pets_10: { artUrl: pets10Art, labelKey: "cc.feed.badge.pets10" },
  outfits_1: { artUrl: outfits1Art, labelKey: "cc.feed.badge.outfits1" },
  outfits_5: { artUrl: outfits5Art, labelKey: "cc.feed.badge.outfits5" },
  remixes_1: { artUrl: remixes1Art, labelKey: "cc.feed.badge.remixes1" },
  remixes_5: { artUrl: remixes5Art, labelKey: "cc.feed.badge.remixes5" },
  remixed_10: { artUrl: remixed10Art, labelKey: "cc.feed.badge.remixed10" },
  plugins_1: { artUrl: plugins1Art, labelKey: "cc.feed.badge.plugins1" },
  plugins_3: { artUrl: plugins3Art, labelKey: "cc.feed.badge.plugins3" },
  moments_10: { artUrl: moments10Art, labelKey: "cc.feed.badge.moments10" },
  moments_50: { artUrl: moments50Art, labelKey: "cc.feed.badge.moments50" },
  comments_10: { artUrl: comments10Art, labelKey: "cc.feed.badge.comments10" },
  comments_50: { artUrl: comments50Art, labelKey: "cc.feed.badge.comments50" },
  votes_1: { artUrl: votes1Art, labelKey: "cc.feed.badge.votes1" },
  votes_4: { artUrl: votes4Art, labelKey: "cc.feed.badge.votes4" },
  votes_12: { artUrl: votes12Art, labelKey: "cc.feed.badge.votes12" },
  good_eye_1: { artUrl: goodEye1Art, labelKey: "cc.feed.badge.goodEye1" },
  good_eye_5: { artUrl: goodEye5Art, labelKey: "cc.feed.badge.goodEye5" },
  challenges_4: { artUrl: challenges4Art, labelKey: "cc.feed.badge.challenges4" },
  challenges_12: { artUrl: challenges12Art, labelKey: "cc.feed.badge.challenges12" },
  wins_3: { artUrl: wins3Art, labelKey: "cc.feed.badge.wins3" },
  hearts_10: { artUrl: hearts10Art, labelKey: "cc.feed.badge.hearts10" },
  hearts_1000: { artUrl: hearts1000Art, labelKey: "cc.feed.badge.hearts1000" },
  year_1: { artUrl: year1Art, labelKey: "cc.feed.badge.year1" },
  early_member: { artUrl: earlyMemberArt, labelKey: "cc.feed.badge.earlyMember" },
};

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

/** A claimed Motion reward: `pet:<pet>` or `outfit:<pet>:<outfit>`. */
export function describeKeepsake(claimedKey: string): EarnedArt {
  const [kind, petId = "", outfitId = ""] = claimedKey.split(":");
  const petName = sentenceFromId(petId.replace(/-motion$/, ""));
  return kind === "outfit"
    ? { artUrl: outfitKeepsakeArt, label: `${sentenceFromId(outfitId)} · ${petName}` }
    : { artUrl: petKeepsakeArt, label: petName };
}
