import type { CompanionStateHandle } from "@open-pets/plugin-sdk/companion";

/**
 * Lets pets doze off while nobody is at the computer and wakes them when the
 * user returns. Sleeping is an ordinary `resting` claim, so plugins and agents
 * keep their usual say over the body.
 */

/** Matches the promise in Settings: about ten minutes without mouse or keyboard. */
export const petSleepAfterIdleSeconds = 10 * 60;
const awakeCheckMs = 15_000;
/** Waking has to feel immediate, so sleeping pets are checked far more often. */
const asleepCheckMs = 1_000;
/** Input within this window means the user is at the computer right now. */
const presentWithinSeconds = 30;

export interface SleepyPet {
  readonly id: string;
  /** `free` may fall asleep, `resting` already sleeps, `busy` has a reason to stay awake. */
  readonly restState: () => "free" | "resting" | "busy";
  readonly fallAsleep: () => Promise<CompanionStateHandle>;
  /** The user came back to a sleeping pet. */
  readonly welcomeBack: () => void;
  readonly noteUserPresence: (present: boolean) => void;
}

export interface PetAutoSleepOptions {
  readonly isEnabled: () => boolean;
  readonly getIdleSeconds: () => number;
  readonly listPets: () => readonly SleepyPet[];
  readonly setTimeout: (callback: () => void, delayMs: number) => unknown;
  readonly clearTimeout: (timer: unknown) => void;
  readonly log: (message: string, fields: Record<string, unknown>) => void;
}

export interface PetAutoSleep {
  start(): void;
  stop(): Promise<void>;
  /** One pass over all pets. Scheduled by `start`; exposed for deterministic tests. */
  check(): Promise<void>;
}

export function createPetAutoSleep(options: PetAutoSleepOptions): PetAutoSleep {
  const sleeping = new Map<string, CompanionStateHandle>();
  let timer: unknown = null;
  let running = false;

  async function wake(pet: SleepyPet | null, id: string, reason: string): Promise<void> {
    const handle = sleeping.get(id);
    sleeping.delete(id);
    await handle?.release();
    options.log("pet woke up", { petId: id, reason });
    if (pet && reason === "user-returned") pet.welcomeBack();
  }

  async function doze(pet: SleepyPet): Promise<void> {
    try {
      sleeping.set(pet.id, await pet.fallAsleep());
      options.log("pet fell asleep", { petId: pet.id });
    } catch (error) {
      // The carrier can disappear between the check and the claim; try again next pass.
      options.log("pet could not fall asleep", { petId: pet.id, error: error instanceof Error ? error.message : String(error) });
    }
  }

  /**
   * The pet does not look asleep although it should be. Its claim is either only
   * waiting for a running action to end, or gone with a changed outfit or a
   * hidden window. Claiming twice would leave one behind when the pet wakes.
   */
  async function keepAsleep(pet: SleepyPet, handle: CompanionStateHandle): Promise<void> {
    try {
      await handle.update("resting");
    } catch {
      // Only a claim that no longer exists rejects an update.
      sleeping.delete(pet.id);
      await doze(pet);
    }
  }

  async function checkPet(pet: SleepyPet, away: boolean): Promise<void> {
    const rest = pet.restState();
    const handle = sleeping.get(pet.id);
    if (handle) {
      if (!options.isEnabled()) await wake(pet, pet.id, "turned-off");
      else if (!away) await wake(pet, pet.id, "user-returned");
      else if (rest === "busy") await wake(pet, pet.id, "busy");
      else if (rest === "free") await keepAsleep(pet, handle);
      return;
    }
    if (away && rest === "free") await doze(pet);
  }

  async function check(): Promise<void> {
    const pets = options.listPets();
    const idleSeconds = options.getIdleSeconds();
    const away = options.isEnabled() && idleSeconds >= petSleepAfterIdleSeconds;
    for (const id of [...sleeping.keys()]) {
      if (!pets.some((pet) => pet.id === id)) await wake(null, id, "pet-gone");
    }
    for (const pet of pets) {
      pet.noteUserPresence(idleSeconds < presentWithinSeconds);
      await checkPet(pet, away);
    }
  }

  function schedule(): void {
    timer = options.setTimeout(() => {
      void check()
        .catch((error: unknown) => {
          options.log("sleep check failed", { error: error instanceof Error ? error.message : String(error) });
        })
        .finally(() => {
          if (running) schedule();
        });
    }, sleeping.size > 0 ? asleepCheckMs : awakeCheckMs);
  }

  return {
    start() {
      if (running) return;
      running = true;
      schedule();
    },
    async stop() {
      running = false;
      if (timer !== null) options.clearTimeout(timer);
      timer = null;
      for (const id of [...sleeping.keys()]) await wake(null, id, "stopped");
    },
    check,
  };
}
