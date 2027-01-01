import type { PetClockworkState } from "../../pets/pet-clockwork-types.js";

/** What the playing clip means to his spring. */
export interface ClockworkClip {
  /** He just hangs around: the only time he may run down. */
  readonly resting: boolean;
  /** This clip winds him, such as being petted. */
  readonly winds: boolean;
  /** Asleep, which costs no spring. */
  readonly calm: boolean;
  readonly held: boolean;
}

export interface PetClockwork {
  advance(milliseconds: number, clip: ClockworkClip): void;
  windUp(): void;
  windDown(): void;
  /** Ends any winding or running down at once, for a pet that is not moving. */
  settle(clip: ClockworkClip): void;
  /** How much spring is left, from 0 to 1. */
  level(): number;
  /** What he does instead of the playing clip, or null when the clip goes ahead. */
  pose(clip: ClockworkClip): { readonly animation: string; readonly time: number } | null;
}

const windDownAnimation = "wind-down";
const woundDownAnimation = "wound-down";
const windUpAnimation = "wind-up";
export const clockworkAnimations = [windDownAnimation, woundDownAnimation, windUpAnimation] as const;

/** Long enough to be company for an hour of work, short enough that you meet again. */
export const springLastsMs = 50 * 60_000;
/** Petting turns his key, so this much of it fills an empty spring. */
const pettingFillsMs = 6_000;
/** When the five turns of the key happen in the wind-up animation. */
const turningMs = { from: 150, to: 1650 };

type Phase = "running" | "stopping" | "stopped" | "winding";

/**
 * His spring. It lives with the pet on screen and nowhere else: a pet that
 * appears is always fully wound, and nothing he is asked to do ever fails
 * because he ran down.
 */
export function createPetClockwork(options: {
  readonly durationMs: (animation: string) => number;
  /** Called on every change. A new spring is running and does not say so. */
  readonly onStateChanged: (state: PetClockworkState) => void;
}): PetClockwork {
  let phase: Phase = "running";
  let phaseMs = 0;
  let level = 1;
  let filledFrom = 0;

  function enter(next: Phase): void {
    const wasStopped = phase === "stopping" || phase === "stopped";
    const isStopped = next === "stopping" || next === "stopped";
    phase = next;
    phaseMs = 0;
    if (wasStopped !== isStopped) options.onStateChanged(isStopped ? "stopped" : "running");
  }

  function windUp(): void {
    if (phase === "winding") return;
    filledFrom = level;
    enter("winding");
  }

  return {
    windUp,
    windDown() {
      if (phase === "running") level = 0;
    },
    settle(clip) {
      if (phase === "winding") {
        level = 1;
        enter("running");
      }
      if (phase === "running" && level === 0 && clip.resting) enter("stopping");
      if (phase === "stopping") enter("stopped");
    },
    level: () => level,
    advance(milliseconds, clip) {
      if (phase === "running") {
        if (clip.winds) level = Math.min(1, level + milliseconds / pettingFillsMs);
        else if (!clip.calm) level = Math.max(0, level - milliseconds / springLastsMs);
        if (level === 0 && clip.resting) enter("stopping");
        return;
      }
      if (phase === "winding") {
        phaseMs += milliseconds;
        const turned = Math.min(1, Math.max(0, (phaseMs - turningMs.from) / (turningMs.to - turningMs.from)));
        level = filledFrom + (1 - filledFrom) * turned;
        if (phaseMs >= options.durationMs(windUpAnimation)) enter("running");
        return;
      }
      if (clip.winds) {
        windUp();
        return;
      }
      // Whatever else he is asked to do comes first; he runs down where he left off.
      if (!clip.resting) return;
      phaseMs += milliseconds;
      if (phase === "stopping" && phaseMs >= options.durationMs(windDownAnimation)) enter("stopped");
    },
    pose(clip) {
      if (phase === "running") return null;
      if (phase === "winding") return { animation: windUpAnimation, time: phaseMs / 1000 };
      if (!clip.resting && !clip.held) return null;
      if (phase === "stopping" && !clip.held) return { animation: windDownAnimation, time: phaseMs / 1000 };
      return { animation: woundDownAnimation, time: (phaseMs % options.durationMs(woundDownAnimation)) / 1000 };
    },
  };
}
