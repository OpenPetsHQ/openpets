/**
 * Badges for using the app: what is counted, and which badge each count earns.
 * Everything here stays on this computer; Studio only hears about a badge once
 * the user puts it on their profile.
 */

export type UsageFamilyId = "together" | "coworker" | "deep_work" | "well_dressed" | "well_watered";

export interface UsageBadgeStep {
  readonly id: string;
  readonly goal: number;
}

export interface UsageBadgeFamily {
  readonly id: UsageFamilyId;
  readonly steps: readonly UsageBadgeStep[];
}

function family(id: UsageFamilyId, goals: readonly number[]): UsageBadgeFamily {
  return { id, steps: goals.map((goal) => ({ id: `${id}_${goal}`, goal })) };
}

/** Studio accepts the same ids (`web/studio/studio/accounts/badges.py`). */
export const usageBadgeFamilies: readonly UsageBadgeFamily[] = [
  family("together", [7, 30, 100, 365]),
  family("coworker", [1, 10, 50]),
  family("deep_work", [10, 50, 200]),
  family("well_dressed", [5, 15]),
  family("well_watered", [7, 30, 100]),
];

const usageBadgeIds: ReadonlySet<string> = new Set(
  usageBadgeFamilies.flatMap((item) => item.steps.map((step) => step.id)),
);

export function isUsageBadgeId(value: unknown): value is string {
  return typeof value === "string" && usageBadgeIds.has(value);
}

export function usageFamilyOf(badgeId: string): UsageFamilyId | null {
  return usageBadgeFamilies.find((item) => item.steps.some((step) => step.id === badgeId))?.id ?? null;
}

/** A number of different days and the last one counted, as a local `YYYY-MM-DD`. */
export interface DayCount {
  readonly days: number;
  readonly lastDay: string;
}

/** Sessions added up from a history that only keeps recent days. */
export interface SessionCount {
  readonly total: number;
  readonly lastDay: string;
  /** How many sessions of `lastDay` are already in the total. */
  readonly lastDaySessions: number;
}

export interface UsageState {
  readonly version: 1;
  /** Days each pet was on the desktop with the user, by pet id. A removed pet keeps its days. */
  readonly petDays: Readonly<Record<string, DayCount>>;
  readonly agentDays: DayCount;
  readonly focus: SessionCount;
  /** Every outfit worn on the desktop, as `petId/outfitId`. */
  readonly outfits: readonly string[];
  readonly waterDays: DayCount;
  /** When each badge was earned, in Unix milliseconds. */
  readonly earned: Readonly<Record<string, number>>;
  /** Earned badges the pet has not celebrated yet. */
  readonly uncelebrated: readonly string[];
}

/** What the Control Center shows. */
export interface UsageProgress {
  readonly petDays: Readonly<Record<string, number>>;
  readonly counts: Readonly<Record<UsageFamilyId, number>>;
  /** When each badge was earned, in Unix milliseconds. */
  readonly earned: Readonly<Record<string, number>>;
}

const noDays: DayCount = { days: 0, lastDay: "" };
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const maxOutfits = 500;

export function emptyUsageState(): UsageState {
  return {
    version: 1,
    petDays: {},
    agentDays: noDays,
    focus: { total: 0, lastDay: "", lastDaySessions: 0 },
    outfits: [],
    waterDays: noDays,
    earned: {},
    uncelebrated: [],
  };
}

export function localDayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Counts a day once. A clock that was set back does not add days, and one set forward does not block later ones. */
function countDay(count: DayCount, day: string): DayCount {
  if (count.lastDay === day) return count;
  return { days: count.days + (day > count.lastDay ? 1 : 0), lastDay: day };
}

export function notePetDay(state: UsageState, petId: string, day: string): UsageState {
  const current = Object.hasOwn(state.petDays, petId) ? state.petDays[petId] ?? noDays : noDays;
  const next = countDay(current, day);
  if (next === current) return state;
  return { ...state, petDays: { ...state.petDays, [petId]: next } };
}

export function noteAgentDay(state: UsageState, day: string): UsageState {
  const agentDays = countDay(state.agentDays, day);
  return agentDays === state.agentDays ? state : { ...state, agentDays };
}

export function noteOutfit(state: UsageState, petId: string, outfitId: string): UsageState {
  const outfit = `${petId}/${outfitId}`;
  if (state.outfits.includes(outfit) || state.outfits.length >= maxOutfits) return state;
  return { ...state, outfits: [...state.outfits, outfit] };
}

/** Numbers by local day, oldest first, from whatever a plugin saved. */
function numbersByDay(value: unknown, numberOf: (entry: unknown) => unknown): ReadonlyArray<readonly [string, number]> {
  if (!isRecord(value)) return [];
  const entries: Array<readonly [string, number]> = [];
  for (const [day, entry] of Object.entries(value)) {
    const count = wholeNumber(numberOf(entry));
    if (dayPattern.test(day) && count > 0) entries.push([day, count]);
  }
  return entries.sort(([left], [right]) => left.localeCompare(right));
}

/** Adds the finished sessions in Focus Buddy's history (`{day: {sessions}}`) that were not counted before. */
export function noteFocusHistory(state: UsageState, history: unknown): UsageState {
  let focus = state.focus;
  for (const [day, sessions] of numbersByDay(history, (entry) => (isRecord(entry) ? entry.sessions : 0))) {
    if (day > focus.lastDay) {
      focus = { total: focus.total + sessions, lastDay: day, lastDaySessions: sessions };
    } else if (day === focus.lastDay && sessions > focus.lastDaySessions) {
      focus = { ...focus, total: focus.total + sessions - focus.lastDaySessions, lastDaySessions: sessions };
    }
  }
  return focus === state.focus ? state : { ...state, focus };
}

/** Counts the days in Water Reminder's `{day: drinks}` on which the goal was reached. */
export function noteWaterHistory(state: UsageState, drinksByDay: unknown, goal: number): UsageState {
  let waterDays = state.waterDays;
  for (const [day, drinks] of numbersByDay(drinksByDay, (entry) => entry)) {
    if (drinks >= goal && day > waterDays.lastDay) waterDays = countDay(waterDays, day);
  }
  return waterDays === state.waterDays ? state : { ...state, waterDays };
}

export function petDaysOf(state: UsageState): Readonly<Record<string, number>> {
  return Object.fromEntries(Object.entries(state.petDays).map(([petId, count]) => [petId, count.days]));
}

/** The pet the user has spent the most days with. */
export function closestPetId(state: UsageState): string | null {
  let closest: string | null = null;
  let mostDays = 0;
  for (const [petId, count] of Object.entries(state.petDays)) {
    if (count.days > mostDays) {
      closest = petId;
      mostDays = count.days;
    }
  }
  return closest;
}

export function usageCounts(state: UsageState): Readonly<Record<UsageFamilyId, number>> {
  return {
    together: Math.max(0, ...Object.values(state.petDays).map((count) => count.days)),
    coworker: state.agentDays.days,
    deep_work: state.focus.total,
    well_dressed: state.outfits.length,
    well_watered: state.waterDays.days,
  };
}

/** Awards every badge the counts reach. Several steps of one family at once are celebrated as one, the highest. */
export function awardUsageBadges(state: UsageState, now: number): UsageState {
  const counts = usageCounts(state);
  const earned: Record<string, number> = { ...state.earned };
  const uncelebrated = [...state.uncelebrated];
  for (const item of usageBadgeFamilies) {
    const reached = item.steps.filter((step) => counts[item.id] >= step.goal && !Object.hasOwn(earned, step.id));
    for (const step of reached) earned[step.id] = now;
    const highest = reached.at(-1);
    if (highest) uncelebrated.push(highest.id);
  }
  return uncelebrated.length === state.uncelebrated.length ? state : { ...state, earned, uncelebrated };
}

export function markCelebrated(state: UsageState, badgeId: string): UsageState {
  return { ...state, uncelebrated: state.uncelebrated.filter((id) => id !== badgeId) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function wholeNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function dayText(value: unknown): string {
  return typeof value === "string" && dayPattern.test(value) ? value : "";
}

function normalizeDayCount(value: unknown): DayCount {
  if (!isRecord(value)) return noDays;
  return { days: wholeNumber(value.days), lastDay: dayText(value.lastDay) };
}

/** Reads a saved state, keeping every part that is still valid. */
export function normalizeUsageState(value: unknown): UsageState {
  if (!isRecord(value)) return emptyUsageState();
  const focus = isRecord(value.focus) ? value.focus : {};
  const petDays = isRecord(value.petDays) ? value.petDays : {};
  const earned = isRecord(value.earned) ? value.earned : {};
  const outfits = Array.isArray(value.outfits) ? value.outfits : [];
  const uncelebrated = Array.isArray(value.uncelebrated) ? value.uncelebrated : [];
  return {
    version: 1,
    petDays: Object.fromEntries(Object.entries(petDays).map(([petId, count]) => [petId, normalizeDayCount(count)])),
    agentDays: normalizeDayCount(value.agentDays),
    focus: {
      total: wholeNumber(focus.total),
      lastDay: dayText(focus.lastDay),
      lastDaySessions: wholeNumber(focus.lastDaySessions),
    },
    outfits: outfits.filter((outfit): outfit is string => typeof outfit === "string").slice(0, maxOutfits),
    waterDays: normalizeDayCount(value.waterDays),
    earned: Object.fromEntries(
      Object.entries(earned)
        .filter(([badgeId]) => isUsageBadgeId(badgeId))
        .map(([badgeId, earnedAt]) => [badgeId, wholeNumber(earnedAt)]),
    ),
    uncelebrated: uncelebrated.filter(isUsageBadgeId),
  };
}
