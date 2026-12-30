import type { AnnouncementCategory } from "../../../updates/announcements-contract.js";
import eventArt from "../../../../assets/update-art/event.webp";
import featureArt from "../../../../assets/update-art/feature.webp";
import outfitArt from "../../../../assets/update-art/outfit.webp";
import petArt from "../../../../assets/update-art/pet.webp";
import pluginArt from "../../../../assets/update-art/plugin.webp";
import releaseArt from "../../../../assets/update-art/release.webp";

/** Stands in for a picture when an official post comes without one. */
export const UPDATE_ART: Readonly<Record<AnnouncementCategory, string>> = {
  release: releaseArt,
  pet: petArt,
  outfit: outfitArt,
  plugin: pluginArt,
  feature: featureArt,
  event: eventArt,
};
