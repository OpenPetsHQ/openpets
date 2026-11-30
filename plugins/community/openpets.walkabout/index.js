// Walkabout (openpets.walkabout) — makes your pet roam the screen with style.
// Supports three modes: wander, follow-cursor, patrol.
/// <reference types="@open-pets/plugin-sdk" />

// ── Constants ─────────────────────────────────────────────────────────────────

export const SCHEDULE_ID = "walkabout-tick";
export const STATUS_ACTIVE = "walkabout";
export const CONFIG_KEY = "config";
export const COMPANION_COMMAND_ID = "walkabout.companion-toggle";
const enabledCompanionsStorageKey = "enabled-companions";
const legacyDisabledPetsStorageKey = "disabled-pinned-pets";
const dragResumeDelayMs = 1000;

/** Duration multipliers per speed setting (ms per move). */
export const SPEED_DURATION = {
  slow: 1800,
  normal: 1100,
  brisk: 600,
};

/** Wander distance per move step (px) — work-area clamped by host. */
export const WANDER_DISTANCE = 120;

/** Patrol uses fixed x-steps; y is kept from current position. */
export const PATROL_STEP_X = 220;

// ── Config helpers ─────────────────────────────────────────────────────────────

/**
 * @param {string|undefined} value
 * @returns {"wander"|"follow-cursor"|"patrol"}
 */
export function normalizeMode(value) {
  const valid = ["wander", "follow-cursor", "patrol"];
  return valid.includes(value) ? value : "wander";
}

/**
 * @param {string|undefined} value
 * @returns {"slow"|"normal"|"brisk"}
 */
export function normalizeSpeed(value) {
  const valid = ["slow", "normal", "brisk"];
  return valid.includes(value) ? value : "slow";
}

/**
 * @param {string|number|undefined} value
 * @returns {number} interval in ms
 */
export function normalizeInterval(value) {
  const n = Number(value);
  if (Number.isFinite(n) && n >= 1 && n <= 120) return Math.floor(n) * 1000;
  return 10000;
}

/**
 * @param {unknown} raw
 * @returns {{ mode: string, speed: string, intervalMs: number, pauseWhenBusy: boolean }}
 */
export function cleanConfig(raw) {
  const c = raw && typeof raw === "object" ? raw : {};
  return {
    mode: normalizeMode(c.mode),
    speed: normalizeSpeed(c.speed),
    intervalMs: normalizeInterval(c.interval ?? 10),
    pauseWhenBusy: c.pauseWhenBusy !== false,
  };
}

// ── Patrol helpers ─────────────────────────────────────────────────────────────

/**
 * Computes the next patrol target given current position.
 * Alternates left and right by PATROL_STEP_X.
 *
 * @param {{ x: number, y: number }} position
 * @param {boolean} goingRight
 * @returns {{ target: { x: number, y: number }, nextDirection: boolean }}
 */
export function nextPatrolTarget(position, goingRight) {
  const dx = goingRight ? PATROL_STEP_X : -PATROL_STEP_X;
  return {
    target: { x: position.x + dx, y: position.y },
    nextDirection: !goingRight,
  };
}

// ── Mode runners ───────────────────────────────────────────────────────────────

function getPetHandle(ctx, petId) {
  return ctx.pets.get(petId);
}

/**
 * Starts wander mode. Returns a stop function.
 * @param {import("@open-pets/plugin-sdk").OpenPetsContext} ctx
 * @param {ReturnType<typeof cleanConfig>} cfg
 * @param {string} petId
 * @returns {() => void}
 */
export function startWander(ctx, cfg, petId) {
  const pet = getPetHandle(ctx, petId);
  let active = true;
  let busy = false;

  async function step() {
    if (!active || busy) return;
    busy = true;
    try {
      await pet.wander({
        distance: WANDER_DISTANCE,
        durationMs: SPEED_DURATION[cfg.speed],
      });
    } catch (err) {
      ctx.log.warn("wander step failed", err?.message);
    } finally {
      busy = false;
    }
  }

  // Initial step after a short delay so the plugin feels alive immediately.
  const initialTimer = setTimeout(() => { void step(); }, 400);
  const intervalId = setInterval(() => { void step(); }, cfg.intervalMs);

  return function stop() {
    active = false;
    clearTimeout(initialTimer);
    clearInterval(intervalId);
  };
}

/**
 * Starts follow-cursor mode. Returns a stop function.
 * @param {import("@open-pets/plugin-sdk").OpenPetsContext} ctx
 * @param {ReturnType<typeof cleanConfig>} cfg
 * @param {string} petId
 * @returns {() => void}
 */
export function startFollowCursor(ctx, cfg, petId) {
  const pet = getPetHandle(ctx, petId);
  // Lag 0 = instant (brisk), 0.85 = slow trail, 0.7 = normal.
  const lagBySpeed = { slow: 0.88, normal: 0.72, brisk: 0.45 };
  const lag = lagBySpeed[cfg.speed];

  let stopped = false;
  pet.followCursor({ enabled: true, lag }).catch((err) => {
    if (!stopped) ctx.log.warn("followCursor failed", err?.message);
  });

  return function stop() {
    stopped = true;
    pet.followCursor({ enabled: false }).catch(() => {});
  };
}

/**
 * Starts patrol mode. Returns a stop function.
 * @param {import("@open-pets/plugin-sdk").OpenPetsContext} ctx
 * @param {ReturnType<typeof cleanConfig>} cfg
 * @param {string} petId
 * @returns {() => void}
 */
export function startPatrol(ctx, cfg, petId) {
  const pet = getPetHandle(ctx, petId);
  let active = true;
  let busy = false;
  let goingRight = true;

  async function step() {
    if (!active || busy) return;
    busy = true;
    try {
      const state = await pet.getState();
      const { target, nextDirection } = nextPatrolTarget(state.position, goingRight);
      goingRight = nextDirection;
      await pet.moveTo(target, { durationMs: SPEED_DURATION[cfg.speed], easing: "ease-in-out" });
    } catch (err) {
      ctx.log.warn("patrol step failed", err?.message);
    } finally {
      busy = false;
    }
  }

  const initialTimer = setTimeout(() => { void step(); }, 300);
  const intervalId = setInterval(() => { void step(); }, cfg.intervalMs);

  return function stop() {
    active = false;
    clearTimeout(initialTimer);
    clearInterval(intervalId);
  };
}

// ── Mode factory ───────────────────────────────────────────────────────────────

/**
 * Starts the appropriate mode and returns its stop function.
 * @param {import("@open-pets/plugin-sdk").OpenPetsContext} ctx
 * @param {ReturnType<typeof cleanConfig>} cfg
 * @param {string} petId
 * @returns {() => void}
 */
function startModeRunner(ctx, cfg, petId) {
  switch (cfg.mode) {
    case "follow-cursor": return startFollowCursor(ctx, cfg, petId);
    case "patrol":        return startPatrol(ctx, cfg, petId);
    default:              return startWander(ctx, cfg, petId);
  }
}

export function startMode(ctx, cfg, petId) {
  return startModeRunner(ctx, cfg, petId);
}

function createPetRunner(ctx, petId, cfg, onResume) {
  const pet = getPetHandle(ctx, petId);
  let active = true;
  let activityResumeTimer = null;
  let dragResumeTimer = null;
  let activityResumeGeneration = 0;
  let modeStopped = false;
  const pauseReasons = new Set();
  let stopMode = startMode(ctx, cfg, petId);

  function stopModeIfRunning() {
    if (modeStopped) return Promise.resolve();
    stopMode();
    modeStopped = true;
    return pet.cancelMove().catch(() => {});
  }

  function resumeIfUnpaused() {
    if (!active || pauseReasons.size > 0 || !modeStopped) return;
    stopMode = startMode(ctx, cfg, petId);
    modeStopped = false;
    onResume();
  }

  return {
    pause() {
      if (!active) return Promise.resolve();
      pauseReasons.add("activity");
      const canceledMove = stopModeIfRunning();
      const generation = ++activityResumeGeneration;
      clearTimeout(activityResumeTimer);
      activityResumeTimer = setTimeout(() => {
        if (!active || generation !== activityResumeGeneration) return;
        activityResumeTimer = null;
        pauseReasons.delete("activity");
        resumeIfUnpaused();
      }, cfg.intervalMs * 2);
      return canceledMove;
    },
    pauseForDrag() {
      if (!active) return Promise.resolve();
      clearTimeout(dragResumeTimer);
      dragResumeTimer = null;
      pauseReasons.add("drag");
      return stopModeIfRunning();
    },
    resumeAfterDrag() {
      if (!active || !pauseReasons.delete("drag")) return;
      dragResumeTimer = setTimeout(() => {
        dragResumeTimer = null;
        resumeIfUnpaused();
      }, dragResumeDelayMs);
    },
    stop() {
      if (!active) return Promise.resolve();
      active = false;
      activityResumeGeneration += 1;
      clearTimeout(activityResumeTimer);
      activityResumeTimer = null;
      clearTimeout(dragResumeTimer);
      dragResumeTimer = null;
      pauseReasons.clear();
      return stopModeIfRunning();
    },
  };
}

// ── Plugin entry ───────────────────────────────────────────────────────────────

/**
 * Plugin registration (called by the OpenPets runtime).
 * @param {import("@open-pets/plugin-sdk").OpenPetsPluginEntry} OpenPetsPlugin
 */
export function register(OpenPetsPlugin) {
  let cleanup = async () => {};

  OpenPetsPlugin.register({
    async start(ctx) {
      await cleanup();
      let active = true;
      let cfg = cleanConfig({});
      const enabledCompanions = new Set();
      const draggingPets = new Set();
      const runners = new Map();
      const movementOwners = new Map();
      const ownershipOperations = new Map();
      let currentPets = [];
      let commandRefresh = Promise.resolve();
      let configChanges = Promise.resolve();
      let configRevision = 0;
      let legacyDisabledPets = null;
      let unsubPets = () => {};
      let unsubConfig = () => {};
      let unsubActivity = () => {};
      let unsubDragStart = () => {};
      let unsubDragEnd = () => {};

      function setCurrentPets(pets) {
        const unique = new Map();
        for (const pet of pets) {
          if (typeof pet?.companionId !== "string" || unique.has(pet.companionId)) continue;
          unique.set(pet.companionId, pet);
        }
        currentPets = [...unique.values()];
      }

      cleanup = async function stopWalkabout() {
        if (!active) return;
        active = false;
        const cancelMoves = [...runners.values()].map((runner) => runner.stop());
        runners.clear();
        draggingPets.clear();
        const releaseOwners = [...movementOwners.entries()].map(([petId, pet]) => {
          movementOwners.delete(petId);
          return setMovementOwnership(petId, pet, false).catch(() => undefined);
        });
        unsubPets();
        unsubConfig();
        unsubActivity();
        unsubDragStart();
        unsubDragEnd();
        await Promise.all([...releaseOwners, ...cancelMoves]);
        await configChanges.catch(() => undefined);
        await commandRefresh.catch(() => undefined);
        await ctx.commands.unregister(COMPANION_COMMAND_ID).catch(() => {});
        await ctx.status.clear().catch(() => {});
      };

      function setMovementOwnership(petId, pet, owned) {
        const previous = ownershipOperations.get(petId) ?? Promise.resolve();
        const operation = previous.catch(() => undefined).then(() => pet.setAutomaticMovement(owned));
        ownershipOperations.set(petId, operation);
        return operation;
      }

      cfg = cleanConfig(await ctx.config.get());
      if (!active) return;

      try {
        const storedEnabled = await ctx.storage.get(enabledCompanionsStorageKey);
        if (Array.isArray(storedEnabled)) {
          for (const id of storedEnabled) {
            if (typeof id === "string") enabledCompanions.add(id);
          }
        } else {
          const legacy = await ctx.storage.get(legacyDisabledPetsStorageKey);
          if (Array.isArray(legacy)) legacyDisabledPets = new Set(legacy.filter((id) => typeof id === "string"));
        }
      } catch (err) {
        ctx.log.warn("could not load per-pet movement preferences", err?.message);
      }
      if (!active) return;

      function reconcileRunners() {
        const controllable = currentPets.filter((pet) => pet.visible && enabledCompanions.has(pet.companionId));
        const desiredIds = new Set(controllable.map((pet) => pet.companionId));
        for (const [petId, handle] of movementOwners) {
          if (desiredIds.has(petId)) continue;
          movementOwners.delete(petId);
          void setMovementOwnership(petId, handle, false).catch(() => undefined);
        }
        for (const petId of draggingPets) {
          if (!desiredIds.has(petId)) draggingPets.delete(petId);
        }
        // Drag ownership lasts while Walkabout controls the pet, even when its
        // individual wander timer is paused, so repositioning never becomes a fling.
        for (const pet of controllable) {
          if (movementOwners.has(pet.companionId)) continue;
          const petHandle = getPetHandle(ctx, pet.companionId);
          movementOwners.set(pet.companionId, petHandle);
          void setMovementOwnership(pet.companionId, petHandle, true).catch((err) => {
            if (movementOwners.get(pet.companionId) === petHandle) movementOwners.delete(pet.companionId);
            ctx.log.warn("could not register automatic movement", err?.message);
          });
        }
        for (const [petId, runner] of runners) {
          if (!desiredIds.has(petId)) {
            void runner.stop();
            runners.delete(petId);
          }
        }
        for (const pet of controllable) {
          if (runners.has(pet.companionId)) continue;
          let runner;
          runner = createPetRunner(ctx, pet.companionId, cfg, () => {
            if (!active || runners.get(pet.companionId) !== runner) return;
            ctx.status.set({ text: ctx.t("status.active", { mode: cfg.mode }), tone: "info" }).catch(() => {});
          });
          runners.set(pet.companionId, runner);
          if (draggingPets.has(pet.companionId)) void runner.pauseForDrag();
        }
      }

      function refreshCompanionCommand() {
        commandRefresh = commandRefresh.catch(() => undefined).then(async () => {
          if (!active) return;
          const companions = currentPets.filter((pet) => pet.visible);
          if (companions.length === 0) {
            await ctx.commands.unregister(COMPANION_COMMAND_ID);
            return;
          }

          const enabledPet = companions.find((pet) => enabledCompanions.has(pet.companionId));
          const options = companions.map((pet) => {
            const name = pet.name.length > 60 ? `${pet.name.slice(0, 57)}…` : pet.name;
            const label = ctx.t(enabledCompanions.has(pet.companionId) ? "command.pet.moving" : "command.pet.paused", { name });
            return { label, value: pet.companionId };
          });
          await ctx.commands.register({
            id: COMPANION_COMMAND_ID,
            title: ctx.t("command.toggle.title"),
            description: ctx.t("command.toggle.description"),
            form: {
              fields: [{
                id: "petId",
                type: "select",
                label: ctx.t("command.toggle.field"),
                default: enabledPet?.companionId ?? companions[0].companionId,
                options,
              }],
              submitLabel: ctx.t("command.toggle.submit"),
            },
          }, async (values = {}) => {
            if (!active) return;
            const selectedId = typeof values.petId === "string" ? values.petId : "";
            const selectedPet = currentPets.find((pet) => pet.companionId === selectedId && pet.visible);
            if (!selectedPet) return;
            if (enabledCompanions.has(selectedId)) enabledCompanions.delete(selectedId);
            else enabledCompanions.add(selectedId);
            reconcileRunners();
            await ctx.status.set({ text: ctx.t(runners.size ? "status.active" : "status.paused", { mode: cfg.mode }), tone: "info" });
            try {
              await ctx.storage.set(enabledCompanionsStorageKey, [...enabledCompanions]);
            } catch (err) {
              ctx.log.warn("could not save per-pet movement preferences", err?.message);
            }
            await refreshCompanionCommand();
          });
        }).catch((err) => {
          ctx.log.warn("companion movement command update failed", err?.message);
        });
        return commandRefresh;
      }

      // Startup remains quiet until at least one companion has opted in.
      await ctx.status.set({ text: ctx.t(enabledCompanions.size ? "status.active" : "status.paused", { mode: cfg.mode }), tone: "info" });
      if (!active) return;

      let petListRevision = 0;
      unsubPets = ctx.pets.onChange((pets) => {
        if (!active) return;
        petListRevision += 1;
        setCurrentPets(pets);
        if (legacyDisabledPets === null) reconcileRunners();
        void refreshCompanionCommand();
      });
      const initialRevision = petListRevision;
      const initialPets = await ctx.pets.list();
      if (!active) return;
      if (petListRevision === initialRevision) {
        setCurrentPets(initialPets);
      }
      if (legacyDisabledPets !== null) {
        for (const pet of currentPets) {
          if (!legacyDisabledPets.has(`pinned:${pet.petId}`)) enabledCompanions.add(pet.companionId);
        }
        await ctx.storage.set(enabledCompanionsStorageKey, [...enabledCompanions]);
        legacyDisabledPets = null;
      }
      reconcileRunners();
      await ctx.status.set({ text: ctx.t(runners.size ? "status.active" : "status.paused", { mode: cfg.mode }), tone: "info" });
      await refreshCompanionCommand();
      if (!active) return;

      // React to config changes — tear down old mode, spin up new one.
      unsubConfig = ctx.config.onChange((newRaw) => {
        const revision = ++configRevision;
        cfg = cleanConfig(newRaw);
        configChanges = configChanges.catch(() => undefined).then(async () => {
          if (!active || revision !== configRevision) return;
          const previousRunners = [...runners.values()];
          runners.clear();
          await Promise.all(previousRunners.map((runner) => runner.stop()));
          if (!active || revision !== configRevision) return;
          reconcileRunners();
          await ctx.status.set({ text: ctx.t(runners.size ? "status.active" : "status.paused", { mode: cfg.mode }), tone: "info" });
        });
        return configChanges;
      });

      // A busy pulse pauses only the companion identified by the event.
      unsubActivity = ctx.events.on("agent:activity", async (event) => {
        if (!cfg.pauseWhenBusy) return;
        if (event?.active !== true) return;                    // only react to activity pulses
        const pet = currentPets.find((candidate) => candidate.companionId === event.petId);
        const runner = pet && runners.get(pet.companionId);
        if (!runner) return;
        await runner.pause();
        await ctx.status.set({ text: ctx.t("status.paused"), tone: "warning" });
      });

      // A manual reposition owns the window until dragEnd. Pausing just this
      // pet's runner prevents a new move during the drag or immediately after it.
      unsubDragStart = ctx.events.on("pet:dragStart", (event) => {
        if (typeof event?.petId !== "string") return;
        const draggedPet = currentPets.find((pet) => pet.companionId === event.petId);
        if (!draggedPet) return;
        draggingPets.add(draggedPet.companionId);
        void runners.get(draggedPet.companionId)?.pauseForDrag();
      });
      unsubDragEnd = ctx.events.on("pet:dragEnd", (event) => {
        if (typeof event?.petId !== "string") return;
        const pet = currentPets.find((candidate) => candidate.companionId === event.petId);
        if (!pet) return;
        draggingPets.delete(pet.companionId);
        runners.get(pet.companionId)?.resumeAfterDrag();
      });

    },
    async stop() {
      await cleanup();
      cleanup = async () => {};
    },
  });
}
