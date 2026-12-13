// Morning & Evening Routine (openpets.day-routine) — gentle SDK v3 daily companion check-ins.

export const MORNING_SCHEDULE_ID = "day-routine-morning";
export const EVENING_SCHEDULE_ID = "day-routine-evening";
export const LAST_MORNING_KEY = "lastMorningDate";
export const LAST_EVENING_KEY = "lastEveningDate";
export const PAUSED_DATE_KEY = "pausedDate";

const DAY_MS = 24 * 60 * 60_000;

export function localDateKey(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function parseTime(value, fallback) {
  const text = typeof value === "string" ? value : fallback;
  const match = /^(\d{2}):(\d{2})$/.exec(text);
  if (!match) return parseTime(fallback, "09:00");
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return parseTime(fallback, "09:00");
  return { hour, minute };
}

function normalizeTime(value, fallback) {
  const { hour, minute } = parseTime(value, fallback);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function nextLocalTimeMs(time, now = Date.now()) {
  const { hour, minute } = parseTime(time, "09:00");
  const d = new Date(now);
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, minute, 0, 0).getTime();
  return target > now ? target : target + DAY_MS;
}

async function config(ctx) {
  return (await ctx.config.get()) ?? {};
}

async function isPausedToday(ctx) {
  return (await ctx.storage.get(PAUSED_DATE_KEY)) === localDateKey();
}

async function scheduleOne(ctx, id, time, handler) {
  await ctx.schedule.cancel(id);
  await ctx.schedule.daily(id, normalizeTime(time, "09:00"), handler);
}

export async function scheduleRoutines(ctx) {
  const cfg = await config(ctx);
  if (cfg.enableMorning !== false) {
    await scheduleOne(ctx, MORNING_SCHEDULE_ID, cfg.morningTime || "09:00", () => fireMorning(ctx));
  } else {
    await ctx.schedule.cancel(MORNING_SCHEDULE_ID);
  }
  if (cfg.enableEvening !== false) {
    await scheduleOne(ctx, EVENING_SCHEDULE_ID, cfg.eveningTime || "21:00", () => fireEvening(ctx));
  } else {
    await ctx.schedule.cancel(EVENING_SCHEDULE_ID);
  }
}

async function recordRoutineCheckIn(ctx, storageKey, speechKey, { force = false, speak = true } = {}) {
  const today = localDateKey();
  if (!force && (await ctx.storage.get(storageKey)) === today) return { fired: false, message: null };
  if (!force && (await isPausedToday(ctx))) return { fired: false, message: null };
  const message = ctx.t(speechKey);
  if (speak) {
    try {
      await ctx.pet.speak(routineSpeechSpec(ctx, message));
    } catch (error) {
      if (force) throw error;
      return { fired: false, message: null };
    }
  }
  await ctx.storage.set(storageKey, today);
  return { fired: true, message };
}

async function speakOnceToday(ctx, storageKey, speechKey, options = {}) {
  return (await recordRoutineCheckIn(ctx, storageKey, speechKey, options)).fired;
}

function routineSpeechSpec(ctx, text) {
  return {
    text,
    indicator: {
      icon: ctx.assets.icon("routine"),
      label: ctx.t("plugin.name"),
      tone: "info",
      color: "#f97316",
      background: "#ffedd5",
      borderColor: "#fdba74",
    },
    tone: "info",
  };
}

export async function fireMorning(ctx, opts = {}) {
  const fired = await speakOnceToday(ctx, LAST_MORNING_KEY, "speech.morning", opts);
  await scheduleRoutines(ctx);
  return fired;
}

export async function fireEvening(ctx, opts = {}) {
  const fired = await speakOnceToday(ctx, LAST_EVENING_KEY, "speech.evening", opts);
  await scheduleRoutines(ctx);
  return fired;
}

export async function pauseToday(ctx, { speak = true } = {}) {
  const today = localDateKey();
  await ctx.storage.set(PAUSED_DATE_KEY, today);
  if (speak) {
    await ctx.pet.speak(routineSpeechSpec(ctx, ctx.t("speech.paused")));
  }
  return today;
}

async function readRoutineStatus(ctx) {
  const cfg = await config(ctx);
  const today = localDateKey();
  const [lastMorning, lastEvening, pausedDate] = await Promise.all([
    ctx.storage.get(LAST_MORNING_KEY),
    ctx.storage.get(LAST_EVENING_KEY),
    ctx.storage.get(PAUSED_DATE_KEY),
  ]);
  return {
    ok: true,
    today,
    morningEnabled: cfg.enableMorning !== false,
    morningTime: normalizeTime(cfg.morningTime || "09:00", "09:00"),
    eveningEnabled: cfg.enableEvening !== false,
    eveningTime: normalizeTime(cfg.eveningTime || "21:00", "21:00"),
    morningCompletedToday: lastMorning === today,
    eveningCompletedToday: lastEvening === today,
    pausedToday: pausedDate === today,
  };
}

async function registerAssistantCapabilities(ctx) {
  if (!ctx.assistant?.registerCapability) return;
  const emptySchema = { type: "object", properties: {}, additionalProperties: false };
  await ctx.assistant.registerCapability(
    {
      id: "routine.status",
      label: "Check routine status",
      description: "Read morning and evening routine schedule and today's check-in status.",
      inputSchema: emptySchema,
    },
    () => readRoutineStatus(ctx),
  );
  await ctx.assistant.registerCapability(
    {
      id: "routine.morning",
      label: "Run morning check-in",
      description: "Run the morning routine check-in now and mark it done for today.",
      inputSchema: emptySchema,
    },
    async () => {
      const result = await recordRoutineCheckIn(ctx, LAST_MORNING_KEY, "speech.morning", { force: true, speak: false });
      await scheduleRoutines(ctx);
      return { ok: true, period: "morning", message: result.message };
    },
  );
  await ctx.assistant.registerCapability(
    {
      id: "routine.evening",
      label: "Run evening check-in",
      description: "Run the evening routine check-in now and mark it done for today.",
      inputSchema: emptySchema,
    },
    async () => {
      const result = await recordRoutineCheckIn(ctx, LAST_EVENING_KEY, "speech.evening", { force: true, speak: false });
      await scheduleRoutines(ctx);
      return { ok: true, period: "evening", message: result.message };
    },
  );
  await ctx.assistant.registerCapability(
    {
      id: "routine.pauseToday",
      label: "Pause routines today",
      description: "Pause morning and evening routine check-ins for the rest of today.",
      inputSchema: emptySchema,
    },
    async () => ({
      ok: true,
      pausedDate: await pauseToday(ctx, { speak: false }),
    }),
  );
}

export function register(OpenPetsPlugin) {
  OpenPetsPlugin.register({
    async start(ctx) {
      await scheduleRoutines(ctx);
      await registerAssistantCapabilities(ctx);
      const routineIcon = ctx.assets.icon("routine");
      await ctx.commands.register({ id: "morning-now", title: "$t:command.morningNow.title", description: "$t:command.morningNow.description", icon: routineIcon }, () => fireMorning(ctx, { force: true }));
      await ctx.commands.register({ id: "evening-now", title: "$t:command.eveningNow.title", description: "$t:command.eveningNow.description", icon: routineIcon }, () => fireEvening(ctx, { force: true }));
      await ctx.commands.register({ id: "pause-today", title: "$t:command.pauseToday.title", description: "$t:command.pauseToday.description", icon: "pause" }, () => pauseToday(ctx));
    },
    async stop() {},
  });
}
