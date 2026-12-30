import { postSiteRequest, type SiteRequestResult } from "../shared/site-request.js";
import type { CreatorRequest } from "./creator-request-contract.js";

/** Sends a creator's idea for review, to the same place as the website's creator form. */
export function sendCreatorRequest(
  request: CreatorRequest,
  options: { readonly fetchImpl?: typeof fetch } = {},
): Promise<SiteRequestResult> {
  return postSiteRequest(
    "creator-requests",
    {
      kind: request.kind,
      email: request.email,
      name: request.name,
      channel: request.link,
      description: request.idea,
    },
    options,
  );
}
