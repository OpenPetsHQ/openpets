/**
 * Bounded main-process HTTPS client for the OpenPets Studio social & auth API.
 * Targets `marketplaceOrigin()` (`https://studio-api.openpets.dev`), attaches
 * optional Bearer tokens, enforces timeouts and response byte caps, and maps
 * HTTP/network failures into structured `StudioResult<T>` values.
 */

import { marketplaceOrigin } from "./plugin-marketplace.js";
import {
  parseChallengesSnapshot,
  parseFeedMoment,
  parseFeedPage,
  parsePetChoiceRound,
  parsePetChoiceSnapshot,
  parseStudioAccountFromMe,
  parseStudioAuthProviders,
  parseStudioComment,
  parseStudioCommentThread,
  parseStudioEmailStart,
  parseStudioHeartResult,
  parseStudioMotionUnlocksSnapshot,
  parseStudioSignInResult,
  parseStudioUploadResult,
  STUDIO_FEED_LIMITS,
  type FeedMoment,
  type FeedPage,
  type PetChoiceRound,
  type PetChoiceSnapshot,
  type StudioAccountSummary,
  type StudioAuthProviders,
  type StudioAuthSignInResult,
  type StudioChallengesSnapshot,
  type StudioComment,
  type StudioCommentTargetKind,
  type StudioCommentThread,
  type StudioEmailStartResult,
  type StudioErrorKind,
  type StudioHeartResult,
  type StudioHeartTargetKind,
  type StudioMotionUnlocksSnapshot,
  type StudioReportTargetKind,
  type StudioResult,
  type StudioUploadResult,
} from "./studio-contract.js";

const defaultTimeoutMs = 8_000;
const uploadTimeoutMs = 20_000;
const maxResponseBytes = 2 * 1024 * 1024;

export interface StudioMomentCreateInput {
  readonly caption: string;
  readonly images?: readonly string[];
  readonly pets?: ReadonlyArray<{
    readonly ref: { readonly source: "catalog" | "community" | "own"; readonly id: string };
    readonly row?: string;
    readonly x?: number;
    readonly flip?: boolean;
  }>;
}

export interface StudioClient {
  getAuthProviders(): Promise<StudioResult<StudioAuthProviders>>;
  startEmailAuth(email: string): Promise<StudioResult<StudioEmailStartResult>>;
  verifyEmailAuth(challengeId: string, code: string): Promise<StudioResult<StudioAuthSignInResult>>;
  startGoogleDesktopAuth(desktopChallenge: string, desktopNonce: string): Promise<StudioResult<{ readonly url: string }>>;
  exchangeDesktopAuthCode(code: string, codeVerifier: string): Promise<StudioResult<StudioAuthSignInResult>>;
  getMe(token: string): Promise<StudioResult<StudioAccountSummary>>;
  logout(token: string): Promise<StudioResult<{ readonly ok: true }>>;

  getFeed(options?: { readonly before?: number; readonly token?: string | null }): Promise<StudioResult<FeedPage>>;
  getPetChoice(token?: string | null): Promise<StudioResult<PetChoiceSnapshot>>;
  votePetChoice(token: string, roundId: string, candidate: number): Promise<StudioResult<PetChoiceRound>>;
  getChallenges(token?: string | null): Promise<StudioResult<StudioChallengesSnapshot>>;

  setHeart(token: string, kind: StudioHeartTargetKind, id: string, on: boolean): Promise<StudioResult<StudioHeartResult>>;
  getComments(kind: StudioCommentTargetKind, id: string, token?: string | null): Promise<StudioResult<StudioCommentThread>>;
  addComment(
    token: string,
    input: { readonly kind: StudioCommentTargetKind; readonly id: string; readonly body: string; readonly parentId?: string },
  ): Promise<StudioResult<StudioComment>>;
  deleteComment(token: string, commentId: string): Promise<StudioResult<{ readonly ok: true }>>;
  report(token: string, kind: StudioReportTargetKind, id: string, reason: string): Promise<StudioResult<{ readonly ok: true }>>;

  uploadImage(token: string, bytes: Uint8Array, filename: string, mimeType: string): Promise<StudioResult<StudioUploadResult>>;
  createMoment(token: string, input: StudioMomentCreateInput): Promise<StudioResult<FeedMoment>>;
  deleteMoment(token: string, momentId: string): Promise<StudioResult<{ readonly ok: true }>>;

  getMotionUnlocks(token: string): Promise<StudioResult<StudioMotionUnlocksSnapshot>>;
  claimMotionUnlock(token: string, targetKey: string): Promise<StudioResult<StudioMotionUnlocksSnapshot>>;
}

function createAbortError(): Error {
  const err = new Error("Studio request aborted.");
  err.name = "AbortError";
  return err;
}

async function readBoundedText(response: Response, limitBytes: number, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) {
    throw createAbortError();
  }
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > limitBytes) {
      throw new Error("Studio response exceeded size limit.");
    }
    return text;
  }

  let aborted = false;
  let onAbort: (() => void) | null = null;
  const abortPromise = signal
    ? new Promise<never>((_resolve, reject) => {
        onAbort = () => {
          aborted = true;
          void reader.cancel().catch(() => {});
          reject(createAbortError());
        };
        signal.addEventListener("abort", onAbort, { once: true });
      })
    : null;

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const readNext = reader.read();
      const { done, value } = abortPromise ? await Promise.race([readNext, abortPromise]) : await readNext;
      if (aborted) {
        throw createAbortError();
      }
      if (done) break;
      total += value.byteLength;
      if (total > limitBytes) {
        await reader.cancel();
        throw new Error("Studio response exceeded size limit.");
      }
      chunks.push(value);
    }
  } finally {
    if (signal && onAbort) {
      signal.removeEventListener("abort", onAbort);
    }
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

function classifyStatus(status: number): StudioErrorKind {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 429) return "rate_limited";
  if (status >= 400 && status < 500) return "validation";
  return "server";
}

function extractErrorDetail(rawText: string, fallback: string): string {
  try {
    const parsed = JSON.parse(rawText) as { readonly detail?: unknown };
    if (typeof parsed.detail === "string" && parsed.detail.trim().length > 0) {
      return parsed.detail.trim();
    }
  } catch {
    // Non-JSON error body; fall back to status message.
    return fallback;
  }
  return fallback;
}

export function createStudioClient(options: {
  readonly origin?: () => string;
  readonly fetchImpl?: typeof globalThis.fetch;
  readonly timeoutMs?: number;
  readonly uploadTimeoutMs?: number;
  readonly onUnauthorized?: (failedToken: string) => void;
} = {}): StudioClient {
  const resolveOrigin = options.origin ?? marketplaceOrigin;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const requestTimeout = options.timeoutMs ?? defaultTimeoutMs;
  const imageUploadTimeout = options.uploadTimeoutMs ?? uploadTimeoutMs;

  async function executeRequest<T>(config: {
    readonly method: "GET" | "POST" | "PUT" | "DELETE";
    readonly path: string;
    readonly token?: string | null;
    readonly jsonBody?: unknown;
    readonly formData?: FormData;
    readonly timeoutMs?: number;
    readonly parse: (raw: unknown, origin: string) => T;
  }): Promise<StudioResult<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? requestTimeout);
    timer.unref?.();

    let origin: string;
    try {
      origin = resolveOrigin();
    } catch {
      clearTimeout(timer);
      return { ok: false, kind: "server", message: "Invalid Studio API origin configuration." };
    }

    try {
      const url = new URL(config.path, origin);
      const headers: Record<string, string> = {
        Accept: "application/json",
      };
      if (config.token) {
        headers.Authorization = `Bearer ${config.token}`;
      }

      let body: string | FormData | undefined;
      if (config.formData) {
        body = config.formData;
      } else if (config.jsonBody !== undefined) {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify(config.jsonBody);
      }

      const response = await fetchImpl(url, {
        method: config.method,
        headers,
        body,
        redirect: "error",
        credentials: "omit",
        signal: controller.signal,
      });

      const text = await readBoundedText(response, maxResponseBytes, controller.signal);
      if (!response.ok) {
        const kind = classifyStatus(response.status);
        if (kind === "unauthorized" && config.token) {
          options.onUnauthorized?.(config.token);
        }
        return {
          ok: false,
          kind,
          message: extractErrorDetail(text, `Studio request failed (${response.status}).`),
        };
      }

      let parsedJson: unknown = {};
      if (text.trim()) {
        try {
          parsedJson = JSON.parse(text);
        } catch {
          throw new Error("Invalid studio response JSON.");
        }
      }
      return { ok: true, data: config.parse(parsedJson, origin) };
    } catch (error) {
      const isAbort = error instanceof Error && error.name === "AbortError";
      const isServerResponseError =
        error instanceof Error
        && (error.message.startsWith("Invalid studio") || error.message.startsWith("Studio response exceeded"));
      const message = isAbort
        ? "Studio request timed out. Check your connection and try again."
        : isServerResponseError
          ? error.message
          : "Unable to reach OpenPets Studio. Check your connection and try again.";
      const kind: StudioErrorKind = isServerResponseError ? "server" : "offline";
      return { ok: false, kind, message };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    getAuthProviders() {
      return executeRequest({
        method: "GET",
        path: "/api/auth/providers",
        parse: (raw) => parseStudioAuthProviders(raw),
      });
    },

    startEmailAuth(email) {
      return executeRequest({
        method: "POST",
        path: "/api/auth/email/start",
        jsonBody: { email: email.trim() },
        parse: (raw) => parseStudioEmailStart(raw),
      });
    },

    verifyEmailAuth(challengeId, code) {
      return executeRequest({
        method: "POST",
        path: "/api/auth/email/verify",
        jsonBody: { challengeId, code: code.trim() },
        parse: (raw, origin) => parseStudioSignInResult(raw, origin),
      });
    },

    startGoogleDesktopAuth(desktopChallenge, desktopNonce) {
      return executeRequest({
        method: "POST",
        path: "/api/auth/google/start",
        jsonBody: {
          returnTo: "/studio",
          desktopChallenge,
          desktopNonce,
        },
        parse: (raw) => {
          if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
            throw new Error("Invalid studio Google auth response.");
          }
          const urlValue = (raw as Record<string, unknown>).url;
          if (typeof urlValue !== "string") {
            throw new Error("Invalid studio Google auth URL.");
          }
          let parsed: URL;
          try {
            parsed = new URL(urlValue);
          } catch {
            throw new Error("Invalid studio Google auth URL.");
          }
          if (parsed.protocol !== "https:" || parsed.hostname !== "accounts.google.com") {
            throw new Error("Invalid studio Google auth URL.");
          }
          return { url: parsed.href };
        },
      });
    },

    exchangeDesktopAuthCode(code, codeVerifier) {
      return executeRequest({
        method: "POST",
        path: "/api/auth/desktop/exchange",
        jsonBody: { code, codeVerifier },
        parse: (raw, origin) => parseStudioSignInResult(raw, origin),
      });
    },

    getMe(token) {
      return executeRequest({
        method: "GET",
        path: "/api/auth/me",
        token,
        parse: (raw, origin) => parseStudioAccountFromMe(raw, origin),
      });
    },

    logout(token) {
      return executeRequest({
        method: "POST",
        path: "/api/auth/logout",
        token,
        parse: () => ({ ok: true as const }),
      });
    },

    getFeed(query = {}) {
      const params = new URLSearchParams({ tab: "foryou" });
      if (typeof query.before === "number" && Number.isFinite(query.before) && query.before > 0) {
        params.set("before", String(Math.floor(query.before)));
      }
      return executeRequest({
        method: "GET",
        path: `/api/feed?${params.toString()}`,
        token: query.token ?? null,
        parse: (raw, origin) => parseFeedPage(raw, origin),
      });
    },

    getPetChoice(token = null) {
      return executeRequest({
        method: "GET",
        path: "/api/pet-choice",
        token,
        parse: (raw, origin) => parsePetChoiceSnapshot(raw, origin),
      });
    },

    votePetChoice(token, roundId, candidate) {
      return executeRequest({
        method: "PUT",
        path: `/api/pet-choice/${encodeURIComponent(roundId)}/vote`,
        token,
        jsonBody: { candidate },
        parse: (raw, origin) => parsePetChoiceRound(raw, origin),
      });
    },

    getChallenges(token = null) {
      return executeRequest({
        method: "GET",
        path: "/api/challenges",
        token,
        parse: (raw) => parseChallengesSnapshot(raw),
      });
    },

    setHeart(token, kind, id, on) {
      const path =
        kind === "moment"
          ? `/api/moments/${encodeURIComponent(id)}/heart`
          : kind === "pet"
            ? `/api/community/${encodeURIComponent(id)}/heart`
            : `/api/marketplace/plugins/${encodeURIComponent(id)}/heart`;
      return executeRequest({
        method: "PUT",
        path,
        token,
        jsonBody: { on },
        parse: (raw) => parseStudioHeartResult(raw),
      });
    },

    getComments(kind, id, token = null) {
      const params = new URLSearchParams({ kind, id });
      return executeRequest({
        method: "GET",
        path: `/api/comments?${params.toString()}`,
        token,
        parse: (raw, origin) => parseStudioCommentThread(raw, origin),
      });
    },

    addComment(token, input) {
      return executeRequest({
        method: "POST",
        path: "/api/comments",
        token,
        jsonBody: {
          kind: input.kind,
          id: input.id,
          body: input.body,
          ...(input.parentId ? { parentId: input.parentId } : {}),
        },
        parse: (raw, origin) => parseStudioComment(raw, origin),
      });
    },

    deleteComment(token, commentId) {
      return executeRequest({
        method: "DELETE",
        path: `/api/comments/${encodeURIComponent(commentId)}`,
        token,
        parse: () => ({ ok: true as const }),
      });
    },

    report(token, kind, id, reason) {
      const path =
        kind === "moment"
          ? `/api/moments/${encodeURIComponent(id)}/report`
          : kind === "pet"
            ? `/api/community/${encodeURIComponent(id)}/report`
            : `/api/comments/${encodeURIComponent(id)}/report`;
      return executeRequest({
        method: "POST",
        path,
        token,
        jsonBody: { reason },
        parse: () => ({ ok: true as const }),
      });
    },

    async uploadImage(token, bytes, filename, mimeType) {
      if (bytes.byteLength === 0) {
        return { ok: false, kind: "validation", message: "Image file is empty." };
      }
      if (bytes.byteLength > STUDIO_FEED_LIMITS.maxUploadBytes) {
        return { ok: false, kind: "validation", message: "Each image must be under 10 MB." };
      }
      const formData = new FormData();
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      formData.append("file", new Blob([copy], { type: mimeType }), filename);
      return executeRequest({
        method: "POST",
        path: "/api/uploads",
        token,
        formData,
        timeoutMs: imageUploadTimeout,
        parse: (raw, origin) => parseStudioUploadResult(raw, origin),
      });
    },

    createMoment(token, input) {
      return executeRequest({
        method: "POST",
        path: "/api/moments",
        token,
        jsonBody: {
          caption: input.caption,
          images: input.images ?? [],
          pets: (input.pets ?? []).map((pet) => ({
            ref: pet.ref,
            row: pet.row ?? "idle",
            x: pet.x ?? 0.5,
            flip: pet.flip ?? false,
          })),
        },
        parse: (raw, origin) => parseFeedMoment(raw, origin),
      });
    },

    deleteMoment(token, momentId) {
      return executeRequest({
        method: "DELETE",
        path: `/api/moments/${encodeURIComponent(momentId)}`,
        token,
        parse: () => ({ ok: true as const }),
      });
    },

    getMotionUnlocks(token) {
      return executeRequest({
        method: "GET",
        path: "/api/motion-unlocks",
        token,
        parse: (raw) => parseStudioMotionUnlocksSnapshot(raw),
      });
    },

    claimMotionUnlock(token, targetKey) {
      return executeRequest({
        method: "POST",
        path: "/api/motion-unlocks/claim",
        token,
        jsonBody: { targetKey },
        parse: (raw) => parseStudioMotionUnlocksSnapshot(raw),
      });
    },
  };
}
