import type { TypedControlCenterRegisterHandle } from "../ipc/control-center-ipc-contract.js";
import type { StudioClient } from "../studio/studio-client.js";
import type { StudioResult } from "../studio/studio-contract.js";
import type { StudioSessionStore } from "../studio/studio-session.js";
import { parseSupportBody, type SupportConversation, type SupportSnapshot } from "../support/support-contract.js";

/** The user's private conversation with the OpenPets team. What is written in it is never logged. */
export function installControlCenterSupportIpcHandlers({ registerHandle, sessionStore, client, appLabel, logger }: {
  readonly registerHandle: TypedControlCenterRegisterHandle;
  readonly sessionStore: Pick<StudioSessionStore, "getToken">;
  readonly client: Pick<StudioClient, "getSupportConversation" | "sendSupportMessage" | "markSupportRead">;
  /** The app and system, as the team should read it. */
  readonly appLabel: string;
  readonly logger: {
    readonly debug: (message: string, fields?: Record<string, unknown>) => void;
    readonly warn: (message: string, fields?: Record<string, unknown>) => void;
  };
}): void {
  const signedOut = { ok: false, kind: "unauthorized", message: "Sign in to OpenPets Studio to continue." } as const;

  function toSnapshot(action: string, result: StudioResult<SupportConversation>): StudioResult<SupportSnapshot> {
    if (!result.ok) {
      logger.warn("support request failed", { action, kind: result.kind });
      return result;
    }
    return { ok: true, data: { ...result.data, appLabel } };
  }

  registerHandle("openpets:support-get", async () => {
    const token = sessionStore.getToken();
    if (!token) return signedOut;
    return toSnapshot("get", await client.getSupportConversation(token));
  });

  registerHandle("openpets:support-send", async (_event, rawBody: unknown) => {
    const token = sessionStore.getToken();
    if (!token) return signedOut;
    const body = parseSupportBody(rawBody);
    if (!body) {
      return { ok: false, kind: "validation", message: "Write a message first." } as const;
    }
    const result = toSnapshot("send", await client.sendSupportMessage(token, body));
    if (result.ok) logger.debug("support message sent", { length: body.length });
    return result;
  });

  registerHandle("openpets:support-read", async () => {
    const token = sessionStore.getToken();
    if (!token) return signedOut;
    const result = await client.markSupportRead(token);
    if (!result.ok) logger.warn("support request failed", { action: "read", kind: result.kind });
    return result;
  });
}
