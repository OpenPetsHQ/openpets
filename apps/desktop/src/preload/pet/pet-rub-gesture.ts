/**
 * Tells rubbing a pet from merely crossing it. A pet sits on top of other
 * windows, so the cursor passes over it all day; only going back and forth
 * counts as affection.
 */

export interface RubPoint {
  readonly x: number;
  readonly y: number;
}

/** Both the way there and the way back must be this long; a shaky hand wobbles less. */
const strokePx = 12;
/** A pause this long ends the rubbing. */
const pauseMs = 700;

/** Watches one axis for a stroke that is followed by a stroke the other way. */
function createTurnDetector(start: number) {
  let direction: -1 | 0 | 1 = 0;
  /** Where the current stroke began, then the furthest point it reached. */
  let extreme = start;
  return (position: number): boolean => {
    const offset = position - extreme;
    if (direction !== 0 && offset * direction >= 0) {
      extreme = position;
      return false;
    }
    if (Math.abs(offset) < strokePx) return false;
    const turned = direction !== 0;
    direction = offset < 0 ? -1 : 1;
    extreme = position;
    return turned;
  };
}

interface RubStroke {
  last: RubPoint;
  readonly turnsAcross: (x: number) => boolean;
  readonly turnsDown: (y: number) => boolean;
  rubbing: boolean;
}

export function createRubGesture() {
  let stroke: RubStroke | null = null;
  let lastMoveAt = 0;

  return {
    /** Feed every cursor position over the pet, or null once it leaves. Returns the distance rubbed by this step. */
    move(point: RubPoint | null, now: number): number {
      if (!point) {
        stroke = null;
        return 0;
      }
      const paused = now - lastMoveAt > pauseMs;
      lastMoveAt = now;
      if (!stroke || paused) {
        stroke = {
          last: point,
          turnsAcross: createTurnDetector(point.x),
          turnsDown: createTurnDetector(point.y),
          rubbing: false,
        };
        return 0;
      }
      const travelled = Math.hypot(point.x - stroke.last.x, point.y - stroke.last.y);
      const turnedAcross = stroke.turnsAcross(point.x);
      const turnedDown = stroke.turnsDown(point.y);
      stroke.last = point;
      if (turnedAcross || turnedDown) stroke.rubbing = true;
      return stroke.rubbing ? travelled : 0;
    },
  };
}
