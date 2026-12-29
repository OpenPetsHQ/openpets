import type { CompanionActionId } from "@open-pets/plugin-sdk/companion";

import type { createCompanionPresentation } from "./companion-presentation.js";
import type { PetHeartsReason } from "./pet-body-contract.js";

type PresentationEngine = ReturnType<typeof createCompanionPresentation>;

const heartsForAction: Partial<Record<CompanionActionId, PetHeartsReason>> = {
  eat: "fed",
  petted: "petted",
};

/**
 * Adds hearts to the care actions plugins perform. The request itself shows
 * them, not the finished animation: Classic pets have no eating or petted
 * artwork, and being cared for should be visible on them too.
 */
export function withCareHearts(engine: PresentationEngine, showHearts: (reason: PetHeartsReason) => void): PresentationEngine {
  return {
    ...engine,
    perform(owner, actionId, options) {
      const reason = heartsForAction[actionId];
      if (reason) showHearts(reason);
      return engine.perform(owner, actionId, options);
    },
  };
}
