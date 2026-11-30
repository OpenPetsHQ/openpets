// Virtual Pet (openpets.virtual-pet): the care plugin.
// Rules live in care-core.js; this module owns storage, schedules, events and
// presentation. Presentation is advisory: saved care data is the authority.
// Design: docs/care.md.

import {
  FEED_AMOUNT,
  FULL_AT,
  MAX_HEARTS,
  NAP_ENERGY,
  NAP_MS,
  NEED_LOW,
  cleanBond,
  cleanCare,
  daysTogether,
  isSmallHours,
  migrateLegacyState,
  moodFor,
  needNow,
  needsNow,
  reunionTier,
  scoreAction,
  setNeed,
  voiceStage,
} from "./care-core.js";

export const SCHEDULE_ID = "virtual-pet-tick";
export const CARE_KEY = "care";
export const LEGACY_KEY = "state";
export const bondKey = (companionId) => `bond:${companionId}`;

const TICK_MS = 15 * 60_000;
const NUDGE_COOLDOWN_MS = 6 * 3_600_000;
/** Clicking the pet speaks and animates at most this often. */
const CLICK_PRESENTATION_COOLDOWN_MS = 2 * 60_000;
const LINES_PER_POOL = 3;
const PLAY_ENERGY_COST = 10;

const pinnedBubbles = new WeakMap();
const resting = new WeakMap();
const lastClickPresentation = new WeakMap();

function reportPresentationError(ctx, operation, error) {
  void ctx.log.warn(`Virtual Pet ${operation} failed`, String(error));
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

/** Load shared care, migrating the v2.0.0 global stats exactly once. */
export async function loadCare(ctx, now) {
  const saved = await ctx.storage.get(CARE_KEY);
  if (saved) return cleanCare(saved, now);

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
  if (saved) return { bond: cleanBond(saved, now), care };

  const bond = cleanBond({ points: care.legacySeedPoints, firstMetAt: now }, now);
  return { bond, care: { ...care, legacySeedPoints: 0 } };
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
  void handle.perform(action, options).then((result) => {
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
}

function acquireResting(ctx, handle, sleptUntil, now) {
  releaseResting(ctx);
  if (sleptUntil <= now) return;
  const request = { handle: null };
  resting.set(ctx, request);
  void handle.holdState("resting").then(async (stateHandle) => {
    if (resting.get(ctx) !== request || Date.now() >= sleptUntil) {
      await stateHandle.release();
      return;
    }
    request.handle = stateHandle;
  }).catch((error) => {
    if (resting.get(ctx) === request) resting.delete(ctx);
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

// ---------------------------------------------------------------------------
// Stats HUD (opt-in: needs are read through behaviour by default)
// ---------------------------------------------------------------------------

export async function updatePinned(ctx, care, hearts, now = Date.now()) {
  const config = await readConfig(ctx);
  const pinned = pinnedBubbles.get(ctx) ?? null;
  if (config.showStats !== true) {
    if (pinned) {
      pinnedBubbles.delete(ctx);
      try { await pinned.dismiss(); } catch { /* already gone; nothing to restore */ }
    }
    return;
  }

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
      await pinned.update(spec);
      return;
    } catch {
      pinnedBubbles.delete(ctx);
    }
  }
  try {
    const bubble = await ctx.ui.bubble(spec);
    bubble.onDismiss(() => {
      if (pinnedBubbles.get(ctx)?.id === bubble.id) pinnedBubbles.delete(ctx);
    });
    pinnedBubbles.set(ctx, bubble);
  } catch (error) {
    reportPresentationError(ctx, "stats panel", error);
  }
}

async function primaryHearts(ctx, now) {
  const companionId = await companionIdOf(ctx, ctx.pet);
  if (!companionId) return null;
  const saved = await ctx.storage.get(bondKey(companionId));
  return saved ? cleanBond(saved, now).hearts : 0;
}

// ---------------------------------------------------------------------------
// Care actions
// ---------------------------------------------------------------------------

function applyNeeds(care, kind, now) {
  const awake = kind === "nap" ? care : { ...care, sleptUntil: 0 };
  if (kind === "feed") {
    return { ...awake, food: setNeed(needNow(care.food, now, "food") + FEED_AMOUNT, now) };
  }
  if (kind === "play") {
    return { ...awake, energy: setNeed(needNow(care.energy, now, "energy") - PLAY_ENERGY_COST, now) };
  }
  if (kind === "nap") {
    return {
      ...awake,
      energy: setNeed(needNow(care.energy, now, "energy") + NAP_ENERGY, now),
      sleptUntil: now + NAP_MS,
    };
  }
  return awake;
}

function actionLine(ctx, kind, scored, hearts, now) {
  if (scored?.heartsGained > 0) return ctx.t(`speech.heart.${hearts}`);
  if (scored?.firstTime) return ctx.t(`speech.first.${kind}`);
  if (kind === "feed" && isSmallHours(now)) return ctx.t("speech.feed.night");
  return pickLine(ctx, `speech.${kind}.${voiceStage(hearts)}`);
}

function presentAction(ctx, handle, kind, sleptUntil, heartsGained, now) {
  if (kind === "nap") {
    acquireResting(ctx, handle, sleptUntil, now);
  } else {
    releaseResting(ctx);
  }
  if (heartsGained > 0) {
    performWithFallback(ctx, handle, "celebrate", null, now);
    return;
  }
  if (kind === "feed") performWithFallback(ctx, handle, "eat", "acknowledge", now);
  if (kind === "pet") performWithFallback(ctx, handle, "petted", "acknowledge", now);
  if (kind === "play") performWithFallback(ctx, handle, "celebrate", null, now);
}

/**
 * Run one care action for a companion (the presenting pet unless a specific
 * companion was clicked). Saves first, then presents.
 */
export async function careAction(ctx, kind, now = Date.now(), options = {}) {
  const { speak = true, companionId: requestedId = null, present = true } = options;
  const handle = presenterFor(ctx, requestedId);
  const companionId = requestedId ?? await companionIdOf(ctx, handle);
  let care = await loadCare(ctx, now);

  if (kind === "feed" && needNow(care.food, now, "food") >= FULL_AT) {
    if (present) {
      performWithFallback(ctx, handle, "acknowledge", null, now);
      if (speak) await speakOn(ctx, handle, pickLine(ctx, "speech.feed.full"));
    }
    return { kind, declined: true, earned: 0, heartsGained: 0, hearts: await primaryHearts(ctx, now), needs: needsNow(care, now), mood: moodFor(care, now) };
  }

  care = { ...applyNeeds(care, kind, now), lastSeenAt: now };
  let scored = null;
  if (companionId) {
    const loaded = await loadBond(ctx, companionId, care, now);
    care = loaded.care;
    scored = scoreAction(loaded.bond, kind, now);
    await ctx.storage.set(bondKey(companionId), scored.bond);
    if (scored.earned > 0 || scored.heartsGained > 0) {
      void ctx.log.debug("Virtual Pet bond progress", { kind, earned: scored.earned, hearts: scored.bond.hearts });
    }
  }
  await ctx.storage.set(CARE_KEY, care);

  const hearts = scored ? scored.bond.hearts : 0;
  const heartsGained = scored?.heartsGained ?? 0;
  if (present) {
    await playActionSound(ctx);
    presentAction(ctx, handle, kind, care.sleptUntil, heartsGained, now);
    if (speak || heartsGained > 0) await speakOn(ctx, handle, actionLine(ctx, kind, scored, hearts, now));
  } else if (kind === "nap") {
    acquireResting(ctx, handle, care.sleptUntil, now);
  }

  await updatePinned(ctx, care, scored ? hearts : null, now);
  if (kind === "nap") await scheduleNextTick(ctx, care, now);
  return {
    kind,
    declined: false,
    earned: scored?.earned ?? 0,
    heartsGained,
    hearts: scored ? hearts : null,
    needs: needsNow(care, now),
    mood: moodFor(care, now),
  };
}

/** Clicking a pet is petting that pet, with presentation rate-limited. */
export async function petFromClick(ctx, companionId, now = Date.now()) {
  const last = lastClickPresentation.get(ctx) ?? 0;
  const present = now - last >= CLICK_PRESENTATION_COOLDOWN_MS;
  if (present) lastClickPresentation.set(ctx, now);
  const id = typeof companionId === "string" && companionId ? companionId : null;
  const result = await careAction(ctx, "pet", now, { companionId: id, present });
  if (!present && result.heartsGained > 0) {
    // A heart is always celebrated, even inside the click cooldown.
    const handle = presenterFor(ctx, id);
    performWithFallback(ctx, handle, "celebrate", null, now);
    await speakOn(ctx, handle, ctx.t(`speech.heart.${result.hearts}`));
  }
  return result;
}

export async function showStatus(ctx, now = Date.now(), { speak = true } = {}) {
  const care = await loadCare(ctx, now);
  const hearts = await primaryHearts(ctx, now);
  await updatePinned(ctx, care, hearts, now);
  const mood = moodFor(care, now);
  if (speak) {
    await speakOn(ctx, ctx.pet, ctx.t(`speech.status.${mood}`, { hearts: hearts ?? 0, max: MAX_HEARTS }));
  }
  return { kind: "status", declined: false, earned: 0, heartsGained: 0, hearts, needs: needsNow(care, now), mood };
}

// ---------------------------------------------------------------------------
// Reunion
// ---------------------------------------------------------------------------

/** Welcome the player back after an absence; never a punishment. */
export async function maybeReunion(ctx, absentMs, now = Date.now()) {
  const config = await readConfig(ctx);
  if (config.greetings === false) return null;
  let care = await loadCare(ctx, now);
  const companionId = await companionIdOf(ctx, ctx.pet);
  const saved = companionId ? await ctx.storage.get(bondKey(companionId)) : undefined;
  const bond = saved ? cleanBond(saved, now) : null;
  const hearts = bond?.hearts ?? 0;
  const tier = reunionTier({ absentMs, hearts, lastReunionAt: care.lastReunionAt, now });
  if (!tier) return null;

  care = { ...care, lastReunionAt: now };
  await ctx.storage.set(CARE_KEY, care);
  void ctx.log.info("Virtual Pet reunion", { tier, absentHours: Math.round(absentMs / 3_600_000), hearts });

  performWithFallback(ctx, ctx.pet, tier === "hours" ? "greet" : "celebrate", null, now);
  const shareMemory = bond && tier !== "hours" && voiceStage(hearts) === "close";
  const line = shareMemory
    ? ctx.t("speech.memory", { days: daysTogether(bond, now) })
    : pickLine(ctx, `speech.reunion.${tier}`);
  await speakOn(ctx, ctx.pet, line);
  return tier;
}

async function rememberLock(ctx, now) {
  const care = await loadCare(ctx, now);
  await ctx.storage.set(CARE_KEY, { ...care, lockedAt: now, lastSeenAt: now });
}

async function reunionAfterUnlock(ctx, now) {
  const care = await loadCare(ctx, now);
  const absentMs = care.lockedAt > 0 ? now - care.lockedAt : 0;
  await ctx.storage.set(CARE_KEY, { ...care, lockedAt: 0, lastSeenAt: now });
  await maybeReunion(ctx, absentMs, now);
}

// ---------------------------------------------------------------------------
// Background tick: presence, nap expiry, HUD, opt-in nudges
// ---------------------------------------------------------------------------

async function maybeNudge(ctx, care, now) {
  const config = await readConfig(ctx);
  if (config.nudges !== true) return care;
  if (now < care.sleptUntil || now - care.lastNudgeAt < NUDGE_COOLDOWN_MS) return care;
  const needs = needsNow(care, now);
  const key = needs.food < NEED_LOW ? "nudge.peckish" : needs.energy < NEED_LOW ? "nudge.sleepy" : null;
  if (!key) return care;
  const next = { ...care, lastNudgeAt: now };
  await ctx.storage.set(CARE_KEY, next);
  await speakOn(ctx, ctx.pet, ctx.t(key));
  return next;
}

async function scheduleNextTick(ctx, care, now = Date.now()) {
  try {
    await ctx.schedule.cancel(SCHEDULE_ID);
    const delay = care.sleptUntil > now ? Math.min(TICK_MS, care.sleptUntil - now) : TICK_MS;
    await ctx.schedule.once(SCHEDULE_ID, delay, () => reconcile(ctx));
  } catch (error) {
    reportPresentationError(ctx, "schedule", error);
  }
}

/** Refresh presence and presentation. Needs are computed, so no decay is written. */
export async function reconcile(ctx, now = Date.now()) {
  let care = { ...(await loadCare(ctx, now)), lastSeenAt: now };
  await ctx.storage.set(CARE_KEY, care);
  if (care.sleptUntil > now) {
    if (!resting.has(ctx)) acquireResting(ctx, ctx.pet, care.sleptUntil, now);
  } else {
    releaseResting(ctx);
  }
  await updatePinned(ctx, care, await primaryHearts(ctx, now), now);
  care = await maybeNudge(ctx, care, now);
  await scheduleNextTick(ctx, care, now);
  return care;
}

// ---------------------------------------------------------------------------
// Assistant capabilities and registration
// ---------------------------------------------------------------------------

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
    ["virtual-pet.play", "Play with the pet.", () => careAction(ctx, "play", Date.now(), { speak: false })],
    ["virtual-pet.pet", "Pet the pet.", () => careAction(ctx, "pet", Date.now(), { speak: false })],
    ["virtual-pet.nap", "Tuck the pet in for a 15-minute nap.", () => careAction(ctx, "nap", Date.now(), { speak: false })],
  ];
  for (const [id, description, handler] of capabilities) {
    await ctx.assistant.registerCapability(
      { id, description, inputSchema: assistantInputSchema },
      async () => assistantResult(await handler()),
    );
  }
}

function on(ctx, event, handler) {
  try {
    ctx.events.on(event, (payload) => Promise.resolve(handler(payload ?? {}))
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
      const care = await loadCare(ctx, now);
      const absentMs = care.lastSeenAt > 0 ? now - care.lastSeenAt : 0;
      await reconcile(ctx, now);
      await registerAssistantCapabilities(ctx);
      await maybeReunion(ctx, absentMs, now);

      on(ctx, "pet:clicked", (payload) => petFromClick(ctx, payload.petId));
      on(ctx, "screen:locked", () => rememberLock(ctx, Date.now()));
      on(ctx, "screen:unlocked", () => reunionAfterUnlock(ctx, Date.now()));
      on(ctx, "idle:exit", (payload) => maybeReunion(ctx, Math.max(0, Number(payload.idleSeconds) || 0) * 1000, Date.now()));

      const icon = ctx.assets.icon("virtual-pet");
      const command = (id, handler) => ctx.commands.register(
        { id, title: `$t:command.${id}.title`, description: `$t:command.${id}.description`, icon },
        handler,
      );
      await command("feed", () => careAction(ctx, "feed"));
      await command("play", () => careAction(ctx, "play"));
      await command("pet", () => careAction(ctx, "pet"));
      await command("nap", () => careAction(ctx, "nap"));
      await command("status", () => showStatus(ctx));
    },
    async stop() {
      if (context) releaseResting(context);
      context = null;
    },
  });
}
