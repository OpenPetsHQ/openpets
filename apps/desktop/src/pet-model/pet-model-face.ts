/** How the rig moves a face, in model units. Shared by everything that reads or moves it. */

/** A lid joint has no shape that turns: how far it moved says how the eye is covered. This far down is fully shut. */
export const lidTravel = 0.1;
/** How far a pupil can slide before it would leave the eye. */
export const pupilReach = { x: 0.019, y: 0.017 };
