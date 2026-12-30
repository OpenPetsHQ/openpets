import { useEffect, useState } from "react";

const HOUR_SECONDS = 3_600;
const DAY_SECONDS = 24 * HOUR_SECONDS;
const CLOCK_INTERVAL_MS = 60_000;

/** The current time in seconds, refreshed once a minute. */
export function useMinuteClock(): number {
  const [nowSeconds, setNowSeconds] = useState(() => Date.now() / 1000);

  useEffect(() => {
    const timer = window.setInterval(() => setNowSeconds(Date.now() / 1000), CLOCK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, []);

  return nowSeconds;
}

/** A date like "Dec 9". */
export function formatDay(unixSeconds: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(unixSeconds * 1000));
}

/** A month like "Dec 2026"; empty when the time is unknown. */
export function formatMonth(unixSeconds: number, locale: string): string {
  if (!unixSeconds) return "";
  return new Intl.DateTimeFormat(locale, { month: "short", year: "numeric" }).format(new Date(unixSeconds * 1000));
}

/** "5 minutes ago" for anything recent, and a date once it is a month old. */
export function formatTimeAgo(unixSeconds: number, locale: string): string {
  const diffSeconds = Math.round(unixSeconds - Date.now() / 1000);
  const age = Math.abs(diffSeconds);
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (age < 60) return relative.format(diffSeconds, "second");
  if (age < HOUR_SECONDS) return relative.format(Math.round(diffSeconds / 60), "minute");
  if (age < DAY_SECONDS) return relative.format(Math.round(diffSeconds / HOUR_SECONDS), "hour");
  if (age < DAY_SECONDS * 30) return relative.format(Math.round(diffSeconds / DAY_SECONDS), "day");
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(unixSeconds * 1000));
}

/** A calm "4 days left" in place of a ticking countdown. */
export function formatTimeLeft(
  remainingSeconds: number,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const days = Math.floor(remainingSeconds / DAY_SECONDS);
  if (days > 1) {
    return t("cc.feed.timeLeft.days", { count: days });
  }
  if (days === 1) {
    return t("cc.feed.timeLeft.day");
  }
  const hours = Math.floor(remainingSeconds / HOUR_SECONDS);
  if (hours > 1) {
    return t("cc.feed.timeLeft.hours", { count: hours });
  }
  return t("cc.feed.timeLeft.soon");
}
