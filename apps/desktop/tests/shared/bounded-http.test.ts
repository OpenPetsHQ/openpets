import assert from "node:assert/strict";
import { BoundedHttpError, fetchBoundedBytes, fetchBoundedResponse, readBoundedBytes, redactHttpErrorText } from "../../src/shared/bounded-http.js";

// 1. Enforces redirect: "error" and credentials: "omit" defaults
{
  let seenInit: RequestInit | undefined;
  const bytes = await fetchBoundedBytes("https://example.com/ok", {
    timeoutMs: 1_000,
    maxBytes: 1024,
    fetchImpl: async (_url, init) => {
      seenInit = init;
      return new Response("hello world", { status: 200 });
    },
  });
  assert.equal(seenInit?.redirect, "error");
  assert.equal(seenInit?.credentials, "omit");
  assert.equal(bytes.toString("utf8"), "hello world");
}

// 2. Rejects oversized bodies via Content-Length and cancels unread body
{
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      cancelled = true;
    },
  });
  const response = new Response(stream, {
    status: 200,
    headers: { "content-length": "4096" },
  });
  await assert.rejects(
    () => readBoundedBytes(response, { maxBytes: 128 }),
    (err: unknown) => err instanceof BoundedHttpError && err.kind === "oversized",
  );
  assert.equal(cancelled, true);
}

// 3. Aborts chunked streams that exceed maxBytes without buffering past maxBytes
{
  let pulledChunks = 0;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulledChunks += 1;
      controller.enqueue(new Uint8Array(64).fill(65));
    },
    cancel() {
      cancelled = true;
    },
  }, { highWaterMark: 0 });
  const lease = await fetchBoundedResponse("https://example.com/stream", {
    timeoutMs: 1_000,
    maxBytes: 100,
    fetchImpl: async () => new Response(stream, { status: 200 }),
  });
  try {
    await assert.rejects(
      () => lease.readBytes(),
      (err: unknown) => err instanceof BoundedHttpError && err.kind === "oversized",
    );
  } finally {
    await lease.release();
  }
  assert.equal(pulledChunks, 2);
  assert.equal(cancelled, true);
}

// 4. Aborts stalled fetch/body reads on timeout
{
  await assert.rejects(
    () => fetchBoundedBytes("https://example.com/slow", {
      timeoutMs: 25,
      maxBytes: 1024,
      fetchImpl: (_url, init) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      }),
    }),
    (err: unknown) => err instanceof BoundedHttpError && err.kind === "timeout",
  );
}

// 5. Honours caller AbortSignal
{
  const caller = new AbortController();
  caller.abort();
  await assert.rejects(
    () => fetchBoundedBytes("https://example.com/cancel", {
      timeoutMs: 1_000,
      maxBytes: 1024,
      signal: caller.signal,
      fetchImpl: async () => new Response("ok"),
    }),
    (err: unknown) => err instanceof BoundedHttpError && err.kind === "aborted",
  );
}

// 6. Redacts secrets from HTTP error text while preserving diagnostic prose
{
  const sanitized = redactHttpErrorText("GET https://x.dev?access_token=secret123&code=abc&key=k1&token=t1 Authorization: Bearer tok999");
  assert.equal(sanitized.includes("secret123"), false);
  assert.equal(sanitized.includes("=abc"), false);
  assert.equal(sanitized.includes("=k1"), false);
  assert.equal(sanitized.includes("=t1"), false);
  assert.equal(sanitized.includes("tok999"), false);
  assert.ok(sanitized.includes("[redacted]"));

  const diagnostic = redactHttpErrorText("fetch failed: code=ECONNREFUSED key=model token=none");
  assert.equal(diagnostic, "fetch failed: code=ECONNREFUSED key=model token=none");
}
