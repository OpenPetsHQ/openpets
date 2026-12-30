import { postSiteRequest, type SiteRequestResult } from "../shared/site-request.js";
import type { TeamAccessRequest } from "./team-access-request-contract.js";

/** Sends a company's request for OpenPets Teams, the same way the website form does. */
export function sendTeamAccessRequest(
  request: TeamAccessRequest,
  options: { readonly fetchImpl?: typeof fetch } = {},
): Promise<SiteRequestResult> {
  return postSiteRequest(
    "organization-requests",
    {
      email: request.email,
      company: request.company,
      teamSize: request.teamSize ?? "",
      deploy: request.hosting,
      message: request.message,
    },
    options,
  );
}
