import type { CatalogPetRarity, CatalogUnlockRule } from "./catalog-validation.js";
import { automaticOutfitChoice, defaultOutfitId, isSafeOutfitId } from "./wardrobe.js";

export type MotionUnlockReason =
  | "fetch_count"
  | "pet_choice_vote"
  | "challenge_won"
  | "limited_claim"
  | "credit_unlock";

const validMotionUnlockReasons: ReadonlySet<string> = new Set<MotionUnlockReason>([
  "fetch_count",
  "pet_choice_vote",
  "challenge_won",
  "limited_claim",
  "credit_unlock",
]);

function isMotionUnlockReason(value: unknown): value is MotionUnlockReason {
  return typeof value === "string" && validMotionUnlockReasons.has(value);
}

export interface MotionUnlockedRecord {
  readonly targetKey: string;
  readonly unlockedAt: string;
  readonly reason: MotionUnlockReason;
}

export interface MotionLocalProgress {
  readonly fetchRounds: number;
  readonly unlockedRecords: Readonly<Record<string, MotionUnlockedRecord>>;
}

export interface MotionStudioProgress {
  readonly signedIn: boolean;
  readonly votedRoundIds: readonly string[];
  readonly voteCount: number;
  readonly challengeWonSlugs: readonly string[];
  readonly claimedKeys: Readonly<Record<string, string>>;
  readonly claimedReasons?: Readonly<Record<string, MotionUnlockReason>>;
}

export type MotionUnlockStatus =
  | "unlocked"
  | "locked"
  | "claimable"
  | "purchasable"
  | "sign_in_required"
  | "expired"
  | "upcoming";

export interface MotionUnlockState {
  readonly targetKey: string;
  readonly unlocked: boolean;
  readonly status: MotionUnlockStatus;
  readonly rule?: CatalogUnlockRule;
  readonly progress?: { readonly current: number; readonly target: number };
  readonly startsAt?: string;
  readonly endsAt?: string;
  readonly provenance?: MotionUnlockedRecord;
}

export interface MotionUnlockEvaluationContext {
  readonly localProgress: MotionLocalProgress;
  readonly studioProgress: MotionStudioProgress;
  readonly nowMs?: number;
}

export type ParsedMotionUnlockTargetKey =
  | { readonly kind: "pet"; readonly petId: string }
  | { readonly kind: "outfit"; readonly petId: string; readonly outfitId: string };

const safeTargetSegment = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function motionPetUnlockKey(petId: string): string {
  return `pet:${petId}`;
}

export function motionOutfitUnlockKey(petId: string, outfitId: string): string {
  return `outfit:${petId}:${outfitId}`;
}

export function parseMotionUnlockTargetKey(targetKey: string): ParsedMotionUnlockTargetKey | null {
  const parts = targetKey.split(":");
  if (parts.length === 2 && parts[0] === "pet") {
    const petId = parts[1] ?? "";
    if (petId !== "builtin" && safeTargetSegment.test(petId)) {
      return { kind: "pet", petId };
    }
  }
  if (parts.length === 3 && parts[0] === "outfit") {
    const petId = parts[1] ?? "";
    const outfitId = parts[2] ?? "";
    if (
      petId !== "builtin"
      && safeTargetSegment.test(petId)
      && isSafeOutfitId(outfitId)
      && outfitId !== defaultOutfitId
      && outfitId !== automaticOutfitChoice
    ) {
      return { kind: "outfit", petId, outfitId };
    }
  }
  return null;
}

const rarityRanks: Readonly<Record<CatalogPetRarity, number>> = {
  common: 0,
  rare: 1,
  epic: 2,
  legendary: 3,
};

export function rarityRank(rarity: CatalogPetRarity | undefined): number {
  return rarity ? rarityRanks[rarity] : 0;
}

/** Keep `common` visually quiet so `rare`, `epic`, and `legendary` stand out. */
export function shouldShowRarityBadge(rarity: CatalogPetRarity | undefined): boolean {
  return rarity === "rare" || rarity === "epic" || rarity === "legendary";
}

export function isExpiredUnclaimedDrop(state: MotionUnlockState | undefined): boolean {
  return Boolean(state && !state.unlocked && state.status === "expired");
}

export const emptyMotionLocalProgress: MotionLocalProgress = {
  fetchRounds: 0,
  unlockedRecords: {},
};

export const emptyMotionStudioProgress: MotionStudioProgress = {
  signedIn: false,
  votedRoundIds: [],
  voteCount: 0,
  challengeWonSlugs: [],
  claimedKeys: {},
};

export function evaluateMotionUnlock(
  targetKey: string,
  rule: CatalogUnlockRule | undefined,
  context: MotionUnlockEvaluationContext,
): MotionUnlockState {
  const persisted = context.localProgress.unlockedRecords[targetKey];
  const claimedAt = context.studioProgress.claimedKeys[targetKey];

  if (!rule) {
    return {
      targetKey,
      unlocked: true,
      status: "unlocked",
      ...(persisted ? { provenance: persisted } : {}),
    };
  }

  if (persisted) {
    return {
      targetKey,
      unlocked: true,
      status: "unlocked",
      rule,
      ...(rule.kind === "fetch_count" ? { progress: { current: rule.target, target: rule.target } } : {}),
      ...(rule.kind === "limited_claim"
        ? {
            ...(rule.startsAt === undefined ? {} : { startsAt: rule.startsAt }),
            endsAt: rule.endsAt,
          }
        : {}),
      provenance: persisted,
    };
  }

  if (claimedAt) {
    const rawReason = context.studioProgress.claimedReasons?.[targetKey];
    const reason: MotionUnlockReason = isMotionUnlockReason(rawReason)
      ? rawReason
      : rule.kind === "credit_unlock"
        ? "credit_unlock"
        : "limited_claim";
    return {
      targetKey,
      unlocked: true,
      status: "unlocked",
      rule,
      ...(rule.kind === "limited_claim"
        ? {
            ...(rule.startsAt === undefined ? {} : { startsAt: rule.startsAt }),
            endsAt: rule.endsAt,
          }
        : {}),
      provenance: {
        targetKey,
        unlockedAt: claimedAt,
        reason,
      },
    };
  }

  if (rule.kind === "fetch_count") {
    const current = Math.max(0, Math.floor(context.localProgress.fetchRounds));
    const clamped = Math.min(current, rule.target);
    const unlocked = current >= rule.target;
    return {
      targetKey,
      unlocked,
      status: unlocked ? "unlocked" : "locked",
      rule,
      progress: { current: clamped, target: rule.target },
    };
  }

  if (rule.kind === "pet_choice_vote") {
    if (!context.studioProgress.signedIn) {
      return {
        targetKey,
        unlocked: false,
        status: "sign_in_required",
        rule,
      };
    }
    const unlocked = rule.roundId
      ? context.studioProgress.votedRoundIds.includes(rule.roundId)
      : context.studioProgress.voteCount > 0;
    return {
      targetKey,
      unlocked,
      status: unlocked ? "unlocked" : "locked",
      rule,
    };
  }

  if (rule.kind === "challenge_won") {
    if (!context.studioProgress.signedIn) {
      return {
        targetKey,
        unlocked: false,
        status: "sign_in_required",
        rule,
      };
    }
    const unlocked = rule.challengeSlug
      ? context.studioProgress.challengeWonSlugs.includes(rule.challengeSlug)
      : context.studioProgress.challengeWonSlugs.length > 0;
    return {
      targetKey,
      unlocked,
      status: unlocked ? "unlocked" : "locked",
      rule,
    };
  }

  if (rule.kind === "credit_unlock") {
    return {
      targetKey,
      unlocked: false,
      status: context.studioProgress.signedIn ? "purchasable" : "sign_in_required",
      rule,
    };
  }

  // rule.kind === "limited_claim"
  const nowMs = context.nowMs ?? Date.now();
  const startsAtMs = rule.startsAt === undefined ? -Infinity : Date.parse(rule.startsAt);
  const endsAtMs = Date.parse(rule.endsAt);
  const windowFields = {
    ...(rule.startsAt === undefined ? {} : { startsAt: rule.startsAt }),
    endsAt: rule.endsAt,
  };

  if (Number.isFinite(startsAtMs) && nowMs < startsAtMs) {
    return {
      targetKey,
      unlocked: false,
      status: "upcoming",
      rule,
      ...windowFields,
    };
  }

  if (!Number.isFinite(endsAtMs) || nowMs > endsAtMs) {
    return {
      targetKey,
      unlocked: false,
      status: "expired",
      rule,
      ...windowFields,
    };
  }

  return {
    targetKey,
    unlocked: false,
    status: context.studioProgress.signedIn ? "claimable" : "sign_in_required",
    rule,
    ...windowFields,
  };
}
