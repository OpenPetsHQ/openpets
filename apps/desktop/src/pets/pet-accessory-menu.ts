import type { MenuItemConstructorOptions, NativeImage } from "electron";
import type { PetAccessoryChoice } from "@open-pets/pet-format/accessories";

import { t } from "../i18n/index.js";
import { error as logError } from "../shared/logger.js";
import { automaticAccessoryLabelKey } from "./pet-accessory-labels.js";
import { getPetModelSnapshot, updatePetAccessory } from "./pet-accessories.js";
import type { PetAccessorySnapshot } from "./pet-accessories-types.js";

/** What a 3D pet can put on; null for pets without accessories. */
export async function buildAccessoriesMenuItem(
  petId: string,
  icon: NativeImage | undefined,
): Promise<MenuItemConstructorOptions | null> {
  let accessories: readonly PetAccessorySnapshot[];
  try {
    accessories = (await getPetModelSnapshot(petId))?.accessories ?? [];
  } catch (error) {
    logError("pet.wardrobe", "accessories menu unavailable", error instanceof Error ? error : { error });
    return null;
  }
  if (accessories.length === 0) return null;

  const choose = (accessoryId: string, choice: PetAccessoryChoice) => (): void => {
    void updatePetAccessory(petId, accessoryId, choice).catch((error: unknown) => {
      logError("pet.wardrobe", "accessory menu choice failed", error instanceof Error ? error : { error });
    });
  };
  const accessoryItem = (accessory: PetAccessorySnapshot): MenuItemConstructorOptions => {
    if (!accessory.during?.length) {
      const isOn = accessory.choice === "on";
      return { label: accessory.displayName, type: "checkbox", checked: isOn, click: choose(accessory.id, isOn ? "off" : "on") };
    }
    const option = (choice: PetAccessoryChoice, label: string): MenuItemConstructorOptions => ({
      label,
      type: "checkbox",
      checked: accessory.choice === choice,
      click: choose(accessory.id, choice),
    });
    return {
      label: accessory.displayName,
      submenu: [
        option("auto", t(automaticAccessoryLabelKey(accessory))),
        option("on", t("accessories.always")),
        option("off", t("accessories.never")),
      ],
    };
  };

  return { label: t("accessories.title"), ...(icon ? { icon } : {}), submenu: accessories.map(accessoryItem) };
}
