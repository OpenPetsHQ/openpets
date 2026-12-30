import type { StudioChallengeSummary } from "../../../studio/studio-contract.js";
import adventureTrophy from "../../../../assets/challenge-trophies/adventure.webp";
import cozyTrophy from "../../../../assets/challenge-trophies/cozy.webp";
import cupTrophy from "../../../../assets/challenge-trophies/cup.webp";
import dreamyTrophy from "../../../../assets/challenge-trophies/dreamy.webp";
import hackathonTrophy from "../../../../assets/challenge-trophies/hackathon.webp";
import heroesTrophy from "../../../../assets/challenge-trophies/heroes.webp";
import launchTrophy from "../../../../assets/challenge-trophies/launch.webp";
import photoTrophy from "../../../../assets/challenge-trophies/photo.webp";
import workdayTrophy from "../../../../assets/challenge-trophies/workday.webp";
import { safeStudioMediaUrl } from "../components/PetSprite.js";

type TrophyId = "adventure" | "cozy" | "cup" | "dreamy" | "hackathon" | "heroes" | "launch" | "photo" | "workday";

const TROPHY_IMAGES: Readonly<Record<TrophyId, string>> = {
  adventure: adventureTrophy,
  cozy: cozyTrophy,
  cup: cupTrophy,
  dreamy: dreamyTrophy,
  hackathon: hackathonTrophy,
  heroes: heroesTrophy,
  launch: launchTrophy,
  photo: photoTrophy,
  workday: workdayTrophy,
};

/** Older challenges carry no artwork key, but their address still says what they were about. */
const TROPHY_WORDS: readonly (readonly [RegExp, TrophyId])[] = [
  [/photo/, "photo"],
  [/dream|moon|star/, "dreamy"],
  [/cozy|animal|friend/, "cozy"],
  [/adventur|mountain|woodland/, "adventure"],
  [/hero/, "heroes"],
  [/workday|desk|office/, "workday"],
  [/hack|build|plugin/, "hackathon"],
  [/launch/, "launch"],
];

export interface ChallengeArt {
  readonly imageUrl: string;
  /** A trophy is a cut-out object; a picture was supplied with the challenge and fills its area. */
  readonly kind: "trophy" | "picture";
  readonly toneClass: string;
}

function findTrophy(text: string): TrophyId | null {
  return TROPHY_WORDS.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

export function resolveChallengeArt(challenge: {
  readonly slug: string;
  readonly coverImage?: string | null;
}): ChallengeArt {
  const cover = challenge.coverImage ?? "";
  const trophy = findTrophy(cover) ?? findTrophy(challenge.slug) ?? "cup";
  const toneClass = `is-tone-${trophy}`;
  const customPicture = safeStudioMediaUrl(cover || undefined);
  if (customPicture) {
    return { imageUrl: customPicture, kind: "picture", toneClass };
  }
  return { imageUrl: TROPHY_IMAGES[trophy], kind: "trophy", toneClass };
}

/** What the winner entered: their photo, or their pet standing still. */
export function challengeWinnerPicture({ winner }: Pick<StudioChallengeSummary, "winner">): string | undefined {
  return safeStudioMediaUrl(
    winner?.moment?.images[0]?.url
    ?? winner?.pet?.poseUrl
    ?? winner?.user.avatarUrl
    ?? undefined,
  );
}
