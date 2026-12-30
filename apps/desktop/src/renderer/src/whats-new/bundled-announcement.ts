import type { ResolvedAnnouncement } from "../../../updates/announcements-contract.js";

/** The launch post, for when the announcement feed has never been read. */
export function buildBundledV5Fallback(t: (key: string) => string): ResolvedAnnouncement {
  return {
    id: "__bundled-v5-0-0__",
    startsAt: "2026-01-01T00:00:00Z",
    publishedAt: "2026-05-01T00:00:00Z",
    pinned: false,
    presentation: "feed",
    showInFeed: true,
    bannerDismissible: true,
    theme: "launch",
    category: "release",
    version: "5.0.0",
    eyebrow: t("cc.whatsNew.fallback.eyebrow"),
    title: t("cc.whatsNew.fallback.title"),
    body: t("cc.whatsNew.fallback.body"),
    highlights: [
      t("cc.whatsNew.fallback.highlight1"),
      t("cc.whatsNew.fallback.highlight2"),
      t("cc.whatsNew.fallback.highlight3"),
      t("cc.whatsNew.fallback.highlight4"),
    ],
    cta: {
      type: "navigate",
      label: t("cc.whatsNew.fallback.cta"),
      route: "get-pets",
    },
    secondaryCta: {
      type: "navigate",
      label: t("cc.whatsNew.fallback.secondaryCta"),
      route: "ai-setup",
    },
  };
}
