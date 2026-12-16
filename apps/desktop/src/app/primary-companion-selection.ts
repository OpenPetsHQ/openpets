import type { CompanionSnapshot } from "../state/companion-state.js";

type PrimaryCompanionSelectionOptions = {
    readonly getSnapshot: () => CompanionSnapshot;
    readonly getCompanionIdForPet: (petId: string) => string;
    readonly prepare: (companionId: string) => Promise<void>;
    readonly setPrimary: (companionId: string) => CompanionSnapshot;
    readonly setDefaultPet: (petId: string) => Promise<unknown>;
    readonly hold: () => () => void;
};

/** Serializes both primary-selection entry points through preparation and commit. */
export class PrimaryCompanionSelection {
  readonly #options: PrimaryCompanionSelectionOptions;
  #tail: Promise<void> = Promise.resolve();

  constructor(options: PrimaryCompanionSelectionOptions) {
    this.#options = options;
  }

  setPrimary(companionId: string): Promise<CompanionSnapshot> {
    return this.#enqueue(async () => {
      if (!this.#options.getSnapshot().companions.some((companion) => companion.id === companionId)) {
        throw new Error(`Unknown companion: ${companionId}`);
      }
      await this.#options.prepare(companionId);
      return this.#options.setPrimary(companionId);
    });
  }

  setDefaultPet(petId: string): Promise<unknown> {
    return this.#enqueue(async () => {
      const companionId = this.#options.getCompanionIdForPet(petId);
      await this.#options.prepare(companionId);
      return this.#options.setDefaultPet(petId);
    });
  }

  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const release = this.#options.hold();
    const next = this.#tail.then(async () => {
      try {
        return await operation();
      } catch (error) {
        try {
          await this.#options.prepare(this.#options.getSnapshot().primaryCompanionId);
        } catch (recoveryError) {
          throw new AggregateError([error, recoveryError], "Primary companion selection and recovery both failed.");
        }
        throw error;
      } finally {
        release();
      }
    });
    this.#tail = next.then(() => undefined, () => undefined);
    return next;
  }
}
