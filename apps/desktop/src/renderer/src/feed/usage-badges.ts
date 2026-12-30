import type { StudioCreatorBadge } from "../../../studio/studio-contract.js";
import { isUsageBadgeId, type UsageProgress } from "../../../usage/usage-badges-core.js";

/** A badge as its owner sees it. */
export interface OwnBadge extends StudioCreatorBadge {
  /** Whether others see it; null when that is not the owner's choice. */
  readonly shown: boolean | null;
}

/** The badges on someone's profile together with those this computer counted, which others may not see yet. */
export function ownBadges(
  profileBadges: readonly StudioCreatorBadge[],
  usage: UsageProgress | null,
): readonly OwnBadge[] {
  const onProfile = new Set(profileBadges.map((badge) => badge.id));
  const badges: OwnBadge[] = profileBadges.map((badge) => ({
    ...badge,
    shown: isUsageBadgeId(badge.id) ? true : null,
  }));
  for (const [id, earnedAtMs] of Object.entries(usage?.earned ?? {})) {
    if (!onProfile.has(id)) badges.push({ id, earnedAt: earnedAtMs / 1000, shown: false });
  }
  return badges;
}
