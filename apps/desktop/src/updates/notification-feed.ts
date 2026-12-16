import { fetchBoundedResponse } from "../shared/bounded-http.js";

export async function fetchNotificationJson(url: string, options: {
  readonly maxBytes: number;
  readonly timeoutMs: number;
  readonly fetch?: typeof fetch;
  readonly headers?: Readonly<Record<string, string>>;
}): Promise<unknown> {
  const lease = await fetchBoundedResponse(url, {
    fetchImpl: options.fetch,
    headers: options.headers,
    timeoutMs: options.timeoutMs,
    maxBytes: options.maxBytes,
    redirect: "follow",
    credentials: "omit",
    requireBody: true,
    timeoutMessage: "Notification feed request timed out.",
    oversizedMessage: "Notification feed response is too large.",
  });
  try {
    if (!lease.response.ok) {
      throw new Error(`Notification feed returned HTTP ${lease.response.status}.`);
    }
    return await lease.readJson();
  } finally {
    await lease.release();
  }
}
