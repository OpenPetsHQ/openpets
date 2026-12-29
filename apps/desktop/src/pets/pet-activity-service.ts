import type { AvailablePetActivity, PetActivityOrigin } from "./pet-activity-contract.js";
import {
  drawWaitMs,
  idlePacing,
  resolveEnabledPetActivityIds,
  selectIdlePetActivity,
  trickSettleMs,
  variationSettleMs,
  type IdlePacing,
  type WaitRange,
} from "./pet-activity-policy.js";
import type { PetLiveliness } from "../state/app-state-core.js";

export interface PetActivityCarrier {
  readonly id: number;
  readonly petId: string;
  readonly outfitId: string;
  /** Changes whenever the committed artwork or install revision changes. */
  readonly revision: string;
  readonly failureRevision: string;
  readonly activities: readonly AvailablePetActivity[];
  readonly availabilityReason: (origin: PetActivityOrigin) => string | null;
  readonly play: (activity: AvailablePetActivity, generation: number, origin: PetActivityOrigin) => void;
  readonly stop: (activity: AvailablePetActivity, generation: number, origin: PetActivityOrigin) => void;
  readonly variation?: () => void;
}

interface ActiveActivity {
  readonly activity: AvailablePetActivity;
  readonly generation: number;
  readonly deadline: number;
  readonly carrier: PetActivityCarrier;
  readonly origin: PetActivityOrigin;
  started: boolean;
}

interface CarrierEntry {
  carrier: PetActivityCarrier;
  active: ActiveActivity | null;
  /** Start of the current uninterrupted quiet stretch; null while the pet is busy. */
  quietSince: number | null;
  countedUntil: number;
  /**
   * Quiet time left before the next trick or variation. Interruptions pause
   * these instead of restarting them, so a busy pet still gets its turn.
   */
  trickWaitMs: number | null;
  variationWaitMs: number | null;
}

interface PetHistory {
  readonly playedAt: Map<string, number>;
  lastId: string | null;
}

/** Quiet time left after `elapsedMs`; never longer than the current pacing allows. */
function remainingWaitMs(
  current: number | null,
  range: WaitRange,
  elapsedMs: number,
  random: () => number,
): number {
  const wait = current === null ? drawWaitMs(range, random) : Math.min(current, range.maxMs);
  return wait - elapsedMs;
}

/** One scheduler and at most one reservation per pet, independent of artwork format. */
export class PetActivityService {
  private readonly carriers = new Map<number, CarrierEntry>();
  private readonly history = new Map<string, PetHistory>();
  private generation = 0;

  constructor(private readonly options: {
    readonly now: () => number;
    readonly random: () => number;
    readonly enabledIds: (petId: string) => readonly string[] | undefined;
    readonly liveliness: () => PetLiveliness;
    /** Called once when a carrier's activity starts and once when it ends, however it ends. */
    readonly onPlayingChanged: (carrierId: number, playing: boolean) => void;
    readonly onFailure: (petId: string, activityId: string, outfitId: string, revision: string) => void;
  }) {}

  register(carrier: PetActivityCarrier): void {
    const previous = this.carriers.get(carrier.id);
    if (
      previous
      && previous.carrier.petId === carrier.petId
      && previous.carrier.outfitId === carrier.outfitId
      && previous.carrier.revision === carrier.revision
    ) {
      previous.carrier = carrier;
      return;
    }
    if (previous) {
      this.cancel(carrier.id);
    }
    this.carriers.set(carrier.id, {
      carrier,
      active: null,
      quietSince: null,
      countedUntil: 0,
      trickWaitMs: null,
      variationWaitMs: null,
    });
  }

  remove(id: number): void {
    this.cancel(id);
    this.carriers.delete(id);
  }

  forgetPet(petId: string): void {
    for (const [id, entry] of this.carriers) {
      if (entry.carrier.petId === petId) {
        this.remove(id);
      }
    }
    this.history.delete(petId);
  }

  cancel(id: number): void {
    const entry = this.carriers.get(id);
    if (!entry) {
      return;
    }
    const active = entry.active;
    entry.active = null;
    entry.quietSince = null;
    if (active) {
      active.carrier.stop(active.activity, active.generation, active.origin);
      this.options.onPlayingChanged(id, false);
    }
  }

  cancelAll(): void {
    for (const id of this.carriers.keys()) {
      this.cancel(id);
    }
  }

  stop(): void {
    this.cancelAll();
    this.carriers.clear();
    this.history.clear();
  }

  getPlayingActivityId(petId: string): string | null {
    for (const entry of this.carriers.values()) {
      if (entry.carrier.petId === petId && entry.active) {
        return entry.active.activity.id;
      }
    }
    return null;
  }

  isCurrent(id: number, generation: number, activityId?: string): boolean {
    const active = this.carriers.get(id)?.active;
    return active?.generation === generation && (activityId === undefined || active.activity.id === activityId);
  }

  getOrigin(id: number, generation: number): PetActivityOrigin | null {
    const active = this.carriers.get(id)?.active;
    return active?.generation === generation ? active.origin : null;
  }

  cancelAutomatic(id: number): void {
    if (this.carriers.get(id)?.active?.origin === "automatic") this.cancel(id);
  }

  getAvailabilityReason(petId: string, windowId?: number): string | null {
    const entries = [...this.carriers.values()].filter((entry) => {
      return entry.carrier.petId === petId && (windowId === undefined || entry.carrier.id === windowId);
    });
    if (entries.length === 0) {
      return "Show this pet on the desktop to play an activity.";
    }
    if (this.getPlayingActivityId(petId)) {
      return "An activity is already playing.";
    }
    const reasons = entries.map((entry) => entry.carrier.availabilityReason("user"));
    return reasons.some((reason) => reason === null) ? null : reasons[0] ?? null;
  }

  play(petId: string, activityId: string, windowId: number): void {
    const reason = this.getAvailabilityReason(petId, windowId);
    if (reason) {
      throw new Error(reason);
    }
    const entry = this.carriers.get(windowId);
    const activity = entry?.carrier.activities.find((candidate) => candidate.id === activityId);
    if (!entry || entry.carrier.petId !== petId || !activity) {
      throw new Error("This activity is unavailable for the current outfit.");
    }
    this.start(entry, activity, "user");
  }

  result(id: number, generation: number, activityId: string, outcome: "started" | "completed" | "cancelled" | "failed"): void {
    const entry = this.carriers.get(id);
    const active = entry?.active;
    if (!entry || !active || active.generation !== generation || active.activity.id !== activityId) {
      return;
    }
    if (outcome === "started") {
      if (active.started) {
        return;
      }
      active.started = true;
      const history = this.getHistory(active.carrier.petId);
      history.lastId = activityId;
      history.playedAt.set(activityId, this.options.now());
      return;
    }
    entry.active = null;
    this.options.onPlayingChanged(id, false);
    if (outcome === "failed") {
      this.fail(active);
    }
  }

  tick(): void {
    const now = this.options.now();
    const pacing = idlePacing[this.options.liveliness()];
    for (const entry of this.carriers.values()) {
      if (entry.carrier.availabilityReason(entry.active?.origin ?? "automatic")) {
        this.cancel(entry.carrier.id);
        continue;
      }
      if (entry.active) {
        if (now >= entry.active.deadline) {
          const active = entry.active;
          this.cancel(entry.carrier.id);
          this.fail(active);
        }
        continue;
      }
      if (this.getPlayingActivityId(entry.carrier.petId)) {
        entry.quietSince = null;
        continue;
      }
      const quietMs = this.countQuietTime(entry, pacing, now);
      if (entry.trickWaitMs !== null && entry.trickWaitMs <= 0 && quietMs >= trickSettleMs) {
        const activity = this.selectTrick(entry.carrier, pacing, now);
        if (activity) {
          this.start(entry, activity, "automatic");
          continue;
        }
        entry.trickWaitMs = drawWaitMs(pacing.trickWait, this.options.random);
      }
      if (
        entry.carrier.variation
        && entry.variationWaitMs !== null
        && entry.variationWaitMs <= 0
        && quietMs >= variationSettleMs
      ) {
        entry.variationWaitMs = drawWaitMs(pacing.variationWait, this.options.random);
        entry.carrier.variation();
      }
    }
  }

  /** Advances both waits and returns how long the pet has been undisturbed. */
  private countQuietTime(entry: CarrierEntry, pacing: IdlePacing, now: number): number {
    if (entry.quietSince === null) {
      entry.quietSince = now;
      entry.countedUntil = now;
    }
    const elapsedMs = Math.max(0, now - entry.countedUntil);
    entry.countedUntil = now;
    const { random } = this.options;
    entry.trickWaitMs = remainingWaitMs(entry.trickWaitMs, pacing.trickWait, elapsedMs, random);
    entry.variationWaitMs = remainingWaitMs(entry.variationWaitMs, pacing.variationWait, elapsedMs, random);
    return now - entry.quietSince;
  }

  private selectTrick(carrier: PetActivityCarrier, pacing: IdlePacing, now: number): AvailablePetActivity | null {
    const history = this.getHistory(carrier.petId);
    const enabledIds = resolveEnabledPetActivityIds(carrier.activities, this.options.enabledIds(carrier.petId));
    return selectIdlePetActivity(
      carrier.activities,
      enabledIds,
      history.playedAt,
      history.lastId,
      pacing.trickCooldownMs,
      now,
      this.options.random,
    );
  }

  private getHistory(petId: string): PetHistory {
    let history = this.history.get(petId);
    if (!history) {
      history = { playedAt: new Map(), lastId: null };
      this.history.set(petId, history);
    }
    return history;
  }

  private fail(active: ActiveActivity): void {
    for (const entry of this.carriers.values()) {
      if (
        entry.carrier.petId === active.carrier.petId
        && entry.carrier.outfitId === active.carrier.outfitId
        && entry.carrier.failureRevision === active.carrier.failureRevision
      ) {
        entry.carrier = {
          ...entry.carrier,
          activities: entry.carrier.activities.filter((activity) => activity.id !== active.activity.id),
        };
      }
    }
    this.options.onFailure(active.carrier.petId, active.activity.id, active.carrier.outfitId, active.carrier.failureRevision);
  }

  private start(entry: CarrierEntry, activity: AvailablePetActivity, origin: PetActivityOrigin): void {
    const generation = ++this.generation;
    entry.active = {
      activity,
      generation,
      deadline: this.options.now() + activity.durationMs + 5_000,
      carrier: entry.carrier,
      origin,
      started: false,
    };
    entry.quietSince = null;
    entry.trickWaitMs = null;
    entry.variationWaitMs = null;
    this.options.onPlayingChanged(entry.carrier.id, true);
    entry.carrier.play(activity, generation, origin);
  }
}
