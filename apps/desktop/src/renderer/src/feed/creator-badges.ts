import challengeEntryArt from "../../../../assets/badges/challenge-entry.webp";
import challengeWinnerArt from "../../../../assets/badges/challenge-winner.webp";
import challenges12Art from "../../../../assets/badges/challenges-12.webp";
import challenges4Art from "../../../../assets/badges/challenges-4.webp";
import collector10Art from "../../../../assets/badges/collector-10.webp";
import collector25Art from "../../../../assets/badges/collector-25.webp";
import collectorsTop3Art from "../../../../assets/badges/collectors-top3.webp";
import comments10Art from "../../../../assets/badges/comments-10.webp";
import comments50Art from "../../../../assets/badges/comments-50.webp";
import downloads100Art from "../../../../assets/badges/downloads-100.webp";
import downloads25Art from "../../../../assets/badges/downloads-25.webp";
import downloads500Art from "../../../../assets/badges/downloads-500.webp";
import earlyMemberArt from "../../../../assets/badges/early-member.webp";
import featured1Art from "../../../../assets/badges/featured-1.webp";
import featured3Art from "../../../../assets/badges/featured-3.webp";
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
import heartsGiven10Art from "../../../../assets/badges/hearts-given-10.webp";
import heartsGiven50Art from "../../../../assets/badges/hearts-given-50.webp";
import outfitKeepsakeArt from "../../../../assets/badges/keepsake-outfit.webp";
import petKeepsakeArt from "../../../../assets/badges/keepsake-pet.webp";
import lovedTop3Art from "../../../../assets/badges/loved-top3.webp";
import makersTop3Art from "../../../../assets/badges/makers-top3.webp";
import moments10Art from "../../../../assets/badges/moments-10.webp";
import moments50Art from "../../../../assets/badges/moments-50.webp";
import outfits1Art from "../../../../assets/badges/outfits-1.webp";
import outfits5Art from "../../../../assets/badges/outfits-5.webp";
import pets10Art from "../../../../assets/badges/pets-10.webp";
import pets3Art from "../../../../assets/badges/pets-3.webp";
import playdateArt from "../../../../assets/badges/playdate.webp";
import plugins1Art from "../../../../assets/badges/plugins-1.webp";
import plugins3Art from "../../../../assets/badges/plugins-3.webp";
import podium4Art from "../../../../assets/badges/podium-4.webp";
import postHearts10Art from "../../../../assets/badges/post-hearts-10.webp";
import remixed10Art from "../../../../assets/badges/remixed-10.webp";
import remixedArt from "../../../../assets/badges/remixed.webp";
import remixes1Art from "../../../../assets/badges/remixes-1.webp";
import remixes5Art from "../../../../assets/badges/remixes-5.webp";
import specialArt from "../../../../assets/badges/special.webp";
import styles3Art from "../../../../assets/badges/styles-3.webp";
import votes1Art from "../../../../assets/badges/votes-1.webp";
import votes12Art from "../../../../assets/badges/votes-12.webp";
import votes4Art from "../../../../assets/badges/votes-4.webp";
import weekFirstArt from "../../../../assets/badges/week-first.webp";
import wins3Art from "../../../../assets/badges/wins-3.webp";
import year1Art from "../../../../assets/badges/year-1.webp";
import together7Art from "../../../../assets/badges/together-7.webp";
import together30Art from "../../../../assets/badges/together-30.webp";
import together100Art from "../../../../assets/badges/together-100.webp";
import together365Art from "../../../../assets/badges/together-365.webp";
import coworker1Art from "../../../../assets/badges/coworker-1.webp";
import coworker10Art from "../../../../assets/badges/coworker-10.webp";
import coworker50Art from "../../../../assets/badges/coworker-50.webp";
import deepWork10Art from "../../../../assets/badges/deep-work-10.webp";
import deepWork50Art from "../../../../assets/badges/deep-work-50.webp";
import deepWork200Art from "../../../../assets/badges/deep-work-200.webp";
import wellDressed5Art from "../../../../assets/badges/well-dressed-5.webp";
import wellDressed15Art from "../../../../assets/badges/well-dressed-15.webp";
import wellWatered7Art from "../../../../assets/badges/well-watered-7.webp";
import wellWatered30Art from "../../../../assets/badges/well-watered-30.webp";
import wellWatered100Art from "../../../../assets/badges/well-watered-100.webp";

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
  makers_top3: { artUrl: makersTop3Art, labelKey: "cc.feed.badge.makersTop3" },
  loved_top3: { artUrl: lovedTop3Art, labelKey: "cc.feed.badge.lovedTop3" },
  collectors_top3: { artUrl: collectorsTop3Art, labelKey: "cc.feed.badge.collectorsTop3" },
  week_first: { artUrl: weekFirstArt, labelKey: "cc.feed.badge.weekFirst" },
  podium_4: { artUrl: podium4Art, labelKey: "cc.feed.badge.podium4" },
  downloads_25: { artUrl: downloads25Art, labelKey: "cc.feed.badge.downloads25" },
  downloads_100: { artUrl: downloads100Art, labelKey: "cc.feed.badge.downloads100" },
  downloads_500: { artUrl: downloads500Art, labelKey: "cc.feed.badge.downloads500" },
  hearts_given_10: { artUrl: heartsGiven10Art, labelKey: "cc.feed.badge.heartsGiven10" },
  hearts_given_50: { artUrl: heartsGiven50Art, labelKey: "cc.feed.badge.heartsGiven50" },
  post_hearts_10: { artUrl: postHearts10Art, labelKey: "cc.feed.badge.postHearts10" },
  featured_1: { artUrl: featured1Art, labelKey: "cc.feed.badge.featured1" },
  featured_3: { artUrl: featured3Art, labelKey: "cc.feed.badge.featured3" },
  styles_3: { artUrl: styles3Art, labelKey: "cc.feed.badge.styles3" },
  collector_10: { artUrl: collector10Art, labelKey: "cc.feed.badge.collector10" },
  collector_25: { artUrl: collector25Art, labelKey: "cc.feed.badge.collector25" },
  together_7: { artUrl: together7Art, labelKey: "cc.feed.badge.together_7" },
  together_30: { artUrl: together30Art, labelKey: "cc.feed.badge.together_30" },
  together_100: { artUrl: together100Art, labelKey: "cc.feed.badge.together_100" },
  together_365: { artUrl: together365Art, labelKey: "cc.feed.badge.together_365" },
  coworker_1: { artUrl: coworker1Art, labelKey: "cc.feed.badge.coworker_1" },
  coworker_10: { artUrl: coworker10Art, labelKey: "cc.feed.badge.coworker_10" },
  coworker_50: { artUrl: coworker50Art, labelKey: "cc.feed.badge.coworker_50" },
  deep_work_10: { artUrl: deepWork10Art, labelKey: "cc.feed.badge.deep_work_10" },
  deep_work_50: { artUrl: deepWork50Art, labelKey: "cc.feed.badge.deep_work_50" },
  deep_work_200: { artUrl: deepWork200Art, labelKey: "cc.feed.badge.deep_work_200" },
  well_dressed_5: { artUrl: wellDressed5Art, labelKey: "cc.feed.badge.well_dressed_5" },
  well_dressed_15: { artUrl: wellDressed15Art, labelKey: "cc.feed.badge.well_dressed_15" },
  well_watered_7: { artUrl: wellWatered7Art, labelKey: "cc.feed.badge.well_watered_7" },
  well_watered_30: { artUrl: wellWatered30Art, labelKey: "cc.feed.badge.well_watered_30" },
  well_watered_100: { artUrl: wellWatered100Art, labelKey: "cc.feed.badge.well_watered_100" },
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
