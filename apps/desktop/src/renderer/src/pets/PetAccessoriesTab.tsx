import React, { useEffect, useState } from "react";

import type { PetAccessoryChoice } from "@open-pets/pet-format/accessories";

import { automaticAccessoryLabelKey } from "../../../pets/pet-accessory-labels.js";
import type { PetAccessorySnapshot } from "../../../pets/pet-accessories-types.js";
import { logPetsEvent } from "../components/PetSprite.js";
import { TileSkeletons } from "../components/ui/Loading.js";
import { Segmented, type ChoiceOption } from "../shell/page-kit.js";
import { readAccessoryPictures } from "./pet-accessory-pictures.js";
import type { PetDetailTranslate } from "./pet-detail-types.js";
import type { LoadedPetModel, PetModelState } from "./use-pet-model.js";

/** What a 3D pet can put on. Pointing at something tries it on in the preview above. */
export function AccessoriesTab({ petName, state, onTryOn, t }: {
  readonly petName: string;
  readonly state: PetModelState;
  readonly onTryOn: (accessoryId: string | null) => void;
  readonly t: PetDetailTranslate;
}) {
  const { model } = state;
  const pictures = useAccessoryPictures(model);

  // Leaving the tab takes off whatever was only being tried on.
  useEffect(() => () => onTryOn(null), [onTryOn]);

  return (
    <section className="cc-group">
      <div className="cc-outfits-head">
        <p className="cc-muted">{t("accessories.hint", { name: petName })}</p>
      </div>
      {!model && <TileSkeletons count={3} className="cc-accessory-grid" label={t("accessories.title")} />}
      {model && (
        <div className="cc-accessory-grid">
          {model.facts.accessories.map((accessory) => (
            <div
              key={accessory.id}
              className="cc-accessory"
              onPointerEnter={() => onTryOn(accessory.id)}
              onPointerLeave={() => onTryOn(null)}
            >
              <span className="cc-accessory-art">
                {pictures.has(accessory.id) && <img src={pictures.get(accessory.id)} alt="" draggable={false} />}
              </span>
              <span className="cc-accessory-name">{accessory.displayName}</span>
              <Segmented
                small
                label={accessory.displayName}
                options={accessoryChoices(accessory, t)}
                value={accessory.choice}
                onChange={(choice) => state.choose(accessory.id, choice)}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function accessoryChoices(
  accessory: PetAccessorySnapshot,
  t: PetDetailTranslate,
): readonly ChoiceOption<PetAccessoryChoice>[] {
  const choices: ChoiceOption<PetAccessoryChoice>[] = [
    { value: "on", label: t("accessories.always") },
    { value: "off", label: t("accessories.never") },
  ];
  if (!accessory.during?.length) return choices;
  return [{ value: "auto", label: t(automaticAccessoryLabelKey(accessory)) }, ...choices];
}

function useAccessoryPictures(model: LoadedPetModel | null): ReadonlyMap<string, string> {
  const [pictures, setPictures] = useState<ReadonlyMap<string, string>>(new Map());
  const bytes = model?.bytes;
  useEffect(() => {
    setPictures(new Map());
    if (!model) return;
    let isCurrent = true;
    readAccessoryPictures(model)
      .then((next) => {
        if (isCurrent) setPictures(next);
      })
      .catch((reason: unknown) => {
        logPetsEvent("accessory-pictures-failed", {
          petId: model.facts.petId,
          message: reason instanceof Error ? reason.message : String(reason),
        });
      });
    return () => {
      isCurrent = false;
    };
    // The pictures depend on the model file alone, not on what the pet is set to wear.
  }, [bytes]);
  return pictures;
}
