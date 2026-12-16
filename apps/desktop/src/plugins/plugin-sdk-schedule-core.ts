import type { ScheduleSpec } from "./plugin-sdk-state.js";

export function parseDaily(spec: string | { time: string; days?: number[] }): { time: string; days?: number[] } {
  const value = typeof spec === "string" ? { time: spec } : spec;
  const m = /^(\d{2}):(\d{2})$/.exec(value.time);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) {
    throw new Error("Daily schedule time must be HH:mm between 00:00 and 23:59.");
  }
  if (value.days) {
    if (!Array.isArray(value.days) || value.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
      throw new Error("Daily schedule days must be weekdays 0-6.");
    }
  }
  return value;
}

export function msUntilDaily(spec: { time: string; days?: number[] }): number {
  const [hour, minute] = spec.time.split(":").map(Number);
  const now = new Date();
  for (let add = 0; add <= 7; add += 1) {
    const next = new Date(now);
    next.setDate(now.getDate() + add);
    next.setHours(hour ?? 0, minute ?? 0, 0, 0);
    if (next > now && (!spec.days || spec.days.includes(next.getDay()))) {
      return next.getTime() - now.getTime();
    }
  }
  return 24 * 60 * 60 * 1000;
}

export function nextScheduleDelayMs(spec: ScheduleSpec): number | null {
  if (spec.type === "once") return Math.max(1, spec.delayMs);
  if (spec.type === "every") return Math.max(1, spec.intervalMs);
  if (spec.type === "daily") return msUntilDaily(spec.daily);
  if (spec.type === "at") return Math.max(1_000, spec.timestamp - Date.now());
  const next = nextCronRunMs(spec.expr, Date.now());
  return next === null ? null : Math.max(1_000, next - Date.now());
}

// ---------------------------------------------------------------------------
// 5-field cron (m h dom mon dow)
// ---------------------------------------------------------------------------

type CronField = Set<number>;
type ParsedCron = {
  minutes: CronField;
  hours: CronField;
  daysOfMonth: CronField;
  months: CronField;
  daysOfWeek: CronField;
  domWildcard: boolean;
  dowWildcard: boolean;
};

export function parseCronExpression(expr: string): ParsedCron {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) throw new Error("Cron expressions must have 5 fields (m h dom mon dow).");
  const [minutePart, hourPart, domPart, monthPart, dowPart] = parts as [string, string, string, string, string];
  return {
    minutes: parseCronField(minutePart, 0, 59),
    hours: parseCronField(hourPart, 0, 23),
    daysOfMonth: parseCronField(domPart, 1, 31),
    months: parseCronField(monthPart, 1, 12),
    daysOfWeek: parseCronField(dowPart, 0, 7, true),
    domWildcard: domPart === "*",
    dowWildcard: dowPart === "*",
  };
}

function parseCronField(field: string, min: number, max: number, mapSevenToZero = false): CronField {
  const values = new Set<number>();
  if (field.length === 0 || field.length > 64) throw new Error("Invalid cron field.");
  for (const part of field.split(",")) {
    const stepMatch = /^(.+)\/(\d+)$/.exec(part);
    const base = stepMatch ? stepMatch[1]! : part;
    const step = stepMatch ? Number(stepMatch[2]) : 1;
    if (!Number.isInteger(step) || step < 1 || step > max) throw new Error("Invalid cron step.");
    let start = min;
    let end = max;
    if (base !== "*") {
      const rangeMatch = /^(\d+)-(\d+)$/.exec(base);
      if (rangeMatch) {
        start = Number(rangeMatch[1]);
        end = Number(rangeMatch[2]);
      } else {
        if (!/^\d+$/.test(base)) throw new Error("Invalid cron value.");
        start = Number(base);
        end = stepMatch ? max : start;
      }
    }
    if (start < min || end > max || start > end) throw new Error("Cron value out of range.");
    for (let value = start; value <= end; value += step) values.add(mapSevenToZero && value === 7 ? 0 : value);
  }
  if (values.size === 0) throw new Error("Invalid cron field.");
  return values;
}

/** Next run strictly after `fromMs`, or null if none within 4 years. */
export function nextCronRunMs(expr: string, fromMs: number): number | null {
  const cron = parseCronExpression(expr);
  const candidate = new Date(fromMs);
  candidate.setSeconds(0, 0);
  candidate.setMinutes(candidate.getMinutes() + 1);
  const limit = fromMs + 4 * 366 * 24 * 60 * 60 * 1000;
  while (candidate.getTime() <= limit) {
    if (!cron.months.has(candidate.getMonth() + 1)) {
      candidate.setMonth(candidate.getMonth() + 1, 1);
      candidate.setHours(0, 0, 0, 0);
      continue;
    }
    const domMatch = cron.daysOfMonth.has(candidate.getDate());
    const dowMatch = cron.daysOfWeek.has(candidate.getDay());
    const dayMatch = cron.domWildcard && cron.dowWildcard ? true : cron.domWildcard ? dowMatch : cron.dowWildcard ? domMatch : domMatch || dowMatch;
    if (!dayMatch) {
      candidate.setDate(candidate.getDate() + 1);
      candidate.setHours(0, 0, 0, 0);
      continue;
    }
    if (!cron.hours.has(candidate.getHours())) {
      candidate.setHours(candidate.getHours() + 1, 0, 0, 0);
      continue;
    }
    if (!cron.minutes.has(candidate.getMinutes())) {
      candidate.setMinutes(candidate.getMinutes() + 1, 0, 0);
      continue;
    }
    return candidate.getTime();
  }
  return null;
}
