import type net from "node:net";

import type { LocalIpcRequestHandler } from "./local-ipc-request-handler.js";

const readIdleTimeoutMs = 3_000;
const readTotalTimeoutMs = 5_000;
const processingTimeoutMs = 150_000;

export interface LocalIpcSocketTimeouts {
  readonly readIdleMs: number;
  readonly readTotalMs?: number;
  readonly processingMs: number;
}

/** Owns one request socket, including its read-idle, read-total, and processing deadlines. */
export function handleLocalIpcSocket(
  socket: net.Socket,
  token: string,
  handleRequest: LocalIpcRequestHandler,
  timeouts: LocalIpcSocketTimeouts = {
    readIdleMs: readIdleTimeoutMs,
    readTotalMs: readTotalTimeoutMs,
    processingMs: processingTimeoutMs,
  },
): void {
  socket.setEncoding("utf8");
  socket.setTimeout(timeouts.readIdleMs, () => socket.destroy());

  let buffer = "";
  let handled = false;
  let processingTimer: NodeJS.Timeout | undefined;
  const totalReadMs = timeouts.readTotalMs ?? Math.max(timeouts.readIdleMs * 2, readTotalTimeoutMs);
  let readTotalTimer: NodeJS.Timeout | undefined = setTimeout(() => socket.destroy(), totalReadMs);
  readTotalTimer.unref();

  socket.once("close", () => {
    if (readTotalTimer) clearTimeout(readTotalTimer);
    if (processingTimer) clearTimeout(processingTimer);
  });

  socket.on("data", (chunk) => {
    if (handled) return;
    buffer += chunk;

    const newline = buffer.indexOf("\n");
    if (newline === -1) return;

    handled = true;
    if (readTotalTimer) {
      clearTimeout(readTotalTimer);
      readTotalTimer = undefined;
    }
    const raw = buffer.slice(0, newline);
    buffer = "";
    socket.setTimeout(0);
    processingTimer = setTimeout(() => socket.destroy(), timeouts.processingMs);
    processingTimer.unref();
    void handleRequest(raw, token).then((response) => writeResponse(socket, response));
  });
}

function writeResponse(socket: net.Socket, response: unknown): void {
  if (socket.destroyed || !socket.writable) return;
  socket.end(`${JSON.stringify(response)}\n`);
}
