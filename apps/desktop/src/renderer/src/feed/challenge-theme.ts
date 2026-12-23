import adventureCover from "../../../../assets/challenge-covers/adventure.webp";
import cozyCover from "../../../../assets/challenge-covers/cozy.webp";
import dreamyCover from "../../../../assets/challenge-covers/dreamy.webp";
import hackathonCover from "../../../../assets/challenge-covers/hackathon.webp";
import heroesCover from "../../../../assets/challenge-covers/heroes.webp";
import launchCover from "../../../../assets/challenge-covers/launch.webp";
import photoContestCover from "../../../../assets/challenge-covers/photo-contest.webp";
import workdayCover from "../../../../assets/challenge-covers/workday.webp";
import type { StudioChallengeTheme } from "../../../studio/studio-contract.js";
import { safePetImage } from "../components/PetSprite.js";

const BUNDLED_COVERS: Readonly<Record<string, string>> = {
  launch: launchCover,
  adventure: adventureCover,
  "photo-contest": photoContestCover,
  cozy: cozyCover,
  heroes: heroesCover,
  hackathon: hackathonCover,
  workday: workdayCover,
  dreamy: dreamyCover,
};

const COVER_KEY_PATTERN = /^(?:builtin:)?([a-z0-9-]+)$/;
const STUDIO_CHALLENGE_PATH_PATTERN = /^\/studio\/challenges\/([a-z0-9-]+)\.webp$/;

export function resolveDesktopChallengeCover(
  coverImage: string | null | undefined,
  fallbackCategory: string = "community",
): string {
  const raw = typeof coverImage === "string" ? coverImage.trim() : "";
  if (raw) {
    const keyMatch = raw.match(COVER_KEY_PATTERN);
    if (keyMatch && Object.hasOwn(BUNDLED_COVERS, keyMatch[1]!)) {
      return BUNDLED_COVERS[keyMatch[1]!]!;
    }
    const pathMatch = raw.match(STUDIO_CHALLENGE_PATH_PATTERN);
    if (pathMatch && Object.hasOwn(BUNDLED_COVERS, pathMatch[1]!)) {
      return BUNDLED_COVERS[pathMatch[1]!]!;
    }
    const safeUrl = safePetImage(raw);
    if (safeUrl) {
      return safeUrl;
    }
  }
  if (fallbackCategory === "photo") {
    return BUNDLED_COVERS["photo-contest"]!;
  }
  if (fallbackCategory === "featured") {
    return BUNDLED_COVERS.launch!;
  }
  if (fallbackCategory === "hackathon") {
    return BUNDLED_COVERS.hackathon!;
  }
  return BUNDLED_COVERS.cozy!;
}

export function challengeThemeClass(theme: StudioChallengeTheme | string | null | undefined): string {
  switch (theme) {
    case "launch":
      return "is-theme-launch";
    case "amber":
      return "is-theme-amber";
    case "mint":
      return "is-theme-mint";
    case "violet":
      return "is-theme-violet";
    case "blue":
      return "is-theme-blue";
    case "rose":
      return "is-theme-rose";
    default:
      return "is-theme-launch";
  }
}

export function formatChallengeCountdown(remainingSeconds: number): string {
  const safe = Math.max(0, Math.floor(remainingSeconds));
  const days = Math.floor(safe / 86_400);
  const hours = String(Math.floor((safe % 86_400) / 3_600)).padStart(2, "0");
  const minutes = String(Math.floor((safe % 3_600) / 60)).padStart(2, "0");
  const seconds = String(safe % 60).padStart(2, "0");
  if (days > 0) {
    return `${days}d ${hours}:${minutes}:${seconds}`;
  }
  return `${hours}:${minutes}:${seconds}`;
}
