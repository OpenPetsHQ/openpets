export type OutfitIdeaId = "pajamas" | "rain" | "halloween" | "holidays" | "work" | "hero";

export interface OutfitIdea {
  readonly id: OutfitIdeaId;
  readonly nameKey: string;
  /** What the pet wears, as the user can edit it and Studio draws it. */
  readonly wearsKey: string;
  /** The months, counted from 0, when this idea comes first. */
  readonly season?: readonly number[];
}

const outfitIdeas: readonly OutfitIdea[] = [
  { id: "pajamas", nameKey: "cc.outfits.idea.pajamas", wearsKey: "cc.outfits.idea.pajamas.wears" },
  { id: "rain", nameKey: "cc.outfits.idea.rain", wearsKey: "cc.outfits.idea.rain.wears" },
  { id: "work", nameKey: "cc.outfits.idea.work", wearsKey: "cc.outfits.idea.work.wears" },
  { id: "hero", nameKey: "cc.outfits.idea.hero", wearsKey: "cc.outfits.idea.hero.wears" },
  { id: "halloween", nameKey: "cc.outfits.idea.halloween", wearsKey: "cc.outfits.idea.halloween.wears", season: [9] },
  { id: "holidays", nameKey: "cc.outfits.idea.holidays", wearsKey: "cc.outfits.idea.holidays.wears", season: [10, 11] },
];

/** The outfit ideas, with the one for the time of year first. */
export function listOutfitIdeas(now: Date = new Date()): readonly OutfitIdea[] {
  const isInSeason = (idea: OutfitIdea) => idea.season?.includes(now.getMonth()) ?? false;
  return [...outfitIdeas.filter(isInSeason), ...outfitIdeas.filter((idea) => !isInSeason(idea))];
}

export function findOutfitIdea(id: OutfitIdeaId | null): OutfitIdea | null {
  return outfitIdeas.find((idea) => idea.id === id) ?? null;
}

/** The OpenPets cat wearing the idea. */
export function outfitIdeaArtUrl(id: OutfitIdeaId): string {
  return `studio/outfit-${id}.webp`;
}
