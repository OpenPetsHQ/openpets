import assert from "node:assert/strict";
import test from "node:test";

import { createTypedControlCenterRegistrar } from "../../src/control-center/control-center-ipc-registrar.js";
import type {
  ControlCenterInvokeChannel,
  ControlCenterIpcSenderEvent,
} from "../../src/ipc/control-center-ipc-contract.js";

test("createTypedControlCenterRegistrar checks authorization before executing handler and forwards args and result", async () => {
  const registered = new Map<
    ControlCenterInvokeChannel,
    (event: ControlCenterIpcSenderEvent, ...args: unknown[]) => unknown | Promise<unknown>
  >();
  let authChecks = 0;
  let handlerExecutions = 0;

  const registerHandle = createTypedControlCenterRegistrar({
    handle: (channel, handler) => {
      registered.set(channel, handler);
    },
    authorizeSender: (event) => {
      authChecks += 1;
      if (event.sender.id !== 42) {
        throw new Error("unauthorized sender");
      }
    },
  });

  registerHandle("openpets:get-pet-activities", async (_event, petId) => {
    handlerExecutions += 1;
    return {
      windowId: 1,
      outfitId: "default",
      outfitDisplayName: "Default",
      petId,
      activities: [],
      availabilityReason: null,
      playingActivityId: null,
    };
  });

  const handler = registered.get("openpets:get-pet-activities");
  assert.ok(handler, "handler is registered on the exact channel name");
  assert.equal(registered.size, 1);

  assert.throws(() => handler({ sender: { id: 99 } }, "cat"), /unauthorized sender/);
  assert.equal(authChecks, 1);
  assert.equal(handlerExecutions, 0, "unauthorized caller must not reach the handler body");

  const result = await handler({ sender: { id: 42 } }, "cat");
  assert.equal(authChecks, 2);
  assert.equal(handlerExecutions, 1);
  assert.deepEqual(result, {
    windowId: 1,
    outfitId: "default",
    outfitDisplayName: "Default",
    petId: "cat",
    activities: [],
    availabilityReason: null,
    playingActivityId: null,
  });
});
