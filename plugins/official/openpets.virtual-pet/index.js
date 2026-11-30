// Virtual Pet (openpets.virtual-pet). Design: docs/care.md.
// The plugin sandbox evaluates a standalone module, so pure rules and the
// runtime adapter share this entry. Persisted care is the source of truth.

// ---------------------------------------------------------------------------
// Pure care rules
// ---------------------------------------------------------------------------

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
const PANTRY_GIFT_LIMIT = 7;
const FOCUS_REWARD_HISTORY = 32;
export const BASIC_TREATS = ["cookie", "berry"];
const CARE_TRAITS = ["playful", "laid-back", "cuddly", "independent", "foodie"];
const TREAT_TIMES = ["morning", "afternoon", "evening", "night"];
const MEMORY_IDS = [
  ...CARE_ACTIONS.map((kind) => `first:${kind}`),
  ...HEART_THRESHOLDS.map((_, index) => `heart:${index + 1}`),
  "favorite", "treat-time", "sweet-spot", "first-gift",
  "reunion:hours", "reunion:day", "reunion:week",
];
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
const MAX_AMBIENT_MOMENTS = 3;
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

function cleanDayKey(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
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
    pantryGifts: Math.max(0, Math.min(PANTRY_GIFT_LIMIT, Math.floor(finiteOr(care.pantryGifts, 0)))),
    lastGiftDay: cleanDayKey(care.lastGiftDay),
    focusRewards: Array.isArray(care.focusRewards)
      ? care.focusRewards.slice(-FOCUS_REWARD_HISTORY).filter(validFocusId)
      : [],
    food: cleanNeed(care.food, now),
    energy: cleanNeed(care.energy, now),
    sleptUntil: finiteOr(care.sleptUntil, 0),
    napCompanionId: typeof care.napCompanionId === "string" ? care.napCompanionId : null,
    lastSeenAt: finiteOr(care.lastSeenAt, 0),
    lockedAt: finiteOr(care.lockedAt, 0),
    idleAt: finiteOr(care.idleAt, 0),
    lastReunionAt: finiteOr(care.lastReunionAt, 0),
    lastNudgeAt: finiteOr(care.lastNudgeAt, 0),
    ambientDay: cleanDayKey(care.ambientDay),
    ambientCount: Math.max(0, Math.min(MAX_AMBIENT_MOMENTS, Math.floor(finiteOr(care.ambientCount, 0)))),
    legacySeedPoints: Math.max(0, finiteOr(care.legacySeedPoints, 0)),
    legacySeedCompanionId: typeof care.legacySeedCompanionId === "string" ? care.legacySeedCompanionId : null,
  };
}

function validFocusId(id) {
  return typeof id === "string" && /^[a-z0-9-]{1,80}$/.test(id);
}

/** Per-companion bond record. Points and hearts only ever go up. */
export function cleanBond(raw, now) {
  const hasSavedBond = raw && typeof raw === "object" && !Array.isArray(raw);
  const bond = hasSavedBond ? raw : {};
  const today = bond.today && typeof bond.today === "object" ? bond.today : {};
  const points = Math.max(0, finiteOr(bond.points, 0));
  return {
    points,
    favoriteKnown: bond.favoriteKnown === true,
    favoriteTreat: BASIC_TREATS.includes(bond.favoriteTreat) ? bond.favoriteTreat : null,
    favoriteTime: TREAT_TIMES.includes(bond.favoriteTime) ? bond.favoriteTime : null,
    sweetSpot: validPoint(bond.sweetSpot) ? { x: bond.sweetSpot.x, y: bond.sweetSpot.y } : null,
    fallbackTrait: CARE_TRAITS.includes(bond.fallbackTrait) ? bond.fallbackTrait : null,
    bandanaHidden: bond.bandanaHidden === true,
    memories: cleanMemories(bond.memories),
    lastInteractionAt: Math.max(0, finiteOr(bond.lastInteractionAt, 0)),
    hearts: heartsForPoints(points),
    firstMetAt: hasSavedBond ? cleanTimestamp(bond.firstMetAt) : now,
    firsts: Array.isArray(bond.firsts) ? bond.firsts.filter((kind) => CARE_ACTIONS.includes(kind)) : [],
    today: {
      day: cleanDayKey(today.day),
      kinds: Array.isArray(today.kinds) ? today.kinds.filter((kind) => CARE_ACTIONS.includes(kind)) : [],
    },
  };
}

function validPoint(point) {
  return point && Number.isFinite(point.x) && point.x >= 0 && point.x <= 1
    && Number.isFinite(point.y) && point.y >= 0 && point.y <= 1;
}

function cleanTimestamp(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= 8_640_000_000_000_000 ? value : null;
}

function cleanMemories(value) {
  const memories = {};
  for (const id of MEMORY_IDS) {
    const timestamp = cleanTimestamp(value?.[id]);
    if (timestamp !== null) memories[id] = timestamp;
  }
  return memories;
}

function remember(bond, id, now) {
  if (bond.memories[id]) return bond;
  const at = Math.max(bond.firstMetAt ?? 0, bond.lastInteractionAt, now);
  return { ...bond, memories: { ...bond.memories, [id]: at } };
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
    food: Math.round(readNeed(care, now, "food")),
    energy: Math.round(readNeed(care, now, "energy")),
  };
}

function presentThrough(care, now) {
  return Math.min(now, care.lockedAt || now, care.idleAt || now);
}

export function readNeed(care, now, kind) {
  return needNow(care[kind], presentThrough(care, now), kind);
}

/** Carry the last active need levels across an absence. */
export function resumeNeeds(care, awayFrom, now) {
  return {
    ...care,
    food: setNeed(readNeed(care, awayFrom, "food"), now),
    energy: setNeed(readNeed(care, awayFrom, "energy"), now),
    lastSeenAt: now,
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
  // A clock or timezone adjustment must not reopen an earlier scoring window.
  if (day < bond.today.day) return { bond, earned: 0, heartsGained: 0, firstTime: false };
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

/** Reserve one shared daily slot for a reunion or need reminder. */
export function recordAmbientMoment(care, now) {
  const day = dayKey(now);
  if (day < care.ambientDay) return null;
  const used = day === care.ambientDay ? care.ambientCount : 0;
  if (used >= MAX_AMBIENT_MOMENTS) return null;
  return { ...care, ambientDay: day, ambientCount: used + 1 };
}

/** Calendar days since the companion and the player met, counting today. */
export function daysTogether(bond, now) {
  if (bond.firstMetAt === null) return 1;
  const start = new Date(bond.firstMetAt);
  const end = new Date(Math.max(now, bond.lastInteractionAt ?? 0));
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

/** These two preferences stay stable for the lifetime of a companion. */
export function carePreferences(companionId) {
  let hash = 2166136261;
  for (const character of companionId) {
    hash = Math.imul(hash ^ character.codePointAt(0), 16777619) >>> 0;
  }
  return {
    favorite: BASIC_TREATS[hash % BASIC_TREATS.length],
    favoriteTime: TREAT_TIMES[(hash >>> 18) % TREAT_TIMES.length],
    fallbackTrait: CARE_TRAITS[(hash >>> 23) % CARE_TRAITS.length],
    sweetSpot: { x: 0.25 + ((hash >>> 1) % 51) / 100, y: 0.25 + ((hash >>> 9) % 51) / 100 },
  };
}

function treatTimeAt(now) {
  const hour = new Date(now).getHours();
  if (hour < 5 || hour >= 22) return "night";
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  return "evening";
}

function fillBondProfile(bond, companionId, hostTrait) {
  const { favorite, fallbackTrait } = carePreferences(companionId);
  const migratedFavorite = bond.favoriteKnown || bond.hearts >= 4 ? favorite : null;
  return {
    ...bond,
    favoriteTreat: bond.favoriteTreat ?? migratedFavorite,
    fallbackTrait: bond.fallbackTrait ?? (hostTrait ? null : fallbackTrait),
  };
}

function recordCareMemories(scored, before, prefs, kind, now, feedback) {
  let bond = scored.bond;
  let discoveredFavorite = null;
  const atFavoriteTime = kind === "feed" && prefs.favoriteTime === treatTimeAt(now);
  if (scored.firstTime) bond = remember(bond, `first:${kind}`, now);
  for (let heart = before.hearts + 1; heart <= bond.hearts; heart += 1) {
    bond = remember(bond, `heart:${heart}`, now);
  }
  if (!bond.favoriteTreat && (bond.hearts >= 4 || feedback.favorite)) {
    discoveredFavorite = prefs.favorite;
    bond = remember({ ...bond, favoriteKnown: true, favoriteTreat: prefs.favorite }, "favorite", now);
  }
  if (!bond.favoriteTime && atFavoriteTime) {
    bond = remember({ ...bond, favoriteTime: prefs.favoriteTime }, "treat-time", now);
  }
  if (!bond.sweetSpot && feedback.sweet) {
    bond = remember({ ...bond, sweetSpot: prefs.sweetSpot }, "sweet-spot", now);
  }
  if (feedback.gift) bond = remember(bond, "first-gift", now);
  return {
    bond: { ...bond, lastInteractionAt: Math.max(bond.lastInteractionAt, now) },
    discoveredFavorite,
    atFavoriteTime,
  };
}

export function isSweetSpot(spot, stroke) {
  return Boolean(stroke && Math.hypot(spot.x - stroke.x, spot.y - stroke.y) <= 0.2);
}

/** The pantry is shared. Six hearts unlock a gift on the first scored action of a local day. */
export function awardPantryGift(care, hearts, now) {
  const day = dayKey(now);
  if (hearts < 6 || day <= care.lastGiftDay || care.pantryGifts >= PANTRY_GIFT_LIMIT) return care;
  return { ...care, lastGiftDay: day, pantryGifts: care.pantryGifts + 1 };
}

// ---------------------------------------------------------------------------
// Plugin runtime
// ---------------------------------------------------------------------------

export const SCHEDULE_ID = "virtual-pet-tick";
export const CARE_KEY = "care";
export const LEGACY_KEY = "state";
export const bondKey = (companionId) => `bond:${companionId}`;

const TICK_MS = 15 * 60_000;
const NAP_CHECK_MS = 15_000;
const NUDGE_COOLDOWN_MS = 6 * 3_600_000;
const STROKE_SCENE_COOLDOWN_MS = 1400;
const STROKE_SPEECH_COOLDOWN_MS = 2 * 60_000;
const TREAT_OVERLAYS = { cookie: "treat", berry: "berry", gift: "gift" };
const LINES_PER_POOL = 3;
const PLAY_ENERGY_COST = 10;

const pinnedBubbles = new WeakMap();
const resting = new WeakMap();
const reunions = new WeakMap();
const pantries = new WeakMap();
const careOperations = new WeakMap();

// Care commands, events and timers share the same read-modify-write records.
function runCareOperation(ctx, operation) {
  const previous = careOperations.get(ctx) ?? Promise.resolve();
  const result = previous.then(operation);
  // A failed operation is reported to its caller and leaves the next one runnable.
  const done = result.then(() => undefined, () => undefined);
  careOperations.set(ctx, done);
  void done.then(() => {
    if (careOperations.get(ctx) === done) careOperations.delete(ctx);
  });
  return result;
}

function reportPresentationError(ctx, operation, error) {
  void ctx.log.warn(`Virtual Pet ${operation} failed`, String(error));
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

/** Load shared care, migrating the v2.0.0 global stats exactly once. */
export async function loadCare(ctx, now, starting = false) {
  const saved = await ctx.storage.get(CARE_KEY);
  if (saved) {
    // Recover an interrupted startup after the migrated record was committed.
    if (starting && await ctx.storage.get(LEGACY_KEY) !== undefined) await ctx.storage.delete(LEGACY_KEY);
    return cleanCare(saved, now);
  }

  const legacy = await ctx.storage.get(LEGACY_KEY);
  const care = legacy ? migrateLegacyState(legacy, now) : cleanCare(null, now);
  await ctx.storage.set(CARE_KEY, care);
  if (legacy) {
    await ctx.storage.delete(LEGACY_KEY);
    void ctx.log.info("Virtual Pet migrated v2 care stats", { seededPoints: care.legacySeedPoints });
  }
  return care;
}

/**
 * Load a companion's bond. A brand-new bond receives any migrated v2 bond, so
 * existing players keep their progress on the first pet they care for.
 */
async function loadBond(ctx, companionId, care, now) {
  const saved = await ctx.storage.get(bondKey(companionId));
  if (care.legacySeedPoints === 0 || (care.legacySeedCompanionId ?? companionId) !== companionId) {
    return { bond: cleanBond(saved, now), care };
  }
  if (saved && !care.legacySeedCompanionId) return { bond: cleanBond(saved, now), care };
  if (!care.legacySeedCompanionId) {
    // Reserve the seed before writing the first bond so a restart between the
    // two writes cannot grant those hearts to another companion.
    await ctx.storage.set(CARE_KEY, { ...care, legacySeedCompanionId: companionId });
  }

  const bond = cleanBond(saved ?? { points: care.legacySeedPoints, firstMetAt: now }, now);
  return { bond, care: { ...care, legacySeedPoints: 0, legacySeedCompanionId: null } };
}

// ---------------------------------------------------------------------------
// Presentation helpers
// ---------------------------------------------------------------------------

function presenterFor(ctx, companionId) {
  return companionId ? ctx.pets.get(companionId) : ctx.pet;
}

async function companionIdOf(ctx, handle) {
  try {
    const capabilities = await handle.capabilities();
    return capabilities.available ? capabilities.companionId : null;
  } catch (error) {
    reportPresentationError(ctx, "capabilities", error);
    return null;
  }
}

/** Play the pet's own artwork if it declares it, otherwise a shared fallback. */
function performWithFallback(ctx, handle, action, fallback, now) {
  const options = { expiresAt: now + 10_000 };
  return handle.perform(action, options).then((result) => {
    if (result.status === "unsupported" && fallback) {
      return handle.perform(fallback, options);
    }
    return result;
  }).then((result) => {
    if (result?.status === "failed") reportPresentationError(ctx, `${action} presentation`, result.status);
  }).catch((error) => reportPresentationError(ctx, `${action} presentation`, error));
}

function releaseResting(ctx) {
  const current = resting.get(ctx);
  resting.delete(ctx);
  if (current?.handle) {
    void current.handle.release().catch((error) => reportPresentationError(ctx, "rest release", error));
  }
  if (current?.effect) {
    void current.effect.release().catch((error) => reportPresentationError(ctx, "sleep effect release", error));
  }
}

async function showEffect(ctx, handle, spec) {
  try {
    return await handle.showEffect(spec);
  } catch (error) {
    reportPresentationError(ctx, "visual effect", error);
    return null;
  }
}

function showRestEffect(ctx, handle, request, sleptUntil, heartsGained) {
  const durationMs = Math.min(NAP_MS, sleptUntil - Date.now());
  if (durationMs < 250 || request.effectPending) return;
  request.effectPending = true;
  const overlays = [{ kind: "sleep" }];
  if (heartsGained) overlays.push({ kind: "hearts" });
  void showEffect(ctx, handle, { durationMs, transform: "dim", overlays }).then(async (effect) => {
    if (resting.get(ctx) !== request || Date.now() >= sleptUntil) {
      await effect?.release();
    } else if (effect) {
      request.effect = effect;
    }
  }).catch((error) => reportPresentationError(ctx, "sleep effect release", error))
    .finally(() => { request.effectPending = false; });
}

function acquireResting(ctx, handle, sleptUntil, now, heartsGained = 0) {
  releaseResting(ctx);
  if (sleptUntil <= now) return;
  const request = { handle: null, effect: null, effectPending: false };
  resting.set(ctx, request);
  void handle.holdState("resting").then(async (stateHandle) => {
    if (resting.get(ctx) !== request || Date.now() >= sleptUntil) {
      await stateHandle.release();
      return;
    }
    request.handle = stateHandle;
    showRestEffect(ctx, handle, request, sleptUntil, heartsGained);
  }).catch((error) => {
    if (resting.get(ctx) === request) releaseResting(ctx);
    reportPresentationError(ctx, "rest presentation", error);
  });
}

function pickLine(ctx, prefix, vars) {
  const index = Math.floor(Math.random() * LINES_PER_POOL);
  return ctx.t(`${prefix}.${index}`, vars);
}

async function speakOn(ctx, handle, text) {
  try {
    await handle.speak(text);
  } catch (error) {
    reportPresentationError(ctx, "speech", error);
  }
}

async function playActionSound(ctx) {
  try {
    const config = (await ctx.config.get()) ?? {};
    if (config.sound) await ctx.audio.play(config.sound);
  } catch (error) {
    reportPresentationError(ctx, "sound", error);
  }
}

async function readConfig(ctx) {
  try {
    return (await ctx.config.get()) ?? {};
  } catch {
    return {};
  }
}

async function allowAmbientPresentation(ctx) {
  try {
    return (await ctx.system.info()).ambientPresentationAllowed === true;
  } catch (error) {
    reportPresentationError(ctx, "ambient presentation policy", error);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Stats HUD (opt-in: needs are read through behaviour by default)
// ---------------------------------------------------------------------------

async function dismissPinned(ctx, pinned) {
  if (!pinned) return;
  pinnedBubbles.delete(ctx);
  try { await pinned.bubble.dismiss(); } catch { /* The host may have already retired the bubble. */ }
}

async function updatePinned(ctx, care, now, knownPresenter) {
  const config = await readConfig(ctx);
  let pinned = pinnedBubbles.get(ctx);
  if (config.showStats !== true) {
    await dismissPinned(ctx, pinned);
    return;
  }

  const { companionId, handle, hearts } = knownPresenter ?? await readPresenter(ctx, now);
  if (pinned && pinned.companionId !== companionId) {
    await dismissPinned(ctx, pinned);
    pinned = undefined;
  }
  if (!companionId) return;

  const needs = needsNow(care, now);
  const items = [
    { icon: "food", value: needs.food, tone: "amber", label: ctx.t("hud.food") },
    { icon: "zap", value: needs.energy, tone: "blue", label: ctx.t("hud.energy") },
  ];
  if (hearts !== null) {
    items.push({
      icon: "heart",
      value: Math.round((hearts / MAX_HEARTS) * 100),
      tone: "pink",
      label: ctx.t("hud.hearts", { hearts, max: MAX_HEARTS }),
    });
  }
  const spec = { tone: "info", sticky: true, pin: true, dismissOn: [], priority: "normal", hud: { items } };

  if (pinned) {
    try {
      await pinned.bubble.update(spec);
      return;
    } catch {
      pinnedBubbles.delete(ctx);
    }
  }
  try {
    const bubble = await handle.speak(spec);
    bubble.onDismiss(() => {
      if (pinnedBubbles.get(ctx)?.bubble.id === bubble.id) pinnedBubbles.delete(ctx);
    });
    pinnedBubbles.set(ctx, { companionId, bubble });
  } catch (error) {
    reportPresentationError(ctx, "stats panel", error);
  }
}

async function readPresenter(ctx, now) {
  const companionId = await companionIdOf(ctx, ctx.pet);
  const saved = companionId ? await ctx.storage.get(bondKey(companionId)) : undefined;
  const hearts = companionId ? cleanBond(saved, now).hearts : null;
  return { companionId, handle: presenterFor(ctx, companionId), hearts };
}

// ---------------------------------------------------------------------------
// Care actions
// ---------------------------------------------------------------------------

function applyNeeds(care, kind, now, companionId) {
  const awake = kind === "nap" ? care : { ...care, sleptUntil: 0, napCompanionId: null };
  if (kind === "feed") {
    return { ...awake, food: setNeed(readNeed(care, now, "food") + FEED_AMOUNT, now) };
  }
  if (kind === "play") {
    return { ...awake, energy: setNeed(readNeed(care, now, "energy") - PLAY_ENERGY_COST, now) };
  }
  if (kind === "nap") {
    return {
      ...awake,
      energy: setNeed(readNeed(care, now, "energy") + NAP_ENERGY, now),
      sleptUntil: now + NAP_MS,
      napCompanionId: companionId,
    };
  }
  return awake;
}

const TRAIT_ACTION = { playful: "play", "laid-back": "nap", cuddly: "pet", independent: "pet", foodie: "feed" };

function actionLine(ctx, kind, scored, hearts, now, feedback) {
  let line;
  if (scored?.heartsGained > 0) line = ctx.t(`speech.heart.${hearts}`);
  else if (feedback.favorite) line = ctx.t("speech.feed.favorite");
  else if (feedback.sweet) line = ctx.t("speech.pet.sweet");
  else if (scored?.firstTime) line = ctx.t(`speech.first.${kind}`);
  else if (feedback.atFavoriteTime) line = ctx.t(`speech.treatTime.${scored.bond.favoriteTime}`);
  else if (kind === TRAIT_ACTION[feedback.trait]) line = ctx.t(`speech.trait.${feedback.trait}.${voiceStage(hearts)}`);
  else if (kind === "feed" && isSmallHours(now)) line = ctx.t("speech.feed.night");
  else line = pickLine(ctx, `speech.${kind}.${voiceStage(hearts)}`);
  if (feedback.discovered) {
    const treat = ctx.t(`pantry.treat.${feedback.discovered}`);
    line += ` ${ctx.t("pantry.reveal", { treat })}`;
  }
  if (feedback.gift) line += ` ${ctx.t("pantry.earned")}`;
  if (feedback.heartsGained > 0 && hearts === MAX_HEARTS) line += ` ${ctx.t("bandana.earned")}`;
  return line;
}

function presentAction(ctx, handle, kind, now, feedback) {
  const { treat, favorite, sweet, stroke, heartsGained, hasPetted } = feedback;
  if (kind === "feed") {
    const overlays = [{ kind: TREAT_OVERLAYS[treat] }, { kind: "crumbs" }];
    if (favorite || heartsGained || (feedback.trait === "foodie" && feedback.atFavoriteTime)) {
      overlays.push({ kind: "hearts" });
    }
    void showEffect(ctx, handle, { durationMs: 1250, transform: "lean", overlays });
    void performWithFallback(ctx, handle, "eat", "acknowledge", now);
  }
  if (kind === "pet") {
    const overlay = { kind: "hearts" };
    if (stroke) overlay.anchor = stroke;
    const overlays = [overlay];
    if (sweet || heartsGained || feedback.trait === "cuddly") overlays.push({ kind: "hearts" });
    const spec = { durationMs: 1050, overlays };
    if (feedback.hop) spec.transform = "hop";
    else if (!hasPetted) spec.transform = "squash";
    void showEffect(ctx, handle, spec);
    if (hasPetted && !feedback.hop) void performWithFallback(ctx, handle, "petted", null, now);
  }
  if (kind === "play") {
    const overlays = [{ kind: "hearts" }];
    if (feedback.trait === "playful") overlays.push({ kind: "hearts", anchor: { x: 0.72, y: 0.38 } });
    void showEffect(ctx, handle, { durationMs: 1050, overlays });
  }
}

function careResult(care, kind, now, hearts, declined, feedback = {}) {
  return { kind, declined, hearts, needs: needsNow(care, now), mood: moodFor(care, now), ...feedback };
}

/** Run one care action for the captured companion and save before presenting. */
export async function careAction(ctx, kind, now = Date.now(), options = {}) {
  const { speak = true, companionId: requestedId = null, present = true, treat = "cookie", stroke } = options;
  const handle = presenterFor(ctx, requestedId);
  const capabilities = await handle.capabilities();
  let care = await loadCare(ctx, now);
  cancelReunion(ctx);
  // A trusted host gesture or completed round can reach care just after its
  // window closes. A pantry choice, on the other hand, needs a visible eater.
  const companionId = requestedId ?? (capabilities.available ? capabilities.companionId : null);
  const presenter = presenterFor(ctx, companionId);
  const prefs = carePreferences(companionId ?? "default");
  const outOfStock = treat === "gift" && care.pantryGifts === 0;
  if (kind === "feed" && ((requestedId && !capabilities.available) || outOfStock || readNeed(care, now, "food") >= FULL_AT)) {
    if (present && capabilities.available) {
      void performWithFallback(ctx, presenter, "acknowledge", null, now);
      if (speak) await speakOn(ctx, presenter, outOfStock
        ? ctx.t("pantry.empty")
        : pickLine(ctx, "speech.feed.full"));
    }
    const saved = companionId ? await ctx.storage.get(bondKey(companionId)) : null;
    return careResult(care, kind, now, companionId ? cleanBond(saved, now).hearts : null, true);
  }
  if (!companionId) {
    care = { ...applyNeeds(care, kind, now, null), lastSeenAt: now };
    await ctx.storage.set(CARE_KEY, care);
    if (kind !== "nap") releaseResting(ctx);
    await updatePinned(ctx, care, now);
    if (kind === "nap") await scheduleNextTick(ctx, care, now);
    return careResult(care, kind, now, null, false);
  }

  const loaded = await loadBond(ctx, companionId, care, now);
  care = loaded.care;
  const companion = (await ctx.pets.list()).find((pet) => pet.companionId === companionId);
  const before = fillBondProfile(loaded.bond, companionId, companion?.careTrait);
  const scored = scoreAction(before, kind, now);
  const { hearts } = scored.bond;
  const { heartsGained, earned } = scored;
  const favorite = kind === "feed" && treat === prefs.favorite;
  const sweet = isSweetSpot(prefs.sweetSpot, stroke);
  const previousGifts = care.pantryGifts;
  if (earned > 0) care = awardPantryGift(care, hearts, now);
  const gift = care.pantryGifts > previousGifts;
  const memory = recordCareMemories(scored, before, prefs, kind, now, { favorite, sweet, gift });
  scored.bond = memory.bond;
  await ctx.storage.set(bondKey(companionId), scored.bond);
  if (earned > 0) {
    void ctx.log.debug("Virtual Pet bond progress", { kind, earned, hearts });
  }
  if (heartsGained > 0 && hearts === MAX_HEARTS) await applyBandana(ctx, companionId, scored.bond);
  if (kind === "feed" && treat === "gift") care = { ...care, pantryGifts: care.pantryGifts - 1 };
  care = { ...applyNeeds(care, kind, now, companionId), lastSeenAt: now };
  await ctx.storage.set(CARE_KEY, care);
  if (care.pantryGifts !== previousGifts) await refreshPantryStock(ctx, care.pantryGifts);

  if (kind === "nap") acquireResting(ctx, presenter, care.sleptUntil, now, heartsGained);
  else releaseResting(ctx);
  const trait = companion?.careTrait ?? scored.bond.fallbackTrait;
  const feedback = {
    treat, favorite, sweet, stroke, heartsGained, gift, trait,
    atFavoriteTime: memory.atFavoriteTime,
    discovered: memory.discoveredFavorite,
    hop: trait === "independent" && stroke && !sweet && earned === 0
      && now - before.lastInteractionAt < 5_000,
    hasPetted: capabilities.available && capabilities.actions.includes("petted"),
  };
  const milestone = heartsGained > 0 || memory.discoveredFavorite || gift;
  if (capabilities.available && (present || milestone)) {
    presentAction(ctx, presenter, kind, now, feedback);
    if (present) await playActionSound(ctx);
    const voiceForFetch = kind === "play" && (scored.firstTime || (trait === "playful" && earned > 0));
    if ((present && speak) || milestone || voiceForFetch) {
      await speakOn(ctx, presenter, actionLine(ctx, kind, scored, hearts, now, feedback));
    }
  }

  await updatePinned(ctx, care, now);
  if (kind === "nap") await scheduleNextTick(ctx, care, now);
  return careResult(care, kind, now, hearts, false, { earned, heartsGained, gift });
}

async function dismissPantry(ctx) {
  const pantry = pantries.get(ctx);
  pantries.delete(ctx);
  if (pantry) await pantry.bubble.dismiss();
}

function pantryChoices(ctx, stock, favorite) {
  const treats = [...BASIC_TREATS];
  if (stock > 0) treats.push("gift");
  return treats.map((id) => {
    const treat = ctx.t(`pantry.treat.${id}`);
    let label = treat;
    if (id === "gift") label = ctx.t("pantry.stock", { treat, count: stock });
    if (id === favorite) label = ctx.t("pantry.favorite", { treat });
    return { id, label };
  });
}

async function refreshPantryStock(ctx, stock) {
  const pantry = pantries.get(ctx);
  if (!pantry) return;
  const previous = pantry.actions;
  pantry.actions = pantryChoices(ctx, stock, pantry.favorite);
  try {
    await pantry.bubble.update({ priority: "high", actions: pantry.actions });
  } catch (error) {
    if (pantries.get(ctx) === pantry) {
      pantry.actions = previous;
      reportPresentationError(ctx, "pantry stock update", error);
    }
  }
}

async function openPantry(ctx) {
  cancelReunion(ctx);
  const now = Date.now();
  const companionId = await companionIdOf(ctx, ctx.pet);
  if (!companionId) return;
  const handle = presenterFor(ctx, companionId);
  const care = await loadCare(ctx, now);
  const bond = cleanBond(await ctx.storage.get(bondKey(companionId)), now);
  const favorite = bond.favoriteTreat || bond.favoriteKnown || bond.hearts >= 4
    ? carePreferences(companionId).favorite
    : null;
  const actions = pantryChoices(ctx, care.pantryGifts, favorite);
  try {
    await dismissPantry(ctx);
    const bubble = await handle.speak({
      text: ctx.t("pantry.title"),
      priority: "high",
      durationMs: 15_000,
      dismissOn: ["timeout", "action", "outsideClick"],
      actions,
    });
    const pantry = { bubble, favorite, actions };
    pantries.set(ctx, pantry);
    bubble.onDismiss(() => {
      if (pantries.get(ctx) === pantry) pantries.delete(ctx);
    });
    bubble.onAction((treat) => {
      if (pantries.get(ctx) !== pantry || !pantry.actions.some(({ id }) => id === treat)) return;
      pantries.delete(ctx);
      return runCareOperation(ctx, () => careAction(ctx, "feed", Date.now(), { companionId, treat }))
        .catch((error) => reportPresentationError(ctx, "pantry action", error));
    });
  } catch (error) {
    reportPresentationError(ctx, "pantry", error);
  }
}

async function petFromStroke(ctx, scenes, { companionId, x, y }, now = Date.now()) {
  if (typeof companionId !== "string" || !companionId || !Number.isFinite(x) || !Number.isFinite(y)
    || x < 0 || x > 1 || y < 0 || y > 1) return;
  const last = scenes.get(companionId);
  const present = !last || now - last.sceneAt >= STROKE_SCENE_COOLDOWN_MS;
  const speak = present && (!last || now - last.speechAt >= STROKE_SPEECH_COOLDOWN_MS);
  if (present) {
    scenes.set(companionId, { sceneAt: now, speechAt: speak ? now : last.speechAt });
  }
  return careAction(ctx, "pet", now, { companionId, stroke: { x, y }, present, speak });
}

async function completeFetch(ctx, { companionId }) {
  if (typeof companionId !== "string" || !companionId) return;
  await careAction(ctx, "play", Date.now(), { companionId, speak: false });
}

async function selfCarePresenter(ctx, care, now) {
  if (care.lockedAt || care.idleAt || now < care.sleptUntil) return null;
  const companionId = await companionIdOf(ctx, ctx.pet);
  if (!companionId || !(await allowAmbientPresentation(ctx))) return null;
  return presenterFor(ctx, companionId);
}

function subscribeSelfCare(ctx) {
  let lastWaterSceneAt = -Infinity;
  ctx.bus.subscribe("openpets/self-care.water-logged", (payload) => runCareOperation(ctx, async () => {
    if (payload !== null) return;
    const now = Date.now();
    if (now - lastWaterSceneAt < 3_000) return;
    const handle = await selfCarePresenter(ctx, await loadCare(ctx, now), now);
    if (!handle) return;
    const effect = await showEffect(ctx, handle, { durationMs: 1050, transform: "lean", overlays: [{ kind: "water" }] });
    if (effect) lastWaterSceneAt = now;
  }).catch((error) => reportPresentationError(ctx, "water feedback", error)));

  ctx.bus.subscribe("openpets/self-care.focus-completed", (id) => runCareOperation(ctx, async () => {
    if (!validFocusId(id)) return;
    const now = Date.now();
    const care = await loadCare(ctx, now);
    if (care.focusRewards.includes(id)) return;
    const pantryGifts = Math.min(PANTRY_GIFT_LIMIT, care.pantryGifts + 1);
    await ctx.storage.set(CARE_KEY, {
      ...care,
      pantryGifts,
      focusRewards: [...care.focusRewards, id].slice(-FOCUS_REWARD_HISTORY),
    });
    if (pantryGifts > care.pantryGifts) await refreshPantryStock(ctx, pantryGifts);
    const handle = await selfCarePresenter(ctx, care, now);
    if (!handle) return;
    const overlays = [{ kind: "hearts" }];
    if (pantryGifts > care.pantryGifts) overlays.push({ kind: "gift" });
    void showEffect(ctx, handle, { durationMs: 1050, overlays });
    void performWithFallback(ctx, handle, "celebrate", null, now);
  }).catch((error) => reportPresentationError(ctx, "focus reward", error)));
}

async function launchFetch(ctx) {
  cancelReunion(ctx);
  const now = Date.now();
  const status = await showStatus(ctx, now, { speak: false });
  const companionId = await companionIdOf(ctx, ctx.pet);
  let started = false;
  if (companionId) {
    try {
      started = await presenterFor(ctx, companionId).startFetch();
    } catch (error) {
      reportPresentationError(ctx, "fetch start", error);
    }
  }
  return { ...status, kind: "play", declined: !started };
}

export async function showStatus(ctx, now = Date.now(), { speak = true } = {}) {
  const care = await loadCare(ctx, now);
  const presenter = await readPresenter(ctx, now);
  const { handle, hearts } = presenter;
  await updatePinned(ctx, care, now, presenter);
  const mood = moodFor(care, now);
  if (speak) {
    await speakOn(ctx, handle, ctx.t(`speech.status.${mood}`, { hearts: hearts ?? 0, max: MAX_HEARTS }));
  }
  return { kind: "status", declined: false, earned: 0, heartsGained: 0, hearts, needs: needsNow(care, now), mood };
}

// ---------------------------------------------------------------------------
// Reunion
// ---------------------------------------------------------------------------

/** Welcome the player back after an absence; never a punishment. */
export async function maybeReunion(ctx, absentMs, now = Date.now()) {
  if (!Number.isFinite(absentMs) || absentMs <= 0) return null;
  const config = await readConfig(ctx);
  if (config.greetings === false) return null;
  const care = await loadCare(ctx, now);
  if (care.lockedAt || care.idleAt || now < care.sleptUntil) return null;
  const companionId = await companionIdOf(ctx, ctx.pet);
  if (!companionId) return null;
  const saved = await ctx.storage.get(bondKey(companionId));
  const bond = saved ? cleanBond(saved, now) : null;
  const hearts = bond?.hearts ?? 0;
  const tier = reunionTier({ absentMs, hearts, lastReunionAt: care.lastReunionAt, now });
  if (!tier) return null;
  const next = recordAmbientMoment(care, now);
  if (!next || !(await allowAmbientPresentation(ctx))) return null;

  await ctx.storage.set(CARE_KEY, { ...next, lastReunionAt: now });
  if (bond && !bond.memories[`reunion:${tier}`]) {
    await ctx.storage.set(bondKey(companionId), remember(bond, `reunion:${tier}`, now));
  }
  void ctx.log.info("Virtual Pet reunion", { tier, absentHours: Math.round(absentMs / 3_600_000), hearts });

  const handle = presenterFor(ctx, companionId);
  const shareMemory = bond && tier !== "hours" && voiceStage(hearts) === "close";
  const line = shareMemory
    ? memoryLine(ctx, bond, now)
    : pickLine(ctx, `speech.reunion.${tier}`);
  cancelReunion(ctx);
  const scene = { claim: null };
  reunions.set(ctx, scene);
  const presentation = presentReunion(ctx, handle, tier, line, scene).finally(() => {
    if (reunions.get(ctx) === scene) reunions.delete(ctx);
  });
  if (tier !== "week") await presentation;
  return tier;
}

function memoryLine(ctx, bond, now) {
  const kind = CARE_ACTIONS
    .filter((action) => bond.memories[`first:${action}`])
    .sort((a, b) => bond.memories[`first:${b}`] - bond.memories[`first:${a}`])[0];
  if (kind) {
    const at = bond.memories[`first:${kind}`];
    const days = daysTogether({ firstMetAt: at, lastInteractionAt: bond.lastInteractionAt }, now) - 1;
    if (days > 0) return ctx.t(`speech.memory.${kind}`, { days });
  }
  return ctx.t("speech.memory", { days: daysTogether(bond, now) });
}

async function releaseReunionClaim(ctx, claim) {
  try {
    await claim.release();
  } catch (error) {
    reportPresentationError(ctx, "reunion movement release", error);
  }
}

function cancelReunion(ctx) {
  const scene = reunions.get(ctx);
  reunions.delete(ctx);
  if (scene?.claim) void releaseReunionClaim(ctx, scene.claim);
}

async function runToCursor(ctx, handle, scene) {
  let claim;
  try {
    claim = await handle.claimMovement();
    if (!claim || reunions.get(ctx) !== scene) return;
    scene.claim = claim;
    if (await allowAmbientPresentation(ctx) && reunions.get(ctx) === scene) await claim.moveToCursor();
  } catch (error) {
    reportPresentationError(ctx, "reunion movement", error);
  } finally {
    scene.claim = null;
    if (claim) await releaseReunionClaim(ctx, claim);
  }
}

async function presentReunion(ctx, handle, tier, line, scene) {
  if (tier === "week") await runToCursor(ctx, handle, scene);
  if (!(await allowAmbientPresentation(ctx)) || reunions.get(ctx) !== scene) return;
  void showEffect(ctx, handle, { durationMs: 1050, transform: "hop", overlays: [{ kind: "hearts" }] });
  void performWithFallback(ctx, handle, tier === "hours" ? "greet" : "celebrate", null, Date.now());
  await speakOn(ctx, handle, line);
}

async function rememberAbsence(ctx, field, startedAt, now) {
  const care = await loadCare(ctx, now);
  cancelReunion(ctx);
  if (care[field] > 0) return;
  const absent = { ...care, [field]: startedAt };
  await ctx.storage.set(CARE_KEY, { ...absent, lastSeenAt: presentThrough(absent, now) });
}

async function finishAbsence(ctx, field, duration, now) {
  const care = await loadCare(ctx, now);
  const measured = Number.isFinite(duration) && duration > 0 ? duration : 0;
  if (!measured && !care[field]) return;
  const startedAt = Math.min(now - measured, care.lockedAt || now, care.idleAt || now);
  const resumed = resumeNeeds(care, startedAt, now);
  resumed[field] = 0;
  // Keep the start of a continuous absence until both signals have cleared.
  const remaining = field === "lockedAt" ? "idleAt" : "lockedAt";
  if (resumed[remaining]) resumed[remaining] = startedAt;
  await ctx.storage.set(CARE_KEY, resumed);
  await maybeReunion(ctx, now - startedAt, now);
}

// ---------------------------------------------------------------------------
// Background tick: presence, nap expiry, HUD, opt-in nudges
// ---------------------------------------------------------------------------

async function maybeNudge(ctx, care, now) {
  const config = await readConfig(ctx);
  if (config.nudges !== true) return care;
  if (care.lockedAt || care.idleAt || now < care.sleptUntil || now - care.lastNudgeAt < NUDGE_COOLDOWN_MS) return care;
  if (now - care.lastReunionAt < REUNION_COOLDOWN_MS) return care;
  const needs = needsNow(care, now);
  const key = needs.food < NEED_LOW ? "nudge.peckish" : needs.energy < NEED_LOW ? "nudge.sleepy" : null;
  if (!key) return care;
  const next = recordAmbientMoment(care, now);
  if (!next || !(await allowAmbientPresentation(ctx))) return care;
  const companionId = await companionIdOf(ctx, ctx.pet);
  if (!companionId) return care;
  const updated = { ...next, lastNudgeAt: now };
  await ctx.storage.set(CARE_KEY, updated);
  await speakOn(ctx, presenterFor(ctx, companionId), ctx.t(key));
  return updated;
}

async function scheduleNextTick(ctx, care, now = Date.now()) {
  try {
    await ctx.schedule.cancel(SCHEDULE_ID);
    const sleptUntil = care?.sleptUntil ?? 0;
    let delay = care ? TICK_MS : NAP_CHECK_MS;
    if (sleptUntil > now) delay = Math.min(NAP_CHECK_MS, sleptUntil - now);
    await ctx.schedule.once(SCHEDULE_ID, delay, () => runCareOperation(ctx, async () => {
      try {
        await reconcile(ctx);
      } catch (error) {
        reportPresentationError(ctx, "refresh", error);
        await scheduleNextTick(ctx, null);
      }
    }));
  } catch (error) {
    reportPresentationError(ctx, "schedule", error);
  }
}

/** Refresh presence and presentation. Needs are computed, so no decay is written. */
export async function reconcile(ctx, now = Date.now()) {
  let care = await loadCare(ctx, now);
  if (!care.lockedAt && !care.idleAt && now - care.lastSeenAt >= TICK_MS) {
    care = { ...care, lastSeenAt: now };
    await ctx.storage.set(CARE_KEY, care);
  }
  if (care.sleptUntil > now) {
    const handle = presenterFor(ctx, care.napCompanionId);
    if (await companionIdOf(ctx, handle)) {
      const current = resting.get(ctx);
      if (current?.handle) {
        try {
          await current.handle.update("resting");
          // A drag or another host activity can clear the overlay while
          // leaving the resting claim intact.
          showRestEffect(ctx, handle, current, care.sleptUntil, 0);
        } catch {
          // Hiding the carrier or replacing its appearance retires the claim.
          acquireResting(ctx, handle, care.sleptUntil, now);
        }
      } else if (!current) {
        acquireResting(ctx, handle, care.sleptUntil, now);
      }
    } else {
      releaseResting(ctx);
    }
  } else {
    releaseResting(ctx);
  }
  await updatePinned(ctx, care, now);
  care = await maybeNudge(ctx, care, now);
  await scheduleNextTick(ctx, care, now);
  return care;
}

// ---------------------------------------------------------------------------
// Assistant capabilities and registration
// ---------------------------------------------------------------------------

async function applyBandana(ctx, companionId, bond) {
  if (bond.hearts < MAX_HEARTS) return;
  try {
    const admitted = await presenterFor(ctx, companionId).setAccessory(bond.bandanaHidden ? null : "heart-bandana");
    if (!admitted) void ctx.log.debug("Virtual Pet accessory slot unavailable", { companionId });
  } catch (error) {
    reportPresentationError(ctx, "bandana", error);
  }
}

async function loadCompanionProfiles(ctx, now, companions) {
  const keys = new Set(await ctx.storage.keys());
  for (const companion of companions) {
    const id = companion.companionId;
    const key = bondKey(id);
    if (!keys.has(key)) continue;
    const saved = await ctx.storage.get(key);
    if (!saved) continue;
    const before = cleanBond(saved, now);
    const bond = fillBondProfile(before, id, companion.careTrait);
    if (bond.hearts !== saved.hearts || bond.favoriteTreat !== before.favoriteTreat || bond.fallbackTrait !== before.fallbackTrait) {
      await ctx.storage.set(key, bond);
    }
    await applyBandana(ctx, id, bond);
  }
}

async function toggleBandana(ctx) {
  const companionId = await companionIdOf(ctx, ctx.pet);
  if (!companionId) return;
  const handle = presenterFor(ctx, companionId);
  const bond = cleanBond(await ctx.storage.get(bondKey(companionId)), Date.now());
  if (bond.hearts < MAX_HEARTS) {
    await speakOn(ctx, handle, ctx.t("bandana.locked"));
    return;
  }
  const next = { ...bond, bandanaHidden: !bond.bandanaHidden };
  await ctx.storage.set(bondKey(companionId), next);
  await applyBandana(ctx, companionId, next);
}

const assistantInputSchema = { type: "object", additionalProperties: false };

function assistantResult(result) {
  return {
    ok: true,
    action: result.kind,
    declined: result.declined,
    mood: result.mood,
    needs: result.needs,
    hearts: result.hearts,
    maxHearts: MAX_HEARTS,
  };
}

async function registerAssistantCapabilities(ctx) {
  const capabilities = [
    ["virtual-pet.status", "Read the pet's mood, food, energy and hearts.", () => showStatus(ctx, Date.now(), { speak: false })],
    ["virtual-pet.feed", "Feed the pet a treat. It declines politely when full.", () => careAction(ctx, "feed", Date.now(), { speak: false })],
    ["virtual-pet.play", "Start the pet’s built-in fetch game when available.", () => launchFetch(ctx)],
    ["virtual-pet.pet", "Pet the pet.", () => careAction(ctx, "pet", Date.now(), { speak: false })],
    ["virtual-pet.nap", "Tuck the pet in for a 15-minute nap.", () => careAction(ctx, "nap", Date.now(), { speak: false })],
  ];
  for (const [id, description, handler] of capabilities) {
    await ctx.assistant.registerCapability(
      { id, description, inputSchema: assistantInputSchema },
      async () => assistantResult(await runCareOperation(ctx, handler)),
    );
  }
}

function on(ctx, event, handler) {
  try {
    ctx.events.on(event, (payload) => runCareOperation(ctx, () => handler(payload ?? {}))
      .catch((error) => reportPresentationError(ctx, event, error)));
  } catch (error) {
    reportPresentationError(ctx, `subscribe ${event}`, error);
  }
}

export function register(OpenPetsPlugin) {
  let context = null;
  OpenPetsPlugin.register({
    async start(ctx) {
      context = ctx;
      const now = Date.now();
      const care = await loadCare(ctx, now, true);
      const lastPresentAt = presentThrough(care, care.lastSeenAt || now);
      const hadPresence = care.lastSeenAt > 0 || care.lockedAt > 0 || care.idleAt > 0;
      const absentMs = hadPresence ? now - lastPresentAt : 0;
      // An interrupted first launch can save the needs before the first
      // presence checkpoint. There is no active elapsed time in that record.
      const checkpoint = hadPresence ? lastPresentAt : Math.min(care.food.at, care.energy.at);
      const resumed = resumeNeeds(care, Math.min(checkpoint, now), now);
      await ctx.storage.set(CARE_KEY, { ...resumed, lockedAt: 0, idleAt: 0 });
      const companions = await ctx.pets.list();
      let knownIds = new Set(companions.map(({ companionId }) => companionId));
      const scenes = new Map();
      await loadCompanionProfiles(ctx, now, companions);
      await maybeReunion(ctx, absentMs, now);
      await reconcile(ctx, now);
      await registerAssistantCapabilities(ctx);

      ctx.pets.onChange((pets) => {
        const added = pets.filter(({ companionId }) => !knownIds.has(companionId));
        knownIds = new Set(pets.map(({ companionId }) => companionId));
        for (const id of scenes.keys()) {
          if (!knownIds.has(id)) scenes.delete(id);
        }
        if (added.length > 0) {
          return runCareOperation(ctx, () => loadCompanionProfiles(ctx, Date.now(), added))
            .catch((error) => reportPresentationError(ctx, "companion profiles", error));
        }
      });
      on(ctx, "pet:stroke", (payload) => petFromStroke(ctx, scenes, payload));
      on(ctx, "pet:fetchCompleted", (payload) => completeFetch(ctx, payload));
      on(ctx, "screen:locked", () => {
        const now = Date.now();
        return rememberAbsence(ctx, "lockedAt", now, now);
      });
      on(ctx, "screen:unlocked", () => finishAbsence(ctx, "lockedAt", 0, Date.now()));
      on(ctx, "power:resumed", (payload) => finishAbsence(ctx, "idleAt", payload.suspendedMs, Date.now()));
      on(ctx, "idle:enter", (payload) => {
        const now = Date.now();
        if (Number.isFinite(payload.idleSeconds) && payload.idleSeconds > 0) {
          return rememberAbsence(ctx, "idleAt", now - payload.idleSeconds * 1_000, now);
        }
      });
      on(ctx, "idle:exit", (payload) => finishAbsence(ctx, "idleAt", payload.idleSeconds * 1_000, Date.now()));
      ctx.config.onChange(() => runCareOperation(ctx, async () => {
        if ((await readConfig(ctx)).greetings === false) cancelReunion(ctx);
        const now = Date.now();
        await updatePinned(ctx, await loadCare(ctx, now), now);
      }).catch((error) => reportPresentationError(ctx, "stats configuration", error)));

      const icon = ctx.assets.icon("virtual-pet");
      const command = (id, handler) => ctx.commands.register(
        { id, title: `$t:command.${id}.title`, description: `$t:command.${id}.description`, icon },
        () => runCareOperation(ctx, handler),
      );
      await command("feed", () => openPantry(ctx));
      await command("pet", () => careAction(ctx, "pet"));
      await command("nap", () => careAction(ctx, "nap"));
      await command("status", () => showStatus(ctx));
      await command("bandana", () => toggleBandana(ctx));
      if ((await ctx.system.info()).selfCareLinksAvailable) subscribeSelfCare(ctx);
    },
    async stop() {
      if (context) {
        cancelReunion(context);
        releaseResting(context);
        try {
          await dismissPantry(context);
        } catch (error) {
          reportPresentationError(context, "pantry dismiss", error);
        }
      }
      context = null;
    },
  });
}
