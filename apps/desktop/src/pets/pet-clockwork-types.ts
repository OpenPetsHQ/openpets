/** What a pet window tells main about its spring. `none` is every pet without one. */
export const petClockworkStates = ["none", "running", "stopped"] as const;
export type PetClockworkState = (typeof petClockworkStates)[number];

export type PetClockworkCommand = "wind-up" | "wind-down";
