import { useCallback, useEffect, useRef, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { EarnSnapshot } from "../../../studio/earn-contract.js";

export interface EarnState {
  /** Null until it has loaded. */
  readonly earn: EarnSnapshot | null;
  readonly error: string | null;
  readonly joining: boolean;
  readonly reload: () => void;
  /** Adds a friend's invite to this account. Returns what went wrong, or null. */
  readonly join: (code: string) => Promise<string | null>;
}

/** What this account earned and can still earn. Loads again whenever `refreshKey` changes. */
export function useEarn({ api, active, refreshKey }: {
  readonly api: ControlCenterApi;
  readonly active: boolean;
  readonly refreshKey: unknown;
}): EarnState {
  const [earn, setEarn] = useState<EarnSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    const result = await api.getStudioEarn();
    if (requestId !== requestRef.current) return;
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setError(null);
    setEarn(result.data);
  }, [api]);

  useEffect(() => {
    if (!active) return;
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [active, load, refreshKey]);

  const join = useCallback(async (code: string): Promise<string | null> => {
    setJoining(true);
    const result = await api.joinStudioInvite(code);
    setJoining(false);
    if (!result.ok) return result.message;
    requestRef.current += 1;
    setEarn(result.data);
    return null;
  }, [api]);

  return { earn, error, joining, reload: () => void load(), join };
}
