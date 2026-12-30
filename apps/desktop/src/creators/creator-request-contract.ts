/**
 * What a creator, artist or brand sends us to review. The limits match
 * `POST /api/creator-requests` on openpets.dev.
 */

export const CREATOR_KINDS = ["creator", "artist", "brand", "other"] as const;
export type CreatorKind = (typeof CREATOR_KINDS)[number];

export const CREATOR_REQUEST_LIMITS = {
  email: 320,
  name: 200,
  link: 500,
  idea: 4_000,
} as const;

export type CreatorRequest = {
  readonly kind: CreatorKind;
  readonly email: string;
  readonly name: string;
  /** A channel, portfolio or website: what the review starts from. */
  readonly link: string;
  readonly idea: string;
};

export type CreatorRequestProblem = "idea" | "link" | "email";

/** The first thing that keeps a request from being reviewed, in the order of the form. */
export function creatorRequestProblem(request: CreatorRequest): CreatorRequestProblem | null {
  if (!request.idea) return "idea";
  // "Something else" can be an idea from a person with nothing to show yet.
  if (!request.link && request.kind !== "other") return "link";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(request.email)) return "email";
  return null;
}

/** Returns a clean request, or null when it cannot be sent. */
export function parseCreatorRequest(raw: unknown): CreatorRequest | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;

  const kind = CREATOR_KINDS.find((candidate) => candidate === input.kind);
  const email = trimmedText(input.email, CREATOR_REQUEST_LIMITS.email);
  const name = trimmedText(input.name, CREATOR_REQUEST_LIMITS.name);
  const link = trimmedText(input.link, CREATOR_REQUEST_LIMITS.link);
  const idea = trimmedText(input.idea, CREATOR_REQUEST_LIMITS.idea);
  if (!kind || email === null || name === null || link === null || idea === null) return null;

  const request: CreatorRequest = { kind, email, name, link, idea };
  return creatorRequestProblem(request) === null ? request : null;
}

function trimmedText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length <= maxLength ? text : null;
}
