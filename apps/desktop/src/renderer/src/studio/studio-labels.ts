import type {
  StudioProjectStatus,
  StudioStyleId,
} from "../../../studio/studio-billing-contract.js";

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
