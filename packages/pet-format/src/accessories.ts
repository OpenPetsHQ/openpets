import type { CompanionState } from "@open-pets/plugin-sdk/companion";

import { isSafeOutfitId } from "./wardrobe.js";

/** `auto` wears an accessory only during the moods its pet names, such as glasses while focusing. */
export type PetAccessoryChoice = "off" | "auto" | "on";

/** The user's choices by accessory id. A missing one follows the pet's own behavior. */
export type PetAccessoryChoices = Readonly<Record<string, PetAccessoryChoice>>;

export type PetAccessoryPreferences = Readonly<Record<string, PetAccessoryChoices>>;

interface AccessoryBehavior {
  readonly id: string;
  readonly during?: readonly CompanionState[];
}

const choiceValues: readonly PetAccessoryChoice[] = ["off", "auto", "on"];
const maxPreferencePets = 256;
const maxChoices = 32;

export function isPetAccessoryChoice(value: unknown): value is PetAccessoryChoice {
  return choiceValues.some((choice) => choice === value);
}

/** An accessory with moods of its own starts on `auto`; the others wait to be picked. */
export function resolveAccessoryChoice(accessory: AccessoryBehavior, choices: PetAccessoryChoices): PetAccessoryChoice {
  const hasMoods = Boolean(accessory.during?.length);
  const choice = Object.hasOwn(choices, accessory.id) ? choices[accessory.id] : undefined;
  if (choice === undefined || (choice === "auto" && !hasMoods)) return hasMoods ? "auto" : "off";
  return choice;
}

export function resolveWornAccessoryIds(
  accessories: readonly AccessoryBehavior[],
  choices: PetAccessoryChoices,
  mood: CompanionState,
): readonly string[] {
  return accessories
    .filter((accessory) => {
      const choice = resolveAccessoryChoice(accessory, choices);
      return choice === "on" || (choice === "auto" && accessory.during?.includes(mood));
    })
    .map((accessory) => accessory.id);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Keeps the readable choices of one pet; `undefined` when none are left. */
export function normalizePetAccessoryChoices(value: unknown): PetAccessoryChoices | undefined {
  if (!isRecord(value)) return undefined;
  const choices = Object.entries(value)
    .slice(0, maxChoices)
    .filter((entry): entry is [string, PetAccessoryChoice] => isSafeOutfitId(entry[0]) && isPetAccessoryChoice(entry[1]));
  return choices.length > 0 ? Object.fromEntries(choices) : undefined;
}

export function normalizePetAccessoryPreferences(value: unknown): PetAccessoryPreferences | undefined {
  if (!isRecord(value)) return undefined;
  const preferences: Record<string, PetAccessoryChoices> = {};
  for (const [petId, raw] of Object.entries(value).slice(0, maxPreferencePets)) {
    const choices = normalizePetAccessoryChoices(raw);
    if (/^[a-z0-9][a-z0-9_-]{0,63}$/.test(petId) && choices) preferences[petId] = choices;
  }
  return Object.keys(preferences).length > 0 ? preferences : undefined;
}
