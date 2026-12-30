import type { PetAnimationEntry, PetAnimationGroup, PetAnimationSubject } from "../../../pets/pet-animation-catalog-types.js";
import { catalogClassicExploreAnimations } from "./pet-browser-helpers.js";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** Display order of the groups on the pet page. */
export const petAnimationGroupOrder: readonly PetAnimationGroup[] = ["idle", "movement", "click", "games", "reactions", "busy", "tricks"];

/** Animations in the order the pet page lists them, with the pet's own tricks last. */
export function orderPetAnimations(entries: readonly PetAnimationEntry[]): readonly PetAnimationEntry[] {
  return petAnimationGroupOrder.flatMap((group) => entries.filter((entry) => entry.group === group));
}

function subjectKey(subject: PetAnimationSubject): string | null {
  if (subject.kind === "state") return `state.${subject.state}`;
  if (subject.kind === "action") return `action.${subject.action}`;
  if (subject.kind === "movement") return `movement.${subject.direction}`;
  if (subject.kind === "fetch") return "fetch";
  if (subject.kind === "held") return "held";
  return null;
}

/** Agent reactions of Classic pets carry the names the gallery gives them before installing. */
function classicReaction(subject: PetAnimationSubject) {
  if (subject.kind !== "classic-reaction") return undefined;
  return catalogClassicExploreAnimations.find((animation) => animation.state === subject.state);
}

/** Short name, e.g. "Greet" or a pet's own trick name. */
export function petAnimationName(subject: PetAnimationSubject, t: Translate): string {
  if (subject.kind === "trick") return subject.displayName;
  const reaction = classicReaction(subject);
  if (reaction) return t(reaction.labelKey);
  return t(`pets.anim.name.${subjectKey(subject)}`);
}

/** Tile label, numbering variants: "Idle", "Idle 2", "Idle 3". */
export function petAnimationLabel(entry: PetAnimationEntry, t: Translate): string {
  const name = petAnimationName(entry.subject, t);
  return entry.variant > 1 ? `${name} ${entry.variant}` : name;
}

/** When the pet shows this animation, in plain words. */
export function petAnimationWhen(subject: PetAnimationSubject, t: Translate): string {
  if (subject.kind === "trick") return t("pets.anim.when.trick");
  const reaction = classicReaction(subject);
  if (reaction) return t(reaction.whenKey);
  return t(`pets.anim.when.${subjectKey(subject)}`);
}
