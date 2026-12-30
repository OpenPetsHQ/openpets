/**
 * Free Studio credits: what an account earned so far, its invite, and what each way to earn pays.
 * Studio decides all of it and sees everything happen; the app only shows it.
 */

/** Same shape as the codes Studio makes. */
const inviteCodePattern = /^[a-z0-9]{6,16}$/;
const invitePage = "https://openpets.dev/studio";

export interface EarnHeartMilestone {
  readonly hearts: number;
  readonly credits: number;
}

export interface EarnInvite {
  readonly code: string;
  /** What each side gets. */
  readonly credits: number;
  readonly joined: number;
  readonly bought: number;
  /** Someone else's invite this account came with: paid at its first purchase. */
  readonly invitedBy: "nobody" | "waiting" | "paid";
  /** Whether the account is new enough to still add someone's invite. */
  readonly canJoin: boolean;
}

export interface EarnSnapshot {
  readonly earned: number;
  readonly invite: EarnInvite;
  /** Null when Studio does not pay for it. */
  readonly firstShare: { readonly credits: number; readonly claimed: boolean } | null;
  readonly heartMilestones: readonly EarnHeartMilestone[];
  /** Hearts on the account's most loved shared pet, counted as Studio counts them. */
  readonly bestHearts: number;
  readonly remixCredits: number;
  /** Null when Studio does not pay for it. */
  readonly pluginCredits: number | null;
}

function asFields(value: unknown): Readonly<Record<string, unknown>> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function asCount(value: unknown): number {
  return typeof value === "number" && value > 0 ? Math.floor(value) : 0;
}

function parseMilestones(value: unknown): readonly EarnHeartMilestone[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(asFields)
    .map(({ hearts, credits }) => ({ hearts: asCount(hearts), credits: asCount(credits) }))
    .filter(({ hearts, credits }) => hearts > 0 && credits > 0)
    .sort((a, b) => a.hearts - b.hearts);
}

function parseInvite(value: unknown): EarnInvite {
  const { code, credits, joined, rewarded, invited, canJoin } = asFields(value);
  if (typeof code !== "string" || !inviteCodePattern.test(code)) {
    throw new Error("Invalid studio invite.");
  }
  const cameWithInvite = invited !== null && invited !== undefined;
  const wasPaid = asFields(invited).rewarded === true;
  return {
    code,
    credits: asCount(credits),
    joined: asCount(joined),
    bought: asCount(rewarded),
    invitedBy: cameWithInvite ? (wasPaid ? "paid" : "waiting") : "nobody",
    canJoin: canJoin === true,
  };
}

export function parseEarnSnapshot(raw: unknown): EarnSnapshot {
  const { earned, invite, hearts, remixes, plugins } = asFields(raw);
  const { milestones, best, firstShare } = asFields(hearts);
  const firstShareCredits = asCount(asFields(firstShare).credits);
  return {
    earned: asCount(earned),
    invite: parseInvite(invite),
    firstShare: firstShareCredits > 0
      ? { credits: firstShareCredits, claimed: asFields(firstShare).claimed === true }
      : null,
    heartMilestones: parseMilestones(milestones),
    bestHearts: asCount(best),
    remixCredits: asCount(asFields(remixes).credits),
    pluginCredits: asCount(asFields(plugins).credits) || null,
  };
}

export function inviteLink(code: string): string {
  return `${invitePage}?ref=${code}`;
}

/** Reads what someone pasted: the whole invite link, or only its code. Null when it is neither. */
export function readInviteCode(pasted: unknown): string | null {
  if (typeof pasted !== "string") return null;
  const text = pasted.trim();
  const code = (/[?&]ref=([^&#\s]+)/.exec(text)?.[1] ?? text).toLowerCase();
  return inviteCodePattern.test(code) ? code : null;
}
