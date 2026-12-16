/**
 * Pure parser for `openpets://studio-auth?code=<one-time-code>&nonce=<nonce>`
 * deep links emitted by `openpets.dev/studio/sign-in` after completing Google
 * OAuth for the desktop app.
 *
 * No Electron, filesystem, or network dependencies.
 */

export const studioAuthLinkScheme = "openpets";
export const studioAuthLinkHost = "studio-auth";

const maxLinkLength = 1024;
const codePattern = /^[A-Za-z0-9_-]{16,128}$/;
const noncePattern = /^[A-Za-z0-9_-]{16,128}$/;

export interface StudioAuthLink {
  readonly code: string;
  readonly nonce: string;
}

export type StudioAuthLinkParseResult =
  | { readonly ok: true; readonly link: StudioAuthLink }
  | { readonly ok: false; readonly reason: string };

/**
 * Returns `null` when `value` is not an `openpets://studio-auth` link so other
 * deep-link handlers (Teams enrollment, pet install links) continue routing.
 */
export function parseStudioAuthLink(value: unknown): StudioAuthLinkParseResult | null {
  if (typeof value !== "string") {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }

  if (parsed.protocol !== `${studioAuthLinkScheme}:` || parsed.hostname !== studioAuthLinkHost) {
    return null;
  }

  if (value.length > maxLinkLength) {
    return { ok: false, reason: "The sign-in callback link is too long." };
  }

  const hasExtraPath = parsed.pathname !== "" && parsed.pathname !== "/";
  if (hasExtraPath || parsed.username || parsed.password || parsed.port) {
    return { ok: false, reason: "The sign-in callback link is not in a supported format." };
  }

  const code = parsed.searchParams.get("code")?.trim() ?? "";
  const nonce = parsed.searchParams.get("nonce")?.trim() ?? "";

  if (!codePattern.test(code) || !noncePattern.test(nonce)) {
    return { ok: false, reason: "The sign-in callback link is missing or malformed." };
  }

  return {
    ok: true,
    link: { code, nonce },
  };
}

export function findStudioAuthLink(argv: readonly unknown[]): StudioAuthLinkParseResult | null {
  for (const value of argv) {
    const parsed = parseStudioAuthLink(value);
    if (parsed) {
      return parsed;
    }
  }
  return null;
}
