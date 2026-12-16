/**
 * Main-process IPC handlers for Control Center Feedback & Requests.
 * Owns device-token lookup, saved display name persistence, and allowlisted
 * diagnostics assembly so the renderer never handles raw device IDs.
 */

import {
  isFeedbackCategory,
  isFeedbackLanguageMode,
  isFeedbackLocale,
  isFeedbackReportReason,
  isFeedbackSort,
  isFeedbackStatusFilter,
  normalizeFeedbackDisplayName,
  type FeedbackCategoryFilter,
  type FeedbackDiagnostics,
  type FeedbackLanguageMode,
  type FeedbackListQuery,
  type FeedbackProfileSnapshot,
  type FeedbackResult,
} from "../updates/feedback-contract.js";
import type { FeedbackClient } from "../updates/feedback-client.js";

export type ControlCenterFeedbackIpcChannel =
  | "openpets:feedback-profile-get"
  | "openpets:feedback-list"
  | "openpets:feedback-similar"
  | "openpets:feedback-detail"
  | "openpets:feedback-create"
  | "openpets:feedback-edit"
  | "openpets:feedback-delete"
  | "openpets:feedback-vote"
  | "openpets:feedback-comment-add"
  | "openpets:feedback-comment-delete"
  | "openpets:feedback-report";

export type ControlCenterFeedbackIpcEvent = {
  readonly sender: { readonly id: number };
};

export type ControlCenterFeedbackIpcHandler = (
  event: ControlCenterFeedbackIpcEvent,
  ...args: unknown[]
) => unknown | Promise<unknown>;

export interface ControlCenterFeedbackIpcDependencies {
  readonly registerHandle: (channel: ControlCenterFeedbackIpcChannel, handler: ControlCenterFeedbackIpcHandler) => void;
  readonly authorizeSender: (event: ControlCenterFeedbackIpcEvent) => void;
  readonly client: FeedbackClient;
  readonly getDeviceId: () => string;
  readonly getDisplayName: () => string | undefined;
  readonly setDisplayName: (displayName: string | undefined) => void;
  readonly getLocale?: () => string;
  readonly collectDiagnostics: () => FeedbackDiagnostics | Promise<FeedbackDiagnostics>;
  readonly logger: {
    readonly debug: (message: string, fields?: Record<string, unknown>) => void;
    readonly warn: (message: string, fields?: Record<string, unknown>) => void;
  };
}

const safeIdPattern = /^[a-zA-Z0-9_-]{3,64}$/;

function assertSafeId(value: unknown, label: string): string {
  if (typeof value !== "string" || !safeIdPattern.test(value)) {
    throw new Error(`Invalid feedback ${label}.`);
  }
  return value;
}

function normalizeListQuery(raw: unknown): FeedbackListQuery {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const input = raw as Record<string, unknown>;
  const category: FeedbackCategoryFilter | undefined =
    input.category === "all" || isFeedbackCategory(input.category) ? input.category : undefined;
  const sort = isFeedbackSort(input.sort) ? input.sort : undefined;
  const status = isFeedbackStatusFilter(input.status) ? input.status : undefined;
  const query = typeof input.query === "string" ? input.query.slice(0, 120) : undefined;
  const mine = typeof input.mine === "boolean" ? input.mine : undefined;
  const locale = isFeedbackLanguageMode(input.locale) ? input.locale : undefined;
  const offset = typeof input.offset === "number" && Number.isFinite(input.offset) && input.offset >= 0 ? Math.floor(input.offset) : undefined;
  const limit = typeof input.limit === "number" && Number.isFinite(input.limit) && input.limit > 0 ? Math.min(50, Math.floor(input.limit)) : undefined;
  return { category, sort, status, query, mine, locale, offset, limit };
}

function resolveRequestedLocale(raw: unknown, getLocale?: () => string): FeedbackLanguageMode | undefined {
  if (isFeedbackLanguageMode(raw)) {
    return raw;
  }
  const active = getLocale?.();
  return isFeedbackLocale(active) ? active : undefined;
}

function logFailure<T>(
  logger: ControlCenterFeedbackIpcDependencies["logger"],
  action: string,
  result: FeedbackResult<T>,
): FeedbackResult<T> {
  if (!result.ok) {
    logger.warn("feedback request failed", { action, kind: result.kind, message: result.message });
  }
  return result;
}

export function installControlCenterFeedbackIpcHandlers({
  registerHandle,
  authorizeSender,
  client,
  getDeviceId,
  getDisplayName,
  setDisplayName,
  getLocale,
  collectDiagnostics,
  logger,
}: ControlCenterFeedbackIpcDependencies): void {
  registerHandle("openpets:feedback-profile-get", async (event): Promise<FeedbackProfileSnapshot> => {
    authorizeSender(event);
    return {
      displayName: getDisplayName() ?? "",
      diagnosticsPreview: await collectDiagnostics(),
    };
  });

  registerHandle("openpets:feedback-list", async (event, rawQuery: unknown) => {
    authorizeSender(event);
    const parsed = normalizeListQuery(rawQuery);
    const locale = parsed.locale ?? resolveRequestedLocale(undefined, getLocale);
    const result = await client.list(getDeviceId(), { ...parsed, ...(locale ? { locale } : {}) });
    return logFailure(logger, "list", result);
  });

  registerHandle("openpets:feedback-similar", async (event, rawQuery: unknown, rawCategory: unknown, rawLocale: unknown) => {
    authorizeSender(event);
    const query = typeof rawQuery === "string" ? rawQuery.slice(0, 120) : "";
    const category: FeedbackCategoryFilter | undefined =
      rawCategory === "all" || isFeedbackCategory(rawCategory) ? rawCategory : undefined;
    if (query.trim().length < 2) {
      return { ok: true, data: [] } as const;
    }
    const locale = resolveRequestedLocale(rawLocale, getLocale);
    const result = await client.findSimilar(getDeviceId(), query, category, locale);
    return logFailure(logger, "similar", result);
  });

  registerHandle("openpets:feedback-detail", async (event, rawPostId: unknown, rawLocale: unknown) => {
    authorizeSender(event);
    const postId = assertSafeId(rawPostId, "postId");
    const locale = resolveRequestedLocale(rawLocale, getLocale);
    const result = await client.detail(getDeviceId(), postId, locale);
    return logFailure(logger, "detail", result);
  });

  registerHandle("openpets:feedback-create", async (event, rawInput: unknown) => {
    authorizeSender(event);
    if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
      return { ok: false, kind: "validation", message: "Invalid feedback submission." } as const;
    }
    const input = rawInput as Record<string, unknown>;
    if (!isFeedbackCategory(input.category)) {
      return { ok: false, kind: "validation", message: "Choose a feedback category." } as const;
    }
    const title = typeof input.title === "string" ? input.title : "";
    const body = typeof input.body === "string" ? input.body : "";
    const visibility = input.visibility === "private" && input.category === "bug" ? "private" : "public";
    const authorName = normalizeFeedbackDisplayName(input.authorName);
    const includeDiagnostics = input.category === "bug" && input.includeDiagnostics === true;

    const diagnostics = includeDiagnostics ? await collectDiagnostics() : undefined;
    const authorLocale = getLocale?.();
    const result = await client.create(getDeviceId(), {
      category: input.category,
      title,
      body,
      visibility,
      ...(authorName ? { authorName } : {}),
      ...(diagnostics ? { diagnostics } : {}),
      ...(authorLocale ? { locale: authorLocale } : {}),
    });
    if (result.ok) {
      if (typeof input.authorName === "string") {
        setDisplayName(authorName);
      }
      logger.debug("feedback post created", {
        postId: result.data.id,
        category: result.data.category,
        visibility: result.data.visibility,
      });
    }
    return logFailure(logger, "create", result);
  });

  registerHandle("openpets:feedback-edit", async (event, rawPostId: unknown, rawPatch: unknown) => {
    authorizeSender(event);
    const postId = assertSafeId(rawPostId, "postId");
    if (!rawPatch || typeof rawPatch !== "object" || Array.isArray(rawPatch)) {
      return { ok: false, kind: "validation", message: "Invalid edit payload." } as const;
    }
    const patch = rawPatch as Record<string, unknown>;
    const title = typeof patch.title === "string" ? patch.title : undefined;
    const body = typeof patch.body === "string" ? patch.body : undefined;
    const result = await client.edit(getDeviceId(), postId, { title, body });
    return logFailure(logger, "edit", result);
  });

  registerHandle("openpets:feedback-delete", async (event, rawPostId: unknown) => {
    authorizeSender(event);
    const postId = assertSafeId(rawPostId, "postId");
    const result = await client.remove(getDeviceId(), postId);
    return logFailure(logger, "delete", result);
  });

  registerHandle("openpets:feedback-vote", async (event, rawPostId: unknown, rawOn: unknown) => {
    authorizeSender(event);
    const postId = assertSafeId(rawPostId, "postId");
    if (typeof rawOn !== "boolean") {
      return { ok: false, kind: "validation", message: "Invalid vote state." } as const;
    }
    const result = await client.vote(getDeviceId(), postId, rawOn);
    return logFailure(logger, "vote", result);
  });

  registerHandle("openpets:feedback-comment-add", async (event, rawPostId: unknown, rawInput: unknown) => {
    authorizeSender(event);
    const postId = assertSafeId(rawPostId, "postId");
    if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
      return { ok: false, kind: "validation", message: "Invalid comment payload." } as const;
    }
    const input = rawInput as Record<string, unknown>;
    const body = typeof input.body === "string" ? input.body : "";
    const authorName = normalizeFeedbackDisplayName(input.authorName);
    const authorLocale = getLocale?.();
    const result = await client.addComment(getDeviceId(), postId, body, authorName, authorLocale);
    if (result.ok && typeof input.authorName === "string") {
      setDisplayName(authorName);
    }
    return logFailure(logger, "comment-add", result);
  });

  registerHandle("openpets:feedback-comment-delete", async (event, rawCommentId: unknown) => {
    authorizeSender(event);
    const commentId = assertSafeId(rawCommentId, "commentId");
    const result = await client.deleteComment(getDeviceId(), commentId);
    return logFailure(logger, "comment-delete", result);
  });

  registerHandle("openpets:feedback-report", async (event, rawInput: unknown) => {
    authorizeSender(event);
    if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
      return { ok: false, kind: "validation", message: "Invalid report payload." } as const;
    }
    const input = rawInput as Record<string, unknown>;
    const targetKind = input.targetKind === "post" || input.targetKind === "comment" ? input.targetKind : null;
    if (!targetKind || !isFeedbackReportReason(input.reason)) {
      return { ok: false, kind: "validation", message: "Invalid report details." } as const;
    }
    const targetId = assertSafeId(input.targetId, "targetId");
    const result = await client.report(getDeviceId(), { targetKind, targetId, reason: input.reason });
    return logFailure(logger, "report", result);
  });
}
