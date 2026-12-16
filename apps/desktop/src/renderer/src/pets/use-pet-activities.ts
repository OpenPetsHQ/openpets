import { useEffect, useRef, useState } from "react";

import type { PetActivitiesSnapshot } from "../../../pets/pet-activities-types.js";

export interface PetActivitiesApi {
  readonly load: (petId: string) => Promise<PetActivitiesSnapshot | null>;
  readonly setEnabled: (petId: string, activityId: string, enabled: boolean) => Promise<PetActivitiesSnapshot | null>;
  readonly play: (petId: string, activityId: string) => Promise<PetActivitiesSnapshot | null>;
}

interface RequestOwner {
  readonly petId: string;
  mounted: boolean;
  generation: number;
  pendingMutation: boolean;
  hasOperationError: boolean;
}

export interface PetActivitiesState {
  /** Undefined while loading; null when the snapshot could not be read. */
  readonly snapshot: PetActivitiesSnapshot | null | undefined;
  readonly error: string;
  /** The activity whose preference or playback request is in flight. */
  readonly pendingId: string | null;
  readonly toggle: (activityId: string, currentEnabled: boolean) => void;
  readonly play: (activityId: string) => void;
}

/**
 * Trick preferences and desktop playback for one pet. Polls so a trick that
 * finishes on the desktop clears its "playing" state; stale responses from a
 * previous pet or an older request are dropped.
 */
export function usePetActivities(petId: string | null, api: PetActivitiesApi): PetActivitiesState {
  const [snapshot, setSnapshot] = useState<PetActivitiesSnapshot | null | undefined>(undefined);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const ownerRef = useRef<RequestOwner | null>(null);
  const apiRef = useRef(api);
  apiRef.current = api;

  function isCurrent(owner: RequestOwner, generation: number): boolean {
    return ownerRef.current === owner && owner.mounted && owner.generation === generation;
  }

  useEffect(() => {
    if (!petId) {
      ownerRef.current = null;
      setSnapshot(null);
      setPendingId(null);
      setError("");
      return;
    }
    const owner: RequestOwner = {
      petId,
      mounted: true,
      generation: 0,
      pendingMutation: false,
      hasOperationError: false,
    };
    ownerRef.current = owner;
    setSnapshot(undefined);
    setPendingId(null);
    setError("");

    const refresh = (): void => {
      if (owner.pendingMutation || !isCurrent(owner, owner.generation)) return;
      const generation = ++owner.generation;
      apiRef.current.load(petId)
        .then((next) => {
          if (!isCurrent(owner, generation)) return;
          if (next && next.petId !== petId) return;
          setSnapshot(next);
          if (!owner.hasOperationError) setError("");
        })
        .catch((err: unknown) => {
          if (!isCurrent(owner, generation)) return;
          setSnapshot((current) => current === undefined ? null : current);
          if (!owner.hasOperationError) setError(errorMessage(err));
        });
    };

    refresh();
    const timer = window.setInterval(refresh, 5_000);
    return () => {
      owner.mounted = false;
      owner.generation += 1;
      window.clearInterval(timer);
    };
  }, [petId]);

  function mutate(activityId: string, request: (owner: RequestOwner) => Promise<PetActivitiesSnapshot | null>): void {
    const owner = ownerRef.current;
    if (!owner || owner.pendingMutation || !isCurrent(owner, owner.generation)) return;
    const generation = ++owner.generation;
    owner.pendingMutation = true;
    owner.hasOperationError = false;
    setPendingId(activityId);
    setError("");
    request(owner)
      .then((next) => {
        if (!isCurrent(owner, generation)) return;
        if (next && next.petId === owner.petId) setSnapshot(next);
      })
      .catch((err: unknown) => {
        if (!isCurrent(owner, generation)) return;
        owner.hasOperationError = true;
        setError(errorMessage(err));
      })
      .finally(() => {
        if (!isCurrent(owner, generation)) return;
        owner.pendingMutation = false;
        setPendingId(null);
      });
  }

  return {
    snapshot,
    error,
    pendingId,
    toggle: (activityId, currentEnabled) => {
      mutate(activityId, (owner) => apiRef.current.setEnabled(owner.petId, activityId, !currentEnabled));
    },
    play: (activityId) => {
      mutate(activityId, (owner) => apiRef.current.play(owner.petId, activityId));
    },
  };
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
