import { BoundedHttpError, fetchBoundedResponse } from "../shared/bounded-http.js";
import type { TeamAccessRequest, TeamAccessRequestResult } from "./team-access-request-contract.js";

const requestUrl = "https://openpets.dev/api/organization-requests";
/** The site sends two emails before it answers. */
const requestTimeoutMs = 20_000;
const maxResponseBytes = 16 * 1024;

/** Sends a company's request for OpenPets Teams, the same way the website form does. */
export async function sendTeamAccessRequest(
  request: TeamAccessRequest,
  options: { readonly fetchImpl?: typeof fetch } = {},
): Promise<TeamAccessRequestResult> {
  let lease: Awaited<ReturnType<typeof fetchBoundedResponse>> | null = null;
  try {
    lease = await fetchBoundedResponse(requestUrl, {
      fetchImpl: options.fetchImpl,
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        email: request.email,
        company: request.company,
        teamSize: request.teamSize ?? "",
        deploy: request.hosting,
        message: request.message,
        source: "desktop",
      }),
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
