import { useCallback, useEffect, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { UsageProgress } from "../../../usage/usage-badges-core.js";

/** What this computer counted about using the app. Null until it is read, or when nothing is counted. */
export function useUsageProgress(api: Pick<ControlCenterApi, "getUsageProgress">, enabled = true): UsageProgress | null {
  const [usage, setUsage] = useState<UsageProgress | null>(null);

  const load = useCallback(async (isCurrent: () => boolean) => {
    try {
      const progress = await api.getUsageProgress();
      if (isCurrent()) setUsage(progress);
    } catch (cause) {
      // The page is complete without these counts.
      const reason = cause instanceof Error ? cause.message : String(cause);
      console.warn(`[ControlCenterUsage] ${JSON.stringify({ event: "load-failed", reason })}`);
    }
  }, [api]);

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void load(() => current);
    return () => {
      current = false;
    };
  }, [enabled, load]);

  return enabled ? usage : null;
}
