import React from "react";
import {
  IconBallTennis,
  IconCoins,
  IconFlame,
  IconGift,
  IconLock,
  IconLogin,
  IconSparkles,
  IconTrophy,
} from "@tabler/icons-react";

import type { CatalogPetRarity } from "@open-pets/pet-format/catalog-validation";
import {
  shouldShowRarityBadge,
  type MotionUnlockState,
  type MotionUnlockedRecord,
} from "@open-pets/pet-format/motion-unlocks";

import { Button } from "../components/ui/Button.js";
import { useI18n } from "../i18n.js";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

export interface MotionUnlockActionHandlers {
  readonly onClaim?: (targetKey: string) => void;
  readonly onPurchaseWithCredits?: (targetKey: string, credits: number, title?: string) => void;
  readonly onStartFetch?: () => void;
  readonly onOpenFeed?: () => void;
  readonly onOpenPetVote?: () => void;
  readonly onOpenChallenges?: (challengeSlug?: string) => void;
  readonly onSignIn?: () => void;
}

export function rarityCardClass(rarity: CatalogPetRarity | undefined | null): string {
  if (!rarity || !shouldShowRarityBadge(rarity)) {
    return "";
  }
  return `is-rarity-${rarity}`;
}

export function rarityLabel(rarity: CatalogPetRarity, t: Translate): string {
  if (rarity === "legendary") return t("cc.rarity.legendary");
  if (rarity === "epic") return t("cc.rarity.epic");
  if (rarity === "rare") return t("cc.rarity.rare");
  return t("cc.rarity.common");
}

/**
 * Rarity pill (+ optional edition chip). Intentionally renders nothing for
 * `common` unless `showEdition` is enabled and an edition label is present,
 * so higher rarities genuinely stand out.
 */
export function RarityBadge({
  rarity,
  edition,
  showEdition = false,
  compact = false,
}: {
  readonly rarity?: CatalogPetRarity | null;
  readonly edition?: string | null;
  readonly showEdition?: boolean;
  readonly compact?: boolean;
}) {
  const { t } = useI18n();
  const showRarity = Boolean(rarity && shouldShowRarityBadge(rarity));
  const showEd = Boolean(showEdition && edition);
  if (!showRarity && !showEd) {
    return null;
  }

  return (
    <>
      {showRarity && rarity && (
        <span className={`cc-rarity-badge is-rarity-${rarity} ${compact ? "is-compact" : ""}`}>
          <IconSparkles aria-hidden="true" />
          {rarityLabel(rarity, t)}
        </span>
      )}
      {showEd && edition && (
        <span className={`cc-edition-badge ${compact ? "is-compact" : ""}`}>
          {edition}
        </span>
      )}
    </>
  );
}

function formatShortDate(iso: string | undefined, locale: string): string {
  if (!iso) return "";
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  try {
    return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric" }).format(new Date(parsed));
  } catch {
    return iso.slice(0, 10);
  }
}

export function describeUnlockRequirement(
  state: MotionUnlockState,
  locale: string,
  t: Translate,
): string {
  const rule = state.rule;
  if (!rule) return "";
  if (rule.kind === "fetch_count") {
    if (state.progress) {
      return t("cc.unlock.req.fetchProgress", {
        current: state.progress.current,
        target: state.progress.target,
      });
    }
    return t("cc.unlock.req.fetch", { target: rule.target });
  }
  if (rule.kind === "pet_choice_vote") {
    return rule.roundId
      ? t("cc.unlock.req.voteRound", { round: rule.roundId })
      : t("cc.unlock.req.vote");
  }
  if (rule.kind === "challenge_won") {
    return rule.challengeSlug
      ? t("cc.unlock.req.challengeSlug", { slug: rule.challengeSlug })
      : t("cc.unlock.req.challenge");
  }
  if (rule.kind === "credit_unlock") {
    return t("cc.unlock.req.credit", { credits: rule.credits });
  }
  if (state.status === "upcoming") {
    return t("cc.unlock.req.claimStarts", { date: formatShortDate(rule.startsAt, locale) });
  }
  if (state.status === "expired") {
    return t("cc.unlock.req.claimEnded", { date: formatShortDate(rule.endsAt, locale) });
  }
  return t("cc.unlock.req.claimUntil", { date: formatShortDate(rule.endsAt, locale) });
}

export function describeUnlockProvenance(
  provenance: MotionUnlockedRecord | undefined,
  edition: string | undefined | null,
  locale: string,
  t: Translate,
): string | null {
  if (!provenance) {
    return edition ?? null;
  }
  const date = formatShortDate(provenance.unlockedAt, locale);
  let detail: string;
  if (provenance.reason === "fetch_count") {
    detail = t("cc.unlock.provenance.fetch", { date });
  } else if (provenance.reason === "pet_choice_vote") {
    detail = t("cc.unlock.provenance.vote", { date });
  } else if (provenance.reason === "challenge_won") {
    detail = t("cc.unlock.provenance.challenge", { date });
  } else if (provenance.reason === "credit_unlock") {
    detail = t("cc.unlock.provenance.credit", { date });
  } else {
    detail = t("cc.unlock.provenance.claim", { date });
  }
  return edition ? `${edition} · ${detail}` : detail;
}

export function UnlockRequirementCallout({
  state,
  title,
  claiming = false,
  handlers,
}: {
  readonly state: MotionUnlockState;
  readonly title?: string;
  readonly claiming?: boolean;
  readonly handlers: MotionUnlockActionHandlers;
}) {
  const { t, locale } = useI18n();
  const requirement = describeUnlockRequirement(state, locale, t);
  const rule = state.rule;

  let actionLabel: string | null = null;
  let actionIcon: React.ReactNode = <IconLock aria-hidden="true" />;
  let onAction: (() => void) | undefined;
  let variant: "primary" | "secondary" = "secondary";

  if (state.status === "claimable") {
    actionLabel = claiming ? t("cc.unlock.claiming") : t("cc.unlock.claim");
    actionIcon = <IconGift aria-hidden="true" />;
    onAction = handlers.onClaim ? () => handlers.onClaim?.(state.targetKey) : undefined;
    variant = "primary";
  } else if (state.status === "purchasable" && rule?.kind === "credit_unlock") {
    actionLabel = t("cc.unlock.buyWithCredits", { credits: rule.credits });
    actionIcon = <IconCoins aria-hidden="true" />;
    onAction = handlers.onPurchaseWithCredits
      ? () => handlers.onPurchaseWithCredits?.(state.targetKey, rule.credits, title)
      : undefined;
    variant = "primary";
  } else if (state.status === "sign_in_required") {
    actionLabel = t("cc.unlock.signIn");
    actionIcon = <IconLogin aria-hidden="true" />;
    onAction = handlers.onSignIn ?? handlers.onOpenFeed;
    variant = "primary";
  } else if (state.status === "locked" && rule?.kind === "fetch_count") {
    actionLabel = t("cc.unlock.playFetch");
    actionIcon = <IconBallTennis aria-hidden="true" />;
    onAction = handlers.onStartFetch;
    variant = "primary";
  } else if (state.status === "locked" && rule?.kind === "pet_choice_vote") {
    actionLabel = t("cc.unlock.openBallot");
    actionIcon = <IconFlame aria-hidden="true" />;
    onAction = handlers.onOpenPetVote ?? handlers.onOpenFeed;
    variant = "primary";
  } else if (state.status === "locked" && rule?.kind === "challenge_won") {
    actionLabel = t("cc.unlock.viewChallenges");
    actionIcon = <IconTrophy aria-hidden="true" />;
    onAction = handlers.onOpenChallenges
      ? () => handlers.onOpenChallenges?.(rule.challengeSlug)
      : handlers.onOpenFeed;
    variant = "secondary";
  }

  return (
    <div className="cc-unlock-callout">
      <div className="cc-unlock-callout-head">
        <span className="cc-unlock-callout-icon" aria-hidden="true">
          <IconLock size={15} />
        </span>
        <div className="cc-unlock-callout-copy">
          {title && <strong>{title}</strong>}
          <span>{requirement}</span>
        </div>
        {actionLabel && onAction && (
          <Button
            variant={variant}
            size="compact"
            icon={actionIcon}
            disabled={claiming}
            onClick={onAction}
          >
            {actionLabel}
          </Button>
        )}
      </div>
      {state.progress && (
        <div className="cc-unlock-progress-row">
          <progress
            className="cc-unlock-progress"
            value={state.progress.current}
            max={state.progress.target}
            aria-label={requirement}
          />
          <span className="cc-unlock-progress-count">
            {state.progress.current}/{state.progress.target}
          </span>
        </div>
      )}
    </div>
  );
}
