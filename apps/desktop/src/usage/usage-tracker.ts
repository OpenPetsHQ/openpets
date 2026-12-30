import type { AtomicJsonStore } from "../shared/atomic-json-store.js";
import {
  awardUsageBadges,
  closestPetId,
  localDayKey,
  markCelebrated,
  noteAgentDay,
  noteFocusHistory,
  noteOutfit,
  notePetDay,
  noteWaterHistory,
  petDaysOf,
  usageCounts,
  usageFamilyOf,
  type UsageProgress,
  type UsageState,
} from "./usage-badges-core.js";

/**
 * Owns the usage counts behind the "Together" line and the usage badges: looks
 * around once a minute, saves what changed, and lets a pet celebrate new badges.
 */

const checkEveryMs = 60_000;
/** A pet left alone on the screen is not company, so its day only counts with someone at the computer. */
const presentWithinSeconds = 5 * 60;

export interface PetOnDesktop {
  readonly petId: string;
  /** What it wears, or null for its normal look. */
  readonly outfitId: string | null;
}

export interface UsageTrackerOptions {
  readonly store: AtomicJsonStore<UsageState>;
  readonly now: () => Date;
  readonly getIdleSeconds: () => number;
  readonly listPetsOnDesktop: () => readonly PetOnDesktop[];
  /** Focus Buddy's saved history; undefined when there is none. */
  readonly readFocusHistory: () => unknown;
  /** Water Reminder's saved drinks and the user's daily goal. */
  readonly readWaterHistory: () => { readonly drinksByDay: unknown; readonly goal: number };
  /** Returns false when no pet could show it now; it is tried again later. */
  readonly celebrate: (badgeId: string, petId: string | null) => boolean;
  readonly log: (level: "info" | "warn", message: string, fields: Record<string, unknown>) => void;
}

export interface UsageTracker {
  start(): void;
  stop(): void;
  /** One look around. Scheduled by `start`; exposed for deterministic tests. */
  check(): void;
  /** A coding agent just spoke or reacted through a pet. */
  noteAgentActivity(): void;
  getProgress(): UsageProgress;
}

export function createUsageTracker(options: UsageTrackerOptions): UsageTracker {
  let timer: ReturnType<typeof setInterval> | null = null;

  function save(previous: UsageState, next: UsageState): UsageState {
    const awarded = awardUsageBadges(next, options.now().getTime());
    if (awarded === previous) return previous;
    if (awarded !== next) {
      const badgeIds = Object.keys(awarded.earned).filter((id) => !Object.hasOwn(previous.earned, id));
      options.log("info", "usage badges earned", { badgeIds });
    }
    return options.store.write(awarded);
  }

  function lookAround(state: UsageState): UsageState {
    let next = state;
    if (options.getIdleSeconds() < presentWithinSeconds) {
      const today = localDayKey(options.now());
      for (const pet of options.listPetsOnDesktop()) {
        next = notePetDay(next, pet.petId, today);
        if (pet.outfitId) next = noteOutfit(next, pet.petId, pet.outfitId);
      }
    }
    next = noteFocusHistory(next, options.readFocusHistory());
    const water = options.readWaterHistory();
    return noteWaterHistory(next, water.drinksByDay, water.goal);
  }

  function celebrateNext(state: UsageState): void {
    const badgeId = state.uncelebrated[0];
    if (!badgeId || options.getIdleSeconds() >= presentWithinSeconds) return;
    const petId = usageFamilyOf(badgeId) === "together" ? closestPetId(state) : null;
    if (options.celebrate(badgeId, petId)) options.store.write(markCelebrated(state, badgeId));
  }

  function check(): void {
    try {
      const state = options.store.read();
      celebrateNext(save(state, lookAround(state)));
    } catch (error) {
      options.log("warn", "usage check failed", { error: error instanceof Error ? error.message : String(error) });
    }
  }

  return {
    start() {
      if (timer) return;
      timer = setInterval(check, checkEveryMs);
      timer.unref?.();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
    check,
    noteAgentActivity() {
      const state = options.store.read();
      save(state, noteAgentDay(state, localDayKey(options.now())));
    },
    getProgress() {
      const state = options.store.read();
      return { petDays: petDaysOf(state), counts: usageCounts(state), earned: state.earned };
    },
  };
}
