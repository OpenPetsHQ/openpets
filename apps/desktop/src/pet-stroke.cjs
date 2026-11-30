"use strict";

const maximumGestureMs = 900;
const minimumLeg = 0.12;

/** Recognize two opposing horizontal passes inside the body. */
function createPetStrokeRecognizer() {
  let start = null;
  let turn = null;
  let direction = 0;
  let previousPointerX;

  function reset() {
    start = null;
    turn = null;
    direction = 0;
    previousPointerX = undefined;
  }

  return {
    reset,
    sample(point) {
      if (!start || point.at - start.at > maximumGestureMs || Math.abs(point.y - start.y) > 0.35) {
        reset();
        start = point;
        previousPointerX = point.pointerX;
        return null;
      }
      if (previousPointerX === point.pointerX) return null;
      previousPointerX = point.pointerX;
      if (!direction) {
        const traveled = point.x - start.x;
        if (Math.abs(traveled) < minimumLeg) return null;
        const legDirection = Math.sign(traveled);
        if ((point.pointerX - start.pointerX) * legDirection <= 0) return null;
        direction = legDirection;
        turn = point;
        return null;
      }
      const traveled = (point.x - turn.x) * direction;
      const pointerTravel = (point.pointerX - turn.pointerX) * direction;
      if (traveled > 0 && pointerTravel > 0) turn = point;
      if (traveled > -minimumLeg || pointerTravel >= 0) return null;
      const anchor = { x: (start.x + turn.x + point.x) / 3, y: (start.y + turn.y + point.y) / 3 };
      reset();
      return anchor;
    },
  };
}

module.exports = { createPetStrokeRecognizer };
