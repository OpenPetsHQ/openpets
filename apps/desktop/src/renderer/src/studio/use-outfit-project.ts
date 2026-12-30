import { useCallback, useEffect, useRef, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { isStudioProjectWorking, keepLoadedPictures } from "./studio-project-state.js";

const pollIntervalMs = 3_000;

/**
 * The project an outfit is drawn in. Studio leaves these out of the user's list,
 * so the open one is loaded here and checked for as long as it is being drawn.
 */
export function useOutfitProject({ api, projectId, onStatusChanged }: {
  readonly api: ControlCenterApi;
  readonly projectId: string;
  /** The pet lists its outfits with their status, so it has to be loaded again. */
  readonly onStatusChanged: () => void;
}) {
  const [project, setProject] = useState<StudioProjectSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const projectRef = useRef<StudioProjectSummary | null>(null);
  /** Counts answers, so a check that was already on its way cannot undo a newer change. */
  const changeRef = useRef(0);
  const onStatusChangedRef = useRef(onStatusChanged);
  onStatusChangedRef.current = onStatusChanged;

  const update = useCallback((next: StudioProjectSummary) => {
    const previous = projectRef.current;
    changeRef.current += 1;
    projectRef.current = keepLoadedPictures(previous ?? undefined, next);
    setProject(projectRef.current);
    if (previous && previous.status !== next.status) {
      onStatusChangedRef.current();
    }
  }, []);

  const isWorking = project !== null && isStudioProjectWorking(project);

  useEffect(() => {
    if (projectRef.current && !isWorking) return;
    let cancelled = false;
    let timer: number | undefined;

    const check = async () => {
      const change = changeRef.current;
      let failure: string | null = null;
      try {
        const result = await api.getStudioProject(projectId);
        if (cancelled) return;
        if (!result.ok) {
          failure = result.message;
        } else if (change === changeRef.current) {
          update(result.data);
        }
      } catch (err) {
        failure = String((err as Error)?.message ?? err);
      }
      if (cancelled) return;
      if (failure && !projectRef.current) {
        setError(failure);
        return;
      }
      timer = window.setTimeout(() => void check(), pollIntervalMs);
    };

    if (projectRef.current) {
      timer = window.setTimeout(() => void check(), pollIntervalMs);
    } else {
      void check();
    }
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [api, projectId, isWorking, attempt, update]);

  const retry = useCallback(() => {
    setError(null);
    setAttempt((current) => current + 1);
  }, []);

  return { project, error, update, retry };
}
