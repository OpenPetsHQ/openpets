import type { SpriteFrameState } from "../components/PetSprite.js";

/** Studio stores a placed pet's pose as the name of its sheet row; the website offers more rows than the app. */
const spriteStates: Readonly<Record<string, SpriteFrameState>> = {
  idle: "idle",
  "running-right": "walk-right",
  "running-left": "walk-left",
  waving: "wave",
  jumping: "happy",
  failed: "failed",
  waiting: "waiting",
  running: "running",
  review: "thinking",
};

export function spriteStateForRow(row: string): SpriteFrameState {
  return spriteStates[row] ?? "idle";
}
