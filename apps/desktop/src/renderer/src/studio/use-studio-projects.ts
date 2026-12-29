import { useCallback, useEffect, useRef, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type {
  StudioProjectStatus,
  StudioProjectSummary,
} from "../../../studio/studio-billing-contract.js";

const pollIntervalMs = 3_000;

export function isStudioProjectActive(status: StudioProjectStatus): boolean {
  return status === "creating" || status === "generating" || status === "finishing";
}

function isCompletionTransition(previous: StudioProjectStatus | undefined, next: StudioProjectStatus): boolean {
  if (!previous || !isStudioProjectActive(previous)) {
    return false;
  }
  return next === "awaiting_approval" || next === "ready";
}

/**
 * Owns the user's Studio project list, generation-guarded active-job polling,
 * and the calm sidebar completion dot when a job finishes while away.
 */
function isTerminalTransition(previous: StudioProjectStatus | undefined, next: StudioProjectStatus): boolean {
  if (!previous || !isStudioProjectActive(previous)) {
    return false;
  }
  return next === "awaiting_approval" || next === "ready" || next === "needs_attention" || next === "failed";
}

export function useStudioProjects({
  api,
  signedIn,
  isStudioRoute,
  onCreditsMayHaveChanged,
}: {
  readonly api: ControlCenterApi;
  readonly signedIn: boolean;
  readonly isStudioRoute: boolean;
  readonly onCreditsMayHaveChanged?: () => void;
}) {
  const [projects, setProjects] = useState<readonly StudioProjectSummary[]>([]);
  const [loading, setLoading] = useState(false);
  /** False until this session's first list arrives, so an empty `projects` is not mistaken for "none". */
  const [settled, setSettled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasUnseenCompletion, setHasUnseenCompletion] = useState(false);
  const [sessionKey, setSessionKey] = useState(0);

  const listGenRef = useRef(0);
  const sessionGenRef = useRef(0);
  const inFlightRef = useRef(false);
  const previousStatusRef = useRef<Map<string, StudioProjectStatus>>(new Map());
  const isStudioRouteRef = useRef(isStudioRoute);
  isStudioRouteRef.current = isStudioRoute;
  const signedInRef = useRef(signedIn);
  signedInRef.current = signedIn;
  const onCreditsMayHaveChangedRef = useRef(onCreditsMayHaveChanged);
  onCreditsMayHaveChangedRef.current = onCreditsMayHaveChanged;

  const resetProjects = useCallback(() => {
    listGenRef.current += 1;
    sessionGenRef.current += 1;
    inFlightRef.current = false;
    setSessionKey(sessionGenRef.current);
    setProjects([]);
    previousStatusRef.current.clear();
    setHasUnseenCompletion(false);
    setError(null);
    setLoading(false);
    setSettled(false);
  }, []);

  const refreshProjects = useCallback(async (): Promise<void> => {
    if (!signedIn) {
      resetProjects();
      return;
    }
    const requestId = listGenRef.current + 1;
    listGenRef.current = requestId;
    inFlightRef.current = true;
    setLoading((current) => current || previousStatusRef.current.size === 0);
    try {
      const result = await api.listStudioProjects();
      if (requestId !== listGenRef.current) {
        return;
      }
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setError(null);
      const nextStatuses = new Map<string, StudioProjectStatus>();
      let sawCompletion = false;
      let sawTerminal = false;
      for (const project of result.data) {
        const prev = previousStatusRef.current.get(project.id);
        if (isCompletionTransition(prev, project.status)) {
          sawCompletion = true;
        }
        if (isTerminalTransition(prev, project.status)) {
          sawTerminal = true;
        }
        nextStatuses.set(project.id, project.status);
      }
      previousStatusRef.current = nextStatuses;
      if (sawCompletion && !isStudioRouteRef.current) {
        setHasUnseenCompletion(true);
      }
      if (sawTerminal) {
        onCreditsMayHaveChangedRef.current?.();
      }
      setProjects(result.data);
    } catch (err) {
      if (requestId === listGenRef.current) {
        setError(String((err as Error)?.message ?? err));
      }
    } finally {
      if (requestId === listGenRef.current) {
        inFlightRef.current = false;
        setLoading(false);
        setSettled(true);
      }
    }
  }, [api, signedIn, resetProjects]);

  const upsertProject = useCallback((updated: StudioProjectSummary, expectedSessionKey?: number) => {
    if (!signedInRef.current) {
      return;
    }
    if (expectedSessionKey !== undefined && expectedSessionKey !== sessionGenRef.current) {
      return;
    }
    listGenRef.current += 1;
    inFlightRef.current = false;
    const prev = previousStatusRef.current.get(updated.id);
    if (isCompletionTransition(prev, updated.status) && !isStudioRouteRef.current) {
      setHasUnseenCompletion(true);
    }
    if (isTerminalTransition(prev, updated.status)) {
      onCreditsMayHaveChangedRef.current?.();
    }
    previousStatusRef.current.set(updated.id, updated.status);
    setProjects((current) => {
      const index = current.findIndex((item) => item.id === updated.id);
      if (index === -1) {
        return [updated, ...current];
      }
      const next = [...current];
      next[index] = updated;
      return next;
    });
  }, []);

  const removeProject = useCallback((projectId: string, expectedSessionKey?: number) => {
    if (!signedInRef.current) {
      return;
    }
    if (expectedSessionKey !== undefined && expectedSessionKey !== sessionGenRef.current) {
      return;
    }
    listGenRef.current += 1;
    inFlightRef.current = false;
    previousStatusRef.current.delete(projectId);
    setProjects((current) => current.filter((item) => item.id !== projectId));
  }, []);

  const wasStudioRouteRef = useRef(isStudioRoute);

  useEffect(() => {
    if (isStudioRoute) {
      setHasUnseenCompletion(false);
      if (!wasStudioRouteRef.current && signedIn) {
        void refreshProjects();
      }
    }
    wasStudioRouteRef.current = isStudioRoute;
  }, [isStudioRoute, signedIn, refreshProjects]);

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  useEffect(() => {
    return api.onStudioSessionChanged(() => {
      resetProjects();
      if (signedIn) {
        void refreshProjects();
      }
    });
  }, [api, signedIn, resetProjects, refreshProjects]);

  const hasActiveJobs = projects.some((project) => isStudioProjectActive(project.status));
  const hasNeedsAttention = projects.some((project) => project.status === "needs_attention");

  // Re-check projects repaired in Web Studio when the user returns to Control Center.
  useEffect(() => {
    if (!signedIn || !isStudioRoute || !hasNeedsAttention) {
      return;
    }
    const handleFocus = () => {
      if (document.visibilityState === "visible" && !inFlightRef.current) {
        void refreshProjects();
      }
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleFocus);
    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleFocus);
    };
  }, [signedIn, isStudioRoute, hasNeedsAttention, refreshProjects]);

  useEffect(() => {
    if (!signedIn || !hasActiveJobs) {
      return;
    }
    let cancelled = false;
    let timer: number | undefined;
    const scheduleNext = () => {
      if (cancelled) return;
      timer = window.setTimeout(() => {
        if (inFlightRef.current) {
          scheduleNext();
          return;
        }
        void refreshProjects().finally(scheduleNext);
      }, pollIntervalMs);
    };
    scheduleNext();
    return () => {
      cancelled = true;
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [signedIn, hasActiveJobs, refreshProjects]);

  return {
    projects,
    loading: loading || (signedIn && !settled),
    error,
    setError,
    hasUnseenCompletion,
    sessionKey,
    refreshProjects,
    upsertProject,
    removeProject,
  };
}
