import { useCallback, useEffect, useRef, useState } from "react";

import { resolveWornAccessoryIds, type PetAccessoryChoice } from "@open-pets/pet-format/accessories";
import type { CompanionState } from "@open-pets/plugin-sdk/companion";

import type { ControlCenterApi } from "../../../ipc/control-center-ipc-contract.js";
import type { PetAnimationEntry } from "../../../pets/pet-animation-catalog-types.js";
import type { PetModelSnapshot } from "../../../pets/pet-accessories-types.js";
import { logPetsEvent } from "../components/PetSprite.js";
import { useLatestRequest } from "../hooks/useLatestRequest.js";

export type PetModelApi = Pick<
  ControlCenterApi,
  "getPetModelFacts" | "getPetModel" | "updatePetAccessory" | "onPetAccessoriesChanged"
>;

export interface LoadedPetModel {
  readonly facts: PetModelSnapshot;
  readonly bytes: Uint8Array;
}

export interface PetModelState {
  /** Null while loading, and for every pet that is not 3D. */
  readonly model: LoadedPetModel | null;
  readonly error: string;
  readonly choose: (accessoryId: string, choice: PetAccessoryChoice) => void;
}

/**
 * One installed 3D pet's model and what it may wear. Pass null for any other pet.
 * A new `changedAt` means he was installed again, so everything is read again.
 */
export function usePetModel(petId: string | null, changedAt: number | undefined, api: PetModelApi): PetModelState {
  const [model, setModel] = useState<LoadedPetModel | null>(null);
  const [error, setError] = useState("");
  const apiRef = useRef(api);
  apiRef.current = api;
  const facts = useLatestRequest();
  const petIdRef = useRef(petId);
  petIdRef.current = petId;

  const showFacts = useCallback((next: PetModelSnapshot | null): void => {
    if (next) setModel((current) => (current?.facts.petId === next.petId ? { ...current, facts: next } : current));
  }, []);

  useEffect(() => {
    setModel(null);
    setError("");
    if (!petId) return;
    let isCurrent = true;
    Promise.all([apiRef.current.getPetModelFacts(petId), apiRef.current.getPetModel(petId)])
      .then(([next, bytes]) => {
        if (isCurrent && next) setModel({ facts: next, bytes });
      })
      .catch((reason: unknown) => {
        // The page still has the pet's pictures, so this costs the user nothing but the third dimension.
        logPetsEvent("pet-model-load-failed", { petId, message: messageOf(reason) });
      });

    const unsubscribe = apiRef.current.onPetAccessoriesChanged((changedPetId) => {
      if (changedPetId !== petId) return;
      const request = facts.begin();
      apiRef.current.getPetModelFacts(petId)
        .then((next) => {
          if (facts.isCurrent(request)) showFacts(next);
        })
        .catch((reason: unknown) => {
          logPetsEvent("pet-accessories-refresh-failed", { petId, message: messageOf(reason) });
        });
    });
    return () => {
      isCurrent = false;
      facts.invalidate();
      unsubscribe();
    };
  }, [petId, changedAt, facts, showFacts]);

  const choose = useCallback((accessoryId: string, choice: PetAccessoryChoice): void => {
    if (!petId) return;
    const request = facts.begin();
    setError("");
    apiRef.current.updatePetAccessory(petId, accessoryId, choice)
      .then((next) => {
        if (facts.isCurrent(request)) showFacts(next);
      })
      .catch((reason: unknown) => {
        if (petIdRef.current === petId) setError(messageOf(reason));
      });
  }, [petId, facts, showFacts]);

  return { model, error, choose };
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

/** What the pet has on while the page shows one of his animations. */
export function accessoriesDuring(
  facts: PetModelSnapshot,
  entry: PetAnimationEntry | null,
  tryingOn: string | null,
): ReadonlySet<string> {
  const mood: CompanionState = entry?.subject.kind === "state" ? entry.subject.state : "idle";
  const choices = Object.fromEntries(facts.accessories.map((accessory) => [accessory.id, accessory.choice]));
  const worn = new Set(resolveWornAccessoryIds(facts.accessories, choices, mood));
  if (tryingOn) worn.add(tryingOn);
  return worn;
}
