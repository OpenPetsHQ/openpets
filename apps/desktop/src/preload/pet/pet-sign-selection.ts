import type { PetFeelings } from "../../pets/pet-body-contract.js";

/** The parts of a body snapshot that decide what a pet shows above its head. */
export interface PetFeelingsInput {
  readonly semanticState?: string | null;
  readonly feelings?: PetFeelings;
  readonly paused: boolean;
  readonly suspended: boolean;
}

export type StandingSign = "needs-you" | "sleep" | null;

/** Body states during which the user is already dealing with this pet. */
const inConversation = new Set(["listening", "processing", "speaking"]);

/** The one sign a pet keeps showing. Hearts come and go on top and push the "!" aside meanwhile. */
export function selectStandingSign(input: PetFeelingsInput, enjoying: boolean): StandingSign {
  if (!input.feelings || input.paused || input.suspended) return null;
  const state = input.semanticState ?? "idle";
  if (input.feelings.needsYou && !inConversation.has(state)) return enjoying ? null : "needs-you";
  return state === "resting" ? "sleep" : null;
}
