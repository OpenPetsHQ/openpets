import type { MotionAccessory } from "@open-pets/pet-format/motion";

/** Message key naming the moment an accessory goes on by itself. */
export function automaticAccessoryLabelKey(accessory: Pick<MotionAccessory, "during">) {
  const moods = accessory.during ?? [];
  if (moods.length === 1 && moods[0] === "focusing") return "accessories.auto.focusing";
  if (moods.length === 1 && moods[0] === "resting") return "accessories.auto.resting";
  return "accessories.auto.other";
}
