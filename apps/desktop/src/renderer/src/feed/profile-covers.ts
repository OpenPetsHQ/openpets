import type { ProfileCoverTemplateId } from "../../../studio/profile-cover-templates.js";
import arcadePreview from "../../../../assets/profile-covers/arcade-preview.webp";
import beachPreview from "../../../../assets/profile-covers/beach-preview.webp";
import blossomPreview from "../../../../assets/profile-covers/blossom-preview.webp";
import campfirePreview from "../../../../assets/profile-covers/campfire-preview.webp";
import deskPreview from "../../../../assets/profile-covers/desk-preview.webp";
import islandsPreview from "../../../../assets/profile-covers/islands-preview.webp";
import marketPreview from "../../../../assets/profile-covers/market-preview.webp";
import moonPreview from "../../../../assets/profile-covers/moon-preview.webp";
import pixelPreview from "../../../../assets/profile-covers/pixel-preview.webp";
import reefPreview from "../../../../assets/profile-covers/reef-preview.webp";
import snowPreview from "../../../../assets/profile-covers/snow-preview.webp";
import toyboxPreview from "../../../../assets/profile-covers/toybox-preview.webp";
import defaultCover from "../../../../assets/profile-covers/toybox.webp";

export interface ProfileCoverTemplate {
  readonly id: ProfileCoverTemplateId;
  readonly labelKey: string;
  readonly previewUrl: string;
}

/** In the order the picker shows them. */
export const profileCoverTemplates: readonly ProfileCoverTemplate[] = [
  { id: "toybox", labelKey: "cc.feed.cover.toybox", previewUrl: toyboxPreview },
  { id: "islands", labelKey: "cc.feed.cover.islands", previewUrl: islandsPreview },
  { id: "beach", labelKey: "cc.feed.cover.beach", previewUrl: beachPreview },
  { id: "blossom", labelKey: "cc.feed.cover.blossom", previewUrl: blossomPreview },
  { id: "campfire", labelKey: "cc.feed.cover.campfire", previewUrl: campfirePreview },
  { id: "market", labelKey: "cc.feed.cover.market", previewUrl: marketPreview },
  { id: "moon", labelKey: "cc.feed.cover.moon", previewUrl: moonPreview },
  { id: "reef", labelKey: "cc.feed.cover.reef", previewUrl: reefPreview },
  { id: "snow", labelKey: "cc.feed.cover.snow", previewUrl: snowPreview },
  { id: "arcade", labelKey: "cc.feed.cover.arcade", previewUrl: arcadePreview },
  { id: "desk", labelKey: "cc.feed.cover.desk", previewUrl: deskPreview },
  { id: "pixel", labelKey: "cc.feed.cover.pixel", previewUrl: pixelPreview },
];

/** Shown on every profile whose owner has not picked a cover yet. */
export const defaultProfileCoverId: ProfileCoverTemplateId = "toybox";
export const defaultProfileCoverUrl: string = defaultCover;
