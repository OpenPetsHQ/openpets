/**
 * What a company tells us when it asks for OpenPets Teams. The limits and the
 * choices match `POST /api/organization-requests` on openpets.dev.
 */

export const TEAM_SIZES = ["1-10", "11-50", "51-200", "201-1000", "1000+"] as const;
export type TeamSize = (typeof TEAM_SIZES)[number];

export const TEAM_HOSTING_CHOICES = ["either", "cloud", "selfhost"] as const;
export type TeamHostingChoice = (typeof TEAM_HOSTING_CHOICES)[number];

export const TEAM_ACCESS_REQUEST_LIMITS = {
  email: 320,
  company: 200,
  message: 4_000,
} as const;

export type TeamAccessRequest = {
  readonly email: string;
  readonly company: string;
  readonly teamSize: TeamSize | null;
  readonly hosting: TeamHostingChoice;
  readonly message: string;
};

export type TeamAccessRequestFailure =
  /** The details were rejected. */
  | "invalid"
  /** openpets.dev could not be reached. */
  | "offline"
  /** openpets.dev answered, but could not take the request. */
  | "unavailable";

export type TeamAccessRequestResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: TeamAccessRequestFailure };

export function isEmailAddress(value: string): boolean {
  return value.length <= TEAM_ACCESS_REQUEST_LIMITS.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/** Returns a clean request, or null when it cannot be sent. */
export function parseTeamAccessRequest(raw: unknown): TeamAccessRequest | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;

  const email = trimmedText(input.email, TEAM_ACCESS_REQUEST_LIMITS.email);
  const company = trimmedText(input.company, TEAM_ACCESS_REQUEST_LIMITS.company);
  const message = trimmedText(input.message, TEAM_ACCESS_REQUEST_LIMITS.message);
  if (email === null || company === null || message === null) return null;
  if (!isEmailAddress(email) || company.length === 0) return null;

  const teamSize = TEAM_SIZES.find((size) => size === input.teamSize) ?? null;
  const hosting = TEAM_HOSTING_CHOICES.find((choice) => choice === input.hosting) ?? "either";
  return { email, company, teamSize, hosting, message };
}

function trimmedText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length <= maxLength ? text : null;
}
