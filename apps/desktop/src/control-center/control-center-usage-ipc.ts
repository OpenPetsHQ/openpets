import type { TypedControlCenterRegisterHandle } from "../ipc/control-center-ipc-contract.js";
import type { StudioClient } from "../studio/studio-client.js";
import type { StudioSessionStore } from "../studio/studio-session.js";
import { isUsageBadgeId, type UsageProgress } from "../usage/usage-badges-core.js";

/** Days with pets and usage badges. They stay on this computer until the user shows a badge on their profile. */
export function installControlCenterUsageIpcHandlers({ registerHandle, sessionStore, client, getProgress, logger }: {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly sessionStore: Pick<StudioSessionStore, "getToken">;
  readonly client: Pick<StudioClient, "setUsageBadgeShown">;
  readonly getProgress: () => UsageProgress | null;
  readonly logger: { readonly warn: (message: string, fields?: Record<string, unknown>) => void };
}): void {
  registerHandle("openpets:usage-get", () => getProgress());

  registerHandle("openpets:usage-badge-show", async (_event, rawBadgeId: unknown, rawShown: unknown) => {
    const token = sessionStore.getToken();
    if (!token) {
      return { ok: false, kind: "unauthorized", message: "Sign in to OpenPets Studio to continue." } as const;
    }
    const shown = rawShown === true;
    const isEarned = isUsageBadgeId(rawBadgeId) && getProgress()?.earned[rawBadgeId] !== undefined;
    // A badge earned on another computer can still be taken off the profile here.
    if (!isUsageBadgeId(rawBadgeId) || (shown && !isEarned)) {
      return { ok: false, kind: "validation", message: "This badge has not been earned yet." } as const;
    }
    const result = await client.setUsageBadgeShown(token, rawBadgeId, shown);
    if (!result.ok) logger.warn("usage badge change failed", { badgeId: rawBadgeId, shown, kind: result.kind });
    return result;
  });
}
