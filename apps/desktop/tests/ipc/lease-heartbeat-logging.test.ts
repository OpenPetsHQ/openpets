import assert from "node:assert/strict";

import { LeaseManager } from "../../src/ipc/lease-manager.js";
import { createLocalIpcRequestHandler, type LocalIpcRequestHandlerDeps } from "../../src/ipc/local-ipc-request-handler.js";

// Every connected agent heartbeats each few seconds for days. Healthy heartbeats
// must not crowd useful diagnostics out of the bounded log; failures must stay.
let now = 1_000;
const logged: Array<{ readonly message: string; readonly fields?: Record<string, unknown> }> = [];
const leases = new LeaseManager({
  ttlMs: 100,
  now: () => now,
  resolveTarget: () => ({ targetKind: "default", actualPetId: "builtin" }),
  getDefaultPetId: () => "builtin",
  onLog: (_level, message, fields) => logged.push({ message, fields }),
});
const deps: Partial<LocalIpcRequestHandlerDeps> = {
  heartbeatLease: (leaseId) => leases.heartbeat(leaseId),
  debug: (message, fields) => logged.push({ message, fields }),
  logError: () => undefined,
};
const handleRequest = createLocalIpcRequestHandler(deps as LocalIpcRequestHandlerDeps);

function heartbeat(leaseId: string) {
  const request = { id: "request-1", version: 1, token: "token", method: "lease.heartbeat", params: { leaseId } };
  return handleRequest(JSON.stringify(request), "token");
}

const { leaseId } = leases.acquire();
assert.ok(leaseId);
logged.length = 0;

for (let count = 0; count < 3; count++) {
  now += 50;
  assert.equal((await heartbeat(leaseId)).ok, true);
}
assert.deepEqual(logged, [], "a healthy heartbeat should not be logged");

async function assertFailureIdentifiesLease(failingLeaseId: string): Promise<void> {
  logged.length = 0;
  assert.equal((await heartbeat(failingLeaseId)).ok, false);
  assert.ok(
    logged.some((entry) => entry.fields?.leaseId === failingLeaseId),
    "a failed heartbeat should say which lease failed",
  );
}

now += 100;
await assertFailureIdentifiesLease(leaseId);
// Agents that outlive a desktop restart keep heartbeating a lease it never knew.
await assertFailureIdentifiesLease("lease-from-before-restart");

console.log("Lease heartbeat logging validation passed.");
