/**
 * Pure contract types, validation bounds, and response parsers for the
 * in-app Feedback & Requests board (`docs/feedback.md`).
 */

export type FeedbackCategory = "pet" | "plugin" | "feature" | "bug";
export type FeedbackCategoryFilter = "all" | FeedbackCategory;
export type FeedbackStatus = "open" | "building" | "shipped" | "closed";
export type FeedbackStatusFilter = "active" | FeedbackStatus | "all";
export type FeedbackSort = "top" | "trending" | "new";
export type FeedbackVisibility = "public" | "private";
export type FeedbackReportTargetKind = "post" | "comment";
export type FeedbackReportReason = "spam" | "abusive" | "off_topic" | "duplicate";

export const FEEDBACK_LOCALES = [
  "en",
  "ja",
  "ko",
  "zh-Hans",
  "zh-Hant",
  "es-419",
  "pt-BR",
  "fr",
  "ru",
] as const;
export type FeedbackLocale = (typeof FEEDBACK_LOCALES)[number];
export type FeedbackLanguageMode = "original" | FeedbackLocale;

export const FEEDBACK_LOCALE_LABELS: Readonly<Record<FeedbackLocale, string>> = {
  en: "English",
  "zh-Hans": "简体中文",
  "zh-Hant": "繁體中文",
  ja: "日本語",
  ko: "한국어",
  "es-419": "Español",
  "pt-BR": "Português",
  fr: "Français",
  ru: "Русский",
};

export const FEEDBACK_CATEGORIES: readonly FeedbackCategory[] = ["pet", "plugin", "feature", "bug"];
export const FEEDBACK_STATUSES: readonly FeedbackStatus[] = ["open", "building", "shipped", "closed"];
export const FEEDBACK_REPORT_REASONS: readonly FeedbackReportReason[] = ["spam", "abusive", "off_topic", "duplicate"];

export const FEEDBACK_LIMITS = {
  titleMin: 4,
  titleMax: 120,
  bodyMin: 10,
  bodyMax: 3000,
  commentMin: 2,
  commentMax: 1500,
  authorNameMax: 40,
} as const;

export interface FeedbackDiagnostics {
  readonly appVersion?: string;
  readonly platform?: "darwin" | "win32" | "linux";
  readonly arch?: "arm64" | "x64" | "ia32" | "arm";
  readonly installedPetCount?: number;
  readonly motionPetCount?: number;
  readonly enabledPluginCount?: number;
}

export interface FeedbackPost {
  readonly id: string;
  readonly category: FeedbackCategory;
  readonly title: string;
  readonly body: string;
  readonly sourceLocale: string;
  readonly translated: boolean;
  readonly translatedLocale: string | null;
  readonly originalTitle?: string | null;
  readonly originalBody?: string | null;
  readonly status: FeedbackStatus;
  readonly shippedVersion: string | null;
  readonly visibility: FeedbackVisibility;
  readonly approved: boolean;
  readonly authorName: string | null;
  readonly voteCount: number;
  readonly commentCount: number;
  readonly teamReplied: boolean;
  readonly locked: boolean;
  readonly mergedIntoId: string | null;
  readonly pinnedCommentId: string | null;
  readonly votedByMe: boolean;
  readonly authoredByMe: boolean;
  readonly canEdit: boolean;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly diagnostics?: FeedbackDiagnostics | null;
}

export interface FeedbackSimilarItem {
  readonly id: string;
  readonly category: FeedbackCategory;
  readonly title: string;
  readonly status: FeedbackStatus;
  readonly voteCount: number;
  readonly votedByMe: boolean;
}

export interface FeedbackMergedTarget {
  readonly id: string;
  readonly title: string;
  readonly category: FeedbackCategory;
  readonly status: FeedbackStatus;
  readonly voteCount: number;
}

export interface FeedbackComment {
  readonly id: string;
  readonly postId: string;
  readonly body: string;
  readonly sourceLocale: string;
  readonly translated: boolean;
  readonly translatedLocale: string | null;
  readonly originalBody?: string | null;
  readonly authorName: string | null;
  readonly isTeam: boolean;
  readonly authoredByMe: boolean;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface FeedbackListQuery {
  readonly category?: FeedbackCategoryFilter;
  readonly sort?: FeedbackSort;
  readonly status?: FeedbackStatusFilter;
  readonly query?: string;
  readonly mine?: boolean;
  readonly locale?: FeedbackLanguageMode;
  readonly offset?: number;
  readonly limit?: number;
}

export interface FeedbackListResult {
  readonly items: readonly FeedbackPost[];
  readonly total: number;
  readonly hasMore: boolean;
}

export interface FeedbackDetailResult {
  readonly post: FeedbackPost;
  readonly mergedInto: FeedbackMergedTarget | null;
  readonly pinnedComment: FeedbackComment | null;
  readonly comments: readonly FeedbackComment[];
}

export interface FeedbackVoteResult {
  readonly postId: string;
  readonly votedByMe: boolean;
  readonly voteCount: number;
}

export interface FeedbackCreateInput {
  readonly category: FeedbackCategory;
  readonly title: string;
  readonly body: string;
  readonly visibility?: FeedbackVisibility;
  readonly authorName?: string;
  readonly includeDiagnostics?: boolean;
  readonly locale?: string;
}

export interface FeedbackEditInput {
  readonly title?: string;
  readonly body?: string;
}

export interface FeedbackCommentInput {
  readonly body: string;
  readonly authorName?: string;
  readonly locale?: string;
}

export interface FeedbackReportInput {
  readonly targetKind: FeedbackReportTargetKind;
  readonly targetId: string;
  readonly reason: FeedbackReportReason;
}

export interface FeedbackProfileSnapshot {
  readonly displayName: string;
  readonly diagnosticsPreview: FeedbackDiagnostics;
}

export type FeedbackErrorKind =
  | "offline"
  | "rate_limited"
  | "banned"
  | "conflict"
  | "validation"
  | "not_found"
  | "server";

export type FeedbackResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly kind: FeedbackErrorKind; readonly message: string };

export function isFeedbackCategory(value: unknown): value is FeedbackCategory {
  return value === "pet" || value === "plugin" || value === "feature" || value === "bug";
}

export function isFeedbackStatus(value: unknown): value is FeedbackStatus {
  return value === "open" || value === "building" || value === "shipped" || value === "closed";
}

export function isFeedbackSort(value: unknown): value is FeedbackSort {
  return value === "top" || value === "trending" || value === "new";
}

export function isFeedbackStatusFilter(value: unknown): value is FeedbackStatusFilter {
  return value === "active" || value === "all" || isFeedbackStatus(value);
}

export function isFeedbackReportReason(value: unknown): value is FeedbackReportReason {
  return value === "spam" || value === "abusive" || value === "off_topic" || value === "duplicate";
}

export function isFeedbackLocale(value: unknown): value is FeedbackLocale {
  return typeof value === "string" && (FEEDBACK_LOCALES as readonly string[]).includes(value);
}

export function isFeedbackLanguageMode(value: unknown): value is FeedbackLanguageMode {
  return value === "original" || isFeedbackLocale(value);
}

export function feedbackLocaleLabel(locale: string): string {
  return isFeedbackLocale(locale) ? FEEDBACK_LOCALE_LABELS[locale] : locale;
}

export function normalizeFeedbackDisplayName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, FEEDBACK_LIMITS.authorNameMax);
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Invalid feedback ${label}.`);
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown, label: string, maxLen = 4096): string {
  if (typeof value !== "string" || value.length > maxLen) {
    throw new Error(`Invalid feedback ${label}.`);
  }
  return value;
}

function asNullableString(value: unknown, label: string, maxLen = 256): string | null {
  if (value === null || value === undefined) return null;
  return asString(value, label, maxLen);
}

function asNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Invalid feedback ${label}.`);
  }
  return value;
}

function asBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`Invalid feedback ${label}.`);
  }
  return value;
}

export function parseFeedbackDiagnostics(value: unknown): FeedbackDiagnostics | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const result: {
    appVersion?: string;
    platform?: "darwin" | "win32" | "linux";
    arch?: "arm64" | "x64" | "ia32" | "arm";
    installedPetCount?: number;
    motionPetCount?: number;
    enabledPluginCount?: number;
  } = {};
  if (typeof record.appVersion === "string" && record.appVersion.trim().length > 0 && record.appVersion.length <= 40) {
    result.appVersion = record.appVersion.trim();
  }
  if (record.platform === "darwin" || record.platform === "win32" || record.platform === "linux") {
    result.platform = record.platform;
  }
  if (record.arch === "arm64" || record.arch === "x64" || record.arch === "ia32" || record.arch === "arm") {
    result.arch = record.arch;
  }
  for (const key of ["installedPetCount", "motionPetCount", "enabledPluginCount"] as const) {
    const candidate = record[key];
    if (typeof candidate === "number" && Number.isInteger(candidate) && candidate >= 0 && candidate <= 10_000) {
      result[key] = candidate;
    }
  }
  return Object.keys(result).length > 0 ? result : null;
}

export function parseFeedbackPost(value: unknown): FeedbackPost {
  const rec = asRecord(value, "post");
  const category = rec.category;
  if (!isFeedbackCategory(category)) {
    throw new Error("Invalid feedback post category.");
  }
  const status = rec.status;
  if (!isFeedbackStatus(status)) {
    throw new Error("Invalid feedback post status.");
  }
  const visibility = rec.visibility;
  if (visibility !== "public" && visibility !== "private") {
    throw new Error("Invalid feedback post visibility.");
  }
  return {
    id: asString(rec.id, "post.id", 64),
    category,
    title: asString(rec.title, "post.title", 400),
    body: asString(rec.body, "post.body", 6000),
    sourceLocale: typeof rec.sourceLocale === "string" && rec.sourceLocale.length <= 24 ? rec.sourceLocale : "en",
    translated: typeof rec.translated === "boolean" ? rec.translated : false,
    translatedLocale: asNullableString(rec.translatedLocale, "post.translatedLocale", 24),
    ...(rec.originalTitle !== undefined ? { originalTitle: asNullableString(rec.originalTitle, "post.originalTitle", 400) } : {}),
    ...(rec.originalBody !== undefined ? { originalBody: asNullableString(rec.originalBody, "post.originalBody", 6000) } : {}),
    status,
    shippedVersion: asNullableString(rec.shippedVersion, "post.shippedVersion", 64),
    visibility,
    approved: asBoolean(rec.approved, "post.approved"),
    authorName: asNullableString(rec.authorName, "post.authorName", 80),
    voteCount: asNumber(rec.voteCount, "post.voteCount"),
    commentCount: asNumber(rec.commentCount, "post.commentCount"),
    teamReplied: asBoolean(rec.teamReplied, "post.teamReplied"),
    locked: asBoolean(rec.locked, "post.locked"),
    mergedIntoId: asNullableString(rec.mergedIntoId, "post.mergedIntoId", 64),
    pinnedCommentId: asNullableString(rec.pinnedCommentId, "post.pinnedCommentId", 64),
    votedByMe: asBoolean(rec.votedByMe, "post.votedByMe"),
    authoredByMe: asBoolean(rec.authoredByMe, "post.authoredByMe"),
    canEdit: asBoolean(rec.canEdit, "post.canEdit"),
    createdAt: asNumber(rec.createdAt, "post.createdAt"),
    updatedAt: asNumber(rec.updatedAt, "post.updatedAt"),
    ...(rec.diagnostics !== undefined ? { diagnostics: parseFeedbackDiagnostics(rec.diagnostics) } : {}),
  };
}

export function parseFeedbackComment(value: unknown): FeedbackComment {
  const rec = asRecord(value, "comment");
  return {
    id: asString(rec.id, "comment.id", 64),
    postId: asString(rec.postId, "comment.postId", 64),
    body: asString(rec.body, "comment.body", 4096),
    sourceLocale: typeof rec.sourceLocale === "string" && rec.sourceLocale.length <= 24 ? rec.sourceLocale : "en",
    translated: typeof rec.translated === "boolean" ? rec.translated : false,
    translatedLocale: asNullableString(rec.translatedLocale, "comment.translatedLocale", 24),
    ...(rec.originalBody !== undefined ? { originalBody: asNullableString(rec.originalBody, "comment.originalBody", 4096) } : {}),
    authorName: asNullableString(rec.authorName, "comment.authorName", 80),
    isTeam: asBoolean(rec.isTeam, "comment.isTeam"),
    authoredByMe: asBoolean(rec.authoredByMe, "comment.authoredByMe"),
    createdAt: asNumber(rec.createdAt, "comment.createdAt"),
    updatedAt: asNumber(rec.updatedAt, "comment.updatedAt"),
  };
}

export function parseFeedbackListResult(value: unknown): FeedbackListResult {
  const rec = asRecord(value, "list");
  if (!Array.isArray(rec.items)) {
    throw new Error("Invalid feedback list items.");
  }
  return {
    items: rec.items.map(parseFeedbackPost),
    total: asNumber(rec.total, "list.total"),
    hasMore: asBoolean(rec.hasMore, "list.hasMore"),
  };
}

export function parseFeedbackSimilarList(value: unknown): readonly FeedbackSimilarItem[] {
  const rec = asRecord(value, "similar");
  if (!Array.isArray(rec.items)) {
    throw new Error("Invalid similar feedback items.");
  }
  return rec.items.map((entry) => {
    const item = asRecord(entry, "similar item");
    if (!isFeedbackCategory(item.category) || !isFeedbackStatus(item.status)) {
      throw new Error("Invalid similar feedback item.");
    }
    return {
      id: asString(item.id, "similar.id", 64),
      category: item.category,
      title: asString(item.title, "similar.title", 400),
      status: item.status,
      voteCount: asNumber(item.voteCount, "similar.voteCount"),
      votedByMe: asBoolean(item.votedByMe, "similar.votedByMe"),
    };
  });
}

export function parseFeedbackDetailResult(value: unknown): FeedbackDetailResult {
  const rec = asRecord(value, "detail");
  const post = parseFeedbackPost(rec.post);
  let mergedInto: FeedbackMergedTarget | null = null;
  if (rec.mergedInto !== null && rec.mergedInto !== undefined) {
    const target = asRecord(rec.mergedInto, "mergedInto");
    if (isFeedbackCategory(target.category) && isFeedbackStatus(target.status)) {
      mergedInto = {
        id: asString(target.id, "mergedInto.id", 64),
        title: asString(target.title, "mergedInto.title", 400),
        category: target.category,
        status: target.status,
        voteCount: asNumber(target.voteCount, "mergedInto.voteCount"),
      };
    }
  }
  const pinnedComment = rec.pinnedComment ? parseFeedbackComment(rec.pinnedComment) : null;
  if (!Array.isArray(rec.comments)) {
    throw new Error("Invalid feedback detail comments.");
  }
  return {
    post,
    mergedInto,
    pinnedComment,
    comments: rec.comments.map(parseFeedbackComment),
  };
}

export function parseFeedbackVoteResult(value: unknown, fallbackPostId?: string): FeedbackVoteResult {
  const rec = asRecord(value, "vote");
  const rawPostId = rec.postId ?? fallbackPostId;
  return {
    postId: asString(rawPostId, "vote.postId", 64),
    votedByMe: asBoolean(rec.votedByMe, "vote.votedByMe"),
    voteCount: asNumber(rec.voteCount, "vote.voteCount"),
  };
}
