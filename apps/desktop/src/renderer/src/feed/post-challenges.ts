import type { StudioChallengeSummary } from "../../../studio/studio-contract.js";

type ChallengeRules = Pick<StudioChallengeSummary, "category" | "endsAt" | "entryKinds" | "myEntry">;

/** The photo contest takes one new photo per person: no pet, and no swapping the entry later. */
export function isPhotoContest(challenge: Pick<StudioChallengeSummary, "category">): boolean {
  return challenge.category === "photo";
}

function canEnterWithPost(challenge: ChallengeRules, nowSeconds: number): boolean {
  if (challenge.endsAt <= nowSeconds) {
    return false;
  }
  if (isPhotoContest(challenge)) {
    return challenge.myEntry === null;
  }
  return challenge.entryKinds.includes("moment");
}

/** The running challenges a new post can enter, the one that ends first on top. */
export function challengesForPost<T extends ChallengeRules>(active: readonly T[], nowSeconds: number): readonly T[] {
  return active
    .filter((challenge) => canEnterWithPost(challenge, nowSeconds))
    .sort((left, right) => left.endsAt - right.endsAt);
}
