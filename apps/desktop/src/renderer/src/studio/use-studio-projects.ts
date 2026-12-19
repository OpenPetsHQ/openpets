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
export function useStudioProjects({
  api,
  signedIn,
  isStudioRoute,
}: {
  readonly api: ControlCenterApi;
  readonly signedIn: boolean;
  readonly isStudioRoute: boolean;
}) {
  const [projects, setProjects] = useState<readonly StudioProjectSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasUnseenCompletion, setHasUnseenCompletion] = useState(false);

  const listGenRef = useRef(0);
  const previousStatusRef = useRef<Map<string, StudioProjectStatus>>(new Map());
  const isStudioRouteRef = useRef(isStudioRoute);
  isStudioRouteRef.current = isStudioRoute;

  const resetProjects = useCallback(() => {
    listGenRef.current += 1;
    setProjects([]);
    previousStatusRef.current.clear();
    setHasUnseenCompletion(false);
    setError(null);
    setLoading(false);
  }, []);

  const refreshProjects = useCallback(async (): Promise<void> => {
    if (!signedIn) {
      resetProjects();
      return;
    }
    const requestId = listGenRef.current + 1;
    listGenRef.current = requestId;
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
      for (const project of result.data) {
        const prev = previousStatusRef.current.get(project.id);
        if (isCompletionTransition(prev, project.status)) {
          sawCompletion = true;
        }
        nextStatuses.set(project.id, project.status);
      }
      previousStatusRef.current = nextStatuses;
      if (sawCompletion && !isStudioRouteRef.current) {
        setHasUnseenCompletion(true);
      }
      setProjects(result.data);
    } catch (err) {
      if (requestId === listGenRef.current) {
        setError(String((err as Error)?.message ?? err));
      }
    } finally {
      if (requestId === listGenRef.current) {
        setLoading(false);
      }
    }
  }, [api, signedIn, resetProjects]);

  const upsertProject = useCallback((updated: StudioProjectSummary) => {
    const prev = previousStatusRef.current.get(updated.id);
    if (isCompletionTransition(prev, updated.status) && !isStudioRouteRef.current) {
      setHasUnseenCompletion(true);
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

  const removeProject = useCallback((projectId: string) => {
    previousStatusRef.current.delete(projectId);
    setProjects((current) => current.filter((item) => item.id !== projectId));
  }, []);

  useEffect(() => {
    if (isStudioRoute) {
      setHasUnseenCompletion(false);
    }
  }, [isStudioRoute]);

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

  useEffect(() => {
    if (!signedIn || !hasActiveJobs) {
      return;
    }
    const timer = window.setInterval(() => {
      void refreshProjects();
    }, pollIntervalMs);
    return () => {
      window.clearInterval(timer);
    };
  }, [signedIn, hasActiveJobs, refreshProjects]);

  return {
    projects,
    loading,
    error,
    setError,
    hasUnseenCompletion,
    refreshProjects,
    upsertProject,
    removeProject,
  };
}
