import { useCallback, useEffect, useRef, useState } from "react";

import { logPetsEvent } from "../components/PetSprite.js";
import { WardrobeRequests } from "./wardrobe-requests.js";
import type { PetWardrobeSnapshot, PetWardrobeUpdate } from "./wardrobe-state.js";

export interface PetWardrobeApi {
  readonly load: (petId: string) => Promise<PetWardrobeSnapshot | null>;
  readonly update: (petId: string, patch: PetWardrobeUpdate) => Promise<PetWardrobeSnapshot | null>;
  readonly retryOutfit: (petId: string, outfitId: string) => Promise<PetWardrobeSnapshot | null>;
  readonly onWardrobeChanged: (listener: (petId: string) => void) => () => void;
  /** Present when the catalog has a newer package with more outfits than the installed one. */
  readonly installCatalogOutfits?: () => Promise<unknown>;
}

export interface PetWardrobeState {
  /** Undefined while loading; null when the pet has no wardrobe. */
  readonly wardrobe: PetWardrobeSnapshot | null | undefined;
  readonly saving: boolean;
  readonly error: string;
  readonly apply: (patch: PetWardrobeUpdate) => Promise<boolean>;
  readonly retry: () => Promise<void>;
  readonly getCatalogOutfits: (() => Promise<void>) | null;
}

/**
 * One pet's wardrobe as the pet page shows it: the outfit picker and the
 * schedule tab both read and mutate through this hook, so there is one owner
 * for loading, polling, change notifications and in-flight mutations. All
 * persistence goes through the main-process wardrobe service.
 */
export function usePetWardrobe(petId: string | null, api: PetWardrobeApi): PetWardrobeState {
  const [wardrobe, setWardrobe] = useState<PetWardrobeSnapshot | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const requestsRef = useRef<WardrobeRequests | null>(null);
  const petIdRef = useRef(petId);
  petIdRef.current = petId;
  const refreshRef = useRef<() => void>(() => {});
  const apiRef = useRef(api);
  apiRef.current = api;

  useEffect(() => {
    setWardrobe(undefined);
    setSaving(false);
    setError("");
    if (!petId) {
      requestsRef.current = null;
      return;
    }

    const requests = new WardrobeRequests();
    requestsRef.current = requests;

    const refresh = (): void => {
      const generation = requests.beginRead();
      if (generation === null) return;
      apiRef.current.load(petId)
        .then((next) => {
          if (petIdRef.current === petId && requests.ownsRead(generation)) {
            setWardrobe(next);
          }
        })
        .catch((err: unknown) => {
          if (petIdRef.current === petId && requests.ownsRead(generation)) {
            setWardrobe(null);
            setError(errorMessage(err));
          }
        });
    };

    refreshRef.current = refresh;
    refresh();
    // Schedules change what the pet wears over time; keep "wearing" honest.
    const timer = window.setInterval(refresh, 60_000);
    const unsubscribe = apiRef.current.onWardrobeChanged((changedPetId) => {
      if (changedPetId === petId && petIdRef.current === petId) {
        refresh();
      }
    });

    return () => {
      requests.invalidate();
      if (requestsRef.current === requests) {
        requestsRef.current = null;
      }
      window.clearInterval(timer);
      unsubscribe();
    };
  }, [petId]);

  const runMutation = useCallback(async (
    label: string,
    mutate: (id: string) => Promise<PetWardrobeSnapshot | null | void>,
  ): Promise<boolean> => {
    const requests = requestsRef.current;
    const id = petIdRef.current;
    if (!requests || !id) return false;
    const token = requests.beginMutation();
    if (!token) return false;

    setSaving(true);
    setError("");
    const owns = (): boolean => petIdRef.current === id && requests.ownsMutation(token);
    try {
      const next = await mutate(id);
      if (!owns()) return false;
      if (next) setWardrobe(next);
      logPetsEvent("wardrobe-mutated", { petId: id, action: label });
      return true;
    } catch (err) {
      if (owns()) {
        setError(errorMessage(err));
        logPetsEvent("wardrobe-mutation-failed", { petId: id, action: label });
      }
      return false;
    } finally {
      if (owns()) {
        const needsRefresh = requests.finishMutation(token);
        setSaving(false);
        if (needsRefresh) refreshRef.current();
      }
    }
  }, []);

  const apply = useCallback(
    (patch: PetWardrobeUpdate) => runMutation("update", (id) => apiRef.current.update(id, patch)),
    [runMutation],
  );

  const retry = useCallback(async (): Promise<void> => {
    const requested = wardrobe?.requested;
    if (!requested) return;
    await runMutation("retry", (id) => apiRef.current.retryOutfit(id, requested));
  }, [runMutation, wardrobe?.requested]);

  const installCatalogOutfits = api.installCatalogOutfits;
  const getCatalogOutfits = useCallback(async (): Promise<void> => {
    if (!installCatalogOutfits) return;
    await runMutation("install-catalog-outfits", async () => {
      await installCatalogOutfits();
    });
    refreshRef.current();
  }, [installCatalogOutfits, runMutation]);

  return {
    wardrobe,
    saving,
    error,
    apply,
    retry,
    getCatalogOutfits: installCatalogOutfits ? getCatalogOutfits : null,
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
  }
  return String(error);
}
