import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type {
  Announcement,
  AnnouncementActionSlot,
  AnnouncementDismissTarget,
  AnnouncementSnapshot,
} from "./announcements-contract.js";
import {
  isAnnouncementId,
  listEligibleAnnouncements,
  listFeedAnnouncements,
  parseAnnouncementsFeed,
  resolveAnnouncementForLocale,
} from "./announcements-core.js";
import { fetchNotificationJson } from "./notification-feed.js";

const feedUrl = "https://openpets.dev/announcements/v2.json";
const ttlMs = 15 * 60 * 1000;
const defaultTimeoutMs = 15_000;

const builtinPreviewAnnouncements: readonly Announcement[] = [
  {
    id: "preview-v5-launch",
    startsAt: "2020-01-01T00:00:00Z",
    publishedAt: "2026-05-10T10:00:00Z",
    presentation: "modal+banner",
    bannerDismissible: true,
    pinned: true,
    theme: "launch",
    category: "release",
    version: "5.0.0",
    eyebrow: "OpenPets 5.0",
    title: "Welcome to OpenPets v5",
    body: "Motion pets, unified auto-updates, public stats in Get Pets, and AI Setup are here.",
    highlights: [
      "Smooth Motion pets with wardrobes, outfits, and tricks",
      "Unified app, plugin, and catalog pet auto-updates",
      "AI Setup prompt so any AI agent can configure OpenPets for you",
    ],
    cta: {
      type: "navigate",
      label: "Browse pets",
      route: "get-pets",
    },
    secondaryCta: {
      type: "external",
      label: "Explore OpenPets",
      url: "https://openpets.dev/",
    },
  },
  {
    id: "preview-hoodie-outfits",
    startsAt: "2020-01-01T00:00:00Z",
    publishedAt: "2026-05-08T10:00:00Z",
    presentation: "feed",
    theme: "celebration",
    category: "outfit",
    eyebrow: "New Outfits",
    title: "Fresh wardrobe looks for Hoodie Cat",
    body: "Open Hoodie Cat's detail page to try out new seasonal outfits and automatic schedules.",
    cta: {
      type: "navigate",
      label: "Open Hoodie Cat",
      route: "pets",
      petId: "hoodie-cat-motion",
    },
  },
  {
    id: "preview-studio-competition",
    startsAt: "2020-01-01T00:00:00Z",
    publishedAt: "2026-05-05T10:00:00Z",
    presentation: "feed",
    theme: "feature",
    category: "event",
    eyebrow: "Studio Competition",
    title: "Submit your custom companion in Studio",
    body: "Share your custom pet design in OpenPets Studio for a chance to be featured in Get Pets.",
    cta: {
      type: "external",
      label: "Open Studio",
      url: "https://openpets.dev/studio",
    },
  },
];

export type AnnouncementsPreviewConfig = false | true | { readonly filePath: string };

interface PersistedAnnouncementsState {
  readonly dismissedModalIds: string[];
  readonly dismissedBannerIds: string[];
  readonly seenFeedIds: string[];
}

export class AnnouncementsService {
  private announcements: Announcement[] = [];
  private dismissedModalIds: string[] = [];
  private dismissedBannerIds: string[] = [];
  private seenFeedIds: string[] = [];
  private lastAttempt = -Infinity;
  private pending: Promise<void> | null = null;
  private readonly statePath: string;

  constructor(private readonly options: {
    readonly userData: string;
    readonly version: string;
    readonly platform?: NodeJS.Platform;
    readonly getLocale?: () => string;
    readonly preview: AnnouncementsPreviewConfig;
    readonly openExternal: (url: string) => Promise<void>;
    readonly log: (message: string, fields?: Record<string, unknown>) => void;
    readonly fetch?: typeof fetch;
    readonly now?: () => number;
    readonly timeoutMs?: number;
  }) {
    this.statePath = join(options.userData, "announcements.json");
    this.loadPersistedState();
  }

  async get(openDialogId?: string): Promise<AnnouncementSnapshot> {
    return this.buildSnapshot(await this.getEligibleAnnouncements(false), openDialogId);
  }

  async refreshNow(openDialogId?: string): Promise<AnnouncementSnapshot> {
    return this.buildSnapshot(await this.getEligibleAnnouncements(true), openDialogId);
  }

  async dismiss(
    id: string,
    target: AnnouncementDismissTarget = "modal",
  ): Promise<AnnouncementSnapshot> {
    const eligible = await this.getEligibleAnnouncements(false);
    const announcement = eligible.find((item) => item.id === id);
    if (!announcement) {
      throw new Error("Unknown announcement.");
    }
    if (announcement.presentation === "feed") {
      return this.buildSnapshot(eligible);
    }
    if (target === "banner" && (announcement.presentation === "modal" || announcement.bannerDismissible === false)) {
      return this.buildSnapshot(eligible);
    }
    if (target === "modal" && announcement.presentation === "banner") {
      return this.buildSnapshot(eligible);
    }

    const list = target === "banner" ? this.dismissedBannerIds : this.dismissedModalIds;
    if (list.includes(id)) {
      return this.buildSnapshot(eligible);
    }

    const nextModalIds = target === "modal"
      ? [...this.dismissedModalIds, id]
      : this.dismissedModalIds;
    const nextBannerIds = target === "banner"
      ? [...this.dismissedBannerIds, id]
      : this.dismissedBannerIds;

    this.persistState({
      dismissedModalIds: nextModalIds,
      dismissedBannerIds: nextBannerIds,
      seenFeedIds: this.seenFeedIds,
    });
    this.dismissedModalIds = nextModalIds;
    this.dismissedBannerIds = nextBannerIds;

    return this.buildSnapshot(eligible);
  }

  async markFeedSeen(ids: readonly string[]): Promise<AnnouncementSnapshot> {
    const eligible = await this.getEligibleAnnouncements(false);
    const validIds = ids.filter((id) => isAnnouncementId(id) && !this.seenFeedIds.includes(id));
    if (validIds.length === 0) {
      return this.buildSnapshot(eligible);
    }

    const nextSeenFeedIds = [...new Set([...this.seenFeedIds, ...validIds])];
    this.persistState({
      dismissedModalIds: this.dismissedModalIds,
      dismissedBannerIds: this.dismissedBannerIds,
      seenFeedIds: nextSeenFeedIds,
    });
    this.seenFeedIds = nextSeenFeedIds;

    return this.buildSnapshot(eligible);
  }

  async openLink(id: string, slot: AnnouncementActionSlot = "primary"): Promise<void> {
    const eligible = await this.getEligibleAnnouncements(false);
    const announcement = eligible.find((item) => item.id === id);
    if (!announcement) {
      throw new Error("Unknown announcement.");
    }
    const action = slot === "secondary"
      ? announcement.secondaryCta
      : announcement.cta;
    if (!action || action.type !== "external") {
      throw new Error("Announcement action is not an external link.");
    }
    await this.options.openExternal(action.url);
  }

  private async getEligibleAnnouncements(forceRefresh: boolean): Promise<Announcement[]> {
    if (!this.options.preview) {
      const now = this.now();
      if (!this.pending && (forceRefresh || now - this.lastAttempt >= ttlMs)) {
        this.lastAttempt = now;
        this.pending = this.refresh().finally(() => {
          this.pending = null;
        });
      }
      if (this.pending) {
        await this.pending;
      }
    }

    const announcements = this.options.preview ? this.loadPreviewAnnouncements() : this.announcements;
    return listEligibleAnnouncements(announcements, {
      version: this.options.version,
      platform: this.options.platform ?? process.platform,
      now: this.now(),
    });
  }

  private buildSnapshot(eligible: readonly Announcement[], openDialogId?: string): AnnouncementSnapshot {
    const locale = this.options.getLocale?.() ?? "en";
    const modal = eligible.find((item) =>
      (item.presentation === "modal" || item.presentation === "modal+banner") &&
      !this.dismissedModalIds.includes(item.id),
    );
    const banner = eligible.find((item) =>
      (item.presentation === "banner" || item.presentation === "modal+banner") &&
      (item.bannerDismissible === false || !this.dismissedBannerIds.includes(item.id)),
    );
    const openDialog = eligible.find((item) =>
      item.id === openDialogId &&
      (item.presentation === "modal" || item.presentation === "modal+banner"),
    );
    const feed = listFeedAnnouncements(eligible).map((item) => resolveAnnouncementForLocale(item, locale));
    const seenSet = new Set(this.seenFeedIds);
    const unreadIds = feed.filter((item) => !seenSet.has(item.id)).map((item) => item.id);

    return {
      modal: modal ? resolveAnnouncementForLocale(modal, locale) : null,
      banner: banner ? resolveAnnouncementForLocale(banner, locale) : null,
      ...(openDialog ? { openDialog: resolveAnnouncementForLocale(openDialog, locale) } : {}),
      feed,
      unreadIds,
    };
  }

  private loadPreviewAnnouncements(): Announcement[] {
    if (this.options.preview === true) {
      return [...builtinPreviewAnnouncements];
    }
    if (typeof this.options.preview === "object") {
      try {
        if (!existsSync(this.options.preview.filePath)) {
          throw new Error("Preview file missing.");
        }
        const parsed: unknown = JSON.parse(readFileSync(this.options.preview.filePath, "utf8"));
        return parseAnnouncementsFeed(parsed, (reason, index) => {
          this.options.log("announcements preview item skipped", { reason, index });
        });
      } catch (error) {
        this.options.log("announcements preview load failed", {
          filePath: this.options.preview.filePath,
          error: String(error),
        });
        return [];
      }
    }
    return [];
  }

  private loadPersistedState(): void {
    try {
      if (!existsSync(this.statePath)) {
        return;
      }
      const state: unknown = JSON.parse(readFileSync(this.statePath, "utf8"));
      if (typeof state !== "object" || state === null) {
        return;
      }
      const record = state as Record<string, unknown>;
      if (Array.isArray(record.dismissedModalIds)) {
        this.dismissedModalIds = [...new Set(record.dismissedModalIds.filter(isAnnouncementId))];
      } else if (Array.isArray(record.dismissedIds)) {
        // Carry over legacy v1 modal dismissals seamlessly.
        this.dismissedModalIds = [...new Set(record.dismissedIds.filter(isAnnouncementId))];
      }
      if (Array.isArray(record.dismissedBannerIds)) {
        this.dismissedBannerIds = [...new Set(record.dismissedBannerIds.filter(isAnnouncementId))];
      }
      if (Array.isArray(record.seenFeedIds)) {
        this.seenFeedIds = [...new Set(record.seenFeedIds.filter(isAnnouncementId))];
      }
    } catch (error) {
      this.options.log("announcements state read failed", { error: String(error) });
    }
  }

  private persistState(state: PersistedAnnouncementsState): void {
    mkdirSync(this.options.userData, { recursive: true });
    const temporary = `${this.statePath}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, JSON.stringify(state), { flag: "wx" });
      renameSync(temporary, this.statePath);
    } finally {
      if (existsSync(temporary)) {
        unlinkSync(temporary);
      }
    }
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  private async refresh(): Promise<void> {
    try {
      const feed = await fetchNotificationJson(feedUrl, {
        fetch: this.options.fetch,
        timeoutMs: this.options.timeoutMs ?? defaultTimeoutMs,
      });
      this.announcements = parseAnnouncementsFeed(feed, (reason, index) => {
        this.options.log("announcement item skipped", { reason, index });
      });
      this.options.log("announcements refreshed", { count: this.announcements.length });
    } catch (error) {
      this.options.log("announcements refresh failed", { error: String(error) });
    }
  }
}

export function resolveAnnouncementsPreviewEnv(
  isPackaged: boolean,
  rawValue: string | undefined,
): AnnouncementsPreviewConfig {
  if (isPackaged || !rawValue) {
    return false;
  }
  const trimmed = rawValue.trim();
  if (!trimmed || trimmed === "0" || trimmed.toLowerCase() === "false") {
    return false;
  }
  if (trimmed === "1" || trimmed.toLowerCase() === "true") {
    return true;
  }
  return { filePath: trimmed };
}
