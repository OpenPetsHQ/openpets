import { useEffect, useRef, useState } from "react";

import type { PetAnimationCatalog, PetAnimationPreview } from "../../../pets/pet-animation-catalog-types.js";
import { logPetsEvent } from "../components/PetSprite.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";
import type { PetDetailApi } from "./pet-detail-types.js";

export interface PetAnimationCatalogState {
  readonly value: PetAnimationCatalog | null;
  readonly loading: boolean;
  readonly error: string;
}

/**
 * Reads the global Motion playback speed preference so the stage preview
 * matches the desktop playback cadence (configured in Settings -> Pets on desktop).
 */
export function useMotionPlaybackSpeed(enabled: boolean, api: PetDetailApi): number {
  const [speed, setSpeed] = useState(1);
  const apiRef = useRef(api);
  apiRef.current = api;
  const requests = useLatestRequest();

  useEffect(() => {
    if (!enabled) return;
    const requestId = requests.begin();
    apiRef.current.getSettingsState()
      .then((next) => {
        if (requests.isCurrent(requestId)) {
          setSpeed(next.preferences.motionPlaybackSpeed);
        }
      })
      .catch((err: unknown) => {
        logPetsEvent("motion-speed-load-failed", {
          message: err instanceof Error ? err.message : String(err),
        });
      });
    return () => {
      requests.invalidate();
    };
  }, [enabled, requests]);

  return speed;
}

/**
 * Loads the resolved animation catalog for the current pet and active outfit,
 * dropping stale responses across rapid pet/outfit switches or unmount.
 */
export function usePetAnimationCatalog(
  petId: string | null,
  /** New when the pet was installed again, which can bring other animations. */
  changedAt: number | undefined,
  outfitId: string,
  api: PetDetailApi,
): PetAnimationCatalogState {
  const [state, setState] = useState<PetAnimationCatalogState>({
    value: null,
    loading: false,
    error: "",
  });
  const apiRef = useRef(api);
  apiRef.current = api;
  const requests = useLatestRequest();

  useEffect(() => {
    if (!petId) {
      requests.invalidate();
      setState({ value: null, loading: false, error: "" });
      return;
    }
    const requestId = requests.begin();
    setState((previous) => ({
      value: previous.value?.petId === petId ? previous.value : null,
      loading: true,
      error: "",
    }));
    apiRef.current.getPetAnimations(petId, outfitId)
      .then((value) => {
        if (!requests.isCurrent(requestId)) return;
        setState({ value, loading: false, error: "" });
        logPetsEvent("animations-loaded", {
          petId,
          outfitId,
          entries: value.entries.length,
          shown: value.entries.filter((entry) => entry.preview).length,
        });
      })
      .catch((err: unknown) => {
        if (!requests.isCurrent(requestId)) return;
        setState({
          value: null,
          loading: false,
          error: err instanceof Error ? err.message : String(err),
        });
        logPetsEvent("animations-failed", { petId, outfitId });
      });
    return () => {
      requests.invalidate();
    };
  }, [petId, changedAt, outfitId, requests]);

  return state;
}

/** The idle clip of an installed Motion pet, loaded the first time it is wanted. */
export function useIdleMotionPreview({ petId, outfitId, wanted, getPetAnimations }: {
  readonly petId: string;
  readonly outfitId: string;
  readonly wanted: boolean;
  readonly getPetAnimations?: (petId: string, outfitId: string) => Promise<PetAnimationCatalog>;
}): PetAnimationPreview | null {
  const [preview, setPreview] = useState<PetAnimationPreview | null>(null);

  useEffect(() => {
    setPreview(null);
  }, [petId, outfitId]);

  useEffect(() => {
    if (!wanted || !getPetAnimations || preview) return;
    let cancelled = false;
    void getPetAnimations(petId, outfitId)
      .then((catalog) => {
        if (cancelled) return;
        const idleEntry = catalog.entries.find((entry) => entry.group === "idle" && entry.preview?.format === "motion")
          ?? catalog.entries.find((entry) => entry.preview?.format === "motion");
        if (idleEntry?.preview) {
          setPreview(idleEntry.preview);
        }
      })
      .catch((err: unknown) => {
        logPetsEvent("idle-animation-failed", { petId, error: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [wanted, getPetAnimations, preview, petId, outfitId]);

  return preview;
}

/** Tracks OS prefers-reduced-motion media query for gallery hover previews. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = (): void => setReduced(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}
