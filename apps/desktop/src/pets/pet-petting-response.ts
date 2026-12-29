import type { CompanionActionResult } from "@open-pets/plugin-sdk/companion";

import type { PresentationOwnerToken } from "./companion-presentation.js";

/** Built-in answer to being rubbed: the pet's own `petted` action, for as long as the rubbing lasts. */
const pettingOwner: PresentationOwnerToken = { pluginId: "openpets.host.petting", generation: 1 };
/** Covers one full action plus a short wait for whatever is playing already. */
const pettingDeadlineMs = 8_000;

export interface PettingTarget {
  perform(
    owner: PresentationOwnerToken,
    actionId: "petted",
    options: { readonly expiresAt: number; readonly preemptible?: boolean },
  ): Promise<CompanionActionResult>;
}

/**
 * One per carrier. The renderer reports ongoing rubbing about once a second;
 * reports during a running action are dropped, so stopping the rub never leaves
 * queued animations behind. Pets without the artwork resolve as `unsupported`.
 */
export function createPettingResponse(now: () => number = Date.now) {
  let performing = false;
  return {
    async pet(resolveTarget: () => PettingTarget | null): Promise<CompanionActionResult | null> {
      if (performing) return null;
      const target = resolveTarget();
      if (!target) return null;
      performing = true;
      try {
        return await target.perform(pettingOwner, "petted", {
          expiresAt: now() + pettingDeadlineMs,
          preemptible: true,
        });
      } finally {
        performing = false;
      }
    },
  };
}
