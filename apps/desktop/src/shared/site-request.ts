import { BoundedHttpError, fetchBoundedResponse } from "./bounded-http.js";

const siteApiUrl = "https://openpets.dev/api/";
/** The site sends two emails before it answers. */
const requestTimeoutMs = 20_000;
const maxResponseBytes = 16 * 1024;

export type SiteRequestFailure =
  /** The details were rejected. */
  | "invalid"
  /** openpets.dev could not be reached. */
  | "offline"
  /** openpets.dev answered, but could not take the request. */
  | "unavailable";

export type SiteRequestResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: SiteRequestFailure };

/** Sends a form to openpets.dev the way the website does, marked as coming from the app. */
export async function postSiteRequest(
  endpoint: "organization-requests" | "creator-requests",
  fields: Readonly<Record<string, string>>,
  options: { readonly fetchImpl?: typeof fetch } = {},
): Promise<SiteRequestResult> {
  let lease: Awaited<ReturnType<typeof fetchBoundedResponse>> | null = null;
  try {
    lease = await fetchBoundedResponse(`${siteApiUrl}${endpoint}`, {
      fetchImpl: options.fetchImpl,
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ ...fields, source: "desktop" }),
      timeoutMs: requestTimeoutMs,
      maxBytes: maxResponseBytes,
      redirect: "error",
      credentials: "omit",
    });
    if (lease.response.ok) return { ok: true };
    return { ok: false, reason: lease.response.status === 400 ? "invalid" : "unavailable" };
  } catch (error) {
    const isUnexpectedAnswer = error instanceof BoundedHttpError
      && (error.kind === "redirect" || error.kind === "oversized");
    return { ok: false, reason: isUnexpectedAnswer ? "unavailable" : "offline" };
  } finally {
    await lease?.release();
  }
}
