// Mood Check-in (openpets.mood-check-in) — gentle once-a-day SDK v3 check-in.

export const STORAGE_KEY = "mood-check-in-state";
export const SCHEDULE_ID = "mood-check-in-daily";
export const DAY_MS = 24 * 60 * 60_000;
export const MAX_HISTORY = 14;
export const MOODS = ["great", "okay", "tired", "stressed"];

export function todayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function normalizeTime(value) {
  const match = typeof value === "string" ? value.match(/^(\d{1,2}):(\d{2})$/) : null;
  const hours = match ? Number(match[1]) : 16;
  const minutes = match ? Number(match[2]) : 0;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return "16:00";
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function nextCheckInMs(time = "16:00", now = Date.now()) {
  const [hours, minutes] = normalizeTime(time).split(":").map(Number);
  const date = new Date(now);
  date.setHours(hours, minutes, 0, 0);
  if (date.getTime() <= now) date.setDate(date.getDate() + 1);
  return date.getTime();
}

export function cleanState(value) {
  const state = value && typeof value === "object" ? value : {};
  const history = Array.isArray(state.history)
    ? state.history
        .filter((entry) => entry && typeof entry.date === "string" && MOODS.includes(entry.mood))
        .slice(-MAX_HISTORY)
    : [];
  return {
    lastPromptDate: typeof state.lastPromptDate === "string" ? state.lastPromptDate : "",
    pausedDate: typeof state.pausedDate === "string" ? state.pausedDate : "",
    nextDueAt: typeof state.nextDueAt === "number" ? state.nextDueAt : 0,
    history,
  };
}

export function addMood(history = [], mood, now = Date.now()) {
  const date = todayKey(now);
  return [
    ...history.filter((entry) => entry.date !== date),
    { date, mood, at: now },
  ].slice(-MAX_HISTORY);
}

async function state(ctx) {
  return cleanState(await ctx.storage.get(STORAGE_KEY));
}

async function save(ctx, next) {
  const cleaned = cleanState(next);
  await ctx.storage.set(STORAGE_KEY, cleaned);
  await syncOverview(ctx, cleaned);
}

const MOOD_TONE = {
  great: "success",
  okay: "info",
  tired: "warning",
  stressed: "danger",
};

const MOOD_BAR_TONE = {
  great: "green",
  okay: "blue",
  tired: "amber",
  stressed: "pink",
};

async function syncOverview(ctx, stateArg, now = Date.now()) {
  if (!ctx.ui?.overview?.set) return;
  const current = cleanState(stateArg ?? (await state(ctx)));
  const today = todayKey(now);
  const pausedToday = current.pausedDate === today;
  const todayEntry = current.history.find((entry) => entry.date === today) ?? null;
  const cutoff7 = todayKey(now - 6 * DAY_MS);
  const recent7 = current.history.filter((entry) => entry.date >= cutoff7 && entry.date <= today);
  const counts7 = Object.fromEntries(MOODS.map((mood) => [mood, recent7.filter((entry) => entry.mood === mood).length]));
  const topMood7 = recent7.length
    ? MOODS.reduce((best, mood) => (counts7[mood] > counts7[best] ? mood : best), MOODS[0])
    : null;
  const cutoff14 = todayKey(now - 13 * DAY_MS);
  const recent14 = current.history.filter((entry) => entry.date >= cutoff14 && entry.date <= today);
  const counts14 = Object.fromEntries(MOODS.map((mood) => [mood, recent14.filter((entry) => entry.mood === mood).length]));

  const blocks = [];
  if (pausedToday) {
    blocks.push({
      type: "notice",
      tone: "warning",
      title: ctx.t("overview.pausedTitle"),
      text: ctx.t("overview.pausedText"),
      actions: [{ id: "resume", label: ctx.t("overview.action.resume"), style: "primary" }],
    });
  }

  blocks.push({
    type: "actions",
    title: ctx.t("overview.logTitle"),
    items: MOODS.map((mood) => ({
      id: `mood:${mood}`,
      label: ctx.t(`mood.${mood}`),
      style: todayEntry?.mood === mood ? "primary" : "default",
    })),
  });

  blocks.push({
    type: "metrics",
    items: [
      {
        label: ctx.t("overview.metric.today"),
        value: todayEntry ? ctx.t(`mood.${todayEntry.mood}`) : "—",
        tone: todayEntry ? MOOD_TONE[todayEntry.mood] : "neutral",
      },
      {
        label: ctx.t("overview.metric.topWeek"),
        value: topMood7 ? ctx.t(`mood.${topMood7}`) : "—",
        tone: topMood7 ? MOOD_TONE[topMood7] : "neutral",
      },
      {
        label: ctx.t("overview.metric.logged"),
        value: String(recent14.length),
      },
    ],
  });

  blocks.push({
    type: "bars",
    title: ctx.t("overview.breakdownTitle"),
    items: MOODS.map((mood) => ({
      label: ctx.t(`mood.${mood}`).slice(0, 16),
      value: counts14[mood],
      displayValue: counts14[mood] > 0 ? String(counts14[mood]) : undefined,
      tone: MOOD_BAR_TONE[mood],
      highlight: todayEntry?.mood === mood,
    })),
  });

  blocks.push({
    type: "list",
    title: ctx.t("overview.historyTitle"),
    emptyText: ctx.t("summary.empty"),
    items: [...current.history].reverse().slice(0, 10).map((entry) => ({
      id: `entry-${entry.date}`,
      title: entry.date,
      badge: ctx.t(`mood.${entry.mood}`),
      tone: MOOD_TONE[entry.mood],
    })),
  });

  try {
    await ctx.ui.overview.set({ updatedAt: now, blocks });
  } catch {}
}

export async function resumeToday(ctx) {
  const current = await state(ctx);
  await save(ctx, { ...current, pausedDate: "" });
  await scheduleNext(ctx);
}

async function config(ctx) {
  return (await ctx.config.get()) ?? {};
}

export async function scheduleNext(ctx) {
  await ctx.schedule.cancel(SCHEDULE_ID);
  const cfg = await config(ctx);
  const dueAt = nextCheckInMs(cfg.checkInTime, Date.now());
  const current = await state(ctx);
  await save(ctx, { ...current, nextDueAt: dueAt });
  await ctx.schedule.once(SCHEDULE_ID, Math.max(1, dueAt - Date.now()), () => maybeCheckIn(ctx));
}

export async function maybeCheckIn(ctx, { force = false } = {}) {
  const current = await state(ctx);
  const today = todayKey();
  if (!force && (current.pausedDate === today || current.lastPromptDate === today)) {
    await scheduleNext(ctx);
    return false;
  }
  try {
    await showCheckIn(ctx);
    await save(ctx, { ...current, lastPromptDate: today });
    return true;
  } catch (error) {
    if (force) throw error;
    return false;
  } finally {
    await scheduleNext(ctx);
  }
}

async function showCheckIn(ctx) {
  const alert = await ctx.ui.alert({
    text: ctx.t("checkin.text"),
    indicator: {
      icon: ctx.assets.icon("mood"),
      label: ctx.t("indicator.label"),
      tone: "info",
      color: "#db2777",
      background: "#fce7f3",
      borderColor: "#f9a8d4",
    },
    tone: "info",
    dismissOn: ["action", "petClick", "click"],
    actions: MOODS.map((mood) => ({ id: mood, label: ctx.t(`mood.${mood}`), style: mood === "great" ? "primary" : undefined })),
  });
  alert.onAction((id) => recordMood(ctx, id));
}

export async function recordMood(ctx, mood, { speak = true } = {}) {
  if (!MOODS.includes(mood)) return false;
  const current = await state(ctx);
  await save(ctx, { ...current, history: addMood(current.history, mood), lastPromptDate: todayKey() });
  if (speak) {
    await ctx.pet.speak(ctx.t(`support.${mood}`));
  }
  return true;
}

export async function pauseToday(ctx, { speak = true } = {}) {
  const current = await state(ctx);
  const pausedDate = todayKey();
  await save(ctx, { ...current, pausedDate });
  await ctx.schedule.cancel(SCHEDULE_ID);
  await scheduleNext(ctx);
  if (speak) {
    await ctx.pet.speak(ctx.t("speech.pausedToday"));
  }
  return pausedDate;
}

export async function showSummary(ctx) {
  const current = await state(ctx);
  const recent = current.history.slice(-7);
  if (!recent.length) {
    await ctx.pet.speak(ctx.t("summary.empty"));
    return;
  }
  const counts = Object.fromEntries(MOODS.map((mood) => [mood, recent.filter((entry) => entry.mood === mood).length]));
  const top = MOODS.reduce((best, mood) => (counts[mood] > counts[best] ? mood : best), MOODS[0]);
  await ctx.pet.speak(ctx.t("summary.recent", { count: recent.length, mood: ctx.t(`mood.${top}`) }));
}

async function readMoodSummaryForAssistant(ctx, now = Date.now()) {
  const current = await state(ctx);
  const today = todayKey(now);
  const cutoff = todayKey(now - 6 * DAY_MS);
  const recent = current.history.filter((entry) => entry.date >= cutoff && entry.date <= today);
  const counts = Object.fromEntries(MOODS.map((mood) => [mood, recent.filter((entry) => entry.mood === mood).length]));
  const topMood = recent.length
    ? MOODS.reduce((best, mood) => (counts[mood] > counts[best] ? mood : best), MOODS[0])
    : null;
  return {
    ok: true,
    today,
    pausedToday: current.pausedDate === today,
    recentCount: recent.length,
    topMood,
    counts,
    recent: recent.map((entry) => ({ date: entry.date, mood: entry.mood })),
  };
}

async function registerAssistantCapabilities(ctx) {
  if (!ctx.assistant?.registerCapability) return;
  const emptySchema = { type: "object", properties: {}, additionalProperties: false };
  await ctx.assistant.registerCapability(
    {
      id: "mood.log",
      label: "Log mood",
      description: "Log today's mood check-in (great, okay, tired, or stressed).",
      inputSchema: {
        type: "object",
        properties: {
          mood: {
            type: "string",
            enum: [...MOODS],
            description: "The mood to record for today.",
          },
        },
        required: ["mood"],
        additionalProperties: false,
      },
    },
    async ({ mood }) => {
      const recorded = await recordMood(ctx, mood, { speak: false });
      if (!recorded) return { ok: false, error: "invalid_mood" };
      return {
        ok: true,
        date: todayKey(),
        mood,
        supportMessage: ctx.t(`support.${mood}`),
      };
    },
  );
  await ctx.assistant.registerCapability(
    {
      id: "mood.summary",
      label: "Check mood summary",
      description: "Read the recent 7-day mood check-in history and summary.",
      inputSchema: emptySchema,
    },
    () => readMoodSummaryForAssistant(ctx),
  );
  await ctx.assistant.registerCapability(
    {
      id: "mood.pauseToday",
      label: "Pause mood check-ins today",
      description: "Pause mood check-in prompts for the rest of today.",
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
      await scheduleNext(ctx);
      await registerAssistantCapabilities(ctx);
      if (ctx.ui?.overview?.onAction) {
        ctx.ui.overview.onAction(async (actionId) => {
          if (actionId.startsWith("mood:")) {
            await recordMood(ctx, actionId.slice(5), { speak: false });
          } else if (actionId === "resume") {
            await resumeToday(ctx);
          } else if (actionId === "pause") {
            await pauseToday(ctx, { speak: false });
          }
        });
      }
      ctx.config?.onChange?.(() => void scheduleNext(ctx));
      const icon = ctx.assets.icon("mood");
      await ctx.commands.register(
        { id: "check-in-now", title: "$t:command.checkInNow.title", description: "$t:command.checkInNow.description", icon },
        () => maybeCheckIn(ctx, { force: true }),
      );
      await ctx.commands.register(
        { id: "mood-summary", title: "$t:command.summary.title", description: "$t:command.summary.description", icon },
        () => showSummary(ctx),
      );
      await ctx.commands.register(
        { id: "pause-today", title: "$t:command.pauseToday.title", description: "$t:command.pauseToday.description", icon },
        () => pauseToday(ctx),
      );
    },
  });
}
