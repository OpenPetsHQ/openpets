import { useCallback, useEffect, useRef, useState } from "react";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { StudioProjectSummary } from "../../../studio/studio-billing-contract.js";
import { isStudioProjectWorking, keepLoadedPictures } from "./studio-project-state.js";

const pollIntervalMs = 3_000;
/** One missed check while a pet is drawn is not worth a banner; the next one usually answers. */
const failuresBeforeError = 2;

/**
 * Owns the user's Studio pets: the list, checking on the ones being drawn, which
 * pet is open, and the sidebar dot when one finishes while the user is elsewhere.
 */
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
  const [refreshing, setRefreshing] = useState(false);
  /** False until this session's first answer, so an empty `projects` is not mistaken for "none". */
  const [settled, setSettled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const [hasUnseenResult, setHasUnseenResult] = useState(false);
  const [sessionKey, setSessionKey] = useState(0);

  const listGenRef = useRef(0);
  const sessionGenRef = useRef(0);
  const inFlightRef = useRef(false);
  const failuresRef = useRef(0);
  const projectsRef = useRef<readonly StudioProjectSummary[]>([]);
  const isStudioRouteRef = useRef(isStudioRoute);
  isStudioRouteRef.current = isStudioRoute;
  const signedInRef = useRef(signedIn);
  signedInRef.current = signedIn;
  const onCreditsMayHaveChangedRef = useRef(onCreditsMayHaveChanged);
  onCreditsMayHaveChangedRef.current = onCreditsMayHaveChanged;

  const applyProjects = useCallback((next: readonly StudioProjectSummary[]) => {
    const previousById = new Map(projectsRef.current.map((project) => [project.id, project]));
    const merged = next.map((project) => keepLoadedPictures(previousById.get(project.id), project));
    const sawResult = merged.some((project) => {
      const previous = previousById.get(project.id);
      return previous !== undefined && isStudioProjectWorking(previous) && !isStudioProjectWorking(project);
    });
    projectsRef.current = merged;
    setProjects(merged);
    if (!sawResult) {
      return;
    }
    if (!isStudioRouteRef.current) {
      setHasUnseenResult(true);
    }
    // Drawings that failed were refunded.
    onCreditsMayHaveChangedRef.current?.();
  }, []);

  const resetProjects = useCallback(() => {
    listGenRef.current += 1;
    sessionGenRef.current += 1;
    inFlightRef.current = false;
    failuresRef.current = 0;
    projectsRef.current = [];
    setSessionKey(sessionGenRef.current);
    setProjects([]);
    setOpenProjectId(null);
    setHasUnseenResult(false);
    setError(null);
    setRefreshing(false);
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
    setRefreshing(true);
    const recordFailure = (message: string) => {
      failuresRef.current += 1;
      if (projectsRef.current.length === 0 || failuresRef.current >= failuresBeforeError) {
        setError(message);
      }
    };
    try {
      const result = await api.listStudioProjects();
      if (requestId !== listGenRef.current) {
        return;
      }
      if (!result.ok) {
        recordFailure(result.message);
        return;
      }
      failuresRef.current = 0;
      setError(null);
      applyProjects(result.data);
    } catch (err) {
      if (requestId === listGenRef.current) {
        recordFailure(String((err as Error)?.message ?? err));
      }
    } finally {
      if (requestId === listGenRef.current) {
        inFlightRef.current = false;
        setRefreshing(false);
        setSettled(true);
      }
    }
  }, [api, signedIn, resetProjects, applyProjects]);

  /** Drops an answer that was asked for by an earlier session, and any list request it overtakes. */
  const beginLocalChange = useCallback((expectedSessionKey: number): boolean => {
    if (!signedInRef.current || expectedSessionKey !== sessionGenRef.current) {
      return false;
    }
    listGenRef.current += 1;
    inFlightRef.current = false;
    setRefreshing(false);
    return true;
  }, []);

  const upsertProject = useCallback((updated: StudioProjectSummary, expectedSessionKey: number) => {
    if (!beginLocalChange(expectedSessionKey)) {
      return;
    }
    const current = projectsRef.current;
    const isKnown = current.some((project) => project.id === updated.id);
    applyProjects(
      isKnown
        ? current.map((project) => (project.id === updated.id ? updated : project))
        : [updated, ...current],
    );
  }, [applyProjects, beginLocalChange]);

  const removeProject = useCallback((projectId: string, expectedSessionKey: number) => {
    if (!beginLocalChange(expectedSessionKey)) {
      return;
    }
    applyProjects(projectsRef.current.filter((project) => project.id !== projectId));
  }, [applyProjects, beginLocalChange]);

  const wasStudioRouteRef = useRef(isStudioRoute);

  useEffect(() => {
    if (isStudioRoute) {
      setHasUnseenResult(false);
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

  const hasWork = projects.some(isStudioProjectWorking);

  useEffect(() => {
    if (!signedIn || !hasWork) {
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
  }, [signedIn, hasWork, refreshProjects]);

  return {
    projects,
    refreshing,
    settled,
    error,
    openProjectId,
    setOpenProjectId,
    hasUnseenResult,
    sessionKey,
    refreshProjects,
    upsertProject,
    removeProject,
  };
}
