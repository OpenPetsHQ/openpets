/**
 * Bounded main-process HTTP client for the Studio Feedback & Requests API.
 * Targets `marketplaceOrigin()` (`https://studio-api.openpets.dev`) and
 * forwards the anonymous per-install `X-OpenPets-Device` header.
 */

import {
  parseFeedbackComment,
  parseFeedbackDetailResult,
  parseFeedbackListResult,
  parseFeedbackPost,
  parseFeedbackSimilarList,
  parseFeedbackVoteResult,
  type FeedbackCategory,
  type FeedbackCategoryFilter,
  type FeedbackComment,
  type FeedbackDetailResult,
  type FeedbackDiagnostics,
  type FeedbackErrorKind,
  type FeedbackLanguageMode,
  type FeedbackListQuery,
  type FeedbackListResult,
  type FeedbackPost,
  type FeedbackReportInput,
  type FeedbackResult,
  type FeedbackSimilarItem,
  type FeedbackVisibility,
  type FeedbackVoteResult,
} from "./feedback-contract.js";
import { marketplaceOrigin } from "./plugin-marketplace.js";

const requestTimeoutMs = 8_000;
const maxResponseBytes = 2 * 1024 * 1024;

export interface FeedbackClient {
  list(deviceId: string, query?: FeedbackListQuery): Promise<FeedbackResult<FeedbackListResult>>;
  findSimilar(
    deviceId: string,
    query: string,
    category?: FeedbackCategoryFilter,
    locale?: FeedbackLanguageMode,
  ): Promise<FeedbackResult<readonly FeedbackSimilarItem[]>>;
  detail(deviceId: string, postId: string, locale?: FeedbackLanguageMode): Promise<FeedbackResult<FeedbackDetailResult>>;
  create(
    deviceId: string,
    payload: {
      readonly category: FeedbackCategory;
      readonly title: string;
      readonly body: string;
      readonly visibility: FeedbackVisibility;
      readonly authorName?: string;
      readonly diagnostics?: FeedbackDiagnostics;
      readonly locale?: string;
    },
  ): Promise<FeedbackResult<FeedbackPost>>;
  edit(deviceId: string, postId: string, patch: { readonly title?: string; readonly body?: string }): Promise<FeedbackResult<FeedbackPost>>;
  remove(deviceId: string, postId: string): Promise<FeedbackResult<{ readonly ok: true }>>;
  vote(deviceId: string, postId: string, on: boolean): Promise<FeedbackResult<FeedbackVoteResult>>;
  addComment(
    deviceId: string,
    postId: string,
    body: string,
    authorName?: string,
    locale?: string,
  ): Promise<FeedbackResult<FeedbackComment>>;
  deleteComment(deviceId: string, commentId: string): Promise<FeedbackResult<{ readonly ok: true }>>;
  report(deviceId: string, input: FeedbackReportInput): Promise<FeedbackResult<{ readonly reported: true }>>;
}

async function readBoundedText(response: Response, limitBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > limitBytes) {
      throw new Error("Feedback response exceeded size limit.");
    }
    return text;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limitBytes) {
        await reader.cancel();
        throw new Error("Feedback response exceeded size limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

function classifyStatus(status: number): FeedbackErrorKind {
  if (status === 429) return "rate_limited";
  if (status === 403) return "banned";
  if (status === 409) return "conflict";
  if (status === 404) return "not_found";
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
    // Ignore non-JSON error bodies.
    return fallback;
  }
  return fallback;
}

export function createFeedbackClient(options: {
  readonly origin?: () => string;
  readonly fetchImpl?: typeof globalThis.fetch;
  readonly timeoutMs?: number;
} = {}): FeedbackClient {
  const resolveOrigin = options.origin ?? marketplaceOrigin;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? requestTimeoutMs;

  async function requestJson<T>(
    deviceId: string,
    method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
    path: string,
    parse: (raw: unknown) => T,
    body?: unknown,
  ): Promise<FeedbackResult<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = new URL(path, resolveOrigin());
      const headers: Record<string, string> = {
        Accept: "application/json",
        "X-OpenPets-Device": deviceId,
      };
      let serializedBody: string | undefined;
      if (body !== undefined) {
        headers["Content-Type"] = "application/json";
        serializedBody = JSON.stringify(body);
      }
      const response = await fetchImpl(url, {
        method,
        headers,
        body: serializedBody,
        signal: controller.signal,
      });
      const text = await readBoundedText(response, maxResponseBytes);
      if (!response.ok) {
        return {
          ok: false,
          kind: classifyStatus(response.status),
          message: extractErrorDetail(text, `Feedback request failed (${response.status}).`),
        };
      }
      const parsedJson: unknown = text.trim() ? JSON.parse(text) : {};
      return { ok: true, data: parse(parsedJson) };
    } catch (error) {
      const isAbort = error instanceof Error && error.name === "AbortError";
      const message = isAbort
        ? "Request timed out. Check your connection and try again."
        : error instanceof Error && error.message.startsWith("Invalid feedback")
          ? error.message
          : "Unable to reach OpenPets Feedback. Check your connection and try again.";
      const kind: FeedbackErrorKind = error instanceof Error && error.message.startsWith("Invalid feedback")
        ? "server"
        : "offline";
      return { ok: false, kind, message };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    list(deviceId, query = {}) {
      const params = new URLSearchParams();
      if (query.category && query.category !== "all") params.set("category", query.category);
      if (query.sort) params.set("sort", query.sort);
      if (query.status) params.set("status", query.status);
      if (query.query?.trim()) params.set("q", query.query.trim());
      if (query.mine) params.set("mine", "true");
      if (query.locale) params.set("locale", query.locale);
      if (typeof query.offset === "number" && query.offset > 0) params.set("offset", String(Math.floor(query.offset)));
      if (typeof query.limit === "number" && query.limit > 0) params.set("limit", String(Math.floor(query.limit)));
      const qs = params.toString();
      return requestJson(deviceId, "GET", qs ? `/api/feedback?${qs}` : "/api/feedback", parseFeedbackListResult);
    },

    findSimilar(deviceId, query, category, locale) {
      const params = new URLSearchParams({ q: query.trim() });
      if (category && category !== "all") params.set("category", category);
      if (locale) params.set("locale", locale);
      return requestJson(deviceId, "GET", `/api/feedback/similar?${params.toString()}`, parseFeedbackSimilarList);
    },

    detail(deviceId, postId, locale) {
      const qs = locale ? `?${new URLSearchParams({ locale }).toString()}` : "";
      return requestJson(deviceId, "GET", `/api/feedback/${encodeURIComponent(postId)}${qs}`, parseFeedbackDetailResult);
    },

    create(deviceId, payload) {
      return requestJson(
        deviceId,
        "POST",
        "/api/feedback",
        (raw) => {
          const obj = raw as { readonly post?: unknown };
          return parseFeedbackPost(obj?.post);
        },
        payload,
      );
    },

    edit(deviceId, postId, patch) {
      return requestJson(
        deviceId,
        "PATCH",
        `/api/feedback/${encodeURIComponent(postId)}`,
        (raw) => {
          const obj = raw as { readonly post?: unknown };
          return parseFeedbackPost(obj?.post);
        },
        patch,
      );
    },

    remove(deviceId, postId) {
      return requestJson(deviceId, "DELETE", `/api/feedback/${encodeURIComponent(postId)}`, () => ({ ok: true as const }));
    },

    vote(deviceId, postId, on) {
      return requestJson(
        deviceId,
        "PUT",
        `/api/feedback/${encodeURIComponent(postId)}/vote`,
        (raw) => parseFeedbackVoteResult(raw, postId),
        { on },
      );
    },

    addComment(deviceId, postId, body, authorName, locale) {
      return requestJson(
        deviceId,
        "POST",
        `/api/feedback/${encodeURIComponent(postId)}/comments`,
        (raw) => {
          const obj = raw as { readonly comment?: unknown };
          return parseFeedbackComment(obj?.comment);
        },
        { body, ...(authorName ? { authorName } : {}), ...(locale ? { locale } : {}) },
      );
    },

    deleteComment(deviceId, commentId) {
      return requestJson(
        deviceId,
        "DELETE",
        `/api/feedback/comments/${encodeURIComponent(commentId)}`,
        () => ({ ok: true as const }),
      );
    },

    report(deviceId, input) {
      return requestJson(deviceId, "POST", "/api/feedback/report", () => ({ reported: true as const }), input);
    },
  };
}
