import type { CompanionActionResult } from "@open-pets/plugin-sdk/companion";

import type { PresentationOwnerToken } from "./companion-presentation.js";

/** Built-in click response: a finite greet through the companion's own action engine. */
const clickGreetingOwner: PresentationOwnerToken = { pluginId: "openpets.host.interaction", generation: 1 };
const clickGreetingCooldownMs = 4_000;
/** Covers one full wave plus a short wait for whatever is playing already. */
const clickGreetingDeadlineMs = 8_000;

export interface ClickGreetingTarget {
  perform(
    owner: PresentationOwnerToken,
    actionId: "greet",
    options: { readonly expiresAt: number; readonly preemptible?: boolean },
  ): Promise<CompanionActionResult>;
}

/**
 * One greeter per carrier. Repeated clicks inside the cooldown are ignored, so
 * a burst of clicks never queues a stack of waves. Missing artwork resolves as
 * `unsupported` from the engine and is not an error.
 */
export function createClickGreeter(now: () => number = Date.now) {
  let lastGreetingAt = -Infinity;
  return {
    async greet(resolveTarget: () => ClickGreetingTarget | null): Promise<CompanionActionResult | null> {
      const current = now();
      if (current - lastGreetingAt < clickGreetingCooldownMs) return null;
      const target = resolveTarget();
      if (!target) return null;
      lastGreetingAt = current;
      return await target.perform(clickGreetingOwner, "greet", {
        expiresAt: current + clickGreetingDeadlineMs,
        preemptible: true,
      });
    },
  };
}
