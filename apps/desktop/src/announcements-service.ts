import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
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
  parseAnnouncementsFeed,
  resolveAnnouncementForLocale,
  selectAnnouncement,
} from "./announcements-core.js";

const feedUrl = "https://openpets.dev/announcements/v2.json";
const maxBytes = 256 * 1024;
const maxStateBytes = 64 * 1024;
const ttlMs = 15 * 60 * 1000;

const builtinPreviewAnnouncement: Announcement = {
  id: "preview-v5-launch",
  startsAt: "2020-01-01T00:00:00Z",
  presentation: "modal+banner",
  bannerDismissible: true,
  theme: "feature",
  eyebrow: "Preview only",
  title: "Welcome to OpenPets v5",
  body: "A preview of remote announcements with highlights, custom artwork, and in-app navigation.",
  highlights: [
    "Custom remote hero artwork or uncropped illustrations",
    "Jump straight to Get pets, Plugins, or Assistant",
    "Dismissible banners that respect your workspace",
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
};

export type AnnouncementsPreviewConfig = false | true | { readonly filePath: string };

interface PersistedAnnouncementsState {
  readonly dismissedModalIds: string[];
  readonly dismissedBannerIds: string[];
}

export class AnnouncementsService {
  private announcements: Announcement[] = [];
  private dismissedModalIds: string[] = [];
  private dismissedBannerIds: string[] = [];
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

  async get(): Promise<AnnouncementSnapshot> {
    if (this.options.preview) {
      const previewItems = this.loadPreviewAnnouncements();
      const selected = selectAnnouncement(previewItems, {
        version: this.options.version,
        platform: this.options.platform ?? process.platform,
        now: this.now(),
      });
      return this.buildSnapshot(selected);
    }

    const now = this.now();
    if (this.pending) {
      await this.pending;
    } else if (now - this.lastAttempt >= ttlMs) {
      this.lastAttempt = now;
      this.pending = this.refresh().finally(() => {
        this.pending = null;
      });
      await this.pending;
    }

    const selected = selectAnnouncement(this.announcements, {
      version: this.options.version,
      platform: this.options.platform ?? process.platform,
      now: this.now(),
    });
    return this.buildSnapshot(selected);
  }

  async dismiss(
    id: string,
    target: AnnouncementDismissTarget = "modal",
  ): Promise<AnnouncementSnapshot> {
    const current = await this.get();
    if (current.announcement?.id !== id) {
      throw new Error("Unknown announcement.");
    }
    if (target === "banner" && !current.announcement.bannerDismissible) {
      return current;
    }

    const list = target === "banner" ? this.dismissedBannerIds : this.dismissedModalIds;
    if (list.includes(id)) {
      return current;
    }

    const nextModalIds = target === "modal"
      ? [...this.dismissedModalIds, id].slice(-200)
      : this.dismissedModalIds;
    const nextBannerIds = target === "banner"
      ? [...this.dismissedBannerIds, id].slice(-200)
      : this.dismissedBannerIds;

    this.persistState({
      dismissedModalIds: nextModalIds,
      dismissedBannerIds: nextBannerIds,
    });
    this.dismissedModalIds = nextModalIds;
    this.dismissedBannerIds = nextBannerIds;

    return this.get();
  }

  async openLink(id: string, slot: AnnouncementActionSlot = "primary"): Promise<void> {
    const current = await this.get();
    if (current.announcement?.id !== id) {
      throw new Error("Unknown announcement.");
    }
    const action = slot === "secondary"
      ? current.announcement.secondaryCta
      : current.announcement.cta;
    if (!action || action.type !== "external") {
      throw new Error("Announcement action is not an external link.");
    }
    await this.options.openExternal(action.url);
  }

  private buildSnapshot(announcement: Announcement | null): AnnouncementSnapshot {
    if (!announcement) {
      return {
        announcement: null,
        modalUnseen: false,
        bannerVisible: false,
      };
    }

    const resolved = resolveAnnouncementForLocale(
      announcement,
      this.options.getLocale?.() ?? "en",
    );
    const hasModal =
      resolved.presentation === "modal" || resolved.presentation === "modal+banner";
    const hasBanner =
      resolved.presentation === "banner" || resolved.presentation === "modal+banner";

    return {
      announcement: resolved,
      modalUnseen: hasModal && !this.dismissedModalIds.includes(resolved.id),
      bannerVisible:
        hasBanner &&
        (!resolved.bannerDismissible || !this.dismissedBannerIds.includes(resolved.id)),
    };
  }

  private loadPreviewAnnouncements(): Announcement[] {
    if (this.options.preview === true) {
      return [builtinPreviewAnnouncement];
    }
    if (typeof this.options.preview === "object") {
      try {
        if (!existsSync(this.options.preview.filePath) || statSync(this.options.preview.filePath).size > maxBytes) {
          throw new Error("Preview file missing or too large.");
        }
        const parsed: unknown = JSON.parse(readFileSync(this.options.preview.filePath, "utf8"));
        return parseAnnouncementsFeed(parsed);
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
      if (!existsSync(this.statePath) || statSync(this.statePath).size > maxStateBytes) {
        return;
      }
      const state: unknown = JSON.parse(readFileSync(this.statePath, "utf8"));
      if (typeof state !== "object" || state === null) {
        return;
      }
      const record = state as Record<string, unknown>;
      if (Array.isArray(record.dismissedModalIds)) {
        this.dismissedModalIds = [...new Set(record.dismissedModalIds.filter(isAnnouncementId))].slice(-200);
      } else if (Array.isArray(record.dismissedIds)) {
        // Carry over legacy v1 modal dismissals seamlessly.
        this.dismissedModalIds = [...new Set(record.dismissedIds.filter(isAnnouncementId))].slice(-200);
      }
      if (Array.isArray(record.dismissedBannerIds)) {
        this.dismissedBannerIds = [...new Set(record.dismissedBannerIds.filter(isAnnouncementId))].slice(-200);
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
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const deadline = new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
          controller.abort();
          reject(new Error("Announcements request timed out."));
        }, this.options.timeoutMs ?? 5000);
      });
      const fetchFeed = async (): Promise<Announcement[]> => {
        const response = await (this.options.fetch ?? fetch)(feedUrl, {
          signal: controller.signal,
          redirect: "error",
        });
        if (!response.body) {
          throw new Error("Announcements request failed.");
        }
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let length = 0;
        let completed = false;
        let cancelled = false;
        const cancelReader = () => {
          if (cancelled) return;
          cancelled = true;
          // Cancellation is best effort; the original transport failure remains authoritative.
          void reader.cancel().catch((error: unknown) => {
            this.options.log("announcements response cleanup failed", { error: String(error) });
          });
        };
        controller.signal.addEventListener("abort", cancelReader, { once: true });
        try {
          if (controller.signal.aborted) {
            cancelReader();
            throw new Error("Announcements request aborted.");
          }
          if (!response.ok) {
            throw new Error("Announcements request failed.");
          }
          const declared = Number(response.headers.get("content-length"));
          if (declared > maxBytes) {
            throw new Error("Announcements response too large.");
          }
          while (true) {
            const { done, value } = await reader.read();
            if (done) {
              completed = true;
              break;
            }
            length += value.byteLength;
            if (length > maxBytes) {
              throw new Error("Announcements response too large.");
            }
            chunks.push(value);
          }
        } finally {
          controller.signal.removeEventListener("abort", cancelReader);
          if (!completed) {
            cancelReader();
          }
          reader.releaseLock();
        }
        return parseAnnouncementsFeed(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      };
      this.announcements = await Promise.race([fetchFeed(), deadline]);
      this.options.log("announcements refreshed", { count: this.announcements.length });
    } catch (error) {
      this.options.log("announcements refresh failed", { error: String(error) });
    } finally {
      if (timeout) {
        clearTimeout(timeout);
      }
      controller.abort();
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
