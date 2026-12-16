import type { ManagerCheckInRecurrence } from "./manager-check-in-schedule.js";

export const managerCheckInFeelingCodes = [
  "good",
  "steady",
  "stretched",
  "struggling",
  "need_support",
] as const;

const managerCheckInVisibilityNotice = "Submitted check-ins are visible to your organization's Teams dashboard.";

export type ManagerCheckInFeelingCode = typeof managerCheckInFeelingCodes[number];

export type ManagerCheckInSchedule = {
  readonly id: string;
  readonly revision: number;
  readonly name: string;
  readonly enabled: boolean;
  readonly recurrence: ManagerCheckInRecurrence;
  readonly title: string;
  readonly introduction: string;
  readonly acknowledgement: string;
  readonly notePlaceholder: string;
  readonly labels: Record<ManagerCheckInFeelingCode, string>;
};

export type ManagerCheckInScheduleSnapshot = {
  readonly scheduleId: string;
  readonly scheduleName: string;
  readonly scheduleRevision: number;
  readonly recurrence: ManagerCheckInRecurrence;
  readonly title: string;
  readonly introduction: string;
  readonly acknowledgement: string;
  readonly notePlaceholder: string;
  readonly labels: Record<ManagerCheckInFeelingCode, string>;
  readonly visibilityNotice: { readonly version: 1; readonly text: string };
};

export type ManagerCheckInSubmission = {
  readonly id: string;
  readonly clientGeneratedId: string;
  readonly scheduleId: string;
  readonly scheduleRevision: number;
  readonly cycleId: string;
  readonly cycleLocalDate: string;
  readonly feelingCode: ManagerCheckInFeelingCode;
  readonly note: string | null;
  readonly submittedAt: string;
  readonly scheduleSnapshot: ManagerCheckInScheduleSnapshot;
};

export type ManagerCheckInSubmissionInput = {
  readonly clientGeneratedId: string;
  readonly scheduleId: string;
  readonly scheduleRevision: number;
  readonly cycleLocalDate: string;
  readonly timeZone: string;
  readonly feelingCode: ManagerCheckInFeelingCode;
  readonly note?: string | null;
  readonly receipt?: string;
};

export type ManagerCheckInSubmissionReceipt = {
  readonly receipt: string;
  readonly expiresAt: string;
};

export type ManagerCheckInSyncResponse = {
  readonly schedules: readonly ManagerCheckInSchedule[];
  readonly visibilityNotice: { readonly version: 1; readonly text: string };
  readonly employee: { readonly id: string; readonly displayName: string } | null;
  readonly history: readonly ManagerCheckInSubmission[];
  readonly nextCursor: string | null;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isValidManagerCheckInCursor(value: unknown): boolean {
  return typeof value === "string" && value.length <= 256;
}

export function validateManagerCheckInSubmissionInput(input: ManagerCheckInSubmissionInput): void {
  if (!isRecord(input)) {
    throw new Error("Manager check-in submission is invalid.");
  }
  if (typeof input.clientGeneratedId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(input.clientGeneratedId)) {
    throw new Error("Manager check-in submission is invalid.");
  }
  if (typeof input.scheduleId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(input.scheduleId)) {
    throw new Error("Manager check-in submission is invalid.");
  }
  if (!Number.isSafeInteger(input.scheduleRevision) || input.scheduleRevision < 0) {
    throw new Error("Manager check-in submission is invalid.");
  }
  if (typeof input.cycleLocalDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.cycleLocalDate)) {
    throw new Error("Manager check-in submission is invalid.");
  }
  try {
    const [year, month, day] = input.cycleLocalDate.split("-").map(Number);
    const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (year < 1 || month < 1 || month > 12 || day < 1 || day > maxDay) throw new Error();
  } catch {
    throw new Error("Manager check-in submission is invalid.");
  }
  if (typeof input.timeZone !== "string" || input.timeZone.length === 0 || input.timeZone.length > 100) {
    throw new Error("Manager check-in submission is invalid.");
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: input.timeZone }).format();
  } catch {
    throw new Error("Manager check-in submission is invalid.");
  }
  if (typeof input.feelingCode !== "string" || !managerCheckInFeelingCodes.includes(input.feelingCode as ManagerCheckInFeelingCode)) {
    throw new Error("Manager check-in submission is invalid.");
  }
  if (input.note !== undefined && !isValidManagerCheckInNote(input.note)) {
    throw new Error("Manager check-in submission is invalid.");
  }
  if (input.receipt !== undefined && (typeof input.receipt !== "string" || !/^[A-Za-z0-9_-]{20,128}$/.test(input.receipt))) {
    throw new Error("Manager check-in submission is invalid.");
  }
}

export function validateManagerCheckInSync(value: unknown): ManagerCheckInSyncResponse {
  if (!isRecord(value)) {
    throw new Error("Manager check-in sync response is invalid.");
  }
  if (!onlyKeys(value, ["schedules", "employee", "visibilityNotice", "history", "nextCursor"])) {
    throw new Error("Manager check-in sync response is invalid.");
  }
  if (!isValidManagerCheckInVisibilityNotice(value.visibilityNotice)) {
    throw new Error("Manager check-in sync response is invalid.");
  }
  if (!isValidManagerCheckInEmployee(value.employee)) {
    throw new Error("Manager check-in sync response is invalid.");
  }
  if (!Array.isArray(value.schedules) || value.schedules.length > 32) {
    throw new Error("Manager check-in sync response is invalid.");
  }
  if (!Array.isArray(value.history) || value.history.length > 100) {
    throw new Error("Manager check-in sync response is invalid.");
  }
  const hasValidNextCursor = value.nextCursor === null
    || isValidManagerCheckInCursor(value.nextCursor);
  if (!hasValidNextCursor) {
    throw new Error("Manager check-in sync response is invalid.");
  }

  const visibilityNotice = value.visibilityNotice as Record<string, unknown>;
  const employee = value.employee as Record<string, unknown> | null;

  return {
    schedules: value.schedules.map(validateManagerCheckInSchedule),
    visibilityNotice: {
      version: 1,
      text: visibilityNotice.text as string,
    },
    employee: value.employee === null
      ? null
      : {
        id: employee?.id as string,
        displayName: employee?.displayName as string,
      },
    history: value.history.map(validateManagerCheckInSubmission),
    nextCursor: value.nextCursor as string | null,
  };
}

export function validateManagerCheckInSchedule(value: unknown): ManagerCheckInSchedule {
  if (!isRecord(value)) {
    throw new Error("Manager check-in schedule response is invalid.");
  }
  if (!onlyKeys(value, ["id", "organizationId", "revision", "name", "enabled", "recurrence", "title", "introduction", "acknowledgement", "notePlaceholder", "labels", "createdAt", "updatedAt"])) {
    throw new Error("Manager check-in schedule response is invalid.");
  }
  if (typeof value.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(value.id)
    || !Number.isSafeInteger(value.revision) || (value.revision as number) < 0
    || typeof value.name !== "string" || value.name.length === 0 || value.name.length > 60
    || typeof value.enabled !== "boolean") {
    throw new Error("Manager check-in schedule response is invalid.");
  }
  if (
    !boundedString(value.title, 200)
    || !boundedString(value.introduction, 1000)
    || !boundedString(value.acknowledgement, 500)
    || !boundedString(value.notePlaceholder, 200)
  ) {
    throw new Error("Manager check-in schedule response is invalid.");
  }
  if (!validManagerCheckInLabels(value.labels)) {
    throw new Error("Manager check-in schedule response is invalid.");
  }

  const schedule = value as Record<string, unknown>;
  return {
    id: schedule.id as string,
    revision: schedule.revision as number,
    name: schedule.name as string,
    enabled: schedule.enabled as boolean,
    recurrence: validateRecurrence(schedule.recurrence),
    title: schedule.title as string,
    introduction: schedule.introduction as string,
    acknowledgement: schedule.acknowledgement as string,
    notePlaceholder: schedule.notePlaceholder as string,
    labels: createManagerCheckInLabels(schedule.labels as Record<string, unknown>),
  };
}

export function validateManagerCheckInSubmission(value: unknown): ManagerCheckInSubmission {
  if (!isRecord(value)) {
    throw new Error("Manager check-in submission response is invalid.");
  }
  validateManagerCheckInSubmissionInput({
    clientGeneratedId: value.clientGeneratedId as string,
    scheduleId: value.scheduleId as string,
    scheduleRevision: value.scheduleRevision as number,
    cycleLocalDate: value.cycleLocalDate as string,
    timeZone: "UTC",
    feelingCode: value.feelingCode as ManagerCheckInFeelingCode,
    note: value.note as string | null,
  });
  if (!onlyKeys(value, ["id", "clientGeneratedId", "scheduleId", "scheduleRevision", "cycleId", "cycleLocalDate", "feelingCode", "note", "submittedAt", "scheduleSnapshot"])) {
    throw new Error("Manager check-in submission response is invalid.");
  }
  if (!boundedString(value.id, 160) || !boundedString(value.submittedAt, 64)) {
    throw new Error("Manager check-in submission response is invalid.");
  }
  if (!isValidManagerCheckInNote(value.note)) {
    throw new Error("Manager check-in submission response is invalid.");
  }
  if (typeof value.cycleId !== "string" || value.cycleId !== `${value.scheduleId}:${value.cycleLocalDate}` || !isRecord(value.scheduleSnapshot)) {
    throw new Error("Manager check-in submission response is invalid.");
  }

  const scheduleSnapshot = validateScheduleSnapshot(value.scheduleSnapshot);
  const submission = value as Record<string, unknown>;
  return {
    id: submission.id as string,
    clientGeneratedId: submission.clientGeneratedId as string,
    scheduleId: submission.scheduleId as string,
    scheduleRevision: submission.scheduleRevision as number,
    cycleId: submission.cycleId as string,
    cycleLocalDate: submission.cycleLocalDate as string,
    feelingCode: submission.feelingCode as ManagerCheckInFeelingCode,
    note: submission.note as string | null,
    submittedAt: submission.submittedAt as string,
    scheduleSnapshot,
  };
}

export function validateScheduleSnapshot(value: unknown): ManagerCheckInScheduleSnapshot {
  if (!isRecord(value)) {
    throw new Error("Manager check-in prompt snapshot is invalid.");
  }
  if (!onlyKeys(value, ["scheduleId", "scheduleName", "scheduleRevision", "recurrence", "title", "introduction", "acknowledgement", "notePlaceholder", "labels", "visibilityNotice"])) {
    throw new Error("Manager check-in prompt snapshot is invalid.");
  }
  if (
    typeof value.scheduleId !== "string"
    || typeof value.scheduleName !== "string"
    || !Number.isSafeInteger(value.scheduleRevision)
    || !value.recurrence
    || !boundedString(value.title, 200)
    || !boundedString(value.introduction, 1000)
    || !boundedString(value.acknowledgement, 500)
    || !boundedString(value.notePlaceholder, 200)
  ) {
    throw new Error("Manager check-in prompt snapshot is invalid.");
  }
  if (!validManagerCheckInLabels(value.labels)) {
    throw new Error("Manager check-in prompt snapshot is invalid.");
  }
  if (!isValidManagerCheckInVisibilityNotice(value.visibilityNotice)) {
    throw new Error("Manager check-in prompt snapshot is invalid.");
  }

  const snapshot = value as Record<string, unknown>;
  const labels = snapshot.labels as Record<string, unknown>;
  const notice = snapshot.visibilityNotice as Record<string, unknown>;
  return {
    scheduleId: snapshot.scheduleId as string,
    scheduleName: snapshot.scheduleName as string,
    scheduleRevision: snapshot.scheduleRevision as number,
    recurrence: validateRecurrence(snapshot.recurrence),
    title: snapshot.title as string,
    introduction: snapshot.introduction as string,
    acknowledgement: snapshot.acknowledgement as string,
    notePlaceholder: snapshot.notePlaceholder as string,
    labels: createManagerCheckInLabels(labels),
    visibilityNotice: {
      version: 1,
      text: notice.text as string,
    },
  };
}

export function validateRecurrence(value: unknown): ManagerCheckInRecurrence {
  if (!isRecord(value) || typeof value.kind !== "string" || typeof value.startsOn !== "string" || !isValidDateString(value.startsOn)) {
    throw new Error("Manager check-in recurrence is invalid.");
  }
  const kind = value.kind;
  if (kind === "daily" && Number.isSafeInteger(value.intervalDays) && (value.intervalDays as number) > 0 && (value.intervalDays as number) <= 365) {
    return { kind, intervalDays: value.intervalDays as number, startsOn: value.startsOn };
  }
  if (kind === "weekly" && Number.isSafeInteger(value.intervalWeeks) && (value.intervalWeeks as number) > 0 && (value.intervalWeeks as number) <= 52 && Array.isArray(value.weekdays)) {
    return { kind, intervalWeeks: value.intervalWeeks as number, startsOn: value.startsOn, weekdays: validateIntegers(value.weekdays, 0, 6) };
  }
  if (kind === "monthly" && Number.isSafeInteger(value.intervalMonths) && (value.intervalMonths as number) > 0 && (value.intervalMonths as number) <= 12) {
    return { kind, intervalMonths: value.intervalMonths as number, startsOn: value.startsOn, ...validateDateSelection(value) };
  }
  if (kind === "quarterly" && Array.isArray(value.quarterMonths)) {
    return { kind, startsOn: value.startsOn, quarterMonths: validateIntegers(value.quarterMonths, 1, 3), ...validateDateSelection(value) };
  }
  throw new Error("Manager check-in recurrence is invalid.");
}

function validateDateSelection(value: Record<string, unknown>): { readonly dates: readonly number[] } | { readonly lastDay: true } {
  if (value.lastDay === true && value.dates === undefined) return { lastDay: true };
  if (value.lastDay === undefined && Array.isArray(value.dates)) return { dates: validateIntegers(value.dates, 1, 31) };
  throw new Error("Manager check-in recurrence is invalid.");
}

function validateIntegers(value: readonly unknown[], min: number, max: number): readonly number[] {
  if (value.length === 0 || value.some((item) => !Number.isSafeInteger(item) || (item as number) < min || (item as number) > max)) {
    throw new Error("Manager check-in recurrence is invalid.");
  }
  const result = [...value] as number[];
  if (new Set(result).size !== result.length) throw new Error("Manager check-in recurrence is invalid.");
  return result.sort((left, right) => left - right);
}

function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function boundedString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

function validManagerCheckInLabels(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) {
    return false;
  }
  if (Object.keys(value).length !== managerCheckInFeelingCodes.length) {
    return false;
  }
  return managerCheckInFeelingCodes.every((code) => boundedString(value[code], 80));
}

function isValidManagerCheckInNote(value: unknown): value is string | null {
  return value === null
    || (typeof value === "string" && value.length <= 1000);
}

function isValidManagerCheckInVisibilityNotice(value: unknown): value is Record<string, unknown> {
  return isRecord(value)
    && onlyKeys(value, ["version", "text"])
    && value.version === 1
    && value.text === managerCheckInVisibilityNotice;
}

function isValidManagerCheckInEmployee(value: unknown): boolean {
  if (value === null) {
    return true;
  }
  return isRecord(value)
    && onlyKeys(value, ["id", "displayName"])
    && boundedString(value.id, 160)
    && boundedString(value.displayName, 120);
}

function createManagerCheckInLabels(
  labels: Record<string, unknown>,
): Record<ManagerCheckInFeelingCode, string> {
  return Object.fromEntries(
    managerCheckInFeelingCodes.map((code) => [code, labels[code] as string]),
  ) as Record<ManagerCheckInFeelingCode, string>;
}

function onlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}
