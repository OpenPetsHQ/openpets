import assert from "node:assert/strict";
import { test } from "node:test";

import { installControlCenterSupportIpcHandlers } from "../../src/control-center/control-center-support-ipc.js";

type Handler = (event: unknown, ...args: unknown[]) => Promise<{ readonly ok: boolean; readonly kind?: string }>;

function createHarness(token: string | null) {
  const handlers = new Map<string, Handler>();
  const sent: string[] = [];
  const logged: unknown[] = [];
  const log = (...entry: unknown[]) => logged.push(entry);
  installControlCenterSupportIpcHandlers({
    registerHandle: ((channel: string, handler: Handler) => handlers.set(channel, handler)) as never,
    sessionStore: { getToken: () => token },
    client: {
      getSupportConversation: async () => ({ ok: true, data: { messages: [], unread: 0 } }),
      sendSupportMessage: async (_token, body) => {
        sent.push(body);
        return { ok: true, data: { messages: [], unread: 0 } };
      },
      markSupportRead: async () => ({ ok: true, data: 0 }),
    },
    appLabel: "OpenPets 5.0.0",
    logger: { debug: log, warn: log },
  });
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args);
  return { call, sent, logged };
}

test("a message reaches the team without its words ending up in the app log", async () => {
  const { call, sent, logged } = createHarness("token");

  assert.equal((await call("openpets:support-send", "  My card number is private  ")).ok, true);
  assert.deepEqual(sent, ["My card number is private"]);
  assert.doesNotMatch(JSON.stringify(logged), /card number/);
});

test("nothing is sent when signed out, or when there is nothing to say", async () => {
  const signedOut = createHarness(null);
  assert.equal((await signedOut.call("openpets:support-send", "Hello")).kind, "unauthorized");
  assert.deepEqual(signedOut.sent, []);

  const signedIn = createHarness("token");
  assert.equal((await signedIn.call("openpets:support-send", "   ")).kind, "validation");
  assert.deepEqual(signedIn.sent, []);
});
