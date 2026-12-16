import type { AnnouncementCategory } from "../../../updates/announcements-contract.js";
import type {
  FeedItem,
  FeedMoment,
  StudioComment,
  StudioCommentTargetKind,
  StudioCommentThread,
  StudioHeartTargetKind,
} from "../../../studio/studio-contract.js";

export type UpdatesCategoryFilter = "all" | "releases" | "pets" | "plugins" | "events";

export interface InstalledCommunityPetRecord {
  readonly petId: string;
  readonly displayName: string;
}

const installedCommunityMapStorageKey = "openpets:feed-installed-community-pets";

export function matchesUpdatesFilter(
  category: AnnouncementCategory,
  filter: UpdatesCategoryFilter,
): boolean {
  if (filter === "all") return true;
  if (filter === "releases") return category === "release";
  if (filter === "pets") return category === "pet" || category === "outfit";
  if (filter === "plugins") return category === "plugin";
  return category === "event" || category === "feature";
}

export function readInstalledCommunityMap(): Record<string, InstalledCommunityPetRecord> {
  try {
    const raw = window.localStorage.getItem(installedCommunityMapStorageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, InstalledCommunityPetRecord> = {};
    for (const [projectId, value] of Object.entries(parsed)) {
      if (
        value
        && typeof value === "object"
        && typeof (value as Record<string, unknown>).petId === "string"
        && typeof (value as Record<string, unknown>).displayName === "string"
      ) {
        result[projectId] = {
          petId: (value as Record<string, string>).petId,
          displayName: (value as Record<string, string>).displayName,
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function writeInstalledCommunityMap(
  map: Readonly<Record<string, InstalledCommunityPetRecord>>,
): void {
  try {
    window.localStorage.setItem(installedCommunityMapStorageKey, JSON.stringify(map));
  } catch {
    // Best-effort local persistence.
  }
}

export function momentToFeedItem(moment: FeedMoment): FeedItem {
  return {
    id: Math.floor(Date.now() / 1000) * 1000 + Math.floor(Math.random() * 1000),
    kind: "moment",
    createdAt: moment.createdAt,
    actor: moment.author,
    data: {},
    comments: { count: moment.comments, preview: [] },
    moment,
  };
}

export function applyHeartUpdateToItems(
  prev: readonly FeedItem[],
  kind: StudioHeartTargetKind,
  id: string,
  hearted: boolean,
  hearts: number,
): readonly FeedItem[] {
  return prev.map((item) => {
    if (kind === "moment" && item.moment?.id === id) {
      return { ...item, moment: { ...item.moment, hearted, hearts } };
    }
    if (kind === "pet" && item.pet?.id === id) {
      return { ...item, pet: { ...item.pet, hearted, hearts } };
    }
    if (kind === "plugin" && item.plugin?.id === id) {
      return { ...item, plugin: { ...item.plugin, hearted, hearts } };
    }
    return item;
  });
}

function sameCommentPreview(
  left: readonly StudioComment[],
  right: readonly StudioComment[],
): boolean {
  return left.length === right.length
    && left.every((entry, index) => entry.id === right[index]?.id && entry.body === right[index]?.body);
}

export function applyCommentThreadUpdateToItems(
  prev: readonly FeedItem[],
  kind: StudioCommentTargetKind,
  id: string,
  thread: StudioCommentThread,
): readonly FeedItem[] {
  const nextCount = thread.count;
  const nextPreview = thread.comments.filter((comment) => !comment.deleted).slice(0, 2);
  let changed = false;
  const next = prev.map((item) => {
    if (kind === "moment" && item.moment?.id === id) {
      if (
        item.moment.comments === nextCount
        && item.comments.count === nextCount
        && sameCommentPreview(item.comments.preview, nextPreview)
      ) {
        return item;
      }
      changed = true;
      return {
        ...item,
        moment: { ...item.moment, comments: nextCount },
        comments: { count: nextCount, preview: nextPreview },
      };
    }
    if (kind === "pet" && item.pet?.id === id) {
      if (
        item.pet.comments === nextCount
        && item.comments.count === nextCount
        && sameCommentPreview(item.comments.preview, nextPreview)
      ) {
        return item;
      }
      changed = true;
      return {
        ...item,
        pet: { ...item.pet, comments: nextCount },
        comments: { count: nextCount, preview: nextPreview },
      };
    }
    return item;
  });
  return changed ? next : prev;
}
