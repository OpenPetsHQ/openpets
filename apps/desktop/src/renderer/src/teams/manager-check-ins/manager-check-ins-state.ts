import type {
  ManagerCheckInFeelingCode,
  ManagerCheckInScheduleSnapshot,
} from "../teams-types.js";

export const DEFAULT_FEELING_LABELS: Record<ManagerCheckInFeelingCode, string> = {
  good: "Good",
  steady: "Steady",
  stretched: "Stretched",
  struggling: "Struggling",
  need_support: "Need support",
};

export type FeelingConfig = {
  readonly code: ManagerCheckInFeelingCode;
  readonly defaultLabel: string;
  readonly tone: "green" | "blue" | "amber" | "orange" | "rose";
};

export const FEELING_CONFIGS: Record<ManagerCheckInFeelingCode, FeelingConfig> = {
  good: { code: "good", defaultLabel: "Good", tone: "green" },
  steady: { code: "steady", defaultLabel: "Steady", tone: "blue" },
  stretched: { code: "stretched", defaultLabel: "Stretched", tone: "amber" },
  struggling: { code: "struggling", defaultLabel: "Struggling", tone: "orange" },
  need_support: { code: "need_support", defaultLabel: "Need support", tone: "rose" },
};

export type TranslationFn = (key: string, vars?: Record<string, string | number>) => string;

/**
 * Formats a submission timestamp into a human-readable localized date string.
 */
export function formatSubmissionDate(isoString?: string | null, locale?: string): string {
  if (!isoString) {
    return "—";
  }

  try {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) {
      return isoString;
    }

    return date.toLocaleString(locale || undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return isoString;
  }
}

/**
 * Formats a submission timestamp into a relative string (Today, Yesterday, N days ago) or date.
 */
export function formatRelativeDate(
  isoString?: string | null,
  t?: TranslationFn,
  locale?: string,
): string {
  if (!isoString) {
    return "—";
  }

  try {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) {
      return isoString;
    }

    const now = Date.now();
    const diffMs = now - date.getTime();
    const oneDayMs = 1000 * 60 * 60 * 24;
    const diffDays = Math.floor(diffMs / oneDayMs);

    if (diffDays === 0) {
      return t ? t("teams.checkIn.relativeDate.today") : "Today";
    }

    if (diffDays === 1) {
      return t ? t("teams.checkIn.relativeDate.yesterday") : "Yesterday";
    }

    if (diffDays > 1 && diffDays < 7) {
      return t
        ? t("teams.checkIn.relativeDate.daysAgo", { count: diffDays })
        : `${diffDays} days ago`;
    }

    return date.toLocaleDateString(locale || undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return isoString;
  }
}

/**
 * Resolves the display label for a feeling code:
 * 1. Uses the immutable schedule snapshot carried by each submission.
 * 2. Falls back to the stable fixed default scale ("Good", "Steady", "Stretched", "Struggling", "Need support").
 */
export function getFeelingLabel(
  feelingCode: ManagerCheckInFeelingCode,
  snapshotOrSettings?: ManagerCheckInScheduleSnapshot | null,
): string {
  const customLabel = snapshotOrSettings?.labels?.[feelingCode];
  if (typeof customLabel === "string" && customLabel.trim().length > 0) {
    return customLabel.trim();
  }

  return DEFAULT_FEELING_LABELS[feelingCode] ?? feelingCode;
}

export const MAX_NOTE_LENGTH = 500;
