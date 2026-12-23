/**
 * Pure parser for `openpets://studio-billing?...` deep links emitted by
 * `openpets.dev/studio/desktop-billing` after Stripe Checkout completes or is
 * cancelled for the desktop app.
 *
 * No Electron, filesystem, or network dependencies.
 */

export const studioBillingLinkScheme = "openpets";
export const studioBillingLinkHost = "studio-billing";

const maxLinkLength = 1024;
export const stripeCheckoutSessionIdPattern = /^cs_[A-Za-z0-9_-]{8,200}$/;

export type StudioBillingLink =
  | { readonly status: "success"; readonly sessionId: string }
  | { readonly status: "cancelled" };

export type StudioBillingLinkParseResult =
  | { readonly ok: true; readonly link: StudioBillingLink }
  | { readonly ok: false; readonly reason: string };

/**
 * Returns `null` when `value` is not an `openpets://studio-billing` link so
 * other deep-link handlers (Studio auth, Teams enrollment, pet install links)
 * continue routing.
 */
export function parseStudioBillingLink(value: unknown): StudioBillingLinkParseResult | null {
  if (typeof value !== "string") {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }

  if (parsed.protocol !== `${studioBillingLinkScheme}:` || parsed.hostname !== studioBillingLinkHost) {
    return null;
  }

  if (value.length > maxLinkLength) {
    return { ok: false, reason: "The billing callback link is too long." };
  }

  const hasExtraPath = parsed.pathname !== "" && parsed.pathname !== "/";
  if (hasExtraPath || parsed.username || parsed.password || parsed.port) {
    return { ok: false, reason: "The billing callback link is not in a supported format." };
  }

  const status = parsed.searchParams.get("status")?.trim() ?? "";
  if (status === "cancelled") {
    return { ok: true, link: { status: "cancelled" } };
  }

  if (status === "success") {
    const sessionId = parsed.searchParams.get("session_id")?.trim() ?? "";
    if (!stripeCheckoutSessionIdPattern.test(sessionId)) {
      return { ok: false, reason: "The billing callback link is missing a valid checkout session id." };
    }
    return { ok: true, link: { status: "success", sessionId } };
  }

  return { ok: false, reason: "The billing callback link has an unsupported status." };
}

export function findStudioBillingLink(argv: readonly unknown[]): StudioBillingLinkParseResult | null {
  for (const value of argv) {
    const parsed = parseStudioBillingLink(value);
    if (parsed) {
      return parsed;
    }
  }
  return null;
}
