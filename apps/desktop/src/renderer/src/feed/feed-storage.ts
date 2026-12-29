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
