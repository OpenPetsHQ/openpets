export type BoundedHttpErrorKind = "timeout" | "aborted" | "redirect" | "oversized" | "network";

export class BoundedHttpError extends Error {
  readonly kind: BoundedHttpErrorKind;

  constructor(kind: BoundedHttpErrorKind, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "BoundedHttpError";
    this.kind = kind;
  }
}

export interface ReadBoundedBytesOptions {
  readonly maxBytes: number;
  readonly signal?: AbortSignal;
  readonly deadlinePromise?: Promise<never>;
  readonly onProgress?: (loadedBytes: number, totalBytes: number | undefined) => void;
  readonly oversizedMessage?: string;
  readonly missingBodyMessage?: string;
  readonly requireBody?: boolean;
}

export interface ReadBoundedTextOptions extends ReadBoundedBytesOptions {
  readonly fatalUtf8?: boolean;
}

export interface BoundedFetchOptions {
  readonly fetchImpl?: typeof fetch;
  readonly method?: string;
  readonly headers?: RequestInit["headers"];
  readonly body?: RequestInit["body"];
  readonly timeoutMs: number;
  readonly maxBytes: number;
  readonly redirect?: "error" | "follow" | "manual";
  readonly credentials?: RequestInit["credentials"];
  readonly signal?: AbortSignal;
  readonly stallTimeoutMs?: number;
  readonly unrefTimeout?: boolean;
  readonly onProgress?: (loadedBytes: number, totalBytes: number | undefined) => void;
  readonly oversizedMessage?: string;
  readonly timeoutMessage?: string;
  readonly abortedMessage?: string;
  readonly missingBodyMessage?: string;
  readonly requireBody?: boolean;
}

export interface BoundedResponseLease {
  readonly response: Response;
  readonly readBytes: (overrideMaxBytes?: number, overrideOptions?: Partial<ReadBoundedBytesOptions>) => Promise<Buffer>;
  readonly readText: (overrideMaxBytes?: number, overrideOptions?: Partial<ReadBoundedTextOptions>) => Promise<string>;
  readonly readJson: <T = unknown>(overrideMaxBytes?: number, overrideOptions?: Partial<ReadBoundedTextOptions>) => Promise<T>;
  readonly release: () => Promise<void>;
}

/** Redact bearer tokens, auth headers, and secret query/body parameters from log/error strings. */
export function redactHttpErrorText(value: string): string {
  return value
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\b((?:authorization|x-api-key|xi-api-key|api-key|cookie|set-cookie)\s*:\s*)(?:Bearer\s+)?\S+/gi, "$1[redacted]")
    .replace(/\b((?:access_?token|refresh_?token|client_?secret|api_?key|code_?verifier)=)[^\s&"']+/gi, "$1[redacted]")
    .replace(/(?<=[?&])((?:token|code|key)=)[^\s&"']+/gi, "$1[redacted]")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .trim();
}

function parseContentLength(response: Response): number | undefined {
  const raw = typeof response.headers?.get === "function" ? response.headers.get("content-length") : null;
  if (!raw) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function createAbortListenerPromise(signal: AbortSignal | undefined): {
  readonly promise: Promise<never> | null;
  readonly cleanup: () => void;
} {
  if (!signal) return { promise: null, cleanup: () => {} };
  if (signal.aborted) {
    const reason = signal.reason instanceof BoundedHttpError
      ? signal.reason
      : new BoundedHttpError("aborted", "HTTP request was aborted.");
    return { promise: Promise.reject(reason), cleanup: () => {} };
  }
  let onAbort!: () => void;
  const promise = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      const reason = signal.reason instanceof BoundedHttpError
        ? signal.reason
        : new BoundedHttpError("aborted", "HTTP request was aborted.");
      reject(reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
  void promise.catch(() => undefined);
  return {
    promise,
    cleanup: () => signal.removeEventListener("abort", onAbort),
  };
}

/**
 * Consume a `Response` stream into a bounded `Buffer`, enforcing `maxBytes`
 * against both `Content-Length` and received chunks while cancelling the
 * stream on overshoot, timeout, or abort.
 */
export async function readBoundedBytes(
  response: Response,
  options: ReadBoundedBytesOptions,
): Promise<Buffer> {
  const oversizedMessage = options.oversizedMessage ?? `HTTP response exceeds ${options.maxBytes} bytes.`;
  const headerTotalBytes = parseContentLength(response);
  if (headerTotalBytes !== undefined && headerTotalBytes > options.maxBytes) {
    await response.body?.cancel?.().catch(() => undefined);
    throw new BoundedHttpError("oversized", oversizedMessage);
  }
  if (options.signal?.aborted) {
    throw options.signal.reason instanceof BoundedHttpError
      ? options.signal.reason
      : new BoundedHttpError("aborted", "HTTP request was aborted.");
  }

  const reader = response.body?.getReader?.();
  if (!reader) {
    if (options.requireBody) {
      throw new BoundedHttpError("network", options.missingBodyMessage ?? "HTTP response body is unavailable.");
    }
    const racers: Array<Promise<never>> = [];
    if (options.deadlinePromise) racers.push(options.deadlinePromise);
    const signalRace = createAbortListenerPromise(options.signal);
    if (signalRace.promise) racers.push(signalRace.promise);
    try {
      let buffer: Buffer;
      if (typeof response.arrayBuffer === "function") {
        const ab = racers.length > 0
          ? await Promise.race([response.arrayBuffer(), ...racers])
          : await response.arrayBuffer();
        buffer = Buffer.from(ab);
      } else if (typeof response.text === "function") {
        const text = racers.length > 0
          ? await Promise.race([response.text(), ...racers])
          : await response.text();
        buffer = Buffer.from(text, "utf8");
      } else if (typeof response.json === "function") {
        const parsed = racers.length > 0
          ? await Promise.race([response.json(), ...racers])
          : await response.json();
        buffer = Buffer.from(JSON.stringify(parsed) ?? "", "utf8");
      } else {
        buffer = Buffer.alloc(0);
      }
      if (buffer.byteLength > options.maxBytes) {
        throw new BoundedHttpError("oversized", oversizedMessage);
      }
      options.onProgress?.(buffer.byteLength, headerTotalBytes);
      return buffer;
    } finally {
      signalRace.cleanup();
    }
  }

  const signalRace = createAbortListenerPromise(options.signal);
  const racers: Array<Promise<never>> = [];
  if (options.deadlinePromise) racers.push(options.deadlinePromise);
  if (signalRace.promise) racers.push(signalRace.promise);

  const chunks: Uint8Array[] = [];
  let total = 0;
  let completed = false;
  try {
    while (true) {
      const readNext = reader.read();
      const result = racers.length > 0 ? await Promise.race([readNext, ...racers]) : await readNext;
      if (result.done) {
        completed = true;
        break;
      }
      total += result.value.byteLength;
      if (total > options.maxBytes) {
        throw new BoundedHttpError("oversized", oversizedMessage);
      }
      chunks.push(result.value);
      options.onProgress?.(total, headerTotalBytes);
    }
    return Buffer.concat(chunks, total);
  } finally {
    signalRace.cleanup();
    if (!completed) {
      await reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }
}

/** Read and decode UTF-8 response text up to `maxBytes`. */
export async function readBoundedText(
  response: Response,
  options: ReadBoundedTextOptions,
): Promise<string> {
  const bytes = await readBoundedBytes(response, options);
  if (options.fatalUtf8) {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }
  return bytes.toString("utf8");
}

/**
 * Perform a fetch with mandatory timeout, explicit redirect/credentials policy,
 * composed cancellation, and bounded response readers. Callers must `await lease.release()`.
 */
export async function fetchBoundedResponse(
  url: string | URL,
  options: BoundedFetchOptions,
): Promise<BoundedResponseLease> {
  const timeoutMessage = options.timeoutMessage ?? "HTTP request timed out.";
  const abortedMessage = options.abortedMessage ?? "HTTP request was cancelled.";
  const redirectMode = options.redirect ?? "error";
  const credentialsMode = options.credentials ?? "omit";
  const fetchImpl = options.fetchImpl ?? fetch;

  if (options.signal?.aborted) {
    throw new BoundedHttpError("aborted", abortedMessage);
  }

  const controller = new AbortController();
  let rejectDeadline!: (error: BoundedHttpError) => void;
  const deadlinePromise = new Promise<never>((_resolve, reject) => {
    rejectDeadline = reject;
  });
  void deadlinePromise.catch(() => undefined);

  let settledReason: BoundedHttpError | null = null;
  let overallTimer: ReturnType<typeof setTimeout> | null = null;
  let stallTimer: ReturnType<typeof setTimeout> | null = null;
  let bodyConsumed = false;
  let released = false;
  let responseRef: Response | null = null;

  const fail = (kind: BoundedHttpErrorKind, message: string): void => {
    if (settledReason) return;
    const error = new BoundedHttpError(kind, message);
    settledReason = error;
    controller.abort(error);
    rejectDeadline(error);
  };

  const armStallTimer = (): void => {
    if (options.stallTimeoutMs === undefined || released) return;
    if (stallTimer !== null) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      fail("timeout", timeoutMessage);
    }, options.stallTimeoutMs);
    if (options.unrefTimeout) stallTimer.unref?.();
  };

  const onCallerAbort = (): void => fail("aborted", abortedMessage);
  options.signal?.addEventListener("abort", onCallerAbort, { once: true });

  overallTimer = setTimeout(() => {
    fail("timeout", timeoutMessage);
  }, options.timeoutMs);
  if (options.unrefTimeout) overallTimer.unref?.();
  armStallTimer();

  const clearTimersAndListeners = (): void => {
    if (overallTimer !== null) {
      clearTimeout(overallTimer);
      overallTimer = null;
    }
    if (stallTimer !== null) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
    options.signal?.removeEventListener("abort", onCallerAbort);
  };

  const release = async (): Promise<void> => {
    if (released) return;
    released = true;
    clearTimersAndListeners();
    if (!bodyConsumed && responseRef?.body) {
      await responseRef.body.cancel().catch(() => undefined);
    }
  };

  try {
    const init: RequestInit = {
      method: options.method ?? "GET",
      credentials: credentialsMode,
      redirect: redirectMode,
      signal: controller.signal,
      ...(options.headers !== undefined ? { headers: options.headers } : {}),
      ...(options.body !== undefined ? { body: options.body } : {}),
    };

    const response = await Promise.race([fetchImpl(url, init), deadlinePromise]);
    responseRef = response;
    if (redirectMode === "error" && response.type === "opaqueredirect") {
      throw new BoundedHttpError("redirect", "HTTP redirect was rejected.");
    }
    armStallTimer();

    const readBytesForLease = async (
      overrideMaxBytes?: number,
      overrideOptions: Partial<ReadBoundedBytesOptions> = {},
    ): Promise<Buffer> => {
      bodyConsumed = true;
      const bytes = await readBoundedBytes(response, {
        maxBytes: overrideMaxBytes ?? options.maxBytes,
        signal: controller.signal,
        deadlinePromise,
        oversizedMessage: overrideOptions.oversizedMessage ?? options.oversizedMessage,
        missingBodyMessage: overrideOptions.missingBodyMessage ?? options.missingBodyMessage,
        requireBody: overrideOptions.requireBody ?? options.requireBody,
        onProgress: (loadedBytes, totalBytes) => {
          armStallTimer();
          overrideOptions.onProgress?.(loadedBytes, totalBytes);
          options.onProgress?.(loadedBytes, totalBytes);
        },
      });
      return bytes;
    };

    return {
      response,
      readBytes: readBytesForLease,
      readText: async (overrideMaxBytes, overrideOptions = {}) => {
        const bytes = await readBytesForLease(overrideMaxBytes, overrideOptions);
        if (overrideOptions.fatalUtf8) {
          return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        }
        return bytes.toString("utf8");
      },
      readJson: async <T = unknown>(
        overrideMaxBytes?: number,
        overrideOptions: Partial<ReadBoundedTextOptions> = {},
      ): Promise<T> => {
        const bytes = await readBytesForLease(overrideMaxBytes, overrideOptions);
        const text = overrideOptions.fatalUtf8
          ? new TextDecoder("utf-8", { fatal: true }).decode(bytes)
          : bytes.toString("utf8");
        return JSON.parse(text) as T;
      },
      release,
    };
  } catch (error) {
    await release();
    if (settledReason) throw settledReason;
    if (error instanceof BoundedHttpError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new BoundedHttpError("aborted", abortedMessage, { cause: error });
    }
    const rawMessage = error instanceof Error ? error.message : String(error);
    if (redirectMode === "error" && /redirect/i.test(rawMessage)) {
      throw new BoundedHttpError("redirect", redactHttpErrorText(rawMessage), { cause: error });
    }
    throw new BoundedHttpError("network", redactHttpErrorText(rawMessage), { cause: error });
  }
}

export async function fetchBoundedBytes(url: string | URL, options: BoundedFetchOptions): Promise<Buffer> {
  const lease = await fetchBoundedResponse(url, options);
  try {
    if (!lease.response.ok) {
      throw new BoundedHttpError("network", `HTTP request failed with status ${lease.response.status}.`);
    }
    return await lease.readBytes();
  } finally {
    await lease.release();
  }
}

export async function fetchBoundedText(url: string | URL, options: BoundedFetchOptions): Promise<string> {
  return (await fetchBoundedBytes(url, options)).toString("utf8");
}

export async function fetchBoundedJson<T = unknown>(url: string | URL, options: BoundedFetchOptions): Promise<T> {
  const text = await fetchBoundedText(url, options);
  return JSON.parse(text) as T;
}
