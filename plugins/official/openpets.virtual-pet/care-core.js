// Pure, deterministic care rules for openpets.virtual-pet.
// No SDK, storage, or clock access: callers pass `now` and saved records in,
// and persist what comes back. See docs/care.md for the design.

export const MAX_HEARTS = 10;

/**
 * Cumulative bond points needed for each heart. Tuned so a casual player
 * (two different care actions on most days, about 6 points a day) reaches
 * heart 1 on day one, 4 hearts within two weeks and 10 hearts in about
 * 6–8 weeks. An engaged player (every action daily) takes about 3–4 weeks.
 */
export const HEART_THRESHOLDS = [4, 14, 30, 50, 74, 102, 136, 176, 220, 270];

export const CARE_ACTIONS = ["feed", "pet", "play", "nap"];

/** Points for the first time each action kind is done on a calendar day. */
const ACTION_POINTS = 2;
/** Extra points for the first care action of a calendar day. */
const NEW_DAY_BONUS = 2;
/** Extra points once three different action kinds are done in one day. */
const VARIETY_BONUS = 2;
const VARIETY_KINDS = 3;

export const NEED_MAX = 100;
/** Needs never fall below this: "a bit peckish", never "starving". */
export const NEED_FLOOR = 20;
/** Below this a need shows in behaviour and status lines. */
export const NEED_LOW = 45;
const NEED_DECAY_PER_HOUR = { food: 2, energy: 2 };
export const FEED_AMOUNT = 30;
/** At or above this the pet politely declines food. */
export const FULL_AT = 90;
export const NAP_ENERGY = 40;
export const NAP_MS = 15 * 60_000;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Absence tiers for the reunion, longest first so the warmest match wins. */
export const REUNION_TIERS = [
  { tier: "week", minMs: 6 * DAY },
  { tier: "day", minMs: 20 * HOUR },
  { tier: "hours", minMs: 3 * HOUR },
];
/** A reunion never repeats within this window (lock + idle can both fire). */
export const REUNION_COOLDOWN_MS = 30 * 60_000;
/** The short "hours" greeting is a 2-heart unlock. */
const HOURS_REUNION_MIN_HEARTS = 2;

/** Local calendar day, e.g. "2026-11-30". */
export function dayKey(now) {
  const date = new Date(now);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function finiteOr(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clampNeed(value) {
  return Math.max(NEED_FLOOR, Math.min(NEED_MAX, value));
}

function cleanNeed(raw, now) {
  const need = raw && typeof raw === "object" ? raw : {};
  return {
    value: clampNeed(finiteOr(need.value, 80)),
    at: finiteOr(need.at, now),
  };
}

/** Shared care record: needs, nap, presence and reunion bookkeeping. */
export function cleanCare(raw, now) {
  const care = raw && typeof raw === "object" ? raw : {};
  return {
    version: 3,
    food: cleanNeed(care.food, now),
    energy: cleanNeed(care.energy, now),
    sleptUntil: finiteOr(care.sleptUntil, 0),
    lastSeenAt: finiteOr(care.lastSeenAt, 0),
    lockedAt: finiteOr(care.lockedAt, 0),
    lastReunionAt: finiteOr(care.lastReunionAt, 0),
    lastNudgeAt: finiteOr(care.lastNudgeAt, 0),
    legacySeedPoints: Math.max(0, finiteOr(care.legacySeedPoints, 0)),
  };
}

/** Per-companion bond record. Points and hearts only ever go up. */
export function cleanBond(raw, now) {
  const bond = raw && typeof raw === "object" ? raw : {};
  const today = bond.today && typeof bond.today === "object" ? bond.today : {};
  const points = Math.max(0, finiteOr(bond.points, 0));
  return {
    points,
    hearts: heartsForPoints(points),
    firstMetAt: finiteOr(bond.firstMetAt, now),
    firsts: Array.isArray(bond.firsts) ? bond.firsts.filter((kind) => CARE_ACTIONS.includes(kind)) : [],
    today: {
      day: typeof today.day === "string" ? today.day : "",
      kinds: Array.isArray(today.kinds) ? today.kinds.filter((kind) => CARE_ACTIONS.includes(kind)) : [],
    },
  };
}

export function heartsForPoints(points) {
  return HEART_THRESHOLDS.filter((threshold) => points >= threshold).length;
}

/** Current need value, decayed from its last saved level. Never below the floor. */
export function needNow(need, now, kind) {
  const hours = Math.max(0, now - need.at) / HOUR;
  return clampNeed(need.value - hours * NEED_DECAY_PER_HOUR[kind]);
}

export function needsNow(care, now) {
  return {
    food: Math.round(needNow(care.food, now, "food")),
    energy: Math.round(needNow(care.energy, now, "energy")),
  };
}

export function setNeed(value, now) {
  return { value: clampNeed(value), at: now };
}

/** Plain-language mood read from needs; never a negative state. */
export function moodFor(care, now) {
  if (now < care.sleptUntil) return "sleeping";
  const needs = needsNow(care, now);
  if (needs.food < NEED_LOW) return "peckish";
  if (needs.energy < NEED_LOW) return "sleepy";
  if (needs.food >= 75 && needs.energy >= 75) return "happy";
  return "content";
}

/**
 * Score one care action for one companion.
 * Returns the updated bond plus what happened, so presentation can react.
 * Repeating an action kind on the same day earns nothing.
 */
export function scoreAction(bond, kind, now) {
  const day = dayKey(now);
  const sameDay = bond.today.day === day;
  const kinds = sameDay ? bond.today.kinds : [];
  const firstTime = !bond.firsts.includes(kind);
  const nextFirsts = firstTime ? [...bond.firsts, kind] : bond.firsts;

  if (kinds.includes(kind)) {
    return {
      bond: { ...bond, firsts: nextFirsts, today: { day, kinds } },
      earned: 0,
      heartsGained: 0,
      firstTime,
    };
  }

  const nextKinds = [...kinds, kind];
  let earned = ACTION_POINTS;
  if (kinds.length === 0) earned += NEW_DAY_BONUS;
  if (nextKinds.length === VARIETY_KINDS) earned += VARIETY_BONUS;

  const points = bond.points + earned;
  const hearts = heartsForPoints(points);
  return {
    bond: { ...bond, points, hearts, firsts: nextFirsts, today: { day, kinds: nextKinds } },
    earned,
    heartsGained: hearts - bond.hearts,
    firstTime,
  };
}

/** Calendar days since the companion and the player met, counting today. */
export function daysTogether(bond, now) {
  const start = new Date(bond.firstMetAt);
  const end = new Date(now);
  const startDay = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const endDay = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.max(1, Math.round((endDay - startDay) / DAY) + 1);
}

/** Voice stage grows with bond: shy, playful, close. */
export function voiceStage(hearts) {
  if (hearts >= 8) return "close";
  if (hearts >= 4) return "playful";
  return "shy";
}

/**
 * Which reunion to play after an absence, or null. Always positive: a longer
 * absence earns a warmer welcome, never a sadder pet.
 */
export function reunionTier({ absentMs, hearts, lastReunionAt, now }) {
  if (now - lastReunionAt < REUNION_COOLDOWN_MS) return null;
  const match = REUNION_TIERS.find((entry) => absentMs >= entry.minMs);
  if (!match) return null;
  if (match.tier === "hours" && hearts < HOURS_REUNION_MIN_HEARTS) return null;
  return match.tier;
}

/** True between midnight and 5 am local time. */
export function isSmallHours(now) {
  return new Date(now).getHours() < 5;
}

/**
 * Convert the v2.0.0 global stats into v3 shared care. Existing bond becomes
 * up to three starting hearts, granted to the first companion cared for.
 */
export function migrateLegacyState(legacy, now) {
  const state = legacy && typeof legacy === "object" ? legacy : {};
  const affection = Math.max(0, Math.min(100, finiteOr(state.affection, 0)));
  const seededHearts = Math.min(3, Math.floor(affection / 30));
  return cleanCare({
    food: { value: finiteOr(state.hunger, 80), at: now },
    energy: { value: finiteOr(state.energy, 80), at: now },
    sleptUntil: finiteOr(state.sleptUntil, 0),
    lastSeenAt: finiteOr(state.lastSeenAt, 0),
    lastNudgeAt: finiteOr(state.lastNudgeAt, 0),
    legacySeedPoints: seededHearts > 0 ? HEART_THRESHOLDS[seededHearts - 1] : 0,
  }, now);
}
