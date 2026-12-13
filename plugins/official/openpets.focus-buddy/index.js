// Focus Buddy (openpets.focus-buddy) — SDK v3 Pomodoro-style timer.

export const SCHEDULE_ID = "focus-buddy-session-end";
export const DISPLAY_REFRESH_SCHEDULE_ID = "focus-buddy-display-refresh";
export const STORAGE_KEY = "session";
export const HISTORY_STORAGE_KEY = "history";
export const SHORT_BREAK_MS = 5 * 60_000;
export const LONG_BREAK_MS = 15 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const MAX_HISTORY_DAYS = 14;
const DISPLAY_REFRESH_INTERVAL_MS = 60_000;
const MIN_ASSISTANT_FOCUS_MINUTES = 1;
const MAX_ASSISTANT_FOCUS_MINUTES = 120;

const pinnedBubbles = new WeakMap();
const contextStates = new WeakMap();
const sessionPresentations = new WeakMap();

function releaseSessionState(ctx) {
  const current = sessionPresentations.get(ctx);
  sessionPresentations.delete(ctx);
  if (current?.handle) {
    void current.handle.release().catch(() => {});
  }
}

function desiredSessionState(session) {
  if (!active(session) || session.pausedRemainingMs) return null;
  return session.mode === "focus" ? "focusing" : "resting";
}

function syncSessionState(ctx, session, allowRetry = true) {
  const target = desiredSessionState(session);
  if (!target) {
    releaseSessionState(ctx);
    return;
  }
  if (typeof ctx.pet?.holdState !== "function") return;
  const current = sessionPresentations.get(ctx);
  if (current?.handle) {
    current.state = target;
    void current.handle.update(target).catch(() => {
      if (sessionPresentations.get(ctx) !== current) return;
      releaseSessionState(ctx);
      if (allowRetry) syncSessionState(ctx, session, false);
    });
    return;
  }
  if (current) {
    current.state = target;
    return;
  }
  const request = { state: target, handle: null };
  sessionPresentations.set(ctx, request);
  void ctx.pet.holdState(target).then(async (handle) => {
    if (sessionPresentations.get(ctx) !== request) {
      await handle.release().catch(() => {});
      return;
    }
    request.handle = handle;
    if (request.state !== target) {
      await handle.update(request.state).catch(() => {
        if (sessionPresentations.get(ctx) === request) releaseSessionState(ctx);
      });
    }
  }).catch(() => {
    if (sessionPresentations.get(ctx) === request) sessionPresentations.delete(ctx);
  });
}

function performAdvisoryAction(ctx, action) {
  if (typeof ctx.pet?.perform !== "function") return;
  void ctx.pet.perform(action, { expiresAt: Date.now() + 10_000 }).catch(() => {});
}

function stateFor(ctx) {
  let state = contextStates.get(ctx);
  if (!state) {
    state = { token: 0, queue: Promise.resolve(), commandKey: null };
    contextStates.set(ctx, state);
  }
  return state;
}

function isCurrent(ctx, token) {
  return stateFor(ctx).token === token;
}

function enqueue(ctx, operation) {
  const state = stateFor(ctx);
  const previous = state.queue;
  const next = previous.catch(() => {}).then(operation);
  state.queue = next.catch(() => {});
  return next;
}

function lifecycle(ctx, operation, expectedToken) {
  if (expectedToken !== undefined && !isCurrent(ctx, expectedToken)) return Promise.resolve();
  return enqueue(ctx, () => {
    const state = stateFor(ctx);
    if (expectedToken !== undefined && state.token !== expectedToken) return undefined;
    const token = ++state.token;
    return operation(token);
  });
}

function getPinnedBubble(ctx) {
  return pinnedBubbles.get(ctx) ?? null;
}

function setPinnedBubble(ctx, handle) {
  if (handle) pinnedBubbles.set(ctx, handle);
  else pinnedBubbles.delete(ctx);
}

export function focusMs(config = {}) {
  const minutes = [25, 45, 60].includes(Number(config.focusLength)) ? Number(config.focusLength) : 25;
  return minutes * 60_000;
}

export function breakMs(completedFocusCount = 0) {
  return completedFocusCount > 0 && completedFocusCount % 4 === 0 ? LONG_BREAK_MS : SHORT_BREAK_MS;
}

export function minutesLeft(session, now = Date.now()) {
  const ms = session?.pausedRemainingMs ?? Math.max(0, (session?.endsAt ?? now) - now);
  return Math.max(1, Math.ceil(ms / 60_000));
}

function assistantSessionStatus(session, now = Date.now()) {
  if (!active(session)) {
    return {
      state: "idle",
      mode: null,
      minutes: 0,
      paused: false,
      completedFocusCount: session?.completedFocusCount ?? 0,
    };
  }
  return {
    state: session.pausedRemainingMs ? "paused" : "active",
    mode: session.mode,
    minutes: minutesLeft(session, now),
    paused: Boolean(session.pausedRemainingMs),
    completedFocusCount: session.completedFocusCount ?? 0,
  };
}

function assistantSuccess(session) {
  return { ok: true, ...assistantSessionStatus(session) };
}

function assistantInvalid(error, session) {
  return { ok: false, error, ...assistantSessionStatus(session) };
}

function assistantFocusMinutes(input, defaultMinutes) {
  if (input?.minutes === undefined) {
    return defaultMinutes;
  }
  const minutes = input.minutes;
  if (!Number.isInteger(minutes) || minutes < MIN_ASSISTANT_FOCUS_MINUTES || minutes > MAX_ASSISTANT_FOCUS_MINUTES) {
    return null;
  }
  return minutes;
}

function active(session) {
  return session && (session.mode === "focus" || session.mode === "break") && !session.ended;
}

async function getSession(ctx) {
  const session = await ctx.storage.get(STORAGE_KEY);
  return session && typeof session === "object" ? session : null;
}

async function saveSession(ctx, session, token) {
  if (!isCurrent(ctx, token)) return undefined;
  if (session) await ctx.storage.set(STORAGE_KEY, session);
  else await ctx.storage.set(STORAGE_KEY, null);
  if (!isCurrent(ctx, token)) return undefined;
  syncSessionState(ctx, session);
  await updateStatus(ctx, session, token);
  return session;
}

async function config(ctx) {
  return (await ctx.config.get()) ?? {};
}

function shouldSound(cfg) {
  return cfg.breakStyle !== "gentle" && Boolean(cfg.sound);
}

const COMMAND_IDS = ["start-focus", "pause-resume", "skip-to-break", "end-session", "show-status"];

// The pet menu only offers what applies right now: live session controls sit
// at the menu root, while starting a session and reading status stay in the
// plugin submenu.
function focusCommands(ctx, session) {
  const icon = ctx.assets.icon("focus");
  const startFocusCommand = {
    id: "start-focus",
    title: "$t:command.startFocus.title",
    description: "$t:command.startFocus.description",
    icon,
    handler: () => startFocus(ctx),
  };
  if (!active(session)) return [startFocusCommand];

  const paused = Boolean(session.pausedRemainingMs);
  const pauseKey = session.mode === "focus"
    ? (paused ? "resumeFocus" : "pauseFocus")
    : (paused ? "resumeBreak" : "pauseBreak");
  const endKey = session.mode === "focus" ? "endFocus" : "endBreak";
  const commands = [
    {
      id: "pause-resume",
      title: `$t:command.${pauseKey}.title`,
      description: `$t:command.${pauseKey}.description`,
      icon,
      placement: "top",
      priority: 3,
      handler: () => pauseOrResume(ctx),
    },
  ];
  if (session.mode === "focus") {
    commands.push({
      id: "skip-to-break",
      title: "$t:command.skipToBreak.title",
      description: "$t:command.skipToBreak.description",
      icon,
      placement: "top",
      priority: 2,
      handler: () => skipToBreak(ctx),
    });
  }
  commands.push({
    id: "end-session",
    title: `$t:command.${endKey}.title`,
    description: `$t:command.${endKey}.description`,
    icon,
    placement: "top",
    priority: 1,
    handler: () => endSession(ctx),
  });
  if (session.mode === "break") commands.push(startFocusCommand);
  commands.push({
    id: "show-status",
    title: "$t:command.showStatus.title",
    description: "$t:command.showStatus.description",
    icon,
    handler: () => showStatus(ctx),
  });
  return commands;
}

async function syncCommands(ctx, session, token) {
  const commands = focusCommands(ctx, session);
  const commandKey = commands.map((command) => `${command.id}=${command.title}`).join("|");
  const state = stateFor(ctx);
  if (state.commandKey === commandKey) return;

  const wanted = new Set(commands.map((command) => command.id));
  for (const commandId of COMMAND_IDS) {
    if (!wanted.has(commandId)) await ctx.commands.unregister(commandId);
  }
  for (const { handler, ...command } of commands) {
    if (!isCurrent(ctx, token)) return;
    await ctx.commands.register(command, handler);
  }
  state.commandKey = commandKey;
}

async function updateStatus(ctx, session, token) {
  if (!isCurrent(ctx, token)) return;
  await syncCommands(ctx, session, token);
  if (!isCurrent(ctx, token)) return;
  if (!active(session)) {
    await ctx.status.set({ text: ctx.t("status.idle"), tone: "info" });
    await syncOverview(ctx, session, token);
    return;
  }
  const mode = session.mode === "focus" ? ctx.t("mode.focus") : ctx.t("mode.break");
  await ctx.status.set({ text: ctx.t("status.active", { mode, minutes: minutesLeft(session) }), tone: "info" });
  await syncOverview(ctx, session, token);
}

function localDateKey(ms = Date.now()) {
  const date = new Date(ms);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function cleanHistory(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const entries = Object.entries(raw)
    .filter(([key, val]) => /^\d{4}-\d{2}-\d{2}$/.test(key) && val && typeof val === "object")
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-MAX_HISTORY_DAYS);
  return Object.fromEntries(entries.map(([key, val]) => [
    key,
    {
      minutes: Number.isFinite(val.minutes) && val.minutes > 0 ? Math.round(val.minutes) : 0,
      sessions: Number.isFinite(val.sessions) && val.sessions > 0 ? Math.floor(val.sessions) : 0,
    },
  ]));
}

async function getHistory(ctx) {
  return cleanHistory(await ctx.storage.get(HISTORY_STORAGE_KEY));
}

function sessionDurationMs(session, fallbackMs = 25 * 60_000) {
  if (Number.isFinite(session?.durationMs) && session.durationMs > 0) {
    return session.durationMs;
  }
  if (Number.isFinite(session?.startedAt) && Number.isFinite(session?.endsAt) && session.endsAt > session.startedAt) {
    return session.endsAt - session.startedAt;
  }
  return fallbackMs;
}

async function recordCompletedFocus(ctx, session, now = Date.now()) {
  const history = await getHistory(ctx);
  const today = localDateKey(now);
  const previous = history[today] ?? { minutes: 0, sessions: 0 };
  const durationMinutes = Math.max(1, Math.round(sessionDurationMs(session) / 60_000));
  const next = cleanHistory({
    ...history,
    [today]: {
      minutes: previous.minutes + durationMinutes,
      sessions: previous.sessions + 1,
    },
  });
  await ctx.storage.set(HISTORY_STORAGE_KEY, next);
  return next;
}

function formatShortWeekday(ctx, date) {
  try {
    return new Intl.DateTimeFormat(ctx.locale || "en", { weekday: "short" }).format(date).slice(0, 12);
  } catch {
    return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][date.getDay()];
  }
}

async function syncOverview(ctx, session, token) {
  if (!ctx.ui?.overview?.set || !isCurrent(ctx, token)) return;
  const now = Date.now();
  const cfg = await config(ctx);
  if (!isCurrent(ctx, token)) return;
  const history = await getHistory(ctx);
  if (!isCurrent(ctx, token)) return;

  const today = localDateKey(now);
  const todayStats = history[today] ?? { minutes: 0, sessions: 0 };
  const defaultMinutes = Math.round(focusMs(cfg) / 60_000);
  const isRunning = active(session);
  const blocks = [];

  if (isRunning) {
    const modeLabel = session.mode === "focus" ? ctx.t("mode.focus") : ctx.t("mode.break");
    const totalMs = Math.max(60_000, sessionDurationMs(session, focusMs(cfg)));
    const remainingMs = session.pausedRemainingMs
      ? Math.max(0, session.pausedRemainingMs)
      : Math.max(0, (session.endsAt ?? now) - now);
    const elapsedMs = Math.max(0, totalMs - remainingMs);
    const minsLeft = minutesLeft(session);
    blocks.push({
      type: "progress",
      items: [
        {
          label: session.pausedRemainingMs
            ? ctx.t("overview.sessionPaused", { mode: modeLabel })
            : ctx.t("overview.sessionActive", { mode: modeLabel }),
          value: Math.round(elapsedMs / 1000),
          max: Math.max(1, Math.round(totalMs / 1000)),
          displayValue: ctx.t("overview.minutesLeft", { minutes: minsLeft }),
          tone: session.mode === "focus" ? "accent" : "green",
        },
      ],
    });
    const sessionActions = [
      session.pausedRemainingMs
        ? { id: "resume", label: ctx.t("action.resume"), style: "primary" }
        : { id: "pause", label: ctx.t("action.pause"), style: "primary" },
    ];
    if (session.mode === "focus") {
      sessionActions.push({ id: "skip-break", label: ctx.t("command.skipToBreak.title") });
    }
    sessionActions.push({ id: "end", label: ctx.t("action.end"), style: "danger" });
    blocks.push({ type: "actions", items: sessionActions });
  } else {
    blocks.push({
      type: "actions",
      items: [
        {
          id: "start-focus",
          label: ctx.t("overview.action.startFocus", { minutes: defaultMinutes }),
          style: "primary",
        },
      ],
    });
  }

  const cycleCount = (session?.completedFocusCount ?? 0) % 4;
  blocks.push({
    type: "metrics",
    items: [
      {
        label: ctx.t("overview.metric.todayMinutes"),
        value: ctx.t("overview.minutesValue", { minutes: todayStats.minutes }),
        tone: todayStats.minutes > 0 ? "info" : "neutral",
      },
      {
        label: ctx.t("overview.metric.todaySessions"),
        value: String(todayStats.sessions),
        tone: todayStats.sessions > 0 ? "success" : "neutral",
      },
      {
        label: ctx.t("overview.metric.cycle"),
        value: `${cycleCount} / 4`,
      },
    ],
  });

  const barItems = [];
  const todayDate = new Date(now);
  todayDate.setHours(12, 0, 0, 0);
  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = new Date(todayDate.getTime() - offset * DAY_MS);
    const key = localDateKey(day.getTime());
    const mins = history[key]?.minutes ?? 0;
    barItems.push({
      label: offset === 0 ? ctx.t("overview.todayLabel") : formatShortWeekday(ctx, day),
      value: mins,
      displayValue: mins > 0 ? `${mins}m` : undefined,
      tone: "accent",
      highlight: offset === 0,
    });
  }
  blocks.push({
    type: "bars",
    title: ctx.t("overview.weeklyTitle"),
    unit: ctx.t("overview.unitMinutes"),
    items: barItems,
  });

  try {
    await ctx.ui.overview.set({ updatedAt: now, blocks });
  } catch {}
}

async function scheduleEnd(ctx, session, token) {
  if (!isCurrent(ctx, token)) return;
  await ctx.schedule.cancel(SCHEDULE_ID);
  if (!isCurrent(ctx, token)) return;
  if (active(session) && !session.pausedRemainingMs) {
    await ctx.schedule.once(SCHEDULE_ID, Math.max(1, session.endsAt - Date.now()), () => completeSession(ctx, token));
    if (!isCurrent(ctx, token)) await ctx.schedule.cancel(SCHEDULE_ID);
  }
}

async function refreshDisplay(ctx, token) {
  if (!isCurrent(ctx, token)) return;
  const session = await getSession(ctx);
  await enqueue(ctx, async () => {
    if (!isCurrent(ctx, token)) return;
    if (!active(session) || session.pausedRemainingMs) {
      releaseSessionState(ctx);
      await ctx.schedule.cancel(DISPLAY_REFRESH_SCHEDULE_ID);
      if (!isCurrent(ctx, token)) return;
      await updateStatus(ctx, session, token);
      if (!isCurrent(ctx, token)) return;
      await updatePinned(ctx, session, token);
      return;
    }
    syncSessionState(ctx, session);
    await updateStatus(ctx, session, token);
    if (!isCurrent(ctx, token)) return;
    await updatePinned(ctx, session, token);
    if (!isCurrent(ctx, token)) return;
    await scheduleDisplayRefresh(ctx, session, token);
  });
}

async function scheduleDisplayRefresh(ctx, session, token) {
  if (!isCurrent(ctx, token)) return;
  await ctx.schedule.cancel(DISPLAY_REFRESH_SCHEDULE_ID);
  if (!isCurrent(ctx, token)) return;
  if (active(session) && !session.pausedRemainingMs) {
    await ctx.schedule.once(DISPLAY_REFRESH_SCHEDULE_ID, DISPLAY_REFRESH_INTERVAL_MS, () => refreshDisplay(ctx, token));
    if (!isCurrent(ctx, token)) await ctx.schedule.cancel(DISPLAY_REFRESH_SCHEDULE_ID);
  }
}

async function updatePinned(ctx, session, token, { create = true, recreate = false } = {}) {
  if (!isCurrent(ctx, token)) return;
  const pinnedBubble = getPinnedBubble(ctx);
  if (!active(session)) {
    if (pinnedBubble) {
      try {
        await pinnedBubble.dismiss();
      } catch {}
      if (!isCurrent(ctx, token)) return;
    }
    setPinnedBubble(ctx, null);
    return;
  }
  const text = ctx.t(session.pausedRemainingMs ? "bubble.paused" : "bubble.active", {
    mode: session.mode === "focus" ? ctx.t("mode.focus") : ctx.t("mode.break"),
    minutes: minutesLeft(session),
  });
  const actions = session.pausedRemainingMs
    ? [{ id: "resume", label: ctx.t("action.resume"), style: "primary" }, { id: "end", label: ctx.t("action.end") }]
    : [
        { id: "pause", label: ctx.t("action.pause"), style: "primary" },
        { id: "end", label: ctx.t("action.end") },
        ...(session.mode === "focus" ? [{ id: "skip-break", label: ctx.t("action.skipToBreak") }] : []),
      ];
  const spec = { text, tone: "info", sticky: true, pin: true, priority: "normal", actions };
  if (pinnedBubble && recreate) {
    setPinnedBubble(ctx, null);
    try {
      await pinnedBubble.dismiss();
    } catch {}
    if (!isCurrent(ctx, token)) return;
  } else if (pinnedBubble) {
    try {
      await pinnedBubble.update(spec);
      if (!isCurrent(ctx, token)) return;
      return;
    } catch {
      setPinnedBubble(ctx, null);
    }
  }
  if (!isCurrent(ctx, token)) return;
  if (!create) return;
  let nextBubble;
  try {
    nextBubble = await ctx.ui.bubble(spec);
  } catch {
    return;
  }
  if (!isCurrent(ctx, token)) {
    try { await nextBubble.dismiss(); } catch {}
    return;
  }
  nextBubble.onAction((id) => handleAction(ctx, id));
  nextBubble.onDismiss(() => {
    if (getPinnedBubble(ctx)?.id === nextBubble.id) setPinnedBubble(ctx, null);
  });
  setPinnedBubble(ctx, nextBubble);
}

async function updateExistingPinned(ctx, session, token) {
  if (!getPinnedBubble(ctx)) return;
  await updatePinned(ctx, session, token, { create: false });
}

async function startMode(ctx, mode, durationMs, completedFocusCount, token, { showPinned = true, syncExistingPinned = false, recreatePinned = false } = {}) {
  const now = Date.now();
  const session = await saveSession(ctx, { mode, startedAt: now, endsAt: now + durationMs, durationMs, pausedRemainingMs: null, completedFocusCount }, token);
  if (!session || !isCurrent(ctx, token)) return undefined;
  await scheduleEnd(ctx, session, token);
  if (showPinned) await updatePinned(ctx, session, token, { recreate: recreatePinned });
  else if (syncExistingPinned) await updateExistingPinned(ctx, session, token);
  await scheduleDisplayRefresh(ctx, session, token);
  return session;
}

async function startFocusImpl(ctx, token, options) {
  const current = await getSession(ctx);
  if (!isCurrent(ctx, token)) return;
  const cfg = await config(ctx);
  if (!isCurrent(ctx, token)) return;
  return startMode(ctx, "focus", focusMs(cfg), current?.completedFocusCount ?? 0, token, options);
}

export async function startFocus(ctx) {
  return lifecycle(ctx, (token) => startFocusImpl(ctx, token, { recreatePinned: true }));
}

async function startBreakImpl(ctx, completedFocusCount, token, options) {
  return startMode(ctx, "break", breakMs(completedFocusCount), completedFocusCount, token, options);
}

export async function startBreak(ctx, completedFocusCount) {
  return lifecycle(ctx, (token) => startBreakImpl(ctx, completedFocusCount, token));
}

async function changePauseStateImpl(ctx, action, token, { showPinned = true, syncExistingPinned = false } = {}) {
  const session = await getSession(ctx);
  if (!isCurrent(ctx, token)) return;
  if (!active(session)) return { kind: "invalid", session, error: "no_active_session" };
  if (action === "pause" && session.pausedRemainingMs) return { kind: "invalid", session, error: "already_paused" };
  if (action === "resume" && !session.pausedRemainingMs) return { kind: "invalid", session, error: "not_paused" };
  await ctx.schedule.cancel(DISPLAY_REFRESH_SCHEDULE_ID);
  if (!isCurrent(ctx, token)) return;
  if (session.pausedRemainingMs) {
    if (!Number.isFinite(session.durationMs) || session.durationMs <= 0) {
      session.durationMs = Math.max(60_000, session.pausedRemainingMs);
    }
    session.endsAt = Date.now() + session.pausedRemainingMs;
    session.pausedRemainingMs = null;
  } else {
    if (!Number.isFinite(session.durationMs) || session.durationMs <= 0) {
      session.durationMs = sessionDurationMs(session);
    }
    session.pausedRemainingMs = Math.max(1, session.endsAt - Date.now());
    await ctx.schedule.cancel(SCHEDULE_ID);
  }
  if (!isCurrent(ctx, token)) return;
  await saveSession(ctx, session, token);
  if (!isCurrent(ctx, token)) return;
  await scheduleEnd(ctx, session, token);
  if (showPinned) await updatePinned(ctx, session, token);
  else if (syncExistingPinned) await updateExistingPinned(ctx, session, token);
  await scheduleDisplayRefresh(ctx, session, token);
  return { kind: "updated", session };
}

async function pauseOrResumeImpl(ctx, token) {
  const result = await changePauseStateImpl(ctx, "toggle", token);
  if (result?.kind === "invalid" && result.error === "no_active_session") return startFocusImpl(ctx, token);
  return result?.session;
}

export async function pauseOrResume(ctx) {
  return lifecycle(ctx, (token) => pauseOrResumeImpl(ctx, token));
}

async function endSessionImpl(ctx, token, { showPinned = true, syncExistingPinned = false } = {}) {
  const session = await getSession(ctx);
  if (!isCurrent(ctx, token)) return;
  await ctx.schedule.cancel(SCHEDULE_ID);
  if (!isCurrent(ctx, token)) return;
  await ctx.schedule.cancel(DISPLAY_REFRESH_SCHEDULE_ID);
  if (!isCurrent(ctx, token)) return;
  const cleared = await saveSession(ctx, null, token);
  if (cleared === undefined || !isCurrent(ctx, token)) return;
  if (showPinned) await updatePinned(ctx, null, token);
  else if (syncExistingPinned) await updateExistingPinned(ctx, null, token);
  return session;
}

export async function endSession(ctx) {
  return lifecycle(ctx, (token) => endSessionImpl(ctx, token));
}

async function skipToBreakImpl(ctx, token, options) {
  const session = await getSession(ctx);
  const count = (session?.completedFocusCount ?? 0) + (session?.mode === "focus" ? 1 : 0);
  if (!isCurrent(ctx, token)) return;
  return startBreakImpl(ctx, count, token, options);
}

export async function skipToBreak(ctx) {
  return lifecycle(ctx, (token) => skipToBreakImpl(ctx, token));
}

async function focusComplete(ctx, session, token) {
  const completedFocusCount = (session?.completedFocusCount ?? 0) + 1;
  await recordCompletedFocus(ctx, session);
  await saveSession(ctx, { ...session, mode: "complete", completedFocusCount }, token);
  if (!isCurrent(ctx, token)) return;
  await updatePinned(ctx, null, token);
  performAdvisoryAction(ctx, "celebrate");
  const cfg = await config(ctx);
  if (!isCurrent(ctx, token)) return;
  let alert;
  try {
    alert = await ctx.ui.alert({
      text: ctx.t("alert.focusComplete.text"),
      indicator: { icon: ctx.assets.icon("focus"), label: ctx.t("alert.focusComplete.title"), tone: "success", color: "#059669", background: "#D1FAE5", borderColor: "#6EE7B7" },
      tone: "success",
      sound: shouldSound(cfg) ? cfg.sound : undefined,
      dismissOn: ["action", "petClick", "click"],
      actions: [{ id: "start-break", label: ctx.t("action.startBreak"), style: "primary" }, { id: "skip-break", label: ctx.t("action.skipBreak") }],
    });
  } catch {
    return;
  }
  if (!isCurrent(ctx, token)) {
    try { await alert.dismiss(); } catch {}
    return;
  }
  alert.onAction((id) => (id === "start-break" ? startBreak(ctx, completedFocusCount) : endSession(ctx)));
}

async function breakComplete(ctx, session, token) {
  await saveSession(ctx, { ...session, mode: "complete" }, token);
  if (!isCurrent(ctx, token)) return;
  await updatePinned(ctx, null, token);
  const cfg = await config(ctx);
  if (!isCurrent(ctx, token)) return;
  let alert;
  try {
    alert = await ctx.ui.alert({
      text: ctx.t("alert.breakComplete.text"),
      indicator: { icon: ctx.assets.icon("focus"), label: ctx.t("alert.breakComplete.title"), tone: "info", color: "#4F46E5", background: "#E0E7FF", borderColor: "#A5B4FC" },
      tone: "info",
      sound: shouldSound(cfg) ? cfg.sound : undefined,
      dismissOn: ["action", "petClick", "click"],
      actions: [{ id: "start-focus", label: ctx.t("action.startFocus"), style: "primary" }, { id: "done", label: ctx.t("action.done") }],
    });
  } catch {
    return;
  }
  if (!isCurrent(ctx, token)) {
    try { await alert.dismiss(); } catch {}
    return;
  }
  alert.onAction((id) => (id === "start-focus" ? startFocus(ctx) : endSession(ctx)));
}

async function completeSessionImpl(ctx, token) {
  await ctx.schedule.cancel(SCHEDULE_ID);
  if (!isCurrent(ctx, token)) return;
  await ctx.schedule.cancel(DISPLAY_REFRESH_SCHEDULE_ID);
  const session = await getSession(ctx);
  if (!isCurrent(ctx, token)) return;
  if (!active(session)) return;
  if (session.mode === "focus") await focusComplete(ctx, session, token);
  else await breakComplete(ctx, session, token);
}

export async function completeSession(ctx, expectedToken) {
  return lifecycle(ctx, (token) => completeSessionImpl(ctx, token), expectedToken);
}

async function reconcileImpl(ctx, token) {
  await ctx.schedule.cancel(SCHEDULE_ID);
  if (!isCurrent(ctx, token)) return;
  await ctx.schedule.cancel(DISPLAY_REFRESH_SCHEDULE_ID);
  const session = await getSession(ctx);
  if (!isCurrent(ctx, token)) return;
  if (!active(session)) {
    releaseSessionState(ctx);
    return updateStatus(ctx, null, token);
  }
  if (session.pausedRemainingMs || session.endsAt > Date.now()) {
    syncSessionState(ctx, session);
    await updateStatus(ctx, session, token);
    await scheduleEnd(ctx, session, token);
    await updatePinned(ctx, session, token);
    await scheduleDisplayRefresh(ctx, session, token);
    return;
  }
  if (session.mode === "focus") await focusComplete(ctx, session, token);
  else {
    await saveSession(ctx, null, token);
    await updatePinned(ctx, null, token);
    try {
      await ctx.pet.speak(ctx.t("speech.breakOver"));
    } catch {}
  }
}

export async function reconcile(ctx) {
  return lifecycle(ctx, (token) => reconcileImpl(ctx, token));
}

async function readStatusImpl(ctx, token, { showPinned = true, speakWhenIdle = true, recreatePinned = false } = {}) {
  const session = await getSession(ctx);
  if (!isCurrent(ctx, token)) return;
  if (showPinned) {
    if (!active(session) && speakWhenIdle) return ctx.pet.speak(ctx.t("speech.idle"));
    await updatePinned(ctx, session, token, { recreate: recreatePinned });
  }
  return session;
}

async function showStatus(ctx) {
  return enqueue(ctx, async () => readStatusImpl(ctx, stateFor(ctx).token, { recreatePinned: true }));
}

async function assistantStart(ctx, input) {
  return enqueue(ctx, async () => {
    const current = await getSession(ctx);
    const cfg = await config(ctx);
    const defaultMinutes = Math.round(focusMs(cfg) / 60_000);
    const minutes = assistantFocusMinutes(input, defaultMinutes);
    if (minutes === null) return assistantInvalid("invalid_duration", current);
    const token = ++stateFor(ctx).token;
    // Like the pet-menu controls, assistant actions that leave a session
    // running show the timer HUD — it is the user's confirmation that the
    // timer is set. The chat owns the reply, so nothing speaks here.
    const session = await startMode(ctx, "focus", minutes * 60_000, current?.completedFocusCount ?? 0, token);
    return session ? assistantSuccess(session) : assistantInvalid("session_unavailable", current);
  });
}

async function assistantStatus(ctx) {
  return enqueue(ctx, async () => {
    const session = await readStatusImpl(ctx, stateFor(ctx).token, { showPinned: false, speakWhenIdle: false });
    return assistantSuccess(session);
  });
}

async function assistantPauseOrResume(ctx, action) {
  return enqueue(ctx, async () => {
    const current = await getSession(ctx);
    if (!active(current)) return assistantInvalid("no_active_session", current);
    if (action === "pause" && current.pausedRemainingMs) return assistantInvalid("already_paused", current);
    if (action === "resume" && !current.pausedRemainingMs) return assistantInvalid("not_paused", current);
    const token = ++stateFor(ctx).token;
    const result = await changePauseStateImpl(ctx, action, token);
    if (!result || result.kind === "invalid") return assistantInvalid(result?.error ?? "session_unavailable", result?.session);
    return assistantSuccess(result.session);
  });
}

async function assistantEnd(ctx) {
  return enqueue(ctx, async () => {
    const current = await getSession(ctx);
    if (!active(current)) return assistantInvalid("no_active_session", current);
    const token = ++stateFor(ctx).token;
    const ended = await endSessionImpl(ctx, token, { showPinned: false, syncExistingPinned: true });
    return ended ? assistantSuccess(null) : assistantInvalid("session_unavailable", current);
  });
}

async function assistantSkipToBreak(ctx) {
  return enqueue(ctx, async () => {
    const current = await getSession(ctx);
    if (!active(current)) return assistantInvalid("no_active_session", current);
    if (current.mode !== "focus") return assistantInvalid("already_on_break", current);
    const token = ++stateFor(ctx).token;
    const session = await skipToBreakImpl(ctx, token);
    return session ? assistantSuccess(session) : assistantInvalid("session_unavailable", current);
  });
}

async function registerAssistantCapabilities(ctx) {
  const emptySchema = { type: "object", properties: {}, additionalProperties: false };
  await ctx.assistant.registerCapability({
    id: "focus.start",
    label: "Start focus session",
    description: "Start a focus session, optionally specifying duration in minutes.",
    inputSchema: {
      type: "object",
      properties: {
        minutes: {
          type: "integer",
          minimum: MIN_ASSISTANT_FOCUS_MINUTES,
          maximum: MAX_ASSISTANT_FOCUS_MINUTES,
          description: "Optional focus duration in minutes (1-120). Omit to use the configured default length.",
        },
      },
      additionalProperties: false,
    },
  }, (input) => assistantStart(ctx, input));
  await ctx.assistant.registerCapability({
    id: "focus.status",
    label: "Check focus status",
    description: "Read the current focus session status.",
    inputSchema: emptySchema,
  }, () => assistantStatus(ctx));
  await ctx.assistant.registerCapability({
    id: "focus.pause",
    label: "Pause focus session",
    description: "Pause the active focus or break session.",
    inputSchema: emptySchema,
  }, () => assistantPauseOrResume(ctx, "pause"));
  await ctx.assistant.registerCapability({
    id: "focus.resume",
    label: "Resume focus session",
    description: "Resume the paused focus or break session.",
    inputSchema: emptySchema,
  }, () => assistantPauseOrResume(ctx, "resume"));
  await ctx.assistant.registerCapability({
    id: "focus.end",
    label: "End focus session",
    description: "End the active focus or break session.",
    inputSchema: emptySchema,
  }, () => assistantEnd(ctx));
  await ctx.assistant.registerCapability({
    id: "focus.skipBreak",
    label: "Skip to break",
    description: "Skip from the active focus session straight to a break.",
    inputSchema: emptySchema,
  }, () => assistantSkipToBreak(ctx));
}

async function handleAction(ctx, id) {
  if (id === "start-focus") return startFocus(ctx);
  if (id === "pause" || id === "resume") return pauseOrResume(ctx);
  if (id === "end") return endSession(ctx);
  if (id === "skip-break") return skipToBreak(ctx);
}

export function register(OpenPetsPlugin) {
  let context = null;
  OpenPetsPlugin.register({
    async start(ctx) {
      context = ctx;
      await reconcile(ctx);
      await registerAssistantCapabilities(ctx);
      if (ctx.ui?.overview?.onAction) {
        ctx.ui.overview.onAction((actionId) => handleAction(ctx, actionId));
      }
      ctx.config?.onChange?.(() => void enqueue(ctx, async () => {
        const token = stateFor(ctx).token;
        const session = await getSession(ctx);
        await syncOverview(ctx, session, token);
      }));
    },
    async stop() {
      if (context) releaseSessionState(context);
      context = null;
    },
  });
}
