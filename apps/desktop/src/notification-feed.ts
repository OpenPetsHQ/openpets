export async function fetchNotificationJson(url: string, options: {
  readonly maxBytes?: number;
  readonly timeoutMs: number;
  readonly fetch?: typeof fetch;
  readonly headers?: Readonly<Record<string, string>>;
}): Promise<unknown> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;

  const deadline = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      reject(new Error("Notification feed request timed out."));
      controller.abort();
    }, options.timeoutMs);
  });

  const load = async (): Promise<unknown> => {
    const response = await (options.fetch ?? fetch)(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: options.headers,
    });
    if (!response.body) {
      throw new Error(`Notification feed response had no body (HTTP ${response.status}).`);
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    let complete = false;
    let cancelled = false;
    const cancelReader = () => {
      if (!cancelled) {
        cancelled = true;
        // The request has already failed or been aborted. Cleanup cannot change that outcome.
        void reader.cancel().catch(() => undefined);
      }
    };

    controller.signal.addEventListener("abort", cancelReader, { once: true });
    try {
      controller.signal.throwIfAborted();
      if (!response.ok) {
        throw new Error(`Notification feed returned HTTP ${response.status}.`);
      }
      if (options.maxBytes !== undefined && Number(response.headers.get("content-length")) > options.maxBytes) {
        throw new Error("Notification feed response is too large.");
      }

      while (true) {
        const { done, value } = await reader.read();
        controller.signal.throwIfAborted();
        if (done) {
          complete = true;
          break;
        }
        length += value.byteLength;
        if (options.maxBytes !== undefined && length > options.maxBytes) {
          throw new Error("Notification feed response is too large.");
        }
        chunks.push(value);
      }
    } finally {
      controller.signal.removeEventListener("abort", cancelReader);
      if (!complete) {
        cancelReader();
      }
      reader.releaseLock();
    }

    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  };

  try {
    return await Promise.race([load(), deadline]);
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}
