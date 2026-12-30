import {
  IconArrowsShuffle,
  IconConfetti,
  IconEgg,
  IconFlag,
  IconHeart,
  IconMessageCircle,
  IconPhoto,
  IconShare,
  IconSparkles,
  IconTrophy,
  IconUsers,
  type Icon,
} from "@tabler/icons-react";

interface BadgeLook {
  readonly icon: Icon;
  readonly labelKey: string;
}

/** Every badge Studio awards by itself; the ids come from its API. */
const BADGE_LOOKS: Readonly<Record<string, BadgeLook>> = {
  first_share: { icon: IconShare, labelKey: "cc.feed.badge.firstShare" },
  first_moment: { icon: IconPhoto, labelKey: "cc.feed.badge.firstMoment" },
  first_comment: { icon: IconMessageCircle, labelKey: "cc.feed.badge.firstComment" },
  followers_10: { icon: IconUsers, labelKey: "cc.feed.badge.followers10" },
  followers_100: { icon: IconUsers, labelKey: "cc.feed.badge.followers100" },
  hearts_100: { icon: IconHeart, labelKey: "cc.feed.badge.hearts100" },
  remixed: { icon: IconArrowsShuffle, labelKey: "cc.feed.badge.remixed" },
  playdate: { icon: IconConfetti, labelKey: "cc.feed.badge.playdate" },
  challenge_entry: { icon: IconFlag, labelKey: "cc.feed.badge.challengeEntry" },
  challenge_winner: { icon: IconTrophy, labelKey: "cc.feed.badge.challengeWinner" },
  early_member: { icon: IconEgg, labelKey: "cc.feed.badge.earlyMember" },
};

/** Badges made for one event have no name here, so their id is spelled out. */
function wordsFromId(badgeId: string): string {
  const words = badgeId.split(/[_-]+/).filter(Boolean).join(" ");
  return words.slice(0, 1).toUpperCase() + words.slice(1);
}

export function describeCreatorBadge(
  badgeId: string,
  t: (key: string) => string,
): { readonly icon: Icon; readonly label: string } {
  const look = BADGE_LOOKS[badgeId];
  if (!look) {
    return { icon: IconSparkles, label: wordsFromId(badgeId) };
  }
  return { icon: look.icon, label: t(look.labelKey) };
}
