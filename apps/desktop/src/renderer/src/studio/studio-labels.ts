import type {
  StudioProjectStatus,
  StudioStyleId,
} from "../../../studio/studio-billing-contract.js";
import type { StudioArtFile } from "./studio-art.js";

export type StudioCreateSource = "photo" | "idea" | "both";

export const studioCreateSourceIds: readonly StudioCreateSource[] = [
  "photo",
  "idea",
  "both",
];

export const studioCreateSourceMeta: Readonly<
  Record<
    StudioCreateSource,
    {
      readonly titleKey: string;
      readonly bodyKey: string;
      readonly art: StudioArtFile;
      readonly tintClass: string;
    }
  >
> = {
  photo: {
    titleKey: "cc.studio.create.source.photo.title",
    bodyKey: "cc.studio.create.source.photo.body",
    art: "source-photo.webp",
    tintClass: "is-photo",
  },
  idea: {
    titleKey: "cc.studio.create.source.idea.title",
    bodyKey: "cc.studio.create.source.idea.body",
    art: "source-idea.webp",
    tintClass: "is-idea",
  },
  both: {
    titleKey: "cc.studio.create.source.both.title",
    bodyKey: "cc.studio.create.source.both.body",
    art: "source-both.webp",
    tintClass: "is-both",
  },
};

export const studioStatusLabelKeys: Readonly<Record<StudioProjectStatus, string>> = {
  creating: "cc.studio.status.creating",
  awaiting_approval: "cc.studio.status.awaiting_approval",
  generating: "cc.studio.status.generating",
  finishing: "cc.studio.status.finishing",
  ready: "cc.studio.status.ready",
  needs_attention: "cc.studio.status.needs_attention",
  failed: "cc.studio.status.failed",
};

export const studioStyleLabelKeys: Readonly<Record<StudioStyleId, string>> = {
  auto: "cc.studio.style.auto",
  pixel: "cc.studio.style.pixel",
  plush: "cc.studio.style.plush",
  clay: "cc.studio.style.clay",
  sticker: "cc.studio.style.sticker",
  "flat-vector": "cc.studio.style.flat-vector",
  "3d-toy": "cc.studio.style.3d-toy",
  painterly: "cc.studio.style.painterly",
};
