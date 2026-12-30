import { parseCreatorRequest, type CreatorRequest } from "../creators/creator-request-contract.js";
import type { SiteRequestResult } from "../shared/site-request.js";
import type { TypedControlCenterRegisterHandle } from "../ipc/control-center-ipc-contract.js";

export function installControlCenterCreatorsIpcHandlers(options: {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly sendCreatorRequest: (request: CreatorRequest) => Promise<SiteRequestResult>;
}): void {
  options.registerHandle("openpets:creators-send-request", async (_event, rawRequest: unknown) => {
    const request = parseCreatorRequest(rawRequest);
    if (!request) return { ok: false, reason: "invalid" } as const;
    return options.sendCreatorRequest(request);
  });
}
