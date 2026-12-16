import assert from "node:assert/strict";
import { once } from "node:events";
import net from "node:net";
import test from "node:test";

import { handleLocalIpcSocket } from "../../src/ipc/local-ipc-transport.js";
import type { LocalIpcRequestHandler } from "../../src/ipc/local-ipc-request-handler.js";

async function openSocket(handleRequest: LocalIpcRequestHandler, processingMs = 500, readTotalMs = 500) {
  let acceptSocket!: (socket: net.Socket) => void;
  const acceptedSocket = new Promise<net.Socket>((resolve) => { acceptSocket = resolve; });
  const server = net.createServer((socket) => {
    handleLocalIpcSocket(socket, "token", handleRequest, {
      readIdleMs: 30,
      readTotalMs,
      processingMs,
    });
    acceptSocket(socket);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const client = net.connect(address.port, "127.0.0.1");
  await once(client, "connect");
  const accepted = await acceptedSocket;
  return { client, server, accepted };
}

test("a dispatched request survives read idle and ignores further requests", async () => {
  let resolveRequest!: (response: { id: string; ok: boolean }) => void;
  let calls = 0;
  const { client, server } = await openSocket(async () => {
    calls += 1;
    return new Promise((resolve) => { resolveRequest = resolve; });
  });
  try {
    client.write('{"id":"first","version":1,"token":"token","method":"hello"}\n');
    await new Promise((resolve) => setTimeout(resolve, 70));
    client.write("second\n");
    resolveRequest({ id: "first", ok: true });
    const [data] = await once(client, "data");
    assert.equal(data.toString(), '{"id":"first","ok":true}\n');
    assert.equal(calls, 1);
  } finally {
    client.destroy();
    server.close();
  }
});

test("a large local IPC frame (>16 KiB) is accepted and dispatched cleanly", async () => {
  let receivedBytes = 0;
  const { client, server } = await openSocket(async (raw) => {
    receivedBytes = Buffer.byteLength(raw, "utf8");
    return { id: "large", ok: true };
  });
  try {
    const payload = JSON.stringify({ id: "large", version: 1, token: "token", method: "hello", params: { data: "x".repeat(32 * 1024) } });
    client.write(`${payload}\n`);
    const [data] = await once(client, "data");
    assert.deepEqual(JSON.parse(data.toString()), { id: "large", ok: true });
    assert.ok(receivedBytes > 32 * 1024);
  } finally {
    client.destroy();
    server.close();
  }
});

test("an incomplete request is closed after read idle", async () => {
  let called = false;
  const { client, server } = await openSocket(async () => {
    called = true;
    return { id: null, ok: true };
  });
  try {
    client.write("partial");
    await once(client, "close");
    assert.equal(called, false);
  } finally {
    client.destroy();
    server.close();
  }
});

test("a trickled incomplete stream is closed by the total read deadline", async () => {
  let called = false;
  const { client, server } = await openSocket(async () => {
    called = true;
    return { id: null, ok: true };
  }, 500, 70);
  const drip = setInterval(() => {
    if (!client.destroyed && client.writable) client.write("x");
  }, 12);
  const expectedErrorCodes = new Set(["ECONNRESET", "EPIPE", "ERR_SOCKET_CLOSED"]);
  const closed = new Promise<void>((resolve, reject) => {
    client.once("close", () => {
      clearInterval(drip);
      resolve();
    });
    client.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code && expectedErrorCodes.has(error.code)) {
        clearInterval(drip);
        return;
      }
      clearInterval(drip);
      reject(error);
    });
  });
  try {
    await closed;
    assert.equal(called, false);
  } finally {
    clearInterval(drip);
    client.destroy();
    server.close();
  }
});

test("processing has an absolute socket deadline", async () => {
  const { client, server } = await openSocket(() => new Promise(() => {}), 60);
  try {
    client.write("request\n");
    await once(client, "close");
  } finally {
    client.destroy();
    server.close();
  }
});

test("disconnect closes the socket before a late handler completes", async () => {
  let resolveRequest!: (response: { id: string; ok: boolean }) => void;
  const { client, server, accepted } = await openSocket(async () =>
    new Promise((resolve) => { resolveRequest = resolve; }),
  );
  try {
    client.write("request\n");
    await once(accepted, "data");
    const closed = once(accepted, "close");
    client.destroy();
    await closed;
    resolveRequest({ id: "late", ok: true });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(accepted.destroyed, true);
  } finally {
    client.destroy();
    server.close();
  }
});
